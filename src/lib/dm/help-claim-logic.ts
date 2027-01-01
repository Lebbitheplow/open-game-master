// An ally's help on an ordinary check, read from the call and from the
// table's own words (SRD 5.1, Working Together). Pure: no database, no model.
//
// The Help a hero gives with take_action is held on the helped character and
// spent by their next check (src/lib/dm/help-logic.ts). That was the only
// help the engine knew. A full campaign's GM claimed help on the roll itself
// three times (advantageSource "help", "Tobin helps read the old church
// hand") and each claim was set aside without a word, because the server
// "decides that itself"; five more times the player wrote "(Arcana, Vesh
// helping)" and the call carried nothing, since the roll's own description
// said Help was applied already. An NPC who travels with the party could not
// help at all: take_action is a character's (arc run 2026-12-26, F30, F125,
// F188).
//
// So the helper is found here, from what the call and the players already
// say, and the server decides whether they can help:
//   - the GM's claim names them (advantageSource "help", the ally in
//     advantageReason), or the call's reason says so ("with Vesh's help");
//   - or the roller's player wrote it beside the check ("(Athletics, Tobin
//     helping)", "with advantage from Vesh's help"), or the helper's own
//     player did ("I help Ilvane with the ledgers").
// "A character can only provide help if the task is one that he or she could
// attempt alone", and only "when two or more characters team up": the ally
// must be there, able to act, and trained with the tool on a tool check. In a
// fight Help is an action: a hero takes it on their own turn (take_action
// help), an allied creature with no sheet spends its action for the round.

import { namesPattern, textKey } from "@/lib/language/text-logic";

export type HelpCandidate = {
  id: string;
  name: string;
  // A party character (a player's or a companion's sheet), someone tracked
  // who travels with the party, or an allied creature of the running fight.
  kind: "hero" | "npc" | "combatant";
  // Why they cannot help right now, in words that follow their name ("is
  // elsewhere, at the mill"), or null.
  cannot: string | null;
  // Whether they are trained with a tool, for a check made with one.
  trainedWith: (tool: string) => boolean;
};

// The spellings a candidate is found by in a sentence: the whole name, and
// its first word where no other candidate shares it ("Tobin" for "Tobin
// Brackenhelm"; never "Ferryman" when two ferrymen stand there).
export function spellings(candidate: { name: string }, all: readonly { name: string }[]): string[] {
  const whole = candidate.name.trim();
  const first = whole.split(/\s+/)[0] ?? "";
  const shared = all.filter((other) => textKey(other.name.trim().split(/\s+/)[0] ?? "") === textKey(first)).length > 1;
  return first.length >= 3 && !shared && textKey(first) !== textKey(whole) ? [whole, first] : [whole];
}

// The candidates a text names, in the order they are first named.
export function alliesNamedIn<Candidate extends { id: string; name: string }>(text: string, candidates: readonly Candidate[]): Candidate[] {
  const found = candidates
    .map((candidate) => ({ candidate, at: text.search(namesPattern(spellings(candidate, candidates), "u")) }))
    .filter((entry) => entry.at >= 0);
  return found.sort((a, b) => a.at - b.at).map((entry) => entry.candidate);
}

// The words that say someone helps, beside their name. English: at a table
// in another language the GM's own claim is what is read.
const HELPS = String.raw`(?:help(?:s|ing)?|assist(?:s|ing)?|aid(?:s|ing)?|assistance|lending\s+a\s+hand|lends\s+a\s+hand)`;
const HELP_FROM = String.raw`(?:help|aid|assistance|helped|assisted|aided)\s+(?:from|of|by)`;

// Whether a sentence says this ally helps: "Tobin helping", "with Vesh's
// help", "advantage from Pip's Help", "help from Tobin", "Vesh holding the
// page (Help)", "Vesh beside her taking the Help action". "Without Tobin's
// help" and "no help from Vesh" say the opposite.
export function saysAllyHelps(text: string, candidate: { name: string }, all: readonly { name: string }[]): boolean {
  const name = namesPattern(spellings(candidate, all), "u").source;
  const says = new RegExp(
    [
      String.raw`(?<!(?:without|no|not|refuses)\s+(?:the\s+)?)(?:${name})(?:['’]s)?\s+${HELPS}(?!\p{L})`,
      String.raw`(?<!(?:without|no|not)\s+(?:any\s+)?)${HELP_FROM}\s+(?:${name})`,
      String.raw`(?:${name})(?!\p{L})[^.!?()]{0,60}\(\s*help\s*\)`,
      String.raw`(?:${name})(?!\p{L})[^.!?()]{0,60}(?<!\p{L})help\s+action(?!\p{L})`,
    ].join("|"),
    "iu",
  );
  return says.test(text);
}

// Whether a helper's own player says their character helps this roller: "I
// help Ilvane with the ledgers", "Tobin helps Grusha heave", "(Help Ilvane)".
export function offersHelpTo(line: string, roller: { name: string }, all: readonly { name: string }[]): boolean {
  const name = namesPattern(spellings(roller, all), "u").source;
  return new RegExp(String.raw`(?<!\p{L})(?<!(?:not|never|cannot|can['’]t|won['’]t)\s+)${HELPS}\s+(?:\p{L}+\s+){0,2}?(?:${name})(?!\p{L})`, "iu").test(line);
}

export type HelpRuling =
  // An ally helps: the roll is made with advantage, and the table is told.
  | { granted: true; helper: HelpCandidate; saidBy: "gm" | "player" }
  // Help was claimed and is not given: why, and what would give it.
  | { granted: false; note: string };

export function helpRuling(input: {
  roller: { id: string; name: string };
  // The GM's claim on the call: advantage with advantageSource "help".
  claimed: boolean;
  claimReason: string;
  // The call's own reason, which may say who helps.
  reason: string;
  // What the roller's player wrote since the GM last spoke.
  rollerLines: readonly string[];
  // What each other character's player wrote, by character id.
  otherLines: ReadonlyArray<{ characterId: string; lines: readonly string[] }>;
  // Everyone who could be meant, the roller left out.
  candidates: readonly HelpCandidate[];
  inFight: boolean;
  // The tool the check is made with, if any.
  tool?: string;
}): HelpRuling | null {
  const everyone = [...input.candidates, input.roller];
  const byGm = [
    ...(input.claimed ? alliesNamedIn(`${input.claimReason} ${input.reason}`, input.candidates) : []),
    ...input.candidates.filter((candidate) => saysAllyHelps(input.reason, candidate, everyone)),
  ];
  const byPlayers = input.candidates.filter(
    (candidate) =>
      input.rollerLines.some((line) => saysAllyHelps(line, candidate, everyone)) ||
      input.otherLines.some((entry) => entry.characterId === candidate.id && entry.lines.some((line) => offersHelpTo(line, input.roller, everyone))),
  );
  const named = [...new Map([...byGm, ...byPlayers].map((candidate) => [candidate.id, candidate])).values()];
  if (!named.length) {
    if (!input.claimed) {
      return null;
    }
    const able = input.candidates.filter((candidate) => !candidate.cannot).map((candidate) => candidate.name);
    return {
      granted: false,
      note: `the advantage claimed from help was not given: advantageReason names no ally who is with ${input.roller.name}. ${
        able.length ? `Name who helps (${able.join(", ")}) in advantageReason and it is given.` : "Nobody is there to help."
      } Help from someone the server does not track is advantageSource 'other'.`,
    };
  }
  const refusals: string[] = [];
  for (const helper of named) {
    if (helper.cannot) {
      refusals.push(`${helper.name} ${helper.cannot}`);
      continue;
    }
    // "Trying to open a lock requires proficiency with thieves' tools, so a
    // character who lacks that proficiency can't help another character in
    // that task" (SRD 5.1, Working Together).
    if (input.tool && !helper.trainedWith(input.tool)) {
      refusals.push(`${helper.name} is not trained with ${input.tool} and cannot help with it`);
      continue;
    }
    if (input.inFight && helper.kind === "hero") {
      refusals.push(
        `in a fight Help is ${helper.name}'s action: on ${helper.name}'s own turn send take_action help with their characterId and targetCharacterId ${input.roller.id}, and the server gives ${input.roller.name}'s next check the advantage itself`,
      );
      continue;
    }
    return { granted: true, helper, saidBy: byGm.includes(helper) ? "gm" : "player" };
  }
  return { granted: false, note: `the help was not given: ${refusals.join("; ")}.` };
}

// What the table reads when help is given.
export function helpLine(helper: string, roller: string, check: string): string {
  return `With ${helper}'s help, ${roller} rolls ${check} with advantage.`;
}
