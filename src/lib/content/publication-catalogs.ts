import { hasPublicationCatalog, type PublicationLocale } from "./publication-locales";
import { publicationReaders } from "./published-text";
import { russianEntries, russianEntry, russianFeatures } from "./russian-text";

const catalogs: Record<PublicationLocale, ReturnType<typeof publicationReaders>> = {
  ru: { entry: russianEntry, entries: russianEntries, features: russianFeatures },
  zh: publicationReaders({
    archetypes: () => import("./reading-zh/archetypes.json"),
    backgrounds: () => import("./reading-zh/backgrounds.json"),
    classes: () => import("./reading-zh/classes.json"),
    conditions: () => import("./reading-zh/conditions.json"),
    feats: () => import("./reading-zh/feats.json"),
    items: () => import("./reading-zh/items.json"),
    monsters: () => import("./reading-zh/monsters.json"),
    races: () => import("./reading-zh/races.json"),
    spells: () => import("./reading-zh/spells.json"),
  }, { preserveMonsterData: true }),
};

export function publicationCatalog(locale: string) {
  return hasPublicationCatalog(locale) ? catalogs[locale] : undefined;
}
