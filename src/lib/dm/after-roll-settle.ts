// The fail-turning features of the after-roll table, applied by the server at
// the roll for a seat that has no card (the maintainer's ruling on issue
// #1732: "Agent-played characters and companions never wait (rollsCanWait),
// so today they can never use these. The engine already answers that for a
// held Bardic Inspiration die: settleHeldDie applies it at the roll, only
// when the roll fails as it stands and the die carries it. The same rule
// should cover the fail-turning rows of the table for those seats").
//
// The rows are the table's own (after-roll-table.ts `settles`): Guided
// Strike, Master Duelist, Flash of Genius on the holder's own roll, Favored
// by the Gods and Psi-Bolstered Knack, the ruling's five; then the rows the
// same rule covers and the ruling did not name, each on the holder's own roll:
// Unerring Accuracy, Extinction, Homing Strikes, Draconic Presence, Saving
// Face, Lucky Footwork, Inspired Ingenuity and the Storm Rune's prophetic
// state ("Prophetic State also answers the holder's own failed roll"); and, by
// the ruling on issue #1789, Chronal Shift and Lucky on a save or a death save
// alone ("Attacks and checks stay with `luck: true` on the call"), the last
// luck point on a death save only, "including one that shows a natural 1,
// since Lucky replaces the die". Touch of Death adds damage to a hit and has
// no "fails as it stands" test: it is settled with the damage (hit-settle.ts).
//
// One rule each:
//   - only a seat nobody presses a card for (after-roll.ts playedByPerson):
//     a player's own seat keeps its card, behind the screen too;
//   - only on a roll that fails as it stands, and only a row the card would
//     offer on it: held, a use left, the reaction free for a row that costs
//     one, and its most enough to carry the roll. A roll its most cannot
//     carry spends nothing;
//   - a held Bardic Inspiration or Dark One's Own Luck die goes first
//     (forced-save.ts settleHeldDie), and a row only if the roll still fails;
//   - of two rows that could carry it, the one that costs least, and one a
//     roll: a second is not spent after the first. "Rows that cost nothing
//     first (Unerring Accuracy, Extinction), then rows paid only when they
//     work (Homing Strikes, Psi-Bolstered Knack), then the rest in table
//     order, then Chronal Shift, and Lucky last": the order is the row's own
//     cost (after-roll-table.ts settleCost);
//   - a roll behind the screen settles as one in the open does;
//   - a row is asked for as the card asks for it, by the card's own
//     functions, so the two cannot disagree: the rows that read the weapon,
//     the turn and the target get the attack's record where the card gets it
//     (a pc_attack's swing; an opportunity attack and a swing at an object
//     carry none, on the card as here), and the lineages' rows count the
//     allies in sight as the card does (lineage-after-roll.ts).
//
// What it did is one line on the answer of the call that rolled, as
// `settledOnRoll`, whoever made that call: the console, an agent or the AI's
// own turn. It joins the answer at the end of the held call
// (ar-ws-after-call.ts), so a call taken back for a player's roll takes its
// line back with the spend, and says it once, when it has run to its end.
// Dice entered at the table land outside any call: their line is handed to
// the landing, which keeps it beside the card (pending-roll-land.ts).
import type { RollResult } from "@/lib/dice";
import type { Campaign } from "@/lib/db/campaigns";
import { getSheetById } from "@/lib/db/sheets";
import { afterThisCall } from "@/lib/dm/ar-ws-after-call";
import { playedByPerson, reactionFreeFor, spendAfterRoll } from "@/lib/dm/after-roll";
import { afterAttackOptions, afterRollOptions, attackHits, helperOption, CHANNEL_DIVINITY, type AfterRollId } from "@/lib/dm/after-roll-logic";
import { SETTLED_ROWS, kindOf, type AfterRollRow } from "@/lib/dm/after-roll-table";
import type { AttackRecord } from "@/lib/dm/attack-record";
import { canReactNow } from "@/lib/dm/chronal-shift";
import { lineageChoicesFor } from "@/lib/dm/lineage-after-roll";
import { propheticChoicesFor } from "@/lib/dm/mt-fb-runes";
import { mrSpendAfterRoll, swingFacts } from "@/lib/dm/mt-mr-offers";
import { isMrAfterRoll, PSIONIC_ENERGY, type MrCheck } from "@/lib/dm/mt-mr-offers-logic";
import { computeSheetDerived } from "@/lib/srd";
import { LUCK_POINTS, luckPointsLeft } from "@/lib/srd/class-resources";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { Ability } from "@/lib/srd/authored-effects-types";
import { formTakesFeatures } from "@/lib/srd/form-sees";

// The attack as its record says it: the weapon and the creature attacked.
export type SettledSwing = Pick<AttackRecord, "weapon" | "base" | "unarmed"> & { targetEnemyId?: string };

export type SettledRoll =
  // `swing`: a pc_attack's record (Unerring Accuracy, Extinction and Homing
  // Strikes read it, mt-mr-offers.ts swingFacts).
  | { kind: "attack"; ac: number; critRange?: number; advantage?: string; elvenAccuracy?: boolean; swing?: SettledSwing }
  // `check`: the skill or tool of a check (Psi-Bolstered Knack and Draconic
  // Presence read it). `save`: the ability of a save (Lucky Footwork's is
  // Dexterity). `death`: a death save, where a natural 1 fails whatever the
  // total. `luckRode`: a luck point was spent before the throw, the roll's one.
  | { kind: string; dc: number; check?: MrCheck; save?: Ability | null; death?: boolean; luckRode?: boolean };

// What the held call now running has settled, by the call's own trial.
const saidIn = new WeakMap<object, string[]>();

// Also for what such a seat adds to a hit's damage (hit-settle.ts).
export function sayOnCall(line: string) {
  const trial = globalThis.__odmHeldTrial as object | null | undefined;
  if (!trial) {
    // A roll outside every call (the clock's) has no answer to say it on.
    return;
  }
  const said = saidIn.get(trial);
  if (said) {
    said.push(line);
    return;
  }
  const lines = [line];
  saidIn.set(trial, lines);
  afterThisCall(() => (lines.length ? { settledOnRoll: lines } : null));
}

// The lines of the call now running, for one that answers in lines of its own
// and so has no field to carry them (encounter-tools.ts playSkippedEnemy).
export function takeSettledLines(): string[] {
  const trial = globalThis.__odmHeldTrial as object | null | undefined;
  return trial ? (saidIn.get(trial)?.splice(0) ?? []) : [];
}

const deathSave = (roll: SettledRoll) => "death" in roll && roll.death === true;
// The failed roll, as the line names it (ally-settle.ts too).
export const failedRoll = (roll: SettledRoll) => (deathSave(roll) ? "failed death save" : kindOf(roll.kind) === "save" ? "failed save" : "failed check");
export const fails = (outcome: RollResult, roll: SettledRoll) => ("ac" in roll ? !attackHits(outcome, roll.ac) : outcome.total < roll.dc || (deathSave(roll) && outcome.natural === 1));

// Whether the row answers this roll on a seat with no card, beyond what the
// card would offer: the kinds it is kept to, its last use kept for a death
// save, and on a death save's natural 1 (two failures, whatever is added)
// only a row that replaces the die.
function answersHere(row: AfterRollRow, sheet: CharacterSheet, outcome: RollResult, roll: SettledRoll): boolean {
  const kind = kindOf(roll.kind);
  if (row.settleKinds && !(kind && row.settleKinds.includes(kind))) return false;
  if (row.lastForDeath && row.cost === "luck_point" && luckPointsLeft(sheet.resources) <= 1 && !deathSave(roll)) return false;
  if (deathSave(roll) && outcome.natural === 1 && row.effect !== "extra_d20" && row.effect !== "reroll") return false;
  return true;
}

// The row the card would offer this sheet on this roll, first in the table's order.
function rowFor(campaign: Campaign, sheet: CharacterSheet, outcome: RollResult, roll: SettledRoll): AfterRollRow | null {
  const reactionFree = reactionFreeFor(campaign.id, sheet.id);
  const offered: AfterRollId[] = (
    "ac" in roll
      ? [
          ...afterAttackOptions(sheet, { outcome, ac: roll.ac, critRange: roll.critRange ?? 20, reactionFree, swing: roll.swing ? swingFacts(campaign.id, sheet, roll.swing) : undefined }),
          ...lineageChoicesFor(campaign.id, sheet, { kind: "attack", outcome, ac: roll.ac, critRange: roll.critRange ?? 20 }),
        ]
      : [
          ...afterRollOptions(sheet, { kind: roll.kind, outcome, dc: roll.dc, reactionFree, check: roll.check, spent: roll.luckRode ? ["lucky"] : [] }),
          ...lineageChoicesFor(campaign.id, sheet, { kind: roll.kind, outcome, dc: roll.dc, save: roll.save ?? null }),
        ]
  ).map((option) => option.id);
  // The holder's own prophetic state, as the card offers it (mt-fb-runes.ts).
  const judged = "ac" in roll ? { kind: "attack" as const, outcome, ac: roll.ac, critRange: roll.critRange ?? 20 } : { kind: roll.kind, outcome, dc: roll.dc };
  offered.push(...propheticChoicesFor(campaign.id, sheet, judged, [], true).map((option) => option.id));
  // A row offered among the helpers' on the holder's own roll (Flash of Genius).
  for (const row of SETTLED_ROWS) {
    if (!("ac" in roll) && row.ownAmongHelpers && canReactNow(campaign.id, sheet)) {
      const modifier = row.amount?.kind === "ability" ? computeSheetDerived(sheet).abilityMods[row.amount.ability] : undefined;
      if (helperOption(sheet, row.id as AfterRollId, { kind: roll.kind, outcome, dc: roll.dc }, { rollerName: sheet.name, modifier, own: true })) offered.push(row.id as AfterRollId);
    }
  }
  // A reaction nobody stunned or surprised can take is not spent for them, and
  // does not stand in front of the row that would have paid. The one the
  // ruling on issue 1789 names is kept: the wizard's own death save.
  const able = canReactNow(campaign.id, sheet);
  const payable = (row: AfterRollRow) => !row.reaction || able || (row.effect === "reroll" && deathSave(roll));
  return SETTLED_ROWS.find((row) => offered.includes(row.id as AfterRollId) && payable(row) && answersHere(row, sheet, outcome, roll)) ?? null;
}

// The rows paid in Psionic Energy dice, which their table rows name no counter for.
const PSIONIC_ROWS = ["homing_strikes", "psi_knack"];
// The rows that throw the d20 again, and the one that sets its face.
const ROLLS_AGAIN = ["unerring_accuracy", "extinction", "draconic_presence", "chronal_shift"];
const ONCE_A_TURN = ["unerring_accuracy", "extinction"];

// The pool a row is paid from, as the line names it, and its uses. None for a
// row that costs the reaction alone (Lucky Footwork) or is once a turn
// (Unerring Accuracy, Extinction).
export function poolOf(sheet: CharacterSheet | null, row: AfterRollRow): { id: string; label: string; left: string } | null {
  const psionic = PSIONIC_ROWS.includes(row.id);
  const id = row.cost === "channel_divinity" ? CHANNEL_DIVINITY : row.cost === "luck_point" ? LUCK_POINTS : psionic ? PSIONIC_ENERGY : row.counter;
  const state = id ? sheet?.resources?.[id] : undefined;
  if (!id || !state) return null;
  const label = row.cost === "channel_divinity" ? "Channel Divinity " : row.cost === "luck_point" ? "luck points " : psionic ? "Psionic Energy " : "";
  return { id, label, left: `${label}${state.max - state.used}/${state.max} left` };
}

// What the row cost, as the line ends: the pool's uses, or what a row with no
// pool took. `reacted`: it took the reaction, in a fight. That is said where
// the pool does not say it: a row with none (Lucky Footwork), and a use the
// roll did not take (`kept`: Draconic Presence's goes only when the reroll
// succeeds).
function costOf(row: AfterRollRow, left: string | undefined, kept: boolean, reacted: boolean): string {
  const reaction = reacted && (kept || left === undefined) ? ["their reaction is spent"] : [];
  return [...reaction, ...(left === undefined ? (ONCE_A_TURN.includes(row.id) ? ["once a turn"] : []) : [left])].join(", ");
}

// What the row did to the roll, in a few words.
function lineFor(row: AfterRollRow, roll: SettledRoll, before: RollResult, after: RollResult, spent: boolean, cost: string): string {
  const kind = kindOf(roll.kind);
  const failure = kind === "attack" ? "miss" : failedRoll(roll);
  const did =
    row.effect === "reroll_edge"
      ? `rolled again with advantage, ${before.total} became ${after.total}`
      : ROLLS_AGAIN.includes(row.id)
        ? `rolled again, ${before.total} became ${after.total}`
        : row.effect === "extra_d20" || row.id === "prophetic_state"
          ? `one more d20 and the higher kept, ${before.total} became ${after.total}`
        : row.id === "inspired_ingenuity"
          ? `the d20 counts as a 10, ${before.total} became ${after.total}`
          : `+${after.total - before.total}`;
  const paid = cost ? `, ${cost}` : "";
  if (!fails(after, roll)) {
    return `${row.feature} turned the ${failure}: ${did}${paid}`;
  }
  return spent
    ? `${row.feature} was spent on the ${failure} and it still ${kind === "attack" ? "misses" : "fails"}: ${did}${paid}`
    : `${row.feature} did not carry the ${failure} (${did}), and its ${ROLLS_AGAIN.includes(row.id) ? "use" : "die"} is kept: ${cost}`;
}

// The roll with the one row its holder would choose, paid for, where the seat
// has no card to choose it on. The same object back when nothing was spent.
// `lines`: where a landing outside any call wants the line.
export function settleRows(campaign: Campaign, stale: Pick<CharacterSheet, "id">, outcome: RollResult, roll: SettledRoll, lines?: string[]): RollResult {
  const sheet = getSheetById(stale.id);
  // A form that took its features (Polymorph) has none to spend, as with a
  // helper's (ally-settle.ts).
  if (!sheet || playedByPerson(sheet) || formTakesFeatures(sheet) || !fails(outcome, roll)) {
    return outcome;
  }
  const row = rowFor(campaign, sheet, outcome, roll);
  if (!row) {
    return outcome;
  }
  const id = row.id as AfterRollId;
  const had = poolOf(sheet, row);
  // The spend judges the roll against what this settle does: the AC it met.
  const record = "ac" in roll && roll.swing ? ({ ...roll.swing, targetAc: roll.ac } as AttackRecord) : null;
  // The monk's and rogue's rows spend in their module, as on the card's route;
  // every other through the card's own spend.
  const spent = isMrAfterRoll(id)
      ? mrSpendAfterRoll(campaign, sheet, id, outcome, { campaignId: campaign.id, dc: "ac" in roll ? null : roll.dc, attack: record })
      : spendAfterRoll(campaign, sheet, id, outcome, "ac" in roll ? (roll.advantage ?? "none") : "none", undefined, "ac" in roll && roll.elvenAccuracy === true, "ac" in roll ? roll.ac : roll.dc);
  if (!spent) {
    return outcome;
  }
  const now = poolOf(getSheetById(sheet.id), row);
  // A die that did not carry the roll is kept (Homing Strikes, Psi-Bolstered
  // Knack); a reaction or a turn's one reroll is gone whatever came of it.
  const kept = now?.left === had?.left;
  const reacted = row.reaction && !reactionFreeFor(campaign.id, sheet.id);
  const line = `${sheet.name}: ${lineFor(row, roll, outcome, spent.outcome, !kept || !now || reacted, costOf(row, now?.left, kept, reacted))}`;
  if (lines) {
    lines.push(line);
  } else {
    sayOnCall(line);
  }
  return spent.outcome;
}
