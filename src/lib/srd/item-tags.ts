// What an item is, as the engines read it: a potion, a torch, a focus, a
// ration, ammunition. One rule for every table language: the tags an item
// carries, else the tags of the row it names, found by its slug or its whole
// English name (the content pack's rows and the SRD potions' kinds, read
// into src/lib/classes/item-tags.json by scripts/generate-item-tags.mjs; the
// SRD gear, weapon, armor and poison tables and the bundled magic items for
// the spellings they know), never by words read inside the name someone
// wrote. An item no row knows (loot the model invents, a homebrew item, a
// line a player typed in their language) is what its stored tags say, and
// nothing when it has none.
//
// Pure, so the sheet, the engines and the test scripts read the same tags.

import { catalogName, matchGear } from "@/lib/srd/adventuring-gear";
import { rowArmor } from "@/lib/srd/armor";
import { matchMagicItem } from "@/lib/srd/magic-items";
import { rowWeapon } from "@/lib/srd/weapons";
import { baseName, isWorkshopRow, itemRunsAs, rowName } from "@/lib/srd/item-row";
import { findPoison } from "@/lib/srd/afflictions";
import itemTagsJson from "@/lib/classes/item-tags.json";
import { textKey } from "@/lib/language/text-logic";
import { pluralForms } from "@/lib/srd/name-forms";
import type { ItemTag } from "@/lib/schemas/item-tags";

export type TaggedItem = {
  name: string;
  slug?: string;
  // The row's English name, when the item's own name is the table's.
  srdName?: string;
  tags?: readonly ItemTag[];
  identified?: boolean;
  // A homebrew item's snapshot (src/lib/homebrew/item-data.ts), whatever
  // else it holds.
  gear?: { tags?: readonly ItemTag[]; [field: string]: unknown };
};

// One kind of an SRD potion whose table gives its number: Healing's dice, a
// giant's Strength, the damage type resisted.
export type PotionKind = { heals?: string; strength?: number; resists?: string };

export type ItemRow = { name: string; tags: readonly ItemTag[]; potion?: PotionKind };

const TABLE = itemTagsJson as unknown as {
  items: Array<[string, string, ItemTag[]]>;
  added: Array<[string, ItemTag[]]>;
  potions: Array<[string, ItemTag[], PotionKind]>;
  // One letter per items row: m(elee), r(anged), a(rmor) or "-".
  wielded: string;
};

// What a weapon or suit of the pack is held or worn as.
export type WieldedAs = "melee" | "ranged" | "armor";

// A row's key: its whole name with a trailing count and a magic bonus aside
// ("Arrows (20)", "+1 Shield").
function rowKey(name: string): string {
  return textKey(name.replace(/\(\s*\d+\s*\)\s*$/, " "))
    .split(" ")
    .filter((part) => !/^[+-]/.test(part))
    .join(" ");
}

const BY_SLUG = new Map<string, ItemRow>();
const BY_KEY = new Map<string, ItemRow>();
// By the name before a row's trailing size (src/lib/srd/item-row.ts
// baseName), when one row is so written; null marks a name two rows share.
const BY_BASE = new Map<string, ItemRow | null>();

function index(row: ItemRow) {
  const base = rowKey(baseName(row.name));
  if (base && base !== rowKey(row.name)) {
    BY_BASE.set(base, BY_BASE.has(base) && BY_BASE.get(base) !== row ? null : row);
  }
  const key = rowKey(row.name);
  for (const form of key ? pluralForms(key) : []) {
    if (!BY_KEY.has(form)) {
      BY_KEY.set(form, row);
    }
  }
}
// The SRD's Potions of Healing, by kind: the rows a healing potion names.
export const HEALING_POTIONS = TABLE.potions.filter(([, , kind]) => kind.heals).map(([name]) => name);

// The potions' kinds first: "Potion of Healing" is the kind its table gives
// the dice of.
for (const [name, tags, potion] of TABLE.potions) {
  index({ name, tags, potion });
}
for (const [name, tags] of TABLE.added) {
  index({ name, tags });
}
// The rows that are not the SRD's plain gear: the pack files that under
// "srd_" slugs, and everything else it holds is a magic item, a weapon or
// armor.
const BEYOND_PLAIN_GEAR = new Set<ItemRow>();
const WIELDED_ROWS: Array<[ItemRow, WieldedAs]> = [];
const WIELDED_LETTERS: Record<string, WieldedAs> = { m: "melee", r: "ranged", a: "armor" };
TABLE.items.forEach(([name, slug, tags], at) => {
  const row = { name, tags };
  BY_SLUG.set(slug, row);
  if (!slug.startsWith("srd_")) {
    BEYOND_PLAIN_GEAR.add(row);
  }
  const as = WIELDED_LETTERS[TABLE.wielded[at] ?? "-"];
  if (as) {
    WIELDED_ROWS.push([row, as]);
  }
  index(row);
});
// The pack's magic weapons and armor and other documents' plain ones, by
// row. A name two documents file is found as its first row, so that row is
// marked as well, by the first kind in this order that marks it.
const WIELDED = new Map<ItemRow, WieldedAs>();
const KIND_ORDER: readonly WieldedAs[] = ["melee", "ranged", "armor"];
WIELDED_ROWS.sort(([, a], [, b]) => KIND_ORDER.indexOf(a) - KIND_ORDER.indexOf(b));
for (const [row, as] of WIELDED_ROWS) {
  for (const marked of [row, rowNamed(row.name)]) {
    if (marked && !WIELDED.has(marked)) {
      WIELDED.set(marked, as);
    }
  }
}

// By the whole name, else the name before a trailing note ("Spell Scroll
// (Fireball)", "Oil (flask)"), else the one row that name is without its own
// trailing size ("Rope, hempen" is "Rope, hempen (50 feet)").
function rowNamed(name: string): ItemRow | null {
  return BY_KEY.get(rowKey(name)) ?? BY_KEY.get(rowKey(baseName(name))) ?? BY_BASE.get(rowKey(name)) ?? null;
}

// The row an item names: by its slug, else by its row's name
// (src/lib/srd/item-row.ts) as the tables spell it, else by the weapon,
// armor or poison that name is ("+1 Longsword"). Null for a name no table
// knows.
export function itemRow(item: Pick<TaggedItem, "name" | "slug" | "srdName">): ItemRow | null {
  const bySlug = item.slug ? BY_SLUG.get(item.slug) : undefined;
  if (bySlug) {
    return bySlug;
  }
  const name = rowName(item);
  const spelled = matchMagicItem(item)?.name ?? catalogName(name) ?? name;
  const found = rowNamed(spelled) ?? rowNamed(name);
  if (found) {
    return found;
  }
  // The pack may file a catalog item under another of its spellings: SRD
  // 5.1's oil is the pack's "Lamp oil (flask)".
  for (const alias of matchGear(name)?.aliases ?? []) {
    const aliased = rowNamed(alias);
    if (aliased) {
      return aliased;
    }
  }
  const named = rowWeapon(item)?.name ?? rowArmor(item)?.name ?? findPoison(name)?.name;
  return named ? (rowNamed(named) ?? { name: named, tags: [] }) : null;
}

// The row an item is used up as (src/lib/srd/item-row.ts usedAsName): a
// workshop copy's published row, so a renamed Potion of Invisibility still
// turns its drinker invisible and a renamed Potion of Greater Healing rolls
// its dice; else its own.
export function usedAsRow(item: Pick<TaggedItem, "name" | "slug" | "srdName" | "identified" | "gear">): ItemRow | null {
  const runsAs = itemRunsAs(item);
  return runsAs ? itemRow({ name: runsAs }) : itemRow(item);
}

// Whether an item's row is one of the pack's beyond the SRD's plain gear: a
// Bag of Holding, which no engine table lists because nothing about it is
// enforced, is still a magic item to the sheet's picture of it
// (src/lib/srd/item-category-logic.ts).
export function isBeyondPlainGear(item: Pick<TaggedItem, "name" | "slug" | "srdName">): boolean {
  const row = itemRow(item);
  return row !== null && BEYOND_PLAIN_GEAR.has(row);
}

// What the pack says a weapon or suit is held or worn as, for a row no
// engine table gives a base ("Axe of Chilling Fear" is a melee weapon).
export function wieldedAs(item: Pick<TaggedItem, "name" | "slug" | "srdName">): WieldedAs | null {
  const row = itemRow(item);
  return (row && WIELDED.get(row)) ?? null;
}

// An item's tags: its row's, with its own when it carries them or a
// homebrew item's entry's (a silvered Longsword is the Longsword's and
// "silvered"). An unidentified item has none: its name is the party's
// description and its secret is never written on the sheet. A workshop
// entry's are its own alone (item-row.ts isWorkshopRow): a copy of a Potion
// of Healing whose author cleared its heal is no healing potion through the
// published row.
export function itemTags(item: TaggedItem): readonly ItemTag[] {
  if (item.identified === false) {
    return [];
  }
  const own = item.tags ?? item.gear?.tags ?? [];
  const row = isWorkshopRow(item) ? [] : (itemRow(item)?.tags ?? []);
  return own.length ? [...new Set([...row, ...own])] : row;
}

export function hasItemTag(item: TaggedItem, tag: ItemTag): boolean {
  return itemTags(item).includes(tag);
}

// What an item heals when it is used up, as dice, or null for one that heals
// nothing: a homebrew entry's own amount (its "Heals", src/lib/homebrew/
// item-data.ts), else the dice its healing potion's kind rolls, a plain
// Potion of Healing's when it names none. An unidentified item heals by
// nothing the party knows until it is drunk, so it reads as nothing here.
export function healsOf(item: TaggedItem): string | null {
  if (item.identified === false) {
    return null;
  }
  const own = item.gear?.heals;
  if (typeof own === "string" && own) {
    return own;
  }
  return hasItemTag(item, "healing_potion") ? (usedAsRow(item)?.potion?.heals ?? "2d4+2") : null;
}

// Whether the item's own entry says what it heals: such an item is used up
// when it heals, whatever else its tags call it.
export function healsByEntry(item: TaggedItem): boolean {
  return item.identified !== false && typeof item.gear?.heals === "string" && item.gear.heals !== "";
}
