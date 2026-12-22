import type { PrintedEntry } from "../pdf-import/statblock-text-logic.ts";
import {
  ABILITY_KEYS,
  applySaves,
  blankMonster,
  clean,
  crNumber,
  FILE_LIMITS,
  FileRefusal,
  monsterGaps,
  nameKey,
  namedCredit,
  nextTask,
  numberOf,
  readSpeed,
  SHORT_ABILITY,
  type FileRead,
  type ForeignEntry,
  type Pause,
} from "./format-logic.ts";
import { parseYamlDocuments, YamlRefusal } from "./yaml-logic.ts";

// Fantasy Statblocks (the Obsidian plugin) in its 5e layout: a creature as
// YAML, in a note's ```statblock block, a .yaml file of one or several
// (between "---"), or the plugin's bestiary exported as JSON (a list of the
// same objects). `stats` is the six scores in order; `saves` and
// `skillsaves` are lists of one-key maps; traits and actions are a name and
// a `desc`. A block that `extends` another keeps only its own fields, and
// the review offers what it extends as its Match to SRD 5.1. Pure.

type Json = Record<string, unknown>;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);
const record = (value: unknown): Json => (value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {});

const named = (value: unknown, prefix = ""): PrintedEntry[] =>
  list(value)
    .map((entry) => record(entry))
    .map((entry) => ({ name: `${prefix}${clean(entry.name)}`.trim(), desc: clean(entry.desc ?? entry.description ?? entry.text) }))
    .filter((entry) => entry.name || entry.desc);

// A one-key map ("- dexterity: 4") or "dex +4" text, onto the block.
function oneKeyMaps(value: unknown): Array<[string, number]> {
  const out: Array<[string, number]> = [];
  for (const entry of list(value)) {
    if (typeof entry === "string") {
      const match = /^([a-z][a-z ]*?)\s*[:]?\s*([+-]?\d+)$/i.exec(entry.trim());
      if (match) out.push([match[1].trim(), Number(match[2])]);
      continue;
    }
    for (const [key, raw] of Object.entries(record(entry))) {
      const number = numberOf(raw);
      if (number !== null) out.push([key, number]);
    }
  }
  return out;
}

// "Cantrips (at will): fire bolt, light", or a map of one such line.
function spellLines(value: unknown): string {
  return list(value)
    .map((entry) => (typeof entry === "string" ? entry : Object.entries(record(entry)).map(([key, spells]) => `${key}: ${clean(spells)}`).join("\n")))
    .filter(Boolean)
    .join("\n");
}

export function blockToEntry(block: Json, index: number): ForeignEntry {
  const unread: string[] = [];
  const notes: string[] = [];
  const monster = blankMonster(clean(block.name));
  monster.size = clean(block.size) || "Medium";
  monster.type = clean(block.type).toLowerCase();
  monster.subtype = clean(block.subtype);
  monster.alignment = clean(block.alignment);
  const ac = /^(\d+)\s*(?:\((.*)\))?/.exec(clean(block.ac));
  monster.armor_class = ac ? Number(ac[1]) : 0;
  monster.armor_desc = ac?.[2] ?? clean(block.ac_class);
  const hp = /^(\d+)\s*(?:\((.*)\))?/.exec(clean(block.hp));
  monster.hit_points = hp ? Number(hp[1]) : 0;
  monster.hit_dice = clean(block.hit_dice) || (hp?.[2] ?? "");
  monster.speed = readSpeed(clean(block.speed));
  const stats = list(block.stats);
  if (stats.length && stats.length !== 6) unread.push(`Its stats list holds ${stats.length} scores; six were expected (Str, Dex, Con, Int, Wis, Cha).`);
  stats.slice(0, 6).forEach((score, at) => {
    const number = numberOf(score);
    if (number !== null) monster[ABILITY_KEYS[at]] = number;
  });
  for (const [key, value] of oneKeyMaps(block.saves)) {
    const long = SHORT_ABILITY[key.slice(0, 3).toLowerCase()];
    if (long) monster[`${long}_save`] = value;
    else unread.push(`The save "${key}" is not an ability.`);
  }
  if (typeof block.saves === "string") unread.push(...applySaves(monster, block.saves).map((part) => `The save "${part}" could not be read.`));
  for (const [key, value] of oneKeyMaps(block.skillsaves)) monster.skills[key.toLowerCase().replace(/\s+/g, "_")] = value;
  monster.damage_vulnerabilities = clean(block.damage_vulnerabilities);
  monster.damage_resistances = clean(block.damage_resistances);
  monster.damage_immunities = clean(block.damage_immunities);
  monster.condition_immunities = clean(block.condition_immunities);
  monster.senses = clean(block.senses);
  monster.languages = clean(block.languages);
  monster.challenge_rating = clean(block.cr);
  monster.cr = crNumber(block.cr);
  monster.special_abilities = named(block.traits);
  const spells = spellLines(block.spells);
  if (spells) monster.special_abilities.push({ name: "Spellcasting", desc: spells });
  monster.actions = named(block.actions);
  monster.bonus_actions = named(block.bonus_actions);
  monster.reactions = named(block.reactions);
  monster.legendary_actions = [...named(block.legendary_actions), ...named(block.mythic_actions, "Mythic: ")];
  monster.legendary_desc = clean(block.legendary_description);
  if (list(block.lair_actions).length) unread.push("Its lair actions are not read; add them in the editor.");
  const extendsName = clean(Array.isArray(block.extends) ? block.extends[0] : block.extends);
  const source = clean(Array.isArray(block.source) ? block.source[0] : block.source);
  const entry: ForeignEntry = { id: `monster:${index}`, kind: "monster", name: monster.name.slice(0, 120), credit: source ? nameKey(source) : "", edition: "2014", unread, notes, monster };
  if (extendsName) {
    entry.basedOn = extendsName;
    notes.push(`It extends ${extendsName}: only what it sets itself was read.`);
  } else unread.push(...monsterGaps(monster));
  return entry;
}

// The blocks a text holds: its ```statblock fences when it has them (a
// note), else the whole of it as YAML; a JSON list or object as the
// plugin's bestiary export.
function blocksOf(text: string): Json[] {
  const trimmed = text.replace(/^\uFEFF/, "").trimStart();
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    try {
      const json = JSON.parse(trimmed) as unknown;
      return list(Array.isArray(json) ? json : (record(json).monsters ?? record(json).bestiary ?? json)).map(record).filter((block) => clean(block.name));
    } catch {
      // Flow YAML, read below.
    }
  }
  const fences = [...text.matchAll(/```statblock[^\n]*\n([\s\S]*?)```/g)].map((match) => match[1]);
  const documents = (fences.length ? fences : [text]).flatMap((source) => parseYamlDocuments(source));
  return documents.flatMap((document) => list(document)).map(record).filter((block) => clean(block.name));
}

export async function readFantasyStatblocks(fileName: string, text: string, pause: Pause = nextTask): Promise<FileRead> {
  let blocks: Json[];
  try {
    blocks = blocksOf(text);
  } catch (error) {
    throw new FileRefusal(error instanceof YamlRefusal ? `That YAML could not be read. ${error.message}` : "That YAML could not be read.");
  }
  if (!blocks.length) throw new FileRefusal("No stat blocks were found in that file: a Fantasy Statblocks creature has at least a name, its ac and its hp.");
  const entries: ForeignEntry[] = [];
  const notes: string[] = [];
  const seen = new Set<string>();
  const byName = new Map(blocks.map((block) => [nameKey(clean(block.name)), block]));
  for (const [index, raw] of blocks.entries()) {
    // A block that extends another of the same file takes its fields first.
    const parent = byName.get(nameKey(clean(Array.isArray(raw.extends) ? raw.extends[0] : raw.extends)));
    const block = parent && parent !== raw ? { ...parent, ...raw, extends: undefined } : raw;
    if (entries.length >= FILE_LIMITS.entries) {
      notes.push(`Only the first ${FILE_LIMITS.entries} entries were read; split the file to import the rest.`);
      break;
    }
    const entry = blockToEntry(block, index);
    if (block !== raw) entry.notes.push(`It extends ${clean(parent?.name)} from this file: what it does not set is that one's.`);
    const key = nameKey(entry.name);
    if (!entry.name || seen.has(key)) continue;
    seen.add(key);
    entries.push(entry);
    if (entries.length % FILE_LIMITS.chunk === 0) await pause();
  }
  const sources = [...new Set(blocks.map((block) => clean(Array.isArray(block.source) ? block.source[0] : block.source)).filter(Boolean))];
  return {
    format: "fantasy-statblocks",
    title: (sources.length === 1 ? sources[0] : fileName.replace(/\.[^.]+$/, "")).slice(0, 70) || "Stat blocks",
    credits: sources.slice(0, 40).map(namedCredit),
    entries,
    notes,
  };
}
