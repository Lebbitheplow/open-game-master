// The party's creatures a feature reaches from where its holder stands
// (authored-spend-effects.ts), and the ones among them the holder can see.
// The Hand's card reads the second (battlemap/view-tactics.ts
// ownSquareFacts), so it is shut exactly when the spend would be refused.

import { getActiveEncounter } from "@/lib/db/encounters";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { tilesBetween } from "@/lib/dm/attack-spatial";
import { unseenBecause, unseenByConditions, withinFeet } from "@/lib/dm/authored-saves";
import { swallowCoverBetween } from "@/lib/dm/swallow";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// The allies in reach of the holder, the holder first when `withSelf`.
export function alliesInReach(campaignId: string, sheet: CharacterSheet, rangeFt: number, withSelf: boolean): CharacterSheet[] {
  const encounter = getActiveEncounter(campaignId);
  const party = listSheets(campaignId)
    .map((stale) => getSheetById(stale.id) ?? stale)
    .filter((entry) => !entry.deathSaves?.dead && entry.id !== sheet.id)
    .filter((entry) => !encounter || withinFeet(encounter.id, sheet.id, entry.id, rangeFt))
    // Nobody across a swallower's wall is in reach (swallow.ts).
    .filter((entry) => !swallowCoverBetween(sheet.id, entry.id));
  return withSelf ? [sheet, ...party] : party;
}

// "Creatures you can see": the allies in reach the holder sees, nearest
// first, and the ones left out. An ally hides from the foes, not from its
// friends, so hiding does not count.
export function alliesSeen(campaignId: string, sheet: CharacterSheet, rangeFt: number): { seen: CharacterSheet[]; leftOut: CharacterSheet[] } {
  const fight = getActiveEncounter(campaignId);
  const inReach = alliesInReach(campaignId, sheet, rangeFt, false);
  const unseen = new Set(
    inReach
      .filter((ally) => (fight ? unseenBecause(fight.id, sheet, ally, { hidden: false }) : unseenByConditions(null, sheet, ally, { hidden: false })))
      .map((ally) => ally.id),
  );
  const apart = new Map(inReach.map((ally) => [ally.id, fight ? (tilesBetween(fight.id, sheet.id, ally.id) ?? 0) : 0]));
  return {
    seen: inReach.filter((ally) => !unseen.has(ally.id)).sort((a, b) => apart.get(a.id)! - apart.get(b.id)!),
    leftOut: inReach.filter((ally) => unseen.has(ally.id)),
  };
}
