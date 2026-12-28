// Casts a counter pays for in place of a spell slot: a wizard's Signature
// Spells and a feat's free cast. Pure, so the cast guard that spends them
// (cast-guard.ts) and the Hand that shows them (hand-spells.ts) ask the same.

import { freeCastResourceId, freeCastRestOf, heldFreeCastId } from "@/lib/srd/feat-spells";
import { textKey } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { SpellFacts } from "@/lib/srd/spell-facts";

const SIGNATURE = /^signature spells?\s*[:(-]\s*(.+?)\)?$/i;

// The counter that pays for this spell as a Signature Spell, or null: the
// spell is one of the two the feature names, cast at 3rd level, and its
// counter is unspent.
export function signatureCounter(
  sheet: Pick<CharacterSheet, "features" | "resources">,
  facts: SpellFacts | null,
  named: number | undefined,
): string | null {
  if (!facts || facts.level !== 3 || (named !== undefined && named !== 3)) {
    return null;
  }
  // Every feature that names them, in order: one "Signature Spells:
  // Fireball, Counterspell", or one pick each as the builder and the level-up
  // write them ("Signature Spells: Fireball", src/lib/srd/options.ts).
  const spells = sheet.features
    .flatMap((feature) => (SIGNATURE.exec(feature.name.trim())?.[1] ?? "").split(/,|\band\b/))
    .map(textKey)
    .filter(Boolean);
  const index = spells.indexOf(textKey(facts.name));
  if (index < 0 || index > 1) {
    return null;
  }
  const id = `signature_spell_${index + 1}`;
  const state = sheet.resources?.[id];
  return state && state.used >= state.max ? null : id;
}

// The counter that pays for this spell as a feat's free cast, or null: the
// sheet holds a "Free cast: <spell> (<feat>)" feature for it (so the counter
// exists), the cast is at the spell's own level, and the use is unspent.
export function freeCastCounter(
  sheet: Pick<CharacterSheet, "resources"> & { features?: CharacterSheet["features"] },
  spell: string,
  facts: SpellFacts | null,
  named: number | undefined,
): string | null {
  if (facts && named !== undefined && named !== facts.level) {
    return null;
  }
  // The feature that names the spell says which counter (at will, a short
  // rest's, a long rest's); one cast at will needs none.
  const heldId = heldFreeCastId(sheet.features, facts?.name ?? spell) ?? heldFreeCastId(sheet.features, spell);
  if (heldId && freeCastRestOf(heldId) === "at will") {
    return heldId;
  }
  for (const id of [heldId, freeCastResourceId(facts?.name ?? spell)]) {
    const state = id ? sheet.resources?.[id] : undefined;
    if (id && state && state.used < state.max) {
      return id;
    }
  }
  return null;
}

// The resources after a Signature Spell is cast.
export function spendSignature(
  resources: CharacterSheet["resources"],
  id: string,
): NonNullable<CharacterSheet["resources"]> {
  const state = resources?.[id];
  return { ...(resources ?? {}), [id]: { max: state?.max ?? 1, used: (state?.used ?? 0) + 1 } };
}
