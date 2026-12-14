import { translate, type Locale } from "./translate";
import { ITEM_TAGS } from "@/lib/schemas/item-tags";
import { RARITIES } from "@/lib/homebrew/item-data";
import { WORN_PLACES, WORN_PLACE_LABELS, WORN_PLACE_BLURBS, type WornPlace } from "@/lib/srd/worn-places";
import { displayText } from "./display";
import { formatPrice, packCostCopper } from "@/lib/srd/currency";
import { describeEffect } from "@/lib/homebrew/gear";
import type { MagicItemEffect } from "@/lib/srd/magic-items";
import { damageTypeWord } from "@/lib/dm/damage-logic";
import { contentName } from "@/lib/content/names";

// The same typed item effects appear in the editor and its saved shelf.
// This formats their facts, never the description or a machine instruction.
export function itemEffectText(effect: MagicItemEffect, locale: Locale): string {
  if (locale !== "ru") return describeEffect(effect);
  const t = (key: string, vars?: Record<string, string | number>) => translate(locale, key, vars);
  const signed = (amount: number) => `${amount >= 0 ? "+" : ""}${amount}`;
  switch (effect.kind) {
    case "ac_bonus": return `КД ${signed(effect.amount)}`;
    case "ac_unarmored": return t("AC {bonus} while unarmored", { bonus: signed(effect.amount) });
    case "save_bonus": return t("Saving throws: {bonus}", { bonus: signed(effect.amount) });
    case "set_ability": return t("{ability} becomes {score}", { ability: t(effect.ability.toUpperCase()), score: effect.score });
    case "increase_ability": return t("{ability} {bonus}, at most {max}", { ability: t(effect.ability.toUpperCase()), bonus: signed(effect.amount), max: effect.max });
    case "resistance": return t("Resistance: {list}", { list: effect.types.map(type => displayText(locale, damageTypeWord(type, locale))).join(", ") });
    case "immunity": return t("Damage immunity: {list}", { list: effect.types.map(type => displayText(locale, damageTypeWord(type, locale))).join(", ") });
    case "condition_immunity": return t("Condition immunity: {list}", { list: effect.conditions.map(word => displayText(locale, word[0].toUpperCase() + word.slice(1))).join(", ") });
    case "spell_attack_bonus": return effect.amount === "named" ? t("Spell attacks: the bonus in the item's name") : t("Spell attacks: {bonus}", { bonus: signed(effect.amount) });
    case "spell_dc_bonus": return t("Spell save DC: {bonus}", { bonus: signed(effect.amount) });
    case "spell_save_advantage": return t("Advantage on saving throws against spells");
    case "speed": return t("{mode}: {speed}", { mode: t(effect.mode), speed: effect.feet === "walk" ? t("equal to walking speed") : t("{feet} ft", { feet: effect.feet }) });
    case "weapon_rider": {
      const parts = [t("Weapons: {list}", { list: effect.weapons.map(name => contentName("weapons", name, locale)).join(", ") })];
      if (effect.proficient) parts.push(t("Proficiency"));
      if (effect.unarmed) parts.push(t("Unarmed strike: {dice} {type}", { dice: `1${effect.unarmed.die}`, type: damageTypeWord(effect.unarmed.damageType, locale) }));
      if (effect.attack) parts.push(t("Attack rolls: {bonus}", { bonus: signed(effect.attack) }));
      if (effect.damage) parts.push(t("Damage: {bonus}", { bonus: signed(effect.damage) }));
      if (effect.ranged) parts.push(t("Ranged attacks only"));
      return parts.join(", ");
    }
  }
}

// ItemSheet's generated facts only, never its free description or name.
export function itemSystemText(value: string, locale: Locale): string {
  if (locale !== "ru" || !value) return value;
  if (value === "Value") return translate(locale, value, { context: "item.cost-label" });
  const exact = displayText(locale, value);
  if (exact !== value) return exact;
  const weight = /^(\d+(?:[./]\d+)?)\s*lb\.?$/i.exec(value);
  if (weight) return translate(locale, "{amount} lb", { amount: weight[1] });
  const distance = /^(\+?\d+(?:\/\d+)?)\s*ft\.?$/i.exec(value);
  if (distance) return translate(locale, "{feet} ft", { feet: distance[1] });
  if (/^\d+(?:\.\d+)?\s*(?:gp|sp|cp|ep|pp)(?:\s+\d+(?:\.\d+)?\s*(?:gp|sp|cp|ep|pp))*$/i.test(value)) {
    const copper = packCostCopper(value);
    if (copper !== null) return formatPrice(copper, " ", locale);
  }
  const ac = /^(\d+) \+ (Dex|Con|Wis)(?: \(max (\d+)\))?$/i.exec(value);
  if (ac) return translate(locale, ac[3] ? "{base} + {ability} (max {cap})" : "{base} + {ability}", { base: ac[1], ability: translate(locale, ac[2].toUpperCase()), cap: ac[3] ?? "" });
  const cap = /^Add your Dexterity modifier, up to \+(\d+)\.$/.exec(value);
  if (cap) return translate(locale, "Add your Dexterity modifier, up to +{cap}.", { cap: cap[1] });
  const strength = /^Needs (\d+); below that, your speed drops by 10 feet while wearing it\.$/.exec(value);
  if (strength) return translate(locale, "Needs {strength}; below that, your speed drops by 10 feet while wearing it.", { strength: strength[1] });
  const bonus = /^\+(\d+) (magic|weapon)$/.exec(value);
  if (bonus) return translate(locale, bonus[2] === "magic" ? "+{bonus} magic" : "+{bonus} weapon", { bonus: bonus[1] });
  const attack = /^Adds (\d+) to attack and damage rolls\.$/.exec(value);
  if (attack) return translate(locale, "Adds {bonus} to attack and damage rolls.", { bonus: attack[1] });
  return value;
}

// Display only: the controls keep their original tag, rarity and slot IDs.
export function itemTagLabel(value: string, locale: Locale): string {
  return (ITEM_TAGS as readonly string[]).includes(value.replace(/ /g, "_"))
    ? translate(locale, value.replace(/_/g, " "), { context: "item.tag" })
    : value;
}

export function itemRarityLabel(value: string, locale: Locale): string {
  return value === "" || (RARITIES as readonly string[]).includes(value)
    ? translate(locale, value || "mundane", { context: "item.rarity" })
    : value;
}

export function wornPlaceLabel(value: WornPlace, locale: Locale): string {
  return translate(locale, WORN_PLACE_LABELS[value], { context: "item.worn-place" });
}

export function wornPlaceEntries(locale: Locale) {
  return WORN_PLACES.map(value => ({ name: wornPlaceLabel(value, locale), blurb: translate(locale, WORN_PLACE_BLURBS[value]) }));
}
