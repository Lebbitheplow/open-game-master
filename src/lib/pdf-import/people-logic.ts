import type { Block } from "./layout-logic.ts";
import type { Section } from "./sections-logic.ts";
import { isTypeLine, type PrintedMonster } from "./statblock-text-logic.ts";
import { titleCase } from "./book-title-logic.ts";
import { APPENDIX, fold, PEOPLE } from "./title-words-logic.ts";

// The people a book prints a line, a box or an entry of their own for, read
// without a model: "Captain Mara Voss, CG human veteran", a name over
// "Medium humanoid (elf), neutral good", an entry in the appendix of NPCs.
// Pure.

const plain = (text: string) => text.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();

// A stat block for a named person, not a kind of creature: a humanoid
// whose name is a proper name ("Sister Garaele", not "Bandit Captain").
const GENERIC =
  /\b(guard|captain|cultist|bandit|thug|priest|acolyte|mage|knight|noble|scout|spy|veteran|warrior|soldier|commoner|chief|leader|boss|champion|archer|assassin|berserker|druid|gladiator|merchant|sailor|pirate|apprentice|adept|fanatic|zombie|skeleton|hag|chieftain|shaman|hunter|initiate|villager|townsfolk|innkeeper|bartender|goblin|kobold|orc|guardia|plebeyo|goblin|gobelin)\b/i;
export function isNamedPerson(monster: PrintedMonster, printed = ""): boolean {
  if (!/humanoid/i.test(monster.type)) return false;
  // "Poachers" is a band, not a person.
  const last = monster.name.trim().split(/\s+/).at(-1)?.toLowerCase() ?? "";
  if (/[^s]s$/.test(last) && !/(us|is|ss)$/.test(last)) return false;
  // "Eelfolk Hunter", humanoid (eelfolk): a kind of eelfolk.
  if (monster.subtype && fold(monster.subtype).split(" ").some((word) => word.length > 3 && fold(monster.name).split(" ").includes(word))) return false;
  // A kind of creature is written of as "the goblin"; a person by name.
  if (new RegExp(`\\b(?:the|an?|el|la|los|las|un|una|le|les|une|der|die|das|ein|eine)\\s+${monster.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(printed)) return false;
  return isProperName(monster.name);
}

// Titles a name may follow, which on their own are a trade.
const RANK = /^(?:captain|sergeant|mayor|sir|lady|lord|dame|king|queen|prince|princess|duke|baron(?:ess)?|count(?:ess)?|father|mother|brother|sister|elder|old|doctor|dr\.?|professor|chief|commander|high priest(?:ess)?|capit\u00e1n|se\u00f1or|do\u00f1a|don|capitaine|ma\u00eetre|dame|hauptmann|frau|herr)\s+/i;
const PARTICLE = /^(?:of|the|de|del|la|von|van|der|du|le)$/;
export function isProperName(name: string): boolean {
  const bare = name.replace(/\s*\([^)]*\)$/, "").replace(RANK, "").trim();
  const words = bare.split(/\s+/);
  if (!bare || words.length > 4 || GENERIC.test(bare)) return false;
  return words.every((word) => /^\p{Lu}[\p{Ll}\p{Lu}'\u2019-]*\p{Ll}\.?$/u.test(word) || PARTICLE.test(word)) && /^\p{Lu}/u.test(words[0]);
}

const LAW = "LG|NG|CG|LN|CN|LE|NE|CE|N|(?:lawful|neutral|chaotic)(?: (?:good|neutral|evil))?";
const WORD = "\\p{Lu}[\\p{L}'\\u2019-]+";
const NAME = `${WORD}(?: (?:(?:of|the|de|del|la|von|van) )?${WORD}){0,4}`;
// "Osric Fenwick, NG human druid", with or without words of theirs after.
const LINE = new RegExp(`^(?:\\u2022 )?(${NAME})\\s*[,.:]\\s*\\(?(${LAW}) ([\\p{Ll}][\\p{L} -]{2,50}?)\\)?(?:[.,;:]|\\s*(?=["\\u201c\\u00ab])|$)`, "u");
// "Tilda Reedbank (LG halfling noble) approaches the heroes".
const INSIDE = new RegExp(`(${NAME}),? \\((${LAW}) ([\\p{Ll}][\\p{L} -]{2,50}?)\\)`, "gu");

const RACES = /\b(?:half[- ]?elf|half[- ]?orc|half[- ]?ling|(?:wood |high |dark |forest |rock |deep |hill |mountain |lightfoot |stout |copper |red |gold |silver |blue |green |black |white |brass |bronze )?(?:elf|dwarf|gnome|halfling|dragonborn)|human|tiefling|orc|goblin|hobgoblin|bugbear|kobold|goliath|aasimar|genasi|tabaxi|drow|lizardfolk|firbolg|kenku|triton|satyr|centaur)\b/i;
const GENDER: Array<[string, RegExp]> = [
  ["female", /\b(?:female|she\/her|woman)\b/i],
  ["male", /\b(?:male|he\/him|man)\b/i],
  ["nonbinary", /\b(?:non-?binary|they\/them)\b/i],
];

// The labels a person's notes are kept under, and where each goes.
const NOTES: Array<["role" | "description" | "personality" | "goals" | "secret", RegExp]> = [
  ["role", /^(?:role|job|occupation|profession|rol|r\u00f4le|beruf|\u0440\u043e\u043b\u044c)$/i],
  ["description", /^(?:appearance|looks?|description|age|apariencia|apparence|aussehen)$/i],
  ["personality", /^(?:does|personality|mannerisms?|manner|voice(?: notes)?|traits?|ideal|bond|flaw|key quote|quote|personalidad|personnalit\u00e9|pers\u00f6nlichkeit)$/i],
  ["goals", /^(?:wants?|goals?|motivations?|what (?:they|he|she) wants?|objetivos?|objectifs?|ziele?)$/i],
  ["secret", /^(?:secrets?|secreto|geheimnis)$/i],
];

export type FoundPerson = { name: string; pages: number[]; source: string; data: Record<string, unknown> };

const SOURCE_MAX = 1_200;
const STAT_WORDS = /^(?:combat statistics|armor class|hit points|speed|str\b|stat block|\[stat block)/i;

function personFrom(name: string, kind: string, about: Block[], page: number): FoundPerson {
  const data: Record<string, unknown> = {};
  const add = (field: string, text: string) => {
    const words = text.trim();
    if (words) data[field] = data[field] ? `${String(data[field])} ${words}` : words;
  };
  const race = RACES.exec(kind)?.[0];
  if (race) data.race = race.toLowerCase();
  const gender = GENDER.find(([, pattern]) => pattern.test(kind))?.[0];
  if (gender) data.gender = gender;
  // What is left of "human veteran" is what they do.
  const work = kind.replace(RACES, "").replace(new RegExp(`(?<!\\p{L})(?:${LAW}|any alignment|unaligned)(?!\\p{L})`, "giu"), "").replace(/\b(?:female|male|non-?binary|medium|small|humanoid)\b|\([^)]*\)|\b(?:he|she|they)\s?\/\s?(?:him|her|them)\b/gi, "").replace(/[\s,.]+/g, " ").trim();
  if (work && work.length <= 40) data.role = work;
  const prose: string[] = [];
  for (const block of about) {
    const text = plain(block.text).replace(/^\u2022 /, "");
    if (STAT_WORDS.test(text)) continue;
    const label = /^([\p{L}][\p{L} ]{2,24}?)[.:]\s+(.+)$/u.exec(text);
    const field = label ? NOTES.find(([, pattern]) => pattern.test(label[1]))?.[0] : undefined;
    if (field === "role") data.role = label![2].slice(0, 120);
    else if (field) add(field, field === "description" || field === "personality" ? label![2] : label![2]);
    else if (block.kind !== "heading" && text.length >= 20) prose.push(text);
  }
  const first = prose.find((text) => /[.!?]/.test(text)) ?? prose[0] ?? "";
  if (first) add("description", first.slice(0, 500));
  const source = [name, kind, ...about.map((block) => plain(block.text))].filter(Boolean).join("\n").slice(0, SOURCE_MAX);
  return { name, pages: [...new Set([page, ...about.map((block) => block.page)])].sort((a, b) => a - b), source, data };
}

// Lines that belong to a person's box: bullets and labelled notes, and a
// quote of theirs, up to the next heading or the next person.
function notesAfter(blocks: Block[], from: number, stop: (block: Block, index: number) => boolean, loose: boolean): Block[] {
  const out: Block[] = [];
  for (let index = from; index < blocks.length && out.length < 14; index += 1) {
    const block = blocks[index];
    if (block.kind === "table" || (block.kind === "heading" && !loose) || stop(block, index)) break;
    if (block.kind === "heading" && isProperName(plain(block.text))) break;
    const text = plain(block.text).replace(/^\u2022 /, "");
    const label = /^([\p{L}][\p{L} ]{2,24}?)[.:]\s/u.exec(text)?.[1];
    const noted = label !== undefined && NOTES.some(([, pattern]) => pattern.test(label));
    if (!loose && !noted && !/^["\u201c\u00ab]/.test(text)) break;
    out.push(block);
  }
  return out;
}

// Everyone the book introduces this way, once each.
export function findPeople(sections: Section[]): FoundPerson[] {
  const out = new Map<string, FoundPerson>();
  const add = (person: FoundPerson) => {
    const key = fold(person.name);
    const known = out.get(key);
    if (!known) return void out.set(key, person);
    // Met twice (in a hook, then in a box of their own): the fuller one.
    const [more, less] = JSON.stringify(person.data).length > JSON.stringify(known.data).length ? [person, known] : [known, person];
    out.set(key, { ...more, pages: [...new Set([...known.pages, ...person.pages])].sort((a, b) => a - b), data: { ...less.data, ...more.data } });
  };
  const named = (text: string) => titleCase(plain(text).replace(/\s*\([^)]*\)$/, "").replace(/[.,:]$/, ""));

  sections.forEach((section, at) => {
    const blocks = section.blocks;
    const isPerson = (block: Block, index: number) => LINE.test(plain(block.text)) || (Boolean(blocks[index + 1]) && isTypeLine(blocks[index + 1].text) && isProperName(plain(block.text)));
    blocks.forEach((block, index) => {
      if (block.kind === "table") return;
      const text = plain(block.text);
      const line = LINE.exec(text);
      if (line && isProperName(line[1])) {
        const after = text.slice(line[0].length).trim();
        add(personFrom(named(line[1]), line[3], [...(after ? [{ ...block, text: after }] : []), ...notesAfter(blocks, index + 1, isPerson, false)], block.page));
        return;
      }
      // A name, its size and kind, and notes instead of a stat block.
      const next = blocks[index + 1];
      if (next && text.length <= 50 && (block.kind === "heading" || block.bold) && isTypeLine(next.text) && /humanoid/i.test(next.text) && isProperName(named(text))) {
        const about = notesAfter(blocks, index + 2, isPerson, true);
        if (about.length && !/^\W*armor class/i.test(about[0].text)) add(personFrom(named(text), /\(([^)]*)\)/.exec(next.text)?.[1] ?? "", about, block.page));
        return;
      }
      for (const found of text.matchAll(INSIDE)) {
        // The sentence the name stands in, and the one after it.
        const from = Math.max(0, text.lastIndexOf(". ", found.index) + 1);
        if (isProperName(found[1])) add(personFrom(named(found[1]), found[3], [{ ...block, kind: "text", text: text.slice(from, from + 400).trim() }], block.page));
      }
    });

    // The chapter of NPCs: each entry under a name is a person.
    if (!PEOPLE.test(fold(section.title))) return;
    const own = blocks.some((block) => block.kind !== "heading" && plain(block.text).length >= 200);
    let under = false;
    for (let next = at + 1; next < sections.length; next += 1) {
      const entry = sections[next];
      // Set under it, or beside it when it is no more than a heading.
      if (entry.level < section.level || (entry.level === section.level && (own || under)) || APPENDIX.test(fold(entry.title))) break;
      if (entry.level > section.level) under = true;
      const name = named(entry.title);
      if (!isProperName(name)) continue;
      const about = entry.blocks.filter((block) => block.kind !== "table").slice(0, 14);
      if (!about.length) continue;
      const kind = plain(about[0].text).length <= 70 && (RACES.test(about[0].text) || GENDER.some(([, pattern]) => pattern.test(about[0].text))) ? plain(about[0].text) : "";
      add(personFrom(name, kind.replace(new RegExp(`\\((?:${LAW})\\)`), ""), kind ? about.slice(1) : about, entry.pageStart));
    }
  });
  return [...out.values()];
}
