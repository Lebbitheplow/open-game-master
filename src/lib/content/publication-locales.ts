// The client uses this list to avoid fetching translations a language
// does not ship. Loaders stay server-side in publication-catalogs.ts.
export const publicationLocales = ["ru", "zh"] as const;
export type PublicationLocale = (typeof publicationLocales)[number];
export function hasPublicationCatalog(locale: string): locale is PublicationLocale {
  return publicationLocales.some(code => code === locale);
}

// Partial catalogs should not turn an unrelated card into a network lookup.
const partial: Partial<Record<PublicationLocale, readonly string[]>> = {
  zh: ["archetypes", "backgrounds", "classes", "conditions", "feats", "items", "monsters", "races", "spells"],
};
export function hasPublicationKind(locale: string, kind: string): boolean {
  return hasPublicationCatalog(locale) && (partial[locale]?.includes(kind) ?? true);
}
