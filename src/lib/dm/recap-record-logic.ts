// What a chapter's summary and an act's recap are held to.
//
// Both were written from prose alone. In a full campaign (2026-12-28) the
// chapter that held a six-round fight in a garrison's yard was summed up as a
// talk through a shutter, the act's recap followed it, and another recap had
// the party pull a captain out of a jar she had never been in. The writers
// are now given what the server recorded, and their text is read against it:
// a fight that is left out, or a name nobody ever said, is sent back once,
// and a fight still missing is told by the server itself.
//
// And who killed whom. The last arrow of a fight on a ship's deck was told in
// the next turn's record as another hero's spell, the summary, the act's
// ending and the plan of the next act all took it from there, and the kill
// stayed hers (full campaign of 2027-01-01). The fight's own record names
// each fall, and a sentence that gives it to somebody else is put right.
//
// Read from names and stems in the table's language; the verbs of a killing
// blow are the only words for fighting among them (story-words.ts). Pure: recap-record.ts reads the records and asks the model.

import { stems } from "../language/language.ts";
import { containsPhrase, textKey, words } from "../language/text-logic.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";
import { unnumbered } from "./encounter-logic.ts";
import { parseJsonLeniently } from "./lenient-json.ts";
import { findQuote, jsonValues, mendCopiedLines } from "./story-evidence-logic.ts";
import { isStruckBy, saysFelled } from "./story-words.ts";

export type RecordedFight = {
  // The foes as the board named them, one entry each.
  foes: readonly string[];
  rounds: number;
  slain: number;
  fled: number;
  // Where the party was on record when it began, or "".
  place: string;
  falls: readonly Fall[];
};

// One of the dead, with who killed it and with what; "" where no record says.
export type Fall = { foe: string; by: string; with: string };

// "Ash Raider 3, spear" is an Ash Raider.
export const kindOf = (name: string) => unnumbered(name).base;

// "Converted Garrison Soldier (5), Dire Wolf"
export function foeList(foes: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const foe of foes) {
    counts.set(kindOf(foe), (counts.get(kindOf(foe)) ?? 0) + 1);
  }
  return [...counts].map(([name, count]) => (count > 1 ? `${name} (${count})` : name)).join(", ");
}

export const fallFact = (fall: Fall) => `${fall.by} killed ${fall.foe}${fall.with ? ` with ${fall.with}` : ""}`;

const fightFact = (fight: RecordedFight) => {
  const killed = fight.falls.filter((fall) => fall.by);
  return `A fight of ${fight.rounds} round${fight.rounds === 1 ? "" : "s"}${fight.place ? ` at ${fight.place}` : ""} with ${foeList(fight.foes)}: ${fight.slain} slain, ${fight.fled} driven off, ${Math.max(0, fight.foes.length - fight.slain - fight.fled)} still standing or spared at its end.${killed.length ? ` ${killed.map(fallFact).join("; ")}.` : ""}`;
};

export type StretchRecord = { fights: readonly RecordedFight[]; met: readonly string[]; deeds: readonly string[] };

// The record as a writer is given it, or "" when it holds nothing.
export function recordBlock(record: StretchRecord): string {
  const lines = [
    ...record.fights.map((fight) => `- ${fightFact(fight)}`),
    ...(record.met.length ? [`- First met: ${record.met.slice(0, 10).join(", ")}.`] : []),
    ...record.deeds.slice(0, 12).map((deed) => `- ${deed}`),
  ];
  return lines.length ? `What the server recorded in this stretch. It is what happened: tell each of its fights and how it ended, and say nothing against it:\n${lines.join("\n")}` : "";
}

const sentences = (text: string) => text.match(/[^.!?…？؟。\n]+[.!?…？؟。]*["'”’»)\]*]*/g) ?? [];

// Whether a text says a foe's name: two thirds of its words in one sentence,
// so "the converted soldiers" is them and "the garrison's wounded" is not.
function saysFoe(text: string, foe: string, language: TableLanguage): boolean {
  const own = [...new Set(stems(kindOf(foe), language))];
  return own.length > 0 && sentences(text).some((sentence) => {
    const said = new Set(stems(sentence, language));
    return own.filter((stem) => said.has(stem)).length * 3 >= own.length * 2;
  });
}

// The fights a text leaves out. `told`: the play itself. A foe the GM never
// called by the board's name (a table in another language) cannot be looked
// for by it, and is not missed.
export function untoldFights(text: string, fights: readonly RecordedFight[], told: string, language: TableLanguage): RecordedFight[] {
  return fights.filter((fight) => {
    const named = fight.foes.filter((foe) => saysFoe(told, foe, language));
    return named.length > 0 && !named.some((foe) => saysFoe(text, foe, language));
  });
}

// The fights a stretch of play speaks of, by their foes' names.
export function fightsIn(text: string, fights: readonly RecordedFight[], language: TableLanguage): RecordedFight[] {
  return fights.filter((fight) => fight.foes.some((foe) => saysFoe(text, foe, language)));
}

// A hero is called by any part of their name that is long enough to be one.
const isNamed = (text: string, name: string) => containsPhrase(text, name) || name.split(/\s+/).some((part) => part.length >= 3 && containsPhrase(text, part));

// Whether a clause has `hero` strike and `foe` fall: the hero is named first,
// or behind a "by", and the foe is not the one behind it. "The agent killed
// Vesper" and "her brother was killed by the agent" are no claim of hers.
function strikes(clause: string, hero: string, foe: string, language: TableLanguage): boolean {
  const said = words(clause);
  const at = (names: readonly string[]) => said.findIndex((word) => stems(word, language).some((stem) => names.includes(stem)));
  const heroAt = at(stems(hero, language));
  const foeAt = at(stems(kindOf(foe), language));
  const behindBy = (index: number) => said.slice(Math.max(0, index - 2), index).some(isStruckBy);
  return heroAt >= 0 && foeAt >= 0 && !behindBy(foeAt) && (heroAt < foeAt || behindBy(heroAt));
}

// The sentences that give a kill to somebody other than who dealt it, each
// with what the record holds. Read clause by clause where a clause says it
// all, so "Hedda held the rail while Fen killed the agent, Vesper behind him"
// is Fen's. A kind of foe several heroes killed is anybody's of them, and one
// whose killer is on no record is nobody's to correct.
export function wrongKills(text: string, falls: readonly Fall[], heroes: readonly string[], language: TableLanguage): Array<{ wrong: string; falls: Fall[] }> {
  const unknown = new Set(falls.filter((fall) => !fall.by).map((fall) => textKey(kindOf(fall.foe))));
  const known = falls.filter((fall) => !unknown.has(textKey(kindOf(fall.foe))));
  // A list of deeds set apart by semicolons is put right one at a time.
  return sentences(text).flatMap((sentence) => sentence.match(/[^;]+;?/g) ?? []).flatMap((sentence) => {
    if (!saysFelled(sentence, language)) {
      return [];
    }
    const clauses = [...sentence.split(/[,;:\u2013\u2014]+/).filter((clause) => saysFelled(clause, language)), sentence];
    for (const clause of clauses) {
      const about = known.filter((fall) => saysFoe(clause, fall.foe, language));
      const named = heroes.filter((hero) => isNamed(clause, hero));
      if (about.length && named.length) {
        const rightly = about.some((fall) => isNamed(clause, fall.by));
        return !rightly && named.some((hero) => about.some((fall) => strikes(clause, hero, fall.foe, language))) ? [{ wrong: sentence.trim(), falls: about }] : [];
      }
    }
    return [];
  });
}

// The sentences of a text that stand whole in what it was written from. An
// act's ending was three of a chapter summary's sentences with one of its own.
const COPIED_WORDS = 8;
export function copiedSentences(text: string, sources: string): string[] {
  const from = textKey(sources);
  return sentences(text).map((sentence) => sentence.trim()).filter((sentence) => words(sentence).length >= COPIED_WORDS && from.includes(textKey(sentence)));
}

// An act's recap is a few sentences, so it owes the act's biggest fight only.
export function greatestFight(fights: readonly RecordedFight[]): RecordedFight[] {
  return [...fights].sort((a, b) => b.rounds - a.rounds || b.foes.length - a.foes.length).slice(0, 1);
}

// Names in a text that nothing it was written from holds: capitalised words
// inside a sentence. German writes every noun so, and is not read.
export function strangeNames(text: string, sources: string, language: TableLanguage): string[] {
  if (language === "german") {
    return [];
  }
  const known = new Set(stems(sources, language));
  const found = new Map<string, string>();
  for (const sentence of sentences(text)) {
    for (const match of sentence.matchAll(/(?<=[\p{Ll}\p{N},;] )\p{Lu}[\p{Ll}'\u2019-]{2,}(?: \p{Lu}[\p{Ll}'\u2019-]{2,})*/gu)) {
      const name = match[0].replace(/['\u2019]s$/u, "");
      const own = stems(name, language);
      if (own.length && !own.some((stem) => known.has(stem)) && !containsPhrase(sources, name)) {
        found.set(textKey(name), name);
      }
    }
  }
  return [...found.values()];
}

// ---- the correction ----

export const RECAP_CHECK_SYSTEM = `You check the recap of an act of a D&D 5e campaign against what happened. You are given the recap, the act's chapters, what the server recorded and passages of the play. Reply with ONLY a JSON array, one entry for each thing the recap says that they contradict: [{"wrong": "the words of the recap", "shown": "the words of a chapter or passage that show otherwise"}]. Look at who was where, who found, freed, took, gave or killed what or whom, who said a thing, and how a fight ended. Copy both quotes word for word. What is left out, or said in other words, is not wrong. Reply [] if nothing is.`;

export const RECAP_FIX_SYSTEM = `You correct a short account of a stretch of a D&D 5e campaign. Reply with ONLY a strict JSON object: {"text": string}. text is the whole account again with what is listed as wrong put right and what is listed as missing told in a sentence of its own. Keep everything else, its person, its tense and its length. Add nothing that is not given to you.`;

export type RecapFault = { wrong: string; shown: string };

// A checker's findings that hold: the words it objects to stand in the text,
// and the words it goes by stand in what the text was written from.
export function parseRecapFaults(raw: string, text: string, sources: string): RecapFault[] {
  const value = jsonValues(mendCopiedLines(raw)).at(-1);
  const line = (content: string) => [{ seq: 0, who: "GM" as const, content }];
  return (Array.isArray(value) ? value : []).flatMap((entry) => {
    const fields = entry && typeof entry === "object" ? (entry as Record<string, unknown>) : {};
    const wrong = typeof fields.wrong === "string" ? fields.wrong.trim() : "";
    const shown = typeof fields.shown === "string" ? fields.shown.trim() : "";
    return wrong && shown && textKey(wrong) !== textKey(shown) && findQuote(wrong, line(text)) && findQuote(shown, line(sources)) ? [{ wrong, shown }] : [];
  }).slice(0, 6);
}

export function correctionLines(missing: readonly RecordedFight[], faults: readonly RecapFault[], strangers: readonly string[], copied: readonly string[] = []): string {
  return [
    ...missing.map((fight) => `- Missing: ${fightFact(fight)}`),
    ...faults.map((fault) => `- Wrong: "${fault.wrong}". What happened: "${fault.shown}"`),
    ...strangers.map((name) => `- Wrong: ${name}. Nothing in the story has that name.`),
    ...copied.map((sentence) => `- Copied: "${sentence}". Tell it in words of your own, shorter.`),
  ].join("\n");
}

export function parseFixedText(raw: string): string {
  const value = jsonValues(raw).at(-1) ?? parseJsonLeniently(raw);
  const text = value && typeof value === "object" ? (value as Record<string, unknown>).text : "";
  return typeof text === "string" ? text.trim() : "";
}

// The text without the sentences that still say what was shown to be wrong,
// or the text as it is when nothing else would be left.
export function withoutFaults(text: string, faults: readonly RecapFault[]): string {
  // Word for word: a sentence put right may keep most of the words.
  const said = (sentence: string) => faults.some((fault) => containsPhrase(sentence, fault.wrong));
  if (!sentences(text).some(said)) {
    return text;
  }
  const kept = sentences(text).filter((sentence) => !said(sentence)).join("").trim();
  return kept || text;
}
