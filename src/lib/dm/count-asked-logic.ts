// How many a buyer asked for, against how many were bought (arc run
// 2026-12-28, #35).
//
// "I buy a Potion of Healing for each of us, four in all, and pay from my
// purse." The storyteller sent three purchases of one, told four phials, and
// nobody noticed: the count was in the player's own words all along. A
// purchase's answer now carries it, while the turn still has calls to make.
//
// Pure: the words, the item and the party in, the count out, or null where
// the words name none. A count is read only beside the thing itself or in the
// words that total it, so "my four friends wait outside" is no order.

import { stems } from "../language/language.ts";
import { textKey, words } from "../language/text-logic.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";
import { baseName } from "../srd/item-row.ts";
import { NUMBER_WORDS } from "./item-claims-logic.ts";

// "for each of us", "one for everyone": as many as stand in the scene.
const FOR_EACH: Partial<Record<TableLanguage, RegExp>> = {
  english: /\b(?:for|to) (?:each|every one|all(?: \w+)?) of us\b|\bone (?:each|apiece)\b|\bfor every(?:one|body)\b/iu,
  german: /\bfür (?:jeden|jede|alle|uns alle)\b/iu,
  french: /\bpour (?:chacun|chacune|tous|tout le monde|nous tous)\b/iu,
  spanish: /\bpara (?:cada uno|cada una|todos|todas)\b/iu,
  italian: /\bper (?:ciascuno|ognuno|tutti|tutte)\b/iu,
  portuguese: /\bpara (?:cada um|cada uma|todos|todas)\b/iu,
  dutch: /\bvoor (?:ieder|iedereen|elk|allemaal)\b/iu,
};

// "four in all": the total, wherever the thing is named.
const TOTAL: Partial<Record<TableLanguage, RegExp>> = {
  english: /([\p{L}\d-]+) (?:in all|in total|altogether|all told)\b/iu,
  german: /insgesamt ([\p{L}\d-]+)/iu,
  french: /([\p{L}\d-]+) (?:en tout|au total)/iu,
  spanish: /([\p{L}\d-]+) en total/iu,
  italian: /([\p{L}\d-]+) in (?:tutto|totale)/iu,
  portuguese: /([\p{L}\d-]+) (?:ao todo|no total)/iu,
  dutch: /([\p{L}\d-]+) in totaal/iu,
};

const MOST = 20;

function countOf(word: string, language: TableLanguage): number | null {
  const key = textKey(word);
  const value = /^\d+$/.test(key) ? Number(key) : [NUMBER_WORDS[language], NUMBER_WORDS.english].map((list) => list?.findIndex((entry) => textKey(entry) === key) ?? -1).find((at) => at > 0);
  return value && value >= 1 && value <= MOST ? value : null;
}

export function countAsked(said: string, item: string, present: number, language: TableLanguage): number | null {
  const sentence = said.split(/(?<=[.!?\n])\s+/u).find((part) => {
    const theirs = new Set(stems(part, language));
    return stems(baseName(item), language).every((stem) => theirs.has(stem));
  });
  if (!sentence) {
    return null;
  }
  const total = TOTAL[language]?.exec(sentence);
  const counted = total ? countOf(total[1], language) : null;
  if (counted) {
    return counted;
  }
  // "four potions of healing", "4 healing potions": the word before the name.
  const parts = words(sentence);
  const name = new Set(stems(baseName(item), language));
  const at = parts.findIndex((part) => stems(part, language).some((stem) => name.has(stem)));
  const before = at > 0 ? countOf(parts[at - 1], language) : null;
  if (before && before > 1) {
    return before;
  }
  return FOR_EACH[language]?.test(sentence) && present > 1 ? present : null;
}
