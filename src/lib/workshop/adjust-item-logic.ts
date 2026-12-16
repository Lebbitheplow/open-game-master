import { isWornPlace } from "@/lib/srd/worn-places";
import type { ItemBase, ItemPropertyId, ItemRecipe } from "@/lib/workshop/adjust-recipe-logic";

// A magic property laid on an item in one pick: "+1", "deals extra fire
// damage", "bane of dragons", "resists cold". Each is written in the words
// the engine already runs a published item of that kind by (src/lib/homebrew/
// item-magic-schema.ts, src/lib/srd/magic-items.ts), sets the rarity and the
// attunement the SRD gives its like, and says itself in the description.
// What comes out is an ordinary item. Pure.

type Data = Record<string, unknown>;
export type T = (key: string, vars?: Record<string, string | number>) => string;

// What the item is for these: a weapon first, since a spiked shield swings.
export function itemBase(data: Data): ItemBase {
  return data.weapon ? "weapon" : data.armor ? "armor" : "worn";
}

// What a bonus or a property can go on: a weapon, armour, or a thing worn
// (a ring, a cloak). A potion, an arrow or a rope worn nowhere would take
// "+1 to AC and saves while worn" and an attunement it can never meet.
export function adjustableItem(data: Data): boolean {
  return Boolean(data.weapon || data.armor || isWornPlace(data.wornOn));
}

// The properties that mean something on it: a ring deals no damage, and only
// metal is cast of adamantine.
export function propertiesFor(data: Data): ItemPropertyId[] {
  if (!adjustableItem(data)) return [];
  switch (itemBase(data)) {
    case "weapon":
      return ["elemental", "bane"];
    case "armor": {
      const category = (data.armor as { category?: string }).category;
      return category === "light" ? ["resistance"] : category === "shield" ? ["resistance"] : ["resistance", "adamantine", "silent"];
    }
    default:
      return ["resistance"];
  }
}

// What a weapon of each element is called.
const ELEMENT_WORDS: Record<string, (t: T) => string> = {
  acid: (t) => t("Corrosive", { context: "workshop.adjust.element" }),
  cold: (t) => t("Frost", { context: "workshop.adjust.element" }),
  fire: (t) => t("Flaming", { context: "workshop.adjust.element" }),
  force: (t) => t("Arcane", { context: "workshop.adjust.element" }),
  lightning: (t) => t("Storm", { context: "workshop.adjust.element" }),
  necrotic: (t) => t("Withering", { context: "workshop.adjust.element" }),
  poison: (t) => t("Venomous", { context: "workshop.adjust.element" }),
  psychic: (t) => t("Maddening", { context: "workshop.adjust.element" }),
  radiant: (t) => t("Radiant", { context: "workshop.adjust.element" }),
  thunder: (t) => t("Thundering", { context: "workshop.adjust.element" }),
};

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

// A damage type in the author's words; the dictionaries key them as they are.
const damageWord = (t: T, type: string) => (type ? t(type) : "");

const CREATURE_WORDS: Record<string, (t: T) => string> = {
  aberration: (t) => t("Aberration", { context: "workshop.adjust.creature" }),
  beast: (t) => t("Beast", { context: "workshop.adjust.creature" }),
  celestial: (t) => t("Celestial", { context: "workshop.adjust.creature" }),
  construct: (t) => t("Construct", { context: "workshop.adjust.creature" }),
  dragon: (t) => t("Dragon", { context: "workshop.adjust.creature" }),
  elemental: (t) => t("Elemental", { context: "workshop.adjust.creature" }),
  fey: (t) => t("Fey", { context: "workshop.adjust.creature" }),
  fiend: (t) => t("Fiend", { context: "workshop.adjust.creature" }),
  giant: (t) => t("Giant", { context: "workshop.adjust.creature" }),
  humanoid: (t) => t("Humanoid", { context: "workshop.adjust.creature" }),
  monstrosity: (t) => t("Monstrosity", { context: "workshop.adjust.creature" }),
  ooze: (t) => t("Ooze", { context: "workshop.adjust.creature" }),
  plant: (t) => t("Plant", { context: "workshop.adjust.creature" }),
  undead: (t) => t("Undead", { context: "workshop.adjust.creature" }),
};

// What a property is of, in the author's words: the damage or the creature.
export function propertyTypeWord(id: ItemPropertyId, type: string, t: T): string {
  return id === "bane" ? (CREATURE_WORDS[type]?.(t) ?? capital(type)) : capital(damageWord(t, type));
}

// The name the picks suggest, from the plain item's own. The bonus stays out
// of it: a sheet reads "+1" off a name as a bonus of its own, and "Longsword
// +1" is the published one, whose rules would answer in this one's place.
export function suggestedItemName(plain: string, recipe: ItemRecipe, t: T): string | null {
  const property = recipe.property;
  if (!property) return null;
  const name = ((): string => {
    switch (property.id) {
      case "elemental":
        return t("{word} {item}", { word: ELEMENT_WORDS[property.type ?? ""]?.(t) ?? "", item: plain });
      case "bane":
        return t("{creature}bane {item}", { creature: propertyTypeWord("bane", property.type ?? "", t), item: plain });
      case "resistance":
        return t("{item} of {damage} Warding", { item: plain, damage: propertyTypeWord("resistance", property.type ?? "", t) });
      case "adamantine":
        return t("Unyielding {item}", { item: plain });
      case "silent":
        return t("Featherlight {item}", { item: plain });
    }
  })();
  return name.trim().slice(0, 80);
}

const RARITY_ORDER = ["", "common", "uncommon", "rare", "very rare", "legendary", "artifact"];
const PROPERTY_RARITY: Record<ItemPropertyId, string> = { elemental: "rare", bane: "rare", resistance: "rare", adamantine: "uncommon", silent: "uncommon" };

// The rarity the SRD gives a thing this strong: a weapon or shield at +1 is
// uncommon, +2 rare, +3 very rare, and armour a step more (Armor, +1: rare;
// +3: legendary); a property beside a bonus is worth a step more than either.
function rarityFor(base: string, recipe: ItemRecipe, suit: boolean): string {
  const rank = (rarity: string) => Math.max(0, RARITY_ORDER.indexOf(rarity.toLowerCase()));
  const bonus = recipe.bonus ? rank(suit ? "rare" : "uncommon") + recipe.bonus - 1 : 0;
  const property = recipe.property ? rank(PROPERTY_RARITY[recipe.property.id]) : 0;
  const both = bonus && property ? Math.max(bonus, property) + 1 : Math.max(bonus, property);
  return RARITY_ORDER[Math.max(rank(base), Math.min(rank("legendary"), both))];
}

const list = (value: unknown): Data[] => (Array.isArray(value) ? (value as Data[]) : []);

export function applyItemRecipe(data: Data, recipe: ItemRecipe, t: T): Data {
  if ((!recipe.bonus && !recipe.property) || !adjustableItem(data)) return data;
  const base = itemBase(data);
  const suit = base === "armor" && (data.armor as { category?: string }).category !== "shield";
  const bonus = recipe.bonus ?? 0;
  const property = recipe.property;
  const type = property?.type ?? "";
  const out: Data = { ...data, itemKind: "magic_item", rarity: rarityFor(String(data.rarity ?? ""), recipe, suit), effects: list(data.effects) };
  const says: string[] = [];
  let attune = false;

  if (base === "weapon") {
    const riders = { ...((data.weaponRiders ?? {}) as Data) };
    if (bonus) {
      riders.bonus = Math.max(bonus, Number(riders.bonus) || 0);
      says.push(t("You have a +{bonus} bonus to attack and damage rolls made with this weapon.", { bonus }));
    }
    if (property?.id === "elemental") {
      riders.extra = [...list(riders.extra), { dice: "1d6", type }].slice(0, 4);
      says.push(t("It deals an extra 1d6 {type} damage on a hit.", { type: damageWord(t, type) }));
      attune = true;
    }
    if (property?.id === "bane") {
      riders.extra = [...list(riders.extra), { dice: "2d6", type: "weapon", vs: [type] }].slice(0, 4);
      says.push(t("Against a creature of this type, it deals an extra 2d6 damage on a hit: {type}.", { type: propertyTypeWord("bane", type, t) }));
    }
    out.weaponRiders = riders;
  } else if (base === "armor") {
    const riders = { ...((data.armorRiders ?? {}) as Data) };
    if (bonus) {
      riders.bonus = Math.max(bonus, Number(riders.bonus) || 0);
      says.push(t("You have a +{bonus} bonus to AC while wearing or holding it.", { bonus }));
    }
    if (property?.id === "adamantine") {
      riders.critProof = true;
      says.push(t("While you wear it, any critical hit against you becomes a normal hit."));
    }
    if (property?.id === "silent") {
      riders.noStealthPenalty = true;
      riders.noStrength = true;
      says.push(t("It asks for no Strength score and gives no disadvantage on Stealth checks."));
    }
    if (Object.keys(riders).length) out.armorRiders = riders;
  } else if (bonus) {
    out.effects = [...list(out.effects), { kind: "ac_bonus", amount: bonus }, { kind: "save_bonus", amount: bonus }];
    says.push(t("You have a +{bonus} bonus to AC and saving throws while you wear it.", { bonus }));
    attune = true;
  }
  if (property?.id === "resistance") {
    out.effects = [...list(out.effects), { kind: "resistance", types: [type] }];
    says.push(t("You have resistance to {type} damage while you wear it.", { type: damageWord(t, type) }));
    attune = true;
  }
  if (attune) out.requiresAttunement = true;
  // A plain sword's "15 gp" is not what this one costs: with none of its own
  // a shop prices it by its rarity.
  if (!String(data.rarity ?? "")) out.cost = "";
  out.desc = [String(data.desc ?? "").trim(), says.join(" ")].filter(Boolean).join("\n\n");
  return out;
}
