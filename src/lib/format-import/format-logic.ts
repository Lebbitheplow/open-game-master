import type { PrintedMonster } from "../pdf-import/statblock-text-logic.ts";
import type { PastedItem, PastedSpell } from "../paste-import/spell-item-text-logic.ts";
import { textKey } from "../language/text-logic.ts";

// "Import from a file" for the files other tools write: 5etools homebrew
// JSON, Improved Initiative JSON, Fight Club 5e XML and Fantasy Statblocks
// YAML. Each reader (fivetools-logic.ts, improved-initiative-logic.ts,
// fight-club-logic.ts, fantasy-statblocks-logic.ts) turns its format into
// the same foreign entries: a creature in the shape the PDF import's stat
// block reader prints (PrintedMonster, which the bestiary's parseMonster
// reads), a spell or an item in the shape "Paste a stat block" reads, and
// the other kinds in the Homebrew editor's own fields. The server then
// checks each one as the paste does and sets it beside SRD 5.1
// (src/lib/format-import/review.ts), and the GM's ticks become a workshop
// bundle (bundle-logic.ts) that goes through the same preview and import as
// any bundle file. Pure: the page reads the file, so it never leaves the
// device whole.

export const FILE_FORMATS = ["5etools", "improved-initiative", "fight-club", "fantasy-statblocks"] as const;
export type FileFormat = (typeof FILE_FORMATS)[number];

// The formats' own names, which may appear in the import's words: they are
// file formats, not anyone's game.
export const FILE_FORMAT_LABELS: Record<FileFormat, string> = {
  "5etools": "5etools JSON",
  "improved-initiative": "Improved Initiative JSON",
  "fight-club": "Fight Club 5e XML",
  "fantasy-statblocks": "Fantasy Statblocks YAML",
};

// The file types the picker offers, beside a workshop bundle's .json.
export const FILE_ACCEPT = ".json,.xml,.yaml,.yml,.md,application/json,text/xml,application/xml";

export const ENTRY_KINDS = ["monster", "spell", "item", "feat", "background", "race", "class", "archetype", "table"] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

// What the import reads at most. A large 5etools collection holds a few
// hundred creatures; past these the reader says so and stops.
export const FILE_LIMITS = {
  bytes: 24 * 1024 * 1024,
  entries: 2_000,
  // Entries converted between two pauses, so the page keeps answering while
  // a large file is read.
  chunk: 25,
} as const;

// A source a file credits (5etools `_meta.sources`), by its key.
export type SourceCredit = {
  key: string;
  name: string;
  authors: string[];
  convertedBy: string[];
  version: string;
  url: string;
  released: string;
};

// An item read from a file: what the paste reads, plus the weapon or armour
// it is when it is not one of the SRD's.
export type ForeignItem = PastedItem & {
  weapon?: { category: string; kind: "melee" | "ranged"; damage: string; properties: string[]; rangeFt?: number; longRangeFt?: number };
  armor?: { category: string; baseAc: number; dexCap?: number; strengthRequirement?: number; stealthDisadvantage?: boolean };
};

export type ForeignSpell = PastedSpell & { materialCostGp?: number; materialConsumed?: boolean };

export type TableRow = { min: number; max: number; text: string };

export type ForeignEntry = {
  // Unique within the file: the kind and its place.
  id: string;
  kind: EntryKind;
  name: string;
  // The source it credits (SourceCredit.key), or "".
  credit: string;
  // Written for the 2024 rules: read as SRD 5.1, never as the newer rules.
  edition: "2014" | "2024";
  // What it could not read, in plain words, for the GM to check.
  unread: string[];
  // Anything else worth saying (an optional feature brought in as a feat).
  notes: string[];
  // Names its text points at, for the server to look up in SRD 5.1.
  refs?: { spell?: string[]; creature?: string[] };
  // An SRD 5.1 name the file itself says it is built on (a copy of a
  // published creature), offered first under Match to SRD 5.1.
  basedOn?: string;
  monster?: PrintedMonster;
  spell?: ForeignSpell;
  item?: ForeignItem;
  // A feat's, background's, species', class's or subclass's fields, as the
  // Homebrew editor holds them.
  data?: Record<string, unknown>;
  rows?: TableRow[];
};

export type FileRead = {
  format: FileFormat;
  // The name the new workshop gets: the source's own, else the file's.
  title: string;
  credits: SourceCredit[];
  entries: ForeignEntry[];
  // What the file holds that the import does not read, in plain words.
  notes: string[];
};

export class FileRefusal extends Error {}

// The format a file is, from its name and its first characters, or null for
// one these readers do not take. A workshop bundle or a WorldForge export is
// not one of these: the bundle import reads it as it always did.
export function detectFormat(fileName: string, text: string): FileFormat | null {
  const lower = fileName.toLowerCase();
  const head = text.replace(/^\uFEFF/, "").trimStart().slice(0, 4_000);
  if (lower.endsWith(".xml") || head.startsWith("<")) {
    return /<compendium[\s>]/i.test(head) || /<(monster|spell|item)>/i.test(head) ? "fight-club" : null;
  }
  if (/\.(ya?ml)$/.test(lower) || /```statblock/.test(text.slice(0, 200_000)) || (/\.(md|markdown|txt)$/.test(lower) && /^\s*(name|layout)\s*:/m.test(head))) {
    return "fantasy-statblocks";
  }
  if (head.startsWith("{") || head.startsWith("[")) {
    // Cheap looks first: a bundle says what it is in its first keys.
    if (/"kind"\s*:\s*"odm\.workshop"/.test(head) || /"odm\.worldforge"|"worldforge"/i.test(head)) return null;
    if (/"_meta"\s*:/.test(head) || /"(monster|spell|item|feat|background|race|subrace|class|subclass|classFeature|subclassFeature|optionalfeature|table|baseitem)"\s*:\s*\[/.test(head)) return "5etools";
    if (/"(HP|AC|Abilities|InitiativeModifier)"\s*:/.test(head) || /"ImprovedInitiative\./.test(head)) return "improved-initiative";
    if (/"stats"\s*:\s*\[/.test(head) && /"name"\s*:/.test(head)) return "fantasy-statblocks";
  }
  return null;
}

// ---- shared helpers for the readers ----

export const SIZE_WORDS: Record<string, string> = { T: "Tiny", S: "Small", M: "Medium", L: "Large", H: "Huge", G: "Gargantuan" };

export const ABILITY_KEYS = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"] as const;
export const SHORT_ABILITY: Record<string, (typeof ABILITY_KEYS)[number]> = {
  str: "strength",
  dex: "dexterity",
  con: "constitution",
  int: "intelligence",
  wis: "wisdom",
  cha: "charisma",
};

export const DAMAGE_TYPE_CODES: Record<string, string> = {
  A: "acid",
  B: "bludgeoning",
  C: "cold",
  F: "fire",
  O: "force",
  L: "lightning",
  N: "necrotic",
  P: "piercing",
  I: "poison",
  Y: "psychic",
  R: "radiant",
  S: "slashing",
  T: "thunder",
};

export const clean = (value: unknown): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : typeof value === "number" ? String(value) : "");

export const numberOf = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const match = /[-+−–]?\d+(?:\.\d+)?/.exec(value.replace(/[−–]/g, "-"));
    if (match) return Number(match[0]);
  }
  return null;
};

// "1/4" -> 0.25, "2" -> 2.
export function crNumber(value: unknown): number {
  const text = clean(value);
  const fraction = /^(\d+)\s*\/\s*(\d+)/.exec(text);
  if (fraction) return Number(fraction[1]) / Math.max(1, Number(fraction[2]));
  return numberOf(text) ?? 0;
}

export function blankMonster(name: string): PrintedMonster {
  return {
    name,
    size: "Medium",
    type: "",
    subtype: "",
    alignment: "",
    armor_class: 0,
    armor_desc: "",
    hit_points: 0,
    hit_dice: "",
    speed: {},
    skills: {},
    damage_vulnerabilities: "",
    damage_resistances: "",
    damage_immunities: "",
    condition_immunities: "",
    senses: "",
    languages: "",
    cr: 0,
    challenge_rating: "",
    special_abilities: [],
    actions: [],
    bonus_actions: [],
    reactions: [],
    legendary_actions: [],
    legendary_desc: "",
    desc: "",
  };
}

// "Small humanoid (goblinoid), neutral evil", the line a block prints
// under its name.
export function readTypeLine(line: string): { size: string; type: string; subtype: string; alignment: string } | null {
  const match = /^(tiny|small|medium|large|huge|gargantuan)(?:\s+or\s+\w+)?\s+([^,(]+?)\s*(?:\(([^)]*)\))?\s*(?:,\s*(.*))?$/i.exec(clean(line));
  if (!match) return null;
  return {
    size: match[1][0].toUpperCase() + match[1].slice(1).toLowerCase(),
    type: match[2].trim().toLowerCase(),
    subtype: (match[3] ?? "").trim(),
    alignment: (match[4] ?? "").trim(),
  };
}

// "30 ft., fly 60 ft. (hover), swim 30 ft." -> { walk: 30, fly: 60, swim: 30, hover: true }.
export function readSpeed(text: string): Record<string, number | string> {
  const out: Record<string, number | string> = {};
  for (const part of clean(text).split(/[,;]/)) {
    const match = /^\s*(walk|fly|swim|climb|burrow)?\s*(\d+)\s*(?:ft|feet|')/i.exec(part);
    if (!match) continue;
    out[(match[1] ?? "walk").toLowerCase()] = Number(match[2]);
    if (/hover/i.test(part)) out.hover = "true";
  }
  return out;
}

// "Dex +4, Wis +2" or ["Dex +4"] onto a block's saves; "Stealth +6" onto
// its skills.
export function applySaves(monster: PrintedMonster, text: string): string[] {
  const unread: string[] = [];
  for (const part of clean(text).split(/[,;]/).map((entry) => entry.trim()).filter(Boolean)) {
    const match = /^(str|dex|con|int|wis|cha)[a-z]*\s*([+\-−]\s*\d+)/i.exec(part);
    if (match) monster[`${SHORT_ABILITY[match[1].toLowerCase()]}_save`] = Number(match[2].replace(/[−\s]/g, (char) => (char === "−" ? "-" : "")));
    else unread.push(part);
  }
  return unread;
}

export function applySkills(monster: PrintedMonster, text: string): string[] {
  const unread: string[] = [];
  for (const part of clean(text).split(/[,;]/).map((entry) => entry.trim()).filter(Boolean)) {
    const match = /^([a-z][a-z ]*?)\s*([+\-−]\s*\d+)$/i.exec(part);
    if (match) monster.skills[match[1].trim().toLowerCase().replace(/\s+/g, "_")] = Number(match[2].replace(/[−\s]/g, (char) => (char === "−" ? "-" : "")));
    else unread.push(part);
  }
  return unread;
}

// What a block's numbers lack for the bestiary to run it, said per entry.
export function monsterGaps(monster: PrintedMonster): string[] {
  const gaps: string[] = [];
  if (!monster.armor_class) gaps.push("No Armor Class was found.");
  if (!monster.hit_points) gaps.push("No hit points were found.");
  if (!monster.challenge_rating) gaps.push("No challenge rating was found; the bestiary works one out from its numbers.");
  return gaps;
}

// A source a flat format names on each block ("Source: My Bestiary"), as a
// credit the entries point at.
export function namedCredit(name: string): SourceCredit {
  return { key: nameKey(name), name: name.slice(0, 160), authors: [], convertedBy: [], version: "", url: "", released: "" };
}

// Two entries, credits or blocks of one file are the same when their names
// are, as the app compares every name.
export function nameKey(name: string): string {
  return textKey(name);
}

// Pauses for the page between chunks of work: the next task, so a click or
// a paint is never kept waiting by a long file.
export type Pause = () => Promise<void>;
export const nextTask: Pause = () => new Promise((resolve) => setTimeout(resolve, 0));
