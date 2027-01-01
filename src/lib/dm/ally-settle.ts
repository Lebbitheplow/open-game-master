// A seat with no card helping an ally's failed roll (the maintainer's ruling
// on issue #1789, point 3): "Only an ally's failed roll the row could carry,
// with the feature's own range, sight and reaction checks. The roller comes
// first: their own features, and for a player, their card and any other
// player's help. A seat with no card helps only if the roll still fails, and
// only one such helper a roll."
//
// So this is asked last, where the roll lands: after the roller's own settle
// (after-roll-settle.ts), after a player's card has closed and after what a
// player armed at the watch stop (chronal-shift.ts, fate-turn.ts,
// lineage-watch.ts). Nothing here answers an enemy's roll ("Nothing is spent
// automatically against an enemy"), and Violent Attraction "stays a
// deliberate call".
//
// Which rows help, on which rolls and how dear each is are the table's
// (after-roll-table.ts `helps`, `settleKinds`, `helpsOnlyDying`): "War God's
// Blessing, Flash of Genius, Bountiful Luck and Prophetic State: any roll
// they answer. Bend Luck and Chronal Shift: saves and death saves only.
// Convergent Future: only a death save that would kill the ally, and only if
// the holder has no exhaustion." Each is asked for by the card's own offer
// and paid by the card's own spend, the helper as payer, so the two cannot
// disagree. Of several that could help, the row that costs least, then the
// table's order, then the party's.
//
// "The result names the helper and the cost, as `settledOnRoll` does now."
import type { RollResult } from "@/lib/dice";
import type { Campaign } from "@/lib/db/campaigns";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { getActiveEncounter } from "@/lib/db/encounters";
import { playedByPerson, reactionFreeFor, spendAfterRoll } from "@/lib/dm/after-roll";
import { helperOption, shiftCanHelp, type AfterRollId } from "@/lib/dm/after-roll-logic";
import { fails, poolOf, sayOnCall, type SettledRoll } from "@/lib/dm/after-roll-settle";
import { HELPER_ROWS, kindOf, type AfterRollRow } from "@/lib/dm/after-roll-table";
import { withinFeet } from "@/lib/dm/authored-saves";
import { bountifulLuckChoicesFor } from "@/lib/dm/bountiful-luck";
import { canReactNow, canShiftNow, inShiftReach, SHIFT_RANGE_FEET } from "@/lib/dm/chronal-shift";
import { fateChoicesFor } from "@/lib/dm/fate-turn";
import { isFatePower } from "@/lib/dm/fate-turn-logic";
import { propheticChoicesFor } from "@/lib/dm/mt-fb-runes";
import { storedSide } from "@/lib/dm/combat-sides-logic";
import { sideOf } from "@/lib/dm/combatant";
import { inPlay, sameScene } from "@/lib/dm/roster";
import { computeSheetDerived } from "@/lib/srd";
import { formTakesFeatures } from "@/lib/srd/form-sees";
import type { CharacterSheet } from "@/lib/schemas/sheet";

const deathSave = (roll: SettledRoll) => "death" in roll && roll.death === true;

// A death save that would kill: the third failure, a natural 1 counting two.
export function wouldKill(roller: Pick<CharacterSheet, "deathSaves">, outcome: RollResult, roll: SettledRoll): boolean {
  return deathSave(roll) && (roller.deathSaves?.failures ?? 0) + (outcome.natural === 1 ? 2 : 1) >= 3;
}

// Whether this helper's row is on offer for the roll, as a player's card
// would offer it, and within what the ruling keeps it to.
function offers(campaign: Campaign, helper: CharacterSheet, row: AfterRollRow, roller: CharacterSheet, outcome: RollResult, roll: SettledRoll): boolean {
  const kind = kindOf(roll.kind);
  if (row.settleKinds && !(kind && row.settleKinds.includes(kind))) return false;
  if (row.helpsOnlyDying && !(wouldKill(roller, outcome, roll) && (helper.exhaustion ?? 0) === 0)) return false;
  // A death save's natural 1 is two failures whatever is added: only a row
  // that replaces the die answers it.
  if (deathSave(roll) && outcome.natural === 1 && (row.effect === "add_flat" || row.id === "bend_luck")) return false;
  const judged = "ac" in roll ? { kind: "attack" as const, outcome, ac: roll.ac, critRange: roll.critRange ?? 20 } : { kind: roll.kind, outcome, dc: roll.dc };
  const id = row.id as AfterRollId;
  if (isFatePower(id)) return fateChoicesFor(campaign.id, roller, judged, [helper], false).some((option) => option.id === id);
  if (id === "prophetic_state") return propheticChoicesFor(campaign.id, roller, judged, [helper], false).length > 0;
  if (id === "bountiful_luck") return bountifulLuckChoicesFor(campaign.id, roller, judged, [helper]).length > 0;
  if (row.effect === "reroll") return shiftCanHelp(judged) && canShiftNow(campaign.id, helper) && inShiftReach(campaign.id, helper, roller);
  // "Within N feet" and, where the text asks for it, "a creature you can see" (after-roll.ts allyChoicesFor).
  const fight = getActiveEncounter(campaign.id);
  const reaches = row.sight ? inShiftReach(campaign.id, helper, roller, row.rangeFt) : !fight || withinFeet(fight.id, helper.id, roller.id, row.rangeFt ?? SHIFT_RANGE_FEET);
  const modifier = row.amount?.kind === "ability" ? computeSheetDerived(helper).abilityMods[row.amount.ability] : undefined;
  return reaches && helperOption(helper, id, judged, { rollerName: roller.name, modifier }) !== null;
}

// What it cost the helper, as the line ends.
function costOf(row: AfterRollRow, before: CharacterSheet, after: CharacterSheet | null, reacted: boolean): string {
  const pool = row.id === "bend_luck" ? after?.resources?.sorcery_points : null;
  const said = pool ? `sorcery points ${pool.max - pool.used}/${pool.max} left` : row.id === "convergent_future" ? `a level of exhaustion, now ${after?.exhaustion ?? 0}` : poolOf(after, row)?.left;
  return [said, ...(reacted && (!said || row.id === "convergent_future") ? ["their reaction is spent"] : [])].filter(Boolean).join(", ") || `${before.name} pays nothing more`;
}

// The roll with one such helper's row on it, paid for; the same object back
// when nobody helped. `lines`: where a landing outside any call wants the line.
export function settleAllyHelp(campaign: Campaign, stale: Pick<CharacterSheet, "id">, outcome: RollResult, roll: SettledRoll, lines?: string[]): RollResult {
  const roller = getSheetById(stale.id);
  if (!roller || !fails(outcome, roll)) {
    return outcome;
  }
  // An ally is one on the roller's side of the fight: a companion turned
  // against the party is its enemy. A friend under a foe's Dominate swings
  // for the foe, so nobody helps that; their save is still a friend's, and
  // the one that would break the hold most of all.
  const fight = getActiveEncounter(campaign.id);
  const side = (sheet: CharacterSheet) => (fight ? sideOf(fight, "sheet", sheet.id, sheet) : null);
  const rollerSide = fight && kindOf(roll.kind) === "save" ? storedSide(fight.sides, "sheet", roller.id) : side(roller);
  const helpers = listSheets(campaign.id)
    .map((entry) => getSheetById(entry.id) ?? entry)
    .filter((helper) => helper.id !== roller.id && !playedByPerson(helper) && !formTakesFeatures(helper) && inPlay(campaign.id, helper) && sameScene(campaign.id, helper, roller) && side(helper) === rollerSide && canReactNow(campaign.id, helper));
  for (const row of HELPER_ROWS) {
    for (const helper of helpers) {
      if (!offers(campaign, helper, row, roller, outcome, roll)) continue;
      const spent = spendAfterRoll(campaign, roller, row.id as AfterRollId, outcome, "ac" in roll ? (roll.advantage ?? "none") : "none", helper, "ac" in roll && roll.elvenAccuracy === true, "ac" in roll ? roll.ac : roll.dc);
      if (!spent) continue;
      const kind = kindOf(roll.kind);
      const failure = kind === "attack" ? "miss" : deathSave(roll) ? "failed death save" : kind === "save" ? "failed save" : "failed check";
      const did = spent.outcome.total === outcome.total ? `${outcome.total} stands` : `${outcome.total} became ${spent.outcome.total}`;
      const turned = fails(spent.outcome, roll) ? `was spent on ${roller.name}'s ${failure} and it still ${kind === "attack" ? "misses" : "fails"}` : `turned ${roller.name}'s ${failure}`;
      const line = `${helper.name}: ${row.feature} ${turned}: ${did}, ${costOf(row, helper, getSheetById(helper.id), !reactionFreeFor(campaign.id, helper.id))}`;
      if (lines) {
        lines.push(line);
      } else {
        sayOnCall(line);
      }
      // One such helper a roll, whatever came of it.
      return spent.outcome;
    }
  }
  return outcome;
}
