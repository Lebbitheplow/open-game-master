import type { Block } from "../pdf-import/layout-logic.ts";

// A spell or a magic item printed as text, read into the fields the
// workshop's Homebrew editor holds (src/app/workshop/homebrew/draft.ts
// blankDraft): the way a book prints one, the way a forum post copies one,
// and a Homebrewery block's. Pure.

const plain = (text: string) => text.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();

export const SPELL_SCHOOLS = ["abjuration", "conjuration", "divination", "enchantment", "evocation", "illusion", "necromancy", "transmutation"] as const;

// The SRD 5.1's casters, by the words a block prints for them.
const CLASS_IDS: Record<string, string> = {
  bard: "bard",
  bards: "bard",
  cleric: "cleric",
  clerics: "cleric",
  druid: "druid",
  druids: "druid",
  paladin: "paladin",
  paladins: "paladin",
  ranger: "ranger",
  rangers: "ranger",
  sorcerer: "sorcerer",
  sorcerers: "sorcerer",
  warlock: "warlock",
  warlocks: "warlock",
  wizard: "wizard",
  wizards: "wizard",
};

export type PastedSpell = {
  level: number;
  school: string;
  classes: string[];
  casting_time: string;
  range: string;
  components: string;
  material?: string;
  duration: string;
  concentration: boolean;
  ritual: boolean;
  desc: string;
  higher_level: string;
};

export type ReadText<T> = { value: T; used: Set<Block>; desc: Set<Block> };

function levelOf(text: string): { level: number; school: string; ritual: boolean; classes: string[] } | null {
  const bare = plain(text);
  const ordinal = /^(\d)(?:st|nd|rd|th)[- ]level\s+([a-z]+)(?:\s*\((ritual)\))?/i.exec(bare);
  if (ordinal) return { level: Number(ordinal[1]), school: ordinal[2].toLowerCase(), ritual: Boolean(ordinal[3]), classes: classesIn(bare.slice(ordinal[0].length)) };
  const cantrip = /^([a-z]+)\s+cantrip\b/i.exec(bare);
  if (cantrip) return { level: 0, school: cantrip[1].toLowerCase(), ritual: false, classes: classesIn(bare.slice(cantrip[0].length)) };
  // The newer printing: "Level 3 Evocation (Sorcerer, Wizard)", "Evocation
  // Cantrip (Wizard)". Read as words; the spell lands under SRD 5.1's rules.
  const newer = /^level\s+(\d)\s+([a-z]+)/i.exec(bare);
  if (newer) return { level: Number(newer[1]), school: newer[2].toLowerCase(), ritual: /\britual\b/i.test(bare), classes: classesIn(bare.slice(newer[0].length)) };
  const school = /^([a-z]+)\s+cantrip|^cantrip\s*\(?([a-z]+)?/i.exec(bare);
  if (school) return { level: 0, school: (school[1] ?? school[2] ?? "evocation").toLowerCase(), ritual: false, classes: classesIn(bare) };
  return null;
}

function classesIn(text: string): string[] {
  const out: string[] = [];
  for (const word of text.toLowerCase().split(/[^a-z]+/)) {
    const id = CLASS_IDS[word];
    if (id && !out.includes(id)) out.push(id);
  }
  return out;
}

const SPELL_LABEL = /^(Casting Time|Range|Components?|Duration|Classes|Class|School|Level|Target|Area|Attack\/Save|Damage\/Effect)\s*[:.]?\s*(.*)$/i;
const HIGHER = /^(At Higher Levels|Using a Higher-Level Spell Slot|Cantrip Upgrade)\s*[.:]\s*(.*)$/i;

export function readSpellBlocks(blocks: Block[]): ReadText<PastedSpell> & { name: string } {
  const used = new Set<Block>();
  const desc = new Set<Block>();
  const spell: PastedSpell = { level: 1, school: "evocation", classes: [], casting_time: "1 action", range: "Self", components: "V, S", duration: "Instantaneous", concentration: false, ritual: false, desc: "", higher_level: "" };
  let name = "";
  const prose: string[] = [];
  const higher: string[] = [];
  let inHigher = false;
  for (const block of blocks) {
    const bare = plain(block.text);
    if (!bare) continue;
    if (!name && (block.kind === "heading" || block.bold)) {
      name = bare.replace(/[.:]$/, "").slice(0, 80);
      used.add(block);
      continue;
    }
    const level = levelOf(bare);
    if (level && !used.has(block) && prose.length === 0) {
      spell.level = level.level;
      if ((SPELL_SCHOOLS as readonly string[]).includes(level.school)) spell.school = level.school;
      spell.ritual = spell.ritual || level.ritual;
      for (const id of level.classes) if (!spell.classes.includes(id)) spell.classes.push(id);
      used.add(block);
      continue;
    }
    const label = SPELL_LABEL.exec(bare);
    // A card often lists its classes last, under the description.
    if (label && /^class(es)?$/i.test(label[1]) && prose.length) {
      for (const id of classesIn(label[2])) if (!spell.classes.includes(id)) spell.classes.push(id);
      used.add(block);
      continue;
    }
    if (label && prose.length === 0) {
      const key = label[1].toLowerCase();
      const value = label[2].trim();
      if (key === "casting time") {
        spell.casting_time = value.replace(/\s*\(?ritual\)?/i, "").trim() || spell.casting_time;
        if (/ritual/i.test(value)) spell.ritual = true;
      } else if (key === "range") spell.range = value || spell.range;
      else if (key.startsWith("component")) {
        const material = /\bM\b\s*\(([^)]*)\)/.exec(value);
        spell.components = value.replace(/\s*\([^)]*\)/g, "").replace(/\s+/g, " ").trim() || spell.components;
        if (material) spell.material = material[1].trim();
      } else if (key === "duration") {
        // "Concentration, up to 1 minute" is the SRD's "Up to 1 minute"
        // with its concentration flag, as a copy of a book's spell holds it.
        if (/concentration/i.test(value)) spell.concentration = true;
        const rest = value.replace(/^concentration,?\s*/i, "").trim();
        spell.duration = rest ? rest[0].toUpperCase() + rest.slice(1) : spell.duration;
      } else if (key === "classes" || key === "class") {
        for (const id of classesIn(value)) if (!spell.classes.includes(id)) spell.classes.push(id);
      } else if (key === "school") {
        const school = value.toLowerCase().split(/\s+/)[0];
        if ((SPELL_SCHOOLS as readonly string[]).includes(school)) spell.school = school;
      } else if (key === "level") {
        const number = /(\d)/.exec(value);
        spell.level = /cantrip/i.test(value) ? 0 : number ? Number(number[1]) : spell.level;
      } else {
        // Target, area, attack and damage lines from a card layout: part of
        // what the spell says.
        prose.push(bare);
      }
      used.add(block);
      continue;
    }
    const upcast = HIGHER.exec(bare);
    if (upcast) {
      inHigher = true;
      higher.push(upcast[2].trim());
      used.add(block);
      continue;
    }
    if (inHigher) higher.push(bare);
    else prose.push(bare);
    used.add(block);
    desc.add(block);
  }
  spell.desc = prose.join("\n\n").slice(0, 20_000);
  spell.higher_level = higher.join("\n\n").slice(0, 4_000);
  return { name, value: spell, used, desc };
}

export type PastedItem = {
  itemKind: "weapon" | "armor" | "gear" | "magic_item";
  // The type as printed ("Wondrous item", "Weapon (longsword)").
  type: string;
  // The weapon or armor the type names in brackets ("longsword").
  base: string;
  rarity: string;
  requiresAttunement: boolean;
  attunedBy: string;
  cost: string;
  weight: number | null;
  bonus: number;
  acBonus: number;
  saveBonus: number;
  resistances: string[];
  desc: string;
};

const RARITY = /\b(common|uncommon|rare|very rare|legendary|artifact|rarity varies)\b/i;
const ITEM_TYPE = /^(wondrous item|weapon|armou?r|ring|rod|staff|wand|potion|scroll|shield|ammunition)\b\s*(?:\(([^)]*)\))?/i;
const DAMAGE_TYPES = ["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder"];

export function readItemBlocks(blocks: Block[]): ReadText<PastedItem> & { name: string } {
  const used = new Set<Block>();
  const desc = new Set<Block>();
  const item: PastedItem = { itemKind: "gear", type: "", base: "", rarity: "", requiresAttunement: false, attunedBy: "", cost: "", weight: null, bonus: 0, acBonus: 0, saveBonus: 0, resistances: [], desc: "" };
  let name = "";
  const prose: string[] = [];
  for (const block of blocks) {
    const bare = plain(block.text);
    if (!bare) continue;
    if (!name && (block.kind === "heading" || block.bold)) {
      name = bare.replace(/[.:]$/, "").slice(0, 80);
      used.add(block);
      continue;
    }
    const type = ITEM_TYPE.exec(bare);
    if (type && !item.type && prose.length === 0 && (RARITY.test(bare) || /,/.test(bare) || bare.length < 60)) {
      item.type = type[0].trim();
      const kind = type[1].toLowerCase();
      item.base = (type[2] ?? "").trim();
      item.itemKind = kind === "weapon" || kind === "ammunition" ? "weapon" : kind.startsWith("armo") || kind === "shield" ? "armor" : "magic_item";
      if (kind === "shield" && !item.base) item.base = "shield";
      const rarity = RARITY.exec(bare);
      if (rarity) item.rarity = rarity[1].toLowerCase();
      const attune = /requires attunement(?:\s+by\s+([^)]+))?/i.exec(bare);
      if (attune) {
        item.requiresAttunement = true;
        item.attunedBy = (attune[1] ?? "").trim();
      }
      used.add(block);
      continue;
    }
    const label = /^(type|cost|price|weight|rarity|attunement)\s*:\s*(.*)$/i.exec(bare);
    if (label && prose.length === 0) {
      const key = label[1].toLowerCase();
      const value = label[2].trim();
      if (key === "type") {
        // "Type: Ring", "Type: Weapon (longsword)": the type line's words.
        const typed = ITEM_TYPE.exec(value);
        item.type = value.slice(0, 60);
        if (typed) {
          const kind = typed[1].toLowerCase();
          item.base = (typed[2] ?? "").trim() || (kind === "shield" ? "shield" : "");
          item.itemKind = kind === "weapon" || kind === "ammunition" ? "weapon" : kind.startsWith("armo") || kind === "shield" ? "armor" : "magic_item";
        }
      } else if (key === "cost" || key === "price") item.cost = value.slice(0, 40);
      else if (key === "weight") {
        const pounds = /([\d.]+)/.exec(value);
        item.weight = pounds ? Number(pounds[1]) : null;
      } else if (key === "rarity") item.rarity = (RARITY.exec(value)?.[1] ?? value).toLowerCase().slice(0, 40);
      else if (key === "attunement") {
        item.requiresAttunement = !/^(no|none)\b/i.test(value);
        const by = /\bby\s+(.+)$/i.exec(value);
        if (by) item.attunedBy = by[1].trim().slice(0, 80);
      }
      used.add(block);
      continue;
    }
    prose.push(bare);
    used.add(block);
    desc.add(block);
  }
  const text = prose.join(" ");
  // The numbers its words give that the editor has fields for. Read only
  // from the plain phrasings the books use; anything else stays words.
  const bonus = /\+(\d)\s+bonus\s+to\s+attack\s+and\s+damage\s+rolls/i.exec(text);
  if (bonus) item.bonus = Number(bonus[1]);
  const ac = /\+(\d)\s+bonus\s+to\s+(?:your\s+)?(?:AC|Armor Class)/i.exec(text);
  if (ac) item.acBonus = Number(ac[1]);
  const saves = /\+(\d)\s+bonus\s+to\s+(?:all\s+)?saving\s+throws/i.exec(text);
  if (saves) item.saveBonus = Number(saves[1]);
  for (const match of text.matchAll(/resistance to ([a-z, ]+?) damage/gi)) {
    for (const word of match[1].toLowerCase().split(/[\s,]+|and|or/)) if (DAMAGE_TYPES.includes(word) && !item.resistances.includes(word)) item.resistances.push(word);
  }
  if (!item.type && item.rarity) item.itemKind = "magic_item";
  item.desc = prose.join("\n\n").slice(0, 20_000);
  return { name, value: item, used, desc };
}
