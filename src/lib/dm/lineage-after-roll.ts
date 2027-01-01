// The lineages' after-the-roll choices against the database (their rules are
// src/lib/dm/lineage-after-roll-logic.ts): the allies a hobgoblin sees for
// Saving Face, what a parked roll offers, and spending what the player chose.

import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { rollExpression, type RollResult } from "@/lib/dice";
import { spendFeatureUse } from "@/lib/dm/attack-onhit";
import { withBonusDie, withFlatBonus, type AfterRollId, type AfterRollOption } from "@/lib/dm/after-roll-logic";
import { canReactNow, inShiftReach } from "@/lib/dm/chronal-shift";
import {
  footworkGrounded,
  INGENUITY_FACE,
  INSPIRED_INGENUITY,
  lineageOffers,
  LUCKY_FOOTWORK_DIE,
  SAVING_FACE,
  SAVING_FACE_FEET,
  savingFaceBonus,
  withKeptFace,
} from "@/lib/dm/lineage-after-roll-logic";
import { inPlay, sameScene } from "@/lib/dm/roster";
import { markReactionUsed } from "@/lib/dm/turn-budget";
import { holdsFeature } from "@/lib/srd/feature-names";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { Ability } from "@/lib/srd/authored-effects-types";

// The roller's allies they can see within 30 feet: the other characters in
// play, up and not dead. Off a board the fiction decides, and every one of
// them counts (chronal-shift.ts inShiftReach).
export function alliesInSight(campaignId: string, sheet: CharacterSheet, feet = SAVING_FACE_FEET): number {
  return listSheets(campaignId)
    .map((stale) => getSheetById(stale.id) ?? stale)
    .filter((other) => other.id !== sheet.id && !other.deathSaves?.dead && other.currentHp > 0 && inPlay(campaignId, other) && sameScene(campaignId, sheet, other) && inShiftReach(campaignId, sheet, other, feet)).length;
}

type Roll =
  | { kind: string; outcome: RollResult; dc: number | null; spent?: readonly AfterRollId[]; save?: Ability | null }
  | { kind: "attack"; outcome: RollResult; ac: number; critRange: number };

// The roller's own lineage choices on this roll (after-roll.ts allyChoicesFor
// asks, beside the helpers'). `kept`: the roller already let it stand.
export function lineageChoicesFor(campaignId: string, sheet: CharacterSheet, roll: Roll, kept = false): AfterRollOption[] {
  if (kept || !holdsFeature(sheet, "Saving Face", "Lucky Footwork", "Inspired Ingenuity")) {
    return [];
  }
  const outcome = roll.outcome;
  return lineageOffers(sheet, {
    kind: roll.kind,
    total: outcome.total,
    natural: outcome.natural,
    target: "ac" in roll ? { ac: roll.ac, critRange: roll.critRange } : { dc: roll.dc },
    taken: new Set("spent" in roll ? (roll.spent ?? []) : []),
    reactionFree: canReactNow(campaignId, sheet),
    allies: holdsFeature(sheet, "Saving Face") ? alliesInSight(campaignId, sheet) : 0,
    save: "save" in roll ? roll.save : null,
  });
}

// The player's choice, paid for and on the dice. Null when it is no longer
// on offer; nothing is spent then.
export function spendLineageAfterRoll(campaign: Campaign, stale: CharacterSheet, id: AfterRollId, outcome: RollResult): { outcome: RollResult; choosing: boolean } | null {
  const sheet = getSheetById(stale.id) ?? stale;
  if (id === "saving_face") {
    const bonus = savingFaceBonus(alliesInSight(campaign.id, sheet));
    if (bonus < 1 || !spendFeatureUse(campaign, sheet.id, SAVING_FACE, "Saving Face", "player")) {
      return null;
    }
    return { outcome: withFlatBonus(outcome, bonus), choosing: false };
  }
  if (id === "lucky_footwork") {
    if (!canReactNow(campaign.id, sheet) || footworkGrounded(sheet)) {
      return null;
    }
    const encounter = getActiveEncounter(campaign.id);
    if (encounter) {
      markReactionUsed(encounter, sheet.id);
    }
    const die = { sides: LUCKY_FOOTWORK_DIE, value: rollExpression(`1d${LUCKY_FOOTWORK_DIE}`).total, kept: true };
    return { outcome: withBonusDie(outcome, die), choosing: false };
  }
  if (id === "inspired_ingenuity") {
    const tenned = withKeptFace(outcome, INGENUITY_FACE);
    if (!tenned || (outcome.natural ?? INGENUITY_FACE) >= INGENUITY_FACE || !canReactNow(campaign.id, sheet) || !spendFeatureUse(campaign, sheet.id, INSPIRED_INGENUITY, "Inspired Ingenuity", "player")) {
      return null;
    }
    const encounter = getActiveEncounter(campaign.id);
    if (encounter) {
      markReactionUsed(encounter, sheet.id);
    }
    return { outcome: tenned, choosing: false };
  }
  return null;
}
