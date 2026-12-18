import { hasPublicationCatalog, type PublicationLocale } from "./publication-locales";
import type { publicationReaders } from "./published-text";
import { russianEntries, russianEntry, russianFeatures } from "./russian-text";

const catalogs: Record<PublicationLocale, ReturnType<typeof publicationReaders>> = {
  ru: { entry: russianEntry, entries: russianEntries, features: russianFeatures },
};

export function publicationCatalog(locale: string) {
  return hasPublicationCatalog(locale) ? catalogs[locale] : undefined;
}
