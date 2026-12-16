import { CREATURE_TYPES } from "@/lib/bestiary/creature-type";
import { DAMAGE_WORDS } from "@/lib/dm/save-effect";

// What Adjust keeps on an item or a spell: the picks, and how they are held
// to what there is to pick. Apart from what lays them (adjust-item-logic.ts,
// adjust-spell-logic.ts), since every reader of an entry's data holds these
// to their shape and only the editor lays them. Pure.

type Data = Record<string, unknown>;
const isObject = (value: unknown): value is Data => Boolean(value) && typeof value === "object" && !Array.isArray(value);

// ---- an item's ----

export const ITEM_PROPERTIES = ["elemental", "bane", "resistance", "adamantine", "silent"] as const;
export type ItemPropertyId = (typeof ITEM_PROPERTIES)[number];
export type ItemRecipe = { bonus?: 1 | 2 | 3; property?: { id: ItemPropertyId; type?: string } };

export type ItemBase = "weapon" | "armor" | "worn";

// What a property is of: the damage it deals or turns, the creature it hunts.
export function propertyTypes(id: ItemPropertyId): readonly string[] {
  if (id === "elemental") return DAMAGE_WORDS.filter((type) => !["bludgeoning", "piercing", "slashing"].includes(type));
  if (id === "bane") return CREATURE_TYPES;
  return id === "resistance" ? DAMAGE_WORDS : [];
}

export function normalizeItemRecipe(raw: unknown): ItemRecipe {
  const source = (raw && typeof raw === "object" ? raw : {}) as Data;
  const out: ItemRecipe = {};
  const bonus = ([1, 2, 3] as const).find((value) => value === source.bonus);
  if (bonus) out.bonus = bonus;
  const property = (source.property ?? {}) as Data;
  const id = ITEM_PROPERTIES.find((value) => value === property.id);
  if (id) {
    const types = propertyTypes(id);
    const type = types.find((value) => value === property.type);
    if (!types.length) out.property = { id };
    else if (type) out.property = { id, type };
  }
  return out;
}

// ---- a spell's ----

export const AREA_SHAPES = ["sphere", "cube", "cone", "line", "cylinder"] as const;
export type AreaShapeId = (typeof AREA_SHAPES)[number];
export type SpellRecipe = { damage?: { from: string; to: string }; level?: number; area?: { shape: AreaShapeId; feet: number } };

export function normalizeSpellRecipe(raw: unknown): SpellRecipe {
  const source = isObject(raw) ? raw : {};
  const out: SpellRecipe = {};
  const damage = isObject(source.damage) ? source.damage : {};
  const known = (value: unknown) => DAMAGE_WORDS.find((type) => type === value);
  const from = known(damage.from);
  const to = known(damage.to);
  if (from && to && from !== to) out.damage = { from, to };
  if (Number.isInteger(source.level) && Number(source.level) >= 1 && Number(source.level) <= 9) out.level = Number(source.level);
  const area = isObject(source.area) ? source.area : {};
  const shape = AREA_SHAPES.find((value) => value === area.shape);
  if (shape && typeof area.feet === "number" && Number.isFinite(area.feet)) {
    out.area = { shape, feet: Math.min(300, Math.max(5, Math.round(area.feet / 5) * 5)) };
  }
  return out;
}

// ---- either's ----

export type AdjustKind = "item" | "spell";
export type EntryRecipe = ItemRecipe | SpellRecipe;

// What the editor and the engines leave out of the entry itself.
export const ADJUST_KEYS = ["adjust", "adjustBase"] as const;

export function isAdjustKind(kind: string): kind is AdjustKind {
  return kind === "item" || kind === "spell";
}

export function normalizeEntryRecipe(kind: AdjustKind, raw: unknown): EntryRecipe {
  return kind === "item" ? normalizeItemRecipe(raw) : normalizeSpellRecipe(raw);
}

export function withoutAdjust(data: Data): Data {
  const rest = { ...data };
  for (const key of ADJUST_KEYS) delete rest[key];
  return rest;
}
