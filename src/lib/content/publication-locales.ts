// The client uses this list to avoid fetching translations a language
// does not ship. Loaders stay server-side in publication-catalogs.ts.
export const publicationLocales = ["ru"] as const;
export type PublicationLocale = (typeof publicationLocales)[number];
export function hasPublicationCatalog(locale: string): locale is PublicationLocale {
  return publicationLocales.some(code => code === locale);
}
