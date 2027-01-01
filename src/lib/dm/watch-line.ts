// A watch stop's line in the reader's language. The stop says what is about
// to roll in one sentence ("Goblin is about to attack Aria."), written by the
// server in English and shown as written, between a card's translated lines.
// The common sentences are said here as a template and its names, which ride
// the card beside the English line; the card words the template in the
// reader's language (the catalogs key on the English, as everywhere). A
// rarer sentence (a contest "to read the scroll", a save "as the blow
// lands") has no fields and stays the English line: a missing word, not
// machinery for every ending a call can give its roll.
//
// A name is said as the stop has it, and a spell or a source as the call
// wrote it: neither is translated here.

import { interpolate } from "@/lib/i18n/translate";

// The template (English, and the catalogs' key) and what fills it.
export type WatchSay = { text: string; vars: Record<string, string | number> };

export const WATCH_LINES = {
  attack: "{who} is about to attack.",
  attackTarget: "{who} is about to attack {target}.",
  attackRoll: "{who} is about to make an attack roll.",
  save: "{who} is about to make a saving throw.",
  saveAgainst: "{who} is about to make a saving throw against {source}.",
  saves: "{count} creatures are about to make saving throws.",
  savesAgainst: "{count} creatures are about to make saving throws against {source}.",
  heroSaves: "{count} characters are about to make saving throws.",
  heroSavesAgainst: "{count} characters are about to make saving throws against {source}.",
  check: "{who} is about to make an ability check.",
  checks: "{count} characters are about to make ability checks.",
  cast: "{who} is about to cast {spell} at {targets}.",
  rollSave: "{who} is about to roll a saving throw.",
  rollSkill: "{who} is about to roll a skill check.",
  rollAbility: "{who} is about to roll an ability check.",
  turnEndSave: "{leaving}'s turn is ending: {who} is about to make a saving throw.",
  turnEndSaves: "{leaving}'s turn is ending: {count} creatures are about to make saving throws.",
  legendary: "{who} is about to take a legendary action.",
  move: "{who} is about to move.",
  // A reaction's stop before a creature's spell (reaction-stop.ts).
  casting: "{who} is casting {spell}.",
  // A reaction's stop at a hit, before its damage (reaction-at-hit.ts).
  hit: "{who}'s {attack} hits {target} ({total} to hit).",
  criticalHit: "{who}'s {attack} hits {target}: a critical hit.",
  missiles: "{who}'s {attack} is about to strike {target}.",
} as const;

// A sentence in both shapes: the English line every reader had, and the
// fields a card words it from.
export type Said = { line: string; say: WatchSay };

export function says(text: string, vars: WatchSay["vars"]): Said {
  return { line: interpolate(text, vars), say: { text, vars } };
}

// The card's sentence: the fields in the reader's language, or the English
// line when the stop carries none (a rarer sentence, a stop stored before
// there were fields, an older server).
export function watchLineWords(say: unknown, english: string, t: (key: string, vars?: Record<string, string | number>) => string): string {
  const said = say as Partial<WatchSay> | null | undefined;
  return said && typeof said.text === "string" && said.vars && typeof said.vars === "object" ? t(said.text, said.vars) : english;
}
