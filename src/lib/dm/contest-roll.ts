// A check a character makes inside another tool: the Stealth of a Hide, the
// Athletics of a grapple or a shove, the side of a contest the server rolls
// for them. It is built by the same resolver a requested check is
// (src/lib/dm/rolls.ts), so everything that rides a check rides this one
// too: Reliable Talent's floor, Halfling Lucky's reroll, a held Bardic
// Inspiration die (spent by the roll), Guidance, the lasting effects on
// checks, conditions, exhaustion, armor, and the items that ride checks.
// The roll goes on record through the one door for that
// (src/lib/dm/roll-record.ts recordRoll): stored, sent as it landed (a d20
// the player rolled at the table is theirs, not the server's), and added to
// the turn's cards.

import { rollCard } from "@/lib/dm/roll-card";
import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getSheetById } from "@/lib/db/sheets";
import { d20Expression, rollExpression } from "@/lib/dice";
import { recordRoll } from "@/lib/dm/roll-record";
import { checkParts, type CheckSaid, forcedSaveParts, type RollParts, saidCheckParts, saveParts, type SaveSaid, sheetTarget } from "@/lib/roll-parts";
import { rollSentence } from "@/lib/roll-words";
import { heldDieWaits, rollExtrasFor, spendRollCarriers } from "@/lib/dm/forced-save";
import { withSpellCheckBonus } from "@/lib/dm/ar-ws-spell-check";
import { rollCharacterD20 } from "@/lib/dm/character-roll";
import { resolveRollExpression, type RollArgs } from "@/lib/dm/rolls";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { noteShift, takeShift } from "@/lib/dm/chronal-shift";
import type { RollTag } from "@/lib/dice-script-logic";
import type { CheckAbout } from "@/lib/dm/roll-about";

type Ability = "str" | "dex" | "con" | "int" | "wis" | "cha";

export type CharacterCheck = {
  total: number;
  expression: string;
  notes: string[];
  // Set when a condition decided the check with no die rolled; the total is
  // then the lowest a check can be.
  autoFailed?: boolean;
};

// `charmedTarget`: the creature the check is aimed at, when this character
// charmed it (rolls.ts: advantage on a Charisma check with it).
// `spell`: the spell the check is made as part of (Counterspell, Dispel
// Magic), for what a feature adds to such a check (ar-ws-spell-check.ts).
// `about`: what the check is about (roll-about.ts), for the features keyed to it.
// `tool`: an ability check made with a tool ("thieves' tools"), which adds
// the tool's proficiency; with `about: "locks"` a lock pick, which Gloves of
// Thievery ride (item-check-riders.ts).
type CheckAsked = { skill?: string; ability?: Ability; tool?: string; advantage?: "advantage" | "disadvantage"; dc?: number; charmedTarget?: string; spell?: string; about?: CheckAbout };

// The check as the resolver builds it, before any die is rolled.
// `keepHeldDie`: a held die is settled after the d20 (forced-save.ts
// heldDieWaits) rather than baked in.
function resolveCheck(campaign: Campaign, sheet: CharacterSheet, check: CheckAsked, keepHeldDie = false) {
  const args = (
    check.skill
      ? { kind: "skill_check", skill: check.skill }
      : { kind: "ability_check", ability: check.ability ?? "str", ...(check.tool ? { tool: check.tool } : {}) }
  ) as RollArgs;
  const resolved = resolveRollExpression(
    { ...args, ...(check.advantage ? { advantage: check.advantage } : {}), ...(check.about ? { about: check.about } : {}) },
    sheet,
    { ...withSpellCheckBonus(rollExtrasFor(campaign, sheet, args.kind), campaign, sheet, check.spell), ...(check.charmedTarget ? { charmedTarget: check.charmedTarget } : {}), keepHeldDie },
  );
  return resolved;
}

// The most the check can total, every die at its highest. Nothing is
// rolled or spent: an improvised attempt whose DC is past it is impossible
// for the character (src/lib/dm/improvise.ts). The skill is a validated id,
// and with no sense named (`by`) no condition fails a check unrolled.
export function checkCeiling(campaign: Campaign, stale: CharacterSheet, check: CheckAsked): number {
  const resolved = resolveCheck(campaign, getSheetById(stale.id) ?? stale, check);
  if ("error" in resolved || "autoFail" in resolved) {
    throw new Error(`checkCeiling: ${"error" in resolved ? resolved.error : resolved.notes.join("; ")}`);
  }
  return rollExpression(resolved.expression, (sides) => sides).total;
}

// `turn`: the turn the caller holds, whose cards the check joins. Inside a GM
// call the check joins the call's own turn whether or not one is handed in.
// `said`: the check's words. What its site says of it in fields, where its
// family has moved (issue #1064, src/lib/roll-parts.ts checkSaid), else the
// sentence the site wrote. Either way the skill's or the ability's id is
// written after them, as it always was ("Aria: Stealth to hide: stealth").
export function rollCharacterCheck(
  campaign: Campaign,
  stale: CharacterSheet,
  check: CheckAsked,
  said: string | CheckSaid,
  turn: DmTurn | null = null,
): CharacterCheck {
  const sheet = getSheetById(stale.id) ?? stale;
  const waits = heldDieWaits(sheet, check.dc);
  const resolved = resolveCheck(campaign, sheet, check, waits);
  // A check said in fields is made into its parts from what a rule reads
  // back of it: the skill or the ability the resolver says it is.
  const worded = (base: RollParts) => (typeof said === "string" ? null : saidCheckParts(base, said, said.named ? sheetTarget(sheet) : null, true));
  if ("error" in resolved) {
    // An unknown skill: fall back to the plain ability, never to nothing.
    const parts = worded(checkParts(check));
    const outcome = rollCard(campaign, turn, sheet.id, check.skill ? "skill_check" : "ability_check", parts ? rollSentence({ parts }) : `${said}: ${check.skill ?? check.ability ?? "check"}`, d20Expression(0, check.advantage ?? "none"), null, undefined, parts ?? checkParts(check));
    return { total: outcome.total, expression: "1d20", notes: [resolved.error] };
  }
  if ("autoFail" in resolved) {
    return { total: 1, expression: "", notes: resolved.notes, autoFailed: true };
  }
  spendRollCarriers(campaign.id, sheet.id, resolved.spendInspiration);
  const kind = check.skill ? "skill_check" : "ability_check";
  const parts = worded(resolved.parts ?? checkParts(check));
  // The player's own d20 (src/lib/dm/character-roll.ts): on physical dice
  // they roll it, and a roll that falls short waits on what they hold.
  const outcome = rollCharacterD20(campaign, sheet, {
    kind,
    expression: resolved.expression,
    ...(parts ? { parts } : { detail: `${said}: ${resolved.detail}`.slice(0, 120), parts: resolved.parts }),
    dc: check.dc ?? null,
    ...(check.advantage ? { advantage: check.advantage } : {}),
    settleHeldDie: waits,
  });
  recordRoll({
    campaignId: campaign.id,
    characterId: sheet.id,
    requestedBy: "dm",
    kind,
    ...(parts ? { parts } : { detail: `${said}: ${resolved.detail}`.slice(0, 120), parts: resolved.parts }),
    ...(check.dc ? { dc: check.dc } : {}),
    result: outcome,
    turn,
  });
  return {
    total: outcome.total,
    expression: resolved.expression,
    notes: resolved.conditionNotes ?? [],
  };
}

// A contest once both sides have landed (SRD 5.1, Contests): a Chronal Shift
// a watch stop armed for one side is asked now, when whether that side won is
// known ("you make this decision after you see whether the roll succeeds or
// fails"), and that side is rolled again; the new roll stands. A side has no
// DC of its own to be judged by as it lands (character-roll.ts).
type ContestSide = { tag: RollTag; total: number; again: () => number };
export function contestShift(campaignId: string, mine: ContestSide, theirs: ContestSide, mineWins: (mine: number, theirs: number) => boolean): { mine: number; theirs: number } {
  const won = mineWins(mine.total, theirs.total);
  const side = takeShift(campaignId, mine.tag, won) ? "mine" : takeShift(campaignId, theirs.tag, !won) ? "theirs" : null;
  if (!side) {
    return { mine: mine.total, theirs: theirs.total };
  }
  const rolled = side === "mine" ? mine : theirs;
  const total = rolled.again();
  noteShift(campaignId, `Chronal Shift: ${[rolled.tag.who ?? []].flat()[0] ?? "the creature"} rolled its side of the contest again, ${rolled.total} became ${total}, and the new roll stands.`);
  return side === "mine" ? { mine: total, theirs: theirs.total } : { mine: mine.total, theirs: total };
}

// A saving throw a feature makes the character roll outside any tool that
// holds a DM turn (Relentless Rage inside the damage path, Indomitable's
// reroll): the same resolver and the same record as a forced save. `said`:
// the save's words in fields (src/lib/roll-parts.ts saveSaid); the character
// is always named in front of them ("Aria: CON save, Relentless Rage").
export function rollFeatureSave(
  campaign: Campaign,
  stale: CharacterSheet,
  ability: Ability,
  dc: number,
  said: SaveSaid,
  against?: string,
): { success: boolean; total: number | null; notes: string[] } {
  const sheet = getSheetById(stale.id) ?? stale;
  const args = {
    kind: "saving_throw",
    ability,
    dc,
    ...(against ? { against } : {}),
  } as RollArgs;
  const waits = heldDieWaits(sheet, dc);
  const resolved = resolveRollExpression(args, sheet, { ...rollExtrasFor(campaign, sheet, "saving_throw"), keepHeldDie: waits });
  if ("error" in resolved) {
    return { success: false, total: null, notes: [resolved.error] };
  }
  if ("autoFail" in resolved) {
    return { success: false, total: null, notes: resolved.notes };
  }
  spendRollCarriers(campaign.id, sheet.id, resolved.spendInspiration);
  // What a rule reads back of the save (its ability, what it resists), with
  // how it is said beside them.
  const parts = forcedSaveParts(resolved.parts ?? saveParts(ability), said, sheetTarget(sheet));
  const outcome = rollCharacterD20(campaign, sheet, { kind: "saving_throw", expression: resolved.expression, parts, dc, settleHeldDie: waits });
  recordRoll({
    campaignId: campaign.id,
    characterId: sheet.id,
    requestedBy: "dm",
    kind: "saving_throw",
    parts,
    dc,
    result: outcome,
  });
  return { success: outcome.total >= dc, total: outcome.total, notes: resolved.conditionNotes ?? [] };
}

// A character's initiative as request_roll would build it (src/lib/dm/rolls.ts):
// Alert, Feral Instinct's advantage, exhaustion, a halfling's Lucky, lasting
// effects on initiative. For the rolls a tool makes itself (a late arrival, a
// recruited companion). A held die it spends is spent here.
export function characterInitiativeExpression(campaign: Campaign, sheet: CharacterSheet, fallbackModifier: number): string {
  const resolved = resolveRollExpression({ kind: "initiative" } as RollArgs, sheet, rollExtrasFor(campaign, sheet, "initiative"));
  if ("error" in resolved || "autoFail" in resolved) {
    return d20Expression(fallbackModifier);
  }
  spendRollCarriers(campaign.id, sheet.id, resolved.spendInspiration);
  return resolved.expression;
}
