// The features that move a creature, as one list: another than their holder,
// or the holder to a square the player picks.
//
// "Move one willing creature other than yourself" (Telekinetic Movement), "a
// willing creature you touch" (Hidden Paths), "swap places with a willing
// creature" (Benign Transposition), "one willing creature within 5 feet goes
// too" (Crescent Moon, Misty Wanderer). Issue 1773 settled who such a move may
// take (src/lib/dm/willing-move.ts) and left the move itself to a second call,
// move_token. Its second half lets the card name the creature and the square,
// and the spend make the move, as Shadow Walk's does
// (src/lib/dm/ar-ws-shadow-walk.ts).
//
// A feature that teleports its holder alone (Shadow Walk, Shadow Step, Storm
// Step, Rabbit Hop) is a row too: its spend always took a square, and its card
// sent none, so from the Hand the use was paid and the step waited for a
// second call. Left out are the moves whose feet or moment no card knows
// before it is played: Psychic Teleportation rolls its feet, Arcane Charge
// rides Action Surge before or after the extra action, a wild surge is rolled,
// and The Flock Remembers answers a drop to 0 hit points.
//
// This file reads the rows once for both readers, so neither keeps a list of
// features: the Hand (src/lib/battlemap/hand-paid-move.ts), which aims the
// card, and the server (src/lib/dm/willing-move.ts movableNow), which says
// who on the board the feature reaches now.
//
// Pure: no database, no board.

import { textKey } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { proficiencyBonus } from "@/lib/srd";
import { heldAuthored } from "@/lib/srd/authored-effects";
import type { SpendDoes } from "@/lib/srd/authored-effects-types";
import { resourceDef, type ResourceDef } from "@/lib/srd/class-resources";

// What the card must carry before it goes:
//   "both": the creature moved and its square (Telekinetic Movement, Hidden
//           Paths' touch).
//   "square": the holder's square, and the creature who comes if one does
//           (Crescent Moon, Misty Wanderer).
//   "either": the creature swapped with, or the holder's square for the plain
//           jump (Benign Transposition).
export type PaidMoveNeeds = "both" | "square" | "either";

// `withinFt`: how near the holder the other creature must stand. `sight`: the
// holder must see it. Both are the engine's own checks (willing-move.ts
// beyondFeature), read from the same row. `feet`: how far the move goes.
// `alone`: it moves its holder and takes nobody. `fight`: its spend makes the
// move in a fight only, so on a scene's board its card stays the bare spend.
export type PaidMove = { needs: PaidMoveNeeds; withinFt: number; feet: number; sight?: true; alone?: true; fight?: true };

export type PaidMoveRow = PaidMove & { key: string };

// A row's name on both sides: the spend, and its option when it has several.
export const paidMoveKey = (name: string, variant?: string | null) => textKey(variant ? `${name}: ${variant}` : name);

const alone = (feet: number): PaidMove => ({ needs: "square", withinFt: 0, feet, alone: true });

// What one authored spend's effect asks, or null when it moves nobody.
export function spendPaidMove(does: SpendDoes): PaidMove | null {
  if (does.kind === "buff" && does.teleportFeet) {
    return alone(does.teleportFeet);
  }
  if (does.kind !== "teleport") {
    return null;
  }
  if (does.touched) {
    return { needs: "both", withinFt: does.touched === true ? 5 : (does.withinFt ?? 0), feet: does.feet, ...(does.sight ? { sight: true as const } : {}) };
  }
  return does.companionFt ? { needs: "square", withinFt: does.companionFt, feet: does.feet } : alone(does.feet);
}

// What a counter asks, or null. Rabbit Hop's leap is its own resolver's
// (mt-species-spends.ts), 5 feet times the proficiency bonus.
export function counterPaidMove({ id, effect }: Pick<ResourceDef, "id" | "effect">, bonus: number): PaidMove | null {
  if (id === "race_rabbit_hop") {
    return { ...alone(5 * bonus), fight: true };
  }
  if (effect.kind !== "teleport") {
    return null;
  }
  if (effect.swap) {
    return { needs: "either", withinFt: effect.feet, feet: effect.feet };
  }
  return effect.along ? { needs: "square", withinFt: effect.along, feet: effect.feet } : alone(effect.feet);
}

// Every such row this character holds.
export function paidMoveRows(sheet: CharacterSheet): PaidMoveRow[] {
  const rows: PaidMoveRow[] = [];
  for (const held of heldAuthored(sheet)) {
    for (const spend of held.entry.spends ?? []) {
      const does = spend.does;
      const options: Array<[string | null, SpendDoes]> = does.kind === "variants" ? Object.entries(does.options).map(([variant, option]) => [variant, option.does]) : [[null, does]];
      for (const [variant, one] of options) {
        const move = spendPaidMove(one);
        if (move) {
          rows.push({ key: paidMoveKey(spend.name, variant), ...move });
        }
      }
    }
  }
  for (const id of Object.keys(sheet.resources)) {
    const def = resourceDef(id);
    const move = def ? counterPaidMove(def, proficiencyBonus(sheet.level)) : null;
    if (def && move) {
      rows.push({ key: paidMoveKey(def.displayName), ...move });
    }
  }
  return rows;
}
