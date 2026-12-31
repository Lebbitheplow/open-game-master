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
// by the Gods and Psi-Bolstered Knack. Touch of Death adds damage to a hit and
// has no "fails as it stands" test, so it is no row of these.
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
//   - of two rows that could carry it, the first in the table's order, and
//     one a roll: a second is not spent after the first;
//   - a roll behind the screen settles as one in the open does.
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
import { canReactNow } from "@/lib/dm/chronal-shift";
import { mrSpendAfterRoll } from "@/lib/dm/mt-mr-offers";
import { PSIONIC_ENERGY, type MrCheck } from "@/lib/dm/mt-mr-offers-logic";
import { computeSheetDerived } from "@/lib/srd";
import type { CharacterSheet } from "@/lib/schemas/sheet";

export type SettledRoll =
  | { kind: "attack"; ac: number; critRange?: number; advantage?: string; elvenAccuracy?: boolean }
  // `check`: the skill or tool of a check (Psi-Bolstered Knack reads it).
  | { kind: string; dc: number; check?: MrCheck };

// What the held call now running has settled, by the call's own trial.
const saidIn = new WeakMap<object, string[]>();

function sayOnCall(line: string) {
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

const fails = (outcome: RollResult, roll: SettledRoll) => ("ac" in roll ? !attackHits(outcome, roll.ac) : outcome.total < roll.dc);

// The row the card would offer this sheet on this roll, first in the table's order.
function rowFor(campaign: Campaign, sheet: CharacterSheet, outcome: RollResult, roll: SettledRoll): AfterRollRow | null {
  const reactionFree = reactionFreeFor(campaign.id, sheet.id);
  const offered: AfterRollId[] =
    "ac" in roll
      ? afterAttackOptions(sheet, { outcome, ac: roll.ac, critRange: roll.critRange ?? 20, reactionFree }).map((option) => option.id)
      : afterRollOptions(sheet, { kind: roll.kind, outcome, dc: roll.dc, reactionFree, check: roll.check }).map((option) => option.id);
  // A row offered among the helpers' on the holder's own roll (Flash of Genius).
  for (const row of SETTLED_ROWS) {
    if (!("ac" in roll) && row.ownAmongHelpers && canReactNow(campaign.id, sheet)) {
      const modifier = row.amount?.kind === "ability" ? computeSheetDerived(sheet).abilityMods[row.amount.ability] : undefined;
      if (helperOption(sheet, row.id as AfterRollId, { kind: roll.kind, outcome, dc: roll.dc }, { rollerName: sheet.name, modifier, own: true })) offered.push(row.id as AfterRollId);
    }
  }
  return SETTLED_ROWS.find((row) => offered.includes(row.id as AfterRollId)) ?? null;
}

// The pool a row is paid from, as the line names it, and its uses.
function poolOf(sheet: CharacterSheet | null, row: AfterRollRow): { id: string; label: string; left: string } | null {
  const id = row.cost === "channel_divinity" ? CHANNEL_DIVINITY : row.cost === "counter" ? row.counter! : PSIONIC_ENERGY;
  const state = sheet?.resources?.[id];
  if (!state) return null;
  const label = row.cost === "channel_divinity" ? "Channel Divinity " : row.cost === "counter" ? "" : "Psionic Energy ";
  return { id, label, left: `${label}${state.max - state.used}/${state.max} left` };
}

// What the row did to the roll, in a few words.
function lineFor(row: AfterRollRow, roll: SettledRoll, before: RollResult, after: RollResult, spent: boolean, left: string): string {
  const kind = kindOf(roll.kind);
  const failure = kind === "attack" ? "miss" : kind === "save" ? "failed save" : "failed check";
  const did = row.effect === "reroll_edge" ? `rolled again with advantage, ${before.total} became ${after.total}` : `+${after.total - before.total}`;
  if (!fails(after, roll)) {
    return `${row.feature} turned the ${failure}: ${did}, ${left}`;
  }
  return spent ? `${row.feature} was spent on the ${failure} and it still ${kind === "attack" ? "misses" : "fails"}: ${did}, ${left}` : `${row.feature} did not carry the ${failure} (${did}), and its die is kept: ${left}`;
}

// The roll with the one row its holder would choose, paid for, where the seat
// has no card to choose it on. The same object back when nothing was spent.
// `lines`: where a landing outside any call wants the line.
export function settleRows(campaign: Campaign, stale: Pick<CharacterSheet, "id">, outcome: RollResult, roll: SettledRoll, lines?: string[]): RollResult {
  const sheet = getSheetById(stale.id);
  if (!sheet || playedByPerson(sheet) || !fails(outcome, roll)) {
    return outcome;
  }
  const row = rowFor(campaign, sheet, outcome, roll);
  if (!row) {
    return outcome;
  }
  const id = row.id as AfterRollId;
  const had = poolOf(sheet, row);
  const spent =
    row.effect === "own"
      ? mrSpendAfterRoll(campaign, sheet, id, outcome, { campaignId: campaign.id, dc: "ac" in roll ? null : roll.dc, attack: null })
      : spendAfterRoll(campaign, sheet, id, outcome, "ac" in roll ? (roll.advantage ?? "none") : "none", undefined, "ac" in roll && roll.elvenAccuracy === true, "ac" in roll ? roll.ac : roll.dc);
  if (!spent) {
    return outcome;
  }
  const now = poolOf(getSheetById(sheet.id), row);
  const line = `${sheet.name}: ${lineFor(row, roll, outcome, spent.outcome, now?.left !== had?.left, now?.left ?? "")}`;
  if (lines) {
    lines.push(line);
  } else {
    sayOnCall(line);
  }
  return spent.outcome;
}
