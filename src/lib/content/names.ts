// An official SRD name in the reader's language, at render time.
//
// The interface's language is client state (src/lib/locale.ts) and the
// server's content routes answer in English, so a name is translated where
// it is displayed: a row's or a stored name is looked up in the official
// French SRD 5.1 names (names-fr.ts, generated from Wizards of the Coast's
// SRD_CC_v5.1_FR.pdf). English is the source and the fallback: a name the
// maps do not carry (a subrace, a homebrew entry, a genre weapon) reads as
// it always did. What reaches the engine, the protocol and the DM's prompts
// stays English: only the words on screen change, the way skillLabel
// (src/lib/srd/index.ts) already works for skills.

import { textKey } from "@/lib/language/text-logic";
import { srdRaceId } from "@/lib/srd/race-id";
import { frTables, nameTables } from "@/lib/i18n/fr-tables";
import { translateContext, translate, type Locale } from "../i18n/translate.ts";

// The tables the maps carry, as the helper's callers name them.
export type FrNamesTable =
  | "spells"
  | "weapons"
  // A creature's attack by its name ("Bite"), as its stat block has it: read
  // only for a roll's creature action (src/lib/roll-words.ts).
  | "actions"
  | "armor"
  | "gear"
  | "magicitems"
  | "conditions"
  | "feats"
  | "species"
  | "backgrounds"
  | "monsters"
  | "classes"
  | "classFeatures"
  | "speciesTraits"
  | "backgroundFeatures"
  | "subclasses"
  | "hazards";

// A content row as the API routes and the library send it, narrowed to the
// fields a name lookup reads.
export type NamedRow = {
  slug?: string;
  name: string;
  source?: string;
};

// Old party notes stored a complete published species/class pair, without
// ids. Only a pair present in both official name tables can be recovered.
export function partyIdentityName(identity: string, locale: Locale): string {
  const names = nameTables(locale);
  const words = (value: string) => value.toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  const key = words(identity);
  for (const [id, label] of Object.entries(names?.classes ?? {}).sort(([a], [b]) => b.length - a.length)) {
    const suffix = ` ${words(id)}`;
    if (!key.endsWith(suffix)) continue;
    // The species in either word order: "Mountain Dwarf Fighter" meets a
    // table that keys "dwarf-mountain".
    const species = key.slice(0, -suffix.length);
    const orders = [species, ...otherWordOrders(species.replace(/ /g, "-")).map((order) => order.replace(/-/g, " "))];
    const race = orders.map((order) => Object.entries(names?.species ?? {}).find(([id]) => words(id) === order)).find(Boolean);
    if (race) return `${race[1]}, ${label}`;
  }
  return identity;
}

// The gear table is keyed by the SRD gear's gearKey (adventuring-gear.ts):
// the text key with the apostrophes dropped, so "Alchemist's Fire (flask)"
// is "alchemists fire flask". Kept here rather than imported so the helper
// stays light; the two must move together.
function gearKey(name: string): string {
  return textKey(name.replace(/['‘’ʼ´]/g, ""));
}

// A name as the v1 importer writes a slug: lowercase, every run of
// non-letters a hyphen ("Half Elf" is "half-elf", "half_elf" too). The
// tables' own keys are slugs of this shape (spells, monsters, species,
// backgrounds, classes, features, conditions) or the Open5e row slug
// (weapons, armor).
function slugKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

// The canonical form the class-feature, species-trait, background-feature
// and subclass keys are built from, on both sides of the maps: lowercase,
// punctuation deleted (apostrophes, commas, periods, colons, parentheses, as
// a bracket note rides on many a display name), then every run of remaining
// non-alphanumeric characters one hyphen. The generated maps key these
// tables the same way (scripts/build-names-fr.mjs), so a name as it is
// displayed ("Bonus Proficiency (heavy armor)", "Invocation: Agonizing
// Blast") meets the key its table wrote for it.
function canonicalKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/['’,.;:!?()[\]"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// The three crossbows: the app writes "Light Crossbow", Open5e's row slug
// reads "crossbow-light". Every other weapon and armor key is the plain
// slug of the name, so only these three need a bridge.
const WEAPON_KEY_OVERRIDES = new Map<string, string>(
  Object.entries({
    "light-crossbow": "crossbow-light",
    "hand-crossbow": "crossbow-hand",
    "heavy-crossbow": "crossbow-heavy",
  }),
);

// Open5e drops the slash in these spell slugs. The rulebook and displayed
// names use a hyphen, so both forms resolve to the same translation entry.
const SPELL_KEY_OVERRIDES = new Map([
  ["antipathysympathy", "antipathy-sympathy"],
  ["blindnessdeafness", "blindness-deafness"],
  ["enlargereduce", "enlarge-reduce"],
]);

// What a carried item is looked up as: the gear first (a rope, a backpack),
// then the weapon and armor tables (a Mace carried is the weapon), and at
// the end the magic items (an Adamantine Armor or a Bag of Holding, keyed by
// the SRD item slug the rulebook's item pages carry). An item the maps do
// not carry stays English.
const ITEM_TABLES: readonly FrNamesTable[] = ["gear", "weapons", "armor", "magicitems"];

// One table's names, by its key. A Map rather than the generated record
// itself: the lookup stays a data read, not a site the tables' key shape
// has to answer for.
// The tables arrive with the French catalog (src/lib/i18n/fr-tables.ts);
// before they do, every name reads as its English row.
const NONE: Record<string, Record<string, string>> = {};
const frNames = () => frTables()?.names ?? NONE;
const frTranslated = () => frTables()?.translated ?? NONE;

// French reads its two tables (the official names, then our translations);
// any other language reads the one table installed for it, if any.
function lookup(locale: Locale, table: FrNamesTable, key: string): string | null {
  if (!key) {
    return null;
  }
  if (locale !== "fr") {
    const names = nameTables(locale)?.[table];
    const alias = table === "spells" ? SPELL_KEY_OVERRIDES.get(key) : table === "weapons" ? WEAPON_KEY_OVERRIDES.get(key) : undefined;
    return names?.[key] ?? (alias ? names?.[alias] : undefined) ?? null;
  }
  const names = frNames()[table];
  if (names) {
    if (table === "weapons") {
      const overridden = WEAPON_KEY_OVERRIDES.get(key);
      if (overridden && names[overridden]) {
        return names[overridden];
      }
    }
    if (names[key]) {
      return names[key];
    }
  }
  return frTranslated()[table]?.[key] ?? null;
}

// The keys a table tries, in order: a row's own slug first (a third-party
// document may slugify differently, and the row's slug is what its pack
// calls it: the pack's rows are homebrew or a translation the pack made,
// and neither is translated here), then the name as the tables spell it.
function keysFor(table: FrNamesTable, row: NamedRow): string[] {
  if (table === "gear") {
    // A pack row's slug ("alchemists-fire-flask") reads as a gearKey with
    // its hyphens as spaces, so both spellings are tried.
    return [
      gearKey(row.name),
      ...(row.slug ? [slugKey(row.slug).replace(/-/g, " ")] : []),
    ];
  }
  // A table can carry source-neutral aliases for names reused by books.
  // A row's own slug still wins; a stored name need not pick another book's
  // more specific spelling. Other name tables retain their existing lookup.
  return [...(row.slug ? [slugKey(row.slug)] : []), `name:${slugKey(row.name)}`, slugKey(row.name)];
}

// A slug with its last word moved to the front and its first word moved to
// the back: "mountain-dwarf" also reads "dwarf-mountain". The tables spell a
// subrace both ways (French and Russian key the base species first, Turkish
// the displayed order, German and Chinese both), while a sheet stores the id
// in one order and the label in the other. One slug of one word has no other
// order.
function otherWordOrders(slug: string): string[] {
  const words = slug.split("-");
  if (words.length < 2) {
    return [];
  }
  const lastFirst = [words[words.length - 1], ...words.slice(0, -1)].join("-");
  const firstLast = [...words.slice(1), words[0]].join("-");
  return [...new Set([lastFirst, firstLast])].filter((key) => key !== slug);
}

// The keys a table tries once every key in the stored order missed: the same
// slugs in the other word orders. Tried only after a miss, so a name the
// tables carry in its own order reads exactly as before. The gear table keys
// a gearKey, not a slug, and keeps its own lookup.
function swappedKeysFor(table: FrNamesTable, row: NamedRow): string[] {
  if (table === "gear") {
    return [];
  }
  const slugs = [...(row.slug ? [slugKey(row.slug)] : []), slugKey(row.name)];
  return [...new Set(slugs.flatMap(otherWordOrders))];
}

// A language a lineage or background teaches, in the reader's words. Only
// Chinese, Turkish and Russian read it through the catalog: French, Spanish and German showed
// these English names here before Chinese came, and still do.
export function trainingLanguageLabel(language: string, locale: Locale): string {
  if (locale !== "zh" && locale !== "tr" && locale !== "ru") {
    return language;
  }
  const canonical = language.trim().replace(/(^|\s)([a-z])/g, (_, prefix: string, letter: string) => prefix + letter.toUpperCase());
  const label = translate(locale, canonical, { context: "sheet.training.language" });
  return label === canonical ? language : label;
}

// An official name beside its English one. `ref` is a content row (matched
// by its slug, its English name, and never when the row is homebrew) or a
// stored English name (matched by slug or gearKey). `table` is one of the
// maps' tables, or "items" for the sheet's carried gear, which reads gear,
// weapons and armor. Returns the name unchanged unless the locale's map
// carries it.
export function contentName(
  table: FrNamesTable | "items",
  ref: NamedRow | string,
  locale: Locale,
): string {
  const row: NamedRow = typeof ref === "string" ? { name: ref } : ref;
  if ((locale !== "fr" && !nameTables(locale)) || !row.name || (row.source && row.source !== "open5e" && row.source !== "srd" && row.source !== "bundled")) {
    return row.name;
  }
  const tables: readonly FrNamesTable[] = table === "items" ? ITEM_TABLES : [table];
  for (const each of tables) {
    for (const key of keysFor(each, row)) {
      const hit = lookup(locale, each, key);
      if (hit) {
        return hit;
      }
    }
  }
  // Every table missed in the stored word order: a subrace stored as
  // "Mountain Dwarf" meets the "dwarf-mountain" key, in every language.
  for (const each of tables) {
    for (const key of swappedKeysFor(each, row)) {
      const hit = lookup(locale, each, key);
      if (hit) {
        return hit;
      }
    }
  }
  return row.name;
}

// A class feature's name ("Channel Divinity: Turn Undead", "Bonus
// Proficiency (heavy armor)") in the reader's language: the maps key a
// feature by its class and the feature's display name in the canonical form
// ("cleric:bonus-proficiency-heavy-armor"). A feature the class's map does
// not carry (an artificer's, as the French SRD does not print the class, or a
// workshop class's) stays English.
export function classFeatureName(classId: string, featureName: string, locale: Locale): string {
  if (!featureName) {
    return featureName;
  }
  const key = `${classId.trim().toLowerCase()}:${canonicalKey(featureName)}`;
  return (locale === "fr" ? frNames().classFeatures?.[key] : lookup(locale, "classFeatures", key)) ?? featureName;
}

// A species trait line ("Darkvision 60 ft", "Perception proficiency (Keen
// Senses)", "+1 HP per level (Dwarven Toughness)") in the reader's language:
// the maps key a trait by its species and the trait's name
// ("wood-elf:keen-senses"), and the line's name is the whole line, the words
// before a trailing bracket note, or the note itself, whichever the map
// carries. Whatever is not the name rides along untranslated ("60 ft",
// "+1 HP per level"): it is the app's own shorthand, and only the official
// name is translated. A trait the species's map does not carry (the French
// SRD prints the subraces' own traits for some peoples only) stays English.
function localizeTraitTail(tail: string): string {
  return tail
    .replace(/\badv\. vs poison\b/gi, "avant. c/ poison")
    .replace(/\b(\d+)\s*ft\b/gi, "$1 pi")
    .replace(/\blight and medium armor\b/gi, "armures légères et intermédiaires")
    .replace(/\bbattleaxe\b/gi, "hache d’armes")
    .replace(/\bhandaxe\b/gi, "hachette")
    .replace(/\blight hammer\b/gi, "marteau léger")
    .replace(/\bwarhammer\b/gi, "marteau de guerre")
    .replace(/\blongsword\b/gi, "épée longue")
    .replace(/\bshortsword\b/gi, "épée courte")
    .replace(/\blongbow\b/gi, "arc long")
    .replace(/\bshortbow\b/gi, "arc court")
    .replace(/\brapier\b/gi, "rapière");
}

// The species half of a trait key, in the stored word order first and then
// the others: the tables key "mountain-dwarf:stonecunning" while a sheet may
// store the species as "dwarf-mountain".
function speciesKeys(raceId: string): string[] {
  const species = canonicalKey(srdRaceId(raceId));
  return [species, ...otherWordOrders(species)];
}

export function speciesTraitName(raceId: string, traitLine: string, locale: Locale): string {
  if (traitLine && nameTables(locale)?.speciesTraits) {
    const contextual = translateContext(locale, traitLine, "builder.lineage.trait");
    if (contextual !== traitLine) return contextual;
    const traits = nameTables(locale)?.speciesTraits ?? {};
    const label = speciesKeys(raceId).map((species) => traits[`${species}:${canonicalKey(traitLine)}`]).find(Boolean);
    if (label) return label;
  }
  // Chinese reads the trait through its catalog; Spanish and German keep the
  // English line they had (their catalogs carry a few of these keys for
  // other screens, which would translate a handful of traits and not the rest).
  if (locale !== "fr" || !traitLine) {
    return (locale === "zh" || locale === "tr" || locale === "ru") && traitLine ? translate(locale, traitLine, { context: "builder.lineage.trait" }) : traitLine;
  }
  const traits = (frNames().speciesTraits ?? {});
  const extraTraits = frTranslated().speciesTraits ?? {};
  const species = speciesKeys(raceId);
  const carries = (name: string) => {
    for (const each of species) {
      const k = `${each}:${canonicalKey(name)}`;
      const hit = traits[k] ?? extraTraits[k];
      if (hit) return hit;
    }
    return undefined;
  };
  const whole = carries(traitLine);
  if (whole) {
    return whole;
  }
  const bracketed = /\s*\(([^()]*)\)\s*$/.exec(traitLine);
  if (bracketed) {
    const head = traitLine.slice(0, bracketed.index);
    const after = localizeTraitTail(traitLine.slice(bracketed.index));
    const headHit = carries(head);
    if (headHit) {
      return `${headHit}${after}`;
    }
    const noted = carries(bracketed[1]);
    if (noted) {
      return `${head} (${noted})`;
    }
  }
  // A trailing measurement the trait's name does not carry
  // ("Darkvision 60 ft" is "Darkvision").
  const measured = /\s+\d[^)]*$/.exec(traitLine);
  if (measured) {
    const bare = carries(traitLine.slice(0, measured.index));
    if (bare) {
      return `${bare}${localizeTraitTail(traitLine.slice(measured.index))}`;
    }
  }
  return localizeTraitTail(traitLine);
}

// A background's granted feature as the sheet carries it ("Shelter of the
// Faithful (Acolyte)") in the reader's language: the maps key a feature by
// its background and the feature's name ("acolyte:shelter-of-the-faithful"),
// and the background's own name rides along through the backgrounds map. A
// feature the map does not carry (the French SRD prints one background as an
// example) stays English.
export function backgroundFeatureName(featureName: string, locale: Locale): string {
  if (!featureName) {
    return featureName;
  }
  const bracketed = /\s*\(([^()]*)\)\s*$/.exec(featureName);
  if (!bracketed) {
    return featureName;
  }
  const feature = featureName.slice(0, bracketed.index);
  const background = bracketed[1];
  const label = backgroundFeatureLabel(background, feature, locale);
  if (label === feature) {
    return featureName;
  }
  return `${label} (${contentName("backgrounds", background, locale)})`;
}

// A background feature's translated name when the background is already known
// from surrounding context (e.g. BackgroundPanel).
export function backgroundFeatureLabel(backgroundName: string, feature: string, locale: Locale): string {
  if (!feature) {
    return feature;
  }
  const bgKey = `${canonicalKey(backgroundName)}:${canonicalKey(feature)}`;
  return lookup(locale, "backgroundFeatures", bgKey) ?? feature;
}

// A subclass as the sheet stores it ("Life Domain", "life", "Evocation")
// in the reader's language: the maps key a subclass by its class and its
// name, whole or bare ("cleric:life-domain", "cleric:life"). A subclass the
// map does not carry (a workshop or pack archetype) stays as it was stored.
export function subclassName(classId: string, subclass: string, locale: Locale): string {
  if (!subclass) {
    return subclass;
  }
  const key = `${classId.trim().toLowerCase()}:${canonicalKey(subclass)}`;
  return (locale === "fr" ? frNames().subclasses?.[key] : lookup(locale, "subclasses", key)) ?? subclass;
}
