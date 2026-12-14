import { ruTables } from "./ru-tables";
import { translate, type Locale } from "./translate";
import { CREATURE_TYPES } from "@/lib/bestiary/creature-type";

// Creature types have their own domain: Giant is not a language or a size.
export function displayCreatureType(locale: Locale, english: string): string {
  const type = english.toLowerCase();
  return locale === "ru" && (CREATURE_TYPES as readonly string[]).includes(type)
    ? translate(locale, type[0].toUpperCase() + type.slice(1), { context: "monster.creature-type" })
    : english;
}

// A school and a like-named spell need different labels (Divination).
// Unknown pack-defined schools keep the author's name.
export function displaySpellSchool(locale: Locale, english: string): string {
  if (locale !== "ru" || !/^(abjuration|conjuration|divination|enchantment|evocation|illusion|necromancy|transmutation)$/i.test(english)) return english;
  return translate(locale, english.toLowerCase(), { context: "spell.school" });
}

// Only callers at a rendering boundary use this overlay. English definitions
// still feed the engines, tools, seeds and network payloads.
export function displayText(locale: Locale, english: string): string {
  if (locale !== "ru" || !english) return english;
  const dictionary = ruTables()?.display;
  const exact = dictionary?.[english];
  if (exact !== undefined) return exact;
  const trimmed = english.trim();
  const trimmedTranslation = dictionary?.[trimmed] ?? translate(locale, trimmed);
  if (trimmed !== english && trimmedTranslation !== trimmed) {
    return english.slice(0, english.indexOf(trimmed)) + trimmedTranslation + english.slice(english.indexOf(trimmed) + trimmed.length);
  }
  const message = translate(locale, english);
  if (message !== english) return message;
  return english.split(/(\n\s*\n)/).map(part => dictionary?.[part] ?? translate(locale, part)).join("");
}
