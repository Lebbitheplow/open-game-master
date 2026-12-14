import { contentName, classFeatureName } from "@/lib/content/names";
import { displayText } from "./display";
import { translate, type Locale } from "./translate";
import { ruTables } from "./ru-tables";
import { ALL_CLASSES } from "@/lib/srd";
let sourceNames: Record<string, string> | undefined;
let foldedNames = new Map<string, string>();
let featureNames: Record<string, string> | undefined;
const unambiguousFeatures = new Map<string, string>();

export function classHealthText(text: string, locale: Locale): string {
  const match = /^(Very low|Low|Medium|High|Very high) HP(,\s*d\d+)?$/i.exec(text.trim());
  if (!match) return text;
  const key = `${match[1][0].toUpperCase()}${match[1].slice(1).toLowerCase()} HP`;
  return `${translate(locale, key)}${match[2] ?? ""}`;
}

// A language label never becomes a saved proficiency value. The contextual
// lookup also keeps Common distinct from the item rarity of the same name.
export function languageName(name: string, locale: Locale): string {
  return locale === "ru" ? translate(locale, name, { context: "character.language" }) : name;
}

// Shared by feature chips, command previews and condition labels. The class
// resolves homonyms; an unknown author-defined name remains as written.
export function abilityDisplayName(name: string, locale: Locale, classId?: string): string {
  if (classId) return classFeatureName(classId, name, locale);
  const exact = displayText(locale, name);
  if (locale !== "ru" || exact !== name) return exact;
  const key = name.trim().toLowerCase();
  // Engine effects use lowercase spellings, while feature definitions use
  // title case. Only exact registered spellings participate in this bridge.
  const source = ruTables()?.display;
  if (source !== sourceNames) {
    sourceNames = source;
    foldedNames = new Map(Object.entries(source ?? {}).map(([en, ru]) => [en.toLowerCase(), ru]));
  }
  const folded = foldedNames.get(key);
  if (folded) return folded;
  const features = ruTables()?.names.classFeatures;
  if (features !== featureNames) {
    featureNames = features;
    unambiguousFeatures.clear();
  }
  if (!unambiguousFeatures.has(name)) {
    // Command previews have a canonical feature name but often no class.
    // Use the existing class glossary only when every match agrees.
    const matches = new Set(ALL_CLASSES.map(row => classFeatureName(row.id, name, locale)).filter(value => value !== name));
    unambiguousFeatures.set(name, matches.size === 1 ? [...matches][0] : name);
  }
  return unambiguousFeatures.get(name)!;
}

export function abilityOptionName(value: string, locale: Locale): string {
  if (locale !== "ru") return value;
  const canonical = ({ attack: "Attack", check: "Check", save: "Save" } as Record<string, string>)[value.toLowerCase()];
  return canonical ? translate(locale, canonical, { context: "ability.option" }) : abilityDisplayName(value, locale);
}

export function spellTileName(tile: { name: string; label?: string; homebrew?: boolean }, locale: Locale): string {
  if (tile.homebrew || (tile.label && tile.label !== tile.name)) return tile.label ?? tile.name;
  return contentName("spells", tile.name, locale);
}

// Legacy join notes contain idWords(race) + idWords(class), without ids.
// Translate only a complete known pair; an unknown author's identity cannot
// safely be split by guessing that its last word is a class.
export function joinedIdentityName(raw: string, locale: Locale): string {
  if (locale !== "ru") return raw;
  const names = ruTables()?.names;
  if (!names) return raw;
  const words = (value: string) => value.trim().toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ");
  const key = words(raw);
  const classes = ALL_CLASSES.map(row => [row.id, contentName("classes", row.name, locale)] as const).sort(([a], [b]) => b.length - a.length);
  const species = Object.entries(names.species ?? {});
  for (const [classId, classLabel] of classes) {
    const suffix = ` ${words(classId)}`;
    if (!key.endsWith(suffix)) continue;
    const race = key.slice(0, -suffix.length);
    const known = species.find(([id]) => words(id) === race);
    if (known) return `${known[1]}, ${classLabel}`;
  }
  return raw;
}
