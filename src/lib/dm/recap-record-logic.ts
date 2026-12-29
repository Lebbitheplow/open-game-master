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
// Read from names and stems in the table's language, never from words for
// fighting. Pure: recap-record.ts reads the records and asks the model.

import { stems } from "../language/language.ts";
import { containsPhrase, textKey } from "../language/text-logic.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";
import { unnumbered } from "./encounter-logic.ts";
import { parseJsonLeniently } from "./lenient-json.ts";
import { findQuote, jsonValues, mendCopiedLines } from "./story-evidence-logic.ts";

export type RecordedFight = {
  // The foes as the board named them, one entry each.
  foes: readonly string[];
  rounds: number;
  slain: number;
  fled: number;
};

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

const fightFact = (fight: RecordedFight) =>
  `A fight of ${fight.rounds} round${fight.rounds === 1 ? "" : "s"} with ${foeList(fight.foes)}: ${fight.slain} slain, ${fight.fled} driven off, ${Math.max(0, fight.foes.length - fight.slain - fight.fled)} still standing or spared at its end.`;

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

export function correctionLines(missing: readonly RecordedFight[], faults: readonly RecapFault[], strangers: readonly string[]): string {
  return [
    ...missing.map((fight) => `- Missing: ${fightFact(fight)}`),
    ...faults.map((fault) => `- Wrong: "${fault.wrong}". What happened: "${fault.shown}"`),
    ...strangers.map((name) => `- Wrong: ${name}. Nothing in the story has that name.`),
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
