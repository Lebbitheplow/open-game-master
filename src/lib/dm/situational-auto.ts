// A situational bonus (src/lib/srd/situational-bonus.ts) on a sheet the
// storyteller plays: a companion, an NPC sheet, a summoned creature. No
// player is there to tap "it holds", and asking the model would cost every
// turn of a small model's prompt. So the engine settles what it can read
// off the table (the target prone or frightened, either side below half its
// hit points, an ally beside the target) and applies it when it holds; the
// rest waits on the GM's one tap, on the same after-roll card a player's
// roll waits on (after-roll.ts optionsForPending, AfterRollCard.tsx).
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { Campaign } from "@/lib/db/campaigns";
import { allyAdjacentToEnemy } from "@/lib/dm/map-tools";
import { heldSituational, situationalCheckOf, situationalHolds, type SituationalApplies } from "@/lib/srd/situational-bonus";

// A sheet nobody at the table plays: its rolls never wait on a player.
export function storytellerPlays(sheet: Pick<CharacterSheet, "userId" | "isCompanion">): boolean {
  return !sheet.userId || sheet.isCompanion === true;
}

type Target = { id: string; currentHp: number; maxHp: number; conditions: string[]; conditionMeta?: Record<string, unknown> };

// The engine's share for one roll: the flat bonuses and the dice of the
// checks that hold, with a note for each.
export function engineSituational(
  sheet: CharacterSheet,
  applies: SituationalApplies,
  scene: { encounterId: string | null; target: Target | null },
): { flat: number; dice: string[]; notes: string[] } {
  const out = { flat: 0, dice: [] as string[], notes: [] as string[] };
  if (!storytellerPlays(sheet)) return out;
  for (const held of heldSituational(sheet)) {
    if (held.bonus.applies !== applies) continue;
    const check = situationalCheckOf(held.bonus.when);
    if (!check) continue;
    const allyNearTarget = check === "ally_near_target" && scene.encounterId && scene.target ? allyAdjacentToEnemy(scene.encounterId, sheet.id, scene.target.id) : false;
    if (!situationalHolds(check, { self: sheet, target: scene.target, allyNearTarget })) continue;
    if (/^\d+$/.test(held.bonus.amount)) out.flat += Number(held.bonus.amount);
    else out.dice.push(held.bonus.amount);
    out.notes.push(`${held.source}: +${held.bonus.amount}, as ${held.bonus.when}`);
  }
  return out;
}

// Whether a roll of this kind by this sheet holds a bonus only the GM can
// settle: then it waits on their tap, as a player's roll waits on theirs.
export function gmSettles(sheet: CharacterSheet | null | undefined, kinds: readonly SituationalApplies[]): sheet is CharacterSheet {
  return Boolean(sheet) && storytellerPlays(sheet!) && heldSituational(sheet!).some((held) => kinds.includes(held.bonus.applies) && !situationalCheckOf(held.bonus.when));
}

// Who settles it: the table's GM, else whoever steers an AI-run table's
// story (its party lead), the seat that keeps a stalled roll for the table.
export function gmOf(campaign: Pick<Campaign, "dmUserId" | "leadUserId">): string {
  return campaign.dmUserId ?? campaign.leadUserId;
}
