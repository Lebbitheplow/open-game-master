import type { Need } from "@/lib/content/needs-logic";
import { displayCreatureType, displaySpellSchool } from "./display";
import { itemRarityLabel, itemSystemText } from "./item-display-logic";
import { needsDisplayLabel } from "./needs-display-logic";
import { translate, type Locale } from "./translate";
import missingDescriptions from "./published-missing-descriptions.json";
import { ruTables } from "./ru-tables";
import { normalizeRulesText } from "@/lib/help/rules-text";

type ReferenceIdentity = {
  source?: string;
  slug?: string;
  name?: string;
  documentSlug?: string;
  data?: Record<string, unknown>;
};

// The pinned publication supplies the literal string "False" for these
// absent descriptions. It is not prose and is not a global translation key.
// Exact provenance and the original field are required; real replacement
// text and author copies remain readable verbatim.
export function referenceDescriptionText(kind: string, entry: ReferenceIdentity | undefined, english: string | null, locale: Locale): string | null {
  // The raw field and the assembled reader can differ only in Markdown
  // normalization. Require the exact publication, name, slug and original
  // field before projecting either spelling. An edited author copy stays
  // literal even if it retained the original creature's name or slug.
  if (locale === "ru" && kind === "monsters" && entry?.source === "open5e" && entry.slug && entry.documentSlug) {
    const known = ruTables()?.creatureDescriptions?.[`${entry.documentSlug}:${entry.slug}`];
    if (known && known.sourceName === entry.name && known.documentSlug === entry.documentSlug && known.slug === entry.slug) {
      const recovery = known.sourceRecovery;
      const sourceData = entry.data;
      // Some exports lose or misplace source prose. Require every reviewed
      // field and an exact raw/assembled source input before restoring it.
      if (recovery && sourceData && (sourceData.desc ?? null) === recovery.description
        && (english === recovery.reader || (typeof english === "string" && recovery.additionalReaders?.includes(english)))
        && Object.keys(recovery.fields).length > 0
        && Object.entries(recovery.fields).every(([key, value]) => Object.hasOwn(sourceData, key)
          && JSON.stringify(sourceData[key]) === JSON.stringify(value))) return known.russian;
      if (!recovery && entry.data?.desc === known.english
        && (english === known.english || english === normalizeRulesText(known.english))) return known.russian;
    }
  }

  if (locale === "ru" && kind === "monsters" && entry?.source === "open5e"
    && entry.documentSlug === missingDescriptions.documentSlug && entry.slug
    && (missingDescriptions.names as Record<string, string>)[entry.slug] === entry.name
    && entry.data?.desc === missingDescriptions.rawValue && english === missingDescriptions.rawValue) {
    return translate(locale, "No description in the source.");
  }
  return english;
}

// Receives typed, engine-generated badges, never an entity's name or prose.
// Foreign locales keep the exact upstream rendering, including source IDs.
export function referenceBadgeText(key: string, english: string, locale: Locale, needs: readonly Need[] = []): string {
  if (locale !== "ru") return english;
  switch (key) {
    case "level": {
      const level = /^level (\d+)$/.exec(english);
      return level ? translate(locale, "level {level}", { level: level[1] }) : english === "cantrip" ? translate(locale, "cantrip") : english;
    }
    case "school": return displaySpellSchool(locale, english);
    case "ritual":
    case "conc": return translate(locale, english);
    case "kind": return ["Weapon", "Armor", "Gear", "Magic item"].includes(english) ? translate(locale, english) : english;
    case "rarity": return itemRarityLabel(english, locale);
    case "cost": return itemSystemText(english, locale);
    case "type": return displayCreatureType(locale, english);
    case "needs": return needsDisplayLabel(needs, locale) ?? english;
    case "source": return english === "homebrew" ? translate(locale, "Homebrew") : english;
    default: return english;
  }
}
