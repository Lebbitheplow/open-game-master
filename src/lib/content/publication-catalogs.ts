import { hasPublicationCatalog, type PublicationLocale } from "./publication-locales";
import { publicationReaders } from "./published-text";
import { russianEntries, russianEntry, russianFeatures } from "./russian-text";

const catalogs: Record<PublicationLocale, ReturnType<typeof publicationReaders>> = {
  ru: { entry: russianEntry, entries: russianEntries, features: russianFeatures },
  // Keep literal paths for the bundler. Widen only the TypeScript specifiers:
  // inferring a type for each field in these books exhausts a 4 GiB build
  // worker. PublicationLoaders already treats the imported tables as unknown.
  zh: publicationReaders({
    archetypes: () => import("./reading-zh/archetypes.json" as string),
    backgrounds: () => import("./reading-zh/backgrounds.json" as string),
    classes: () => import("./reading-zh/classes.json" as string),
    conditions: () => import("./reading-zh/conditions.json" as string),
    feats: () => import("./reading-zh/feats.json" as string),
    items: () => import("./reading-zh/items.json" as string),
    monsters: () => import("./reading-zh/monsters.json" as string),
    races: () => import("./reading-zh/races.json" as string),
    spells: () => import("./reading-zh/spells.json" as string),
  }, { preserveMonsterData: true }),
};

export function publicationCatalog(locale: string) {
  return hasPublicationCatalog(locale) ? catalogs[locale] : undefined;
}
