import type { Locale } from "../i18n/translate.ts";
// The class resources' names and guidance in the reader's language. The map
// itself (class-resources-fr-data.ts, about 6 KiB gzip) is installed with the
// French catalog (src/lib/i18n/fr-tables.ts), so a page in English never
// loads it; until it is in, a French reader sees the stored English def.
// Another language carries them as two of its name tables by resource id
// (classResourceNames, classResourceGuidance: Russian's names-ru.json),
// installed with its catalog the same way.
import { frTables, nameTables } from "@/lib/i18n/fr-tables";


// A resource's display name in the reader's language; null in English or
// when the map does not carry the id, so the caller falls back to the def.
export function resourceDisplayName(id: string, locale: Locale): string | null {
  if (locale !== "fr") {
    return nameTables(locale)?.classResourceNames?.[id] ?? null;
  }
  return frTables()?.resources[id]?.name ?? null;
}

// A resource's guidance line in the reader's language, same fallback.
export function resourceGuidance(id: string, locale: Locale): string | null {
  if (locale !== "fr") {
    return nameTables(locale)?.classResourceGuidance?.[id] ?? null;
  }
  return frTables()?.resources[id]?.guidance ?? null;
}
