// A catalog in the browser, fetched when the reader's language needs it:
// each one is its own chunk, so a reader in English never downloads any
// (translate.ts), nor the French name tables (fr-tables.ts). One fetch per
// locale however many components ask.
import { installRuTables, type PrintedSourceRepair, type PrintedAbilityTranslations } from "./ru-tables.ts";
import { installFrTables, installNameTables } from "./fr-tables.ts";
import { catalogInstalled, installCatalog, type Locale } from "./translate.ts";

const loading = new Map<Locale, Promise<void>>();

// Each language's own chunk. French and German bring their name tables with
// them, installed first: the catalog's arrival is what re-renders.
const FETCH: Record<Locale, () => Promise<unknown>> = {
  en: () => Promise.resolve(null),
  fr: () =>
    Promise.all([
      import("./fr.json"),
      import("../content/names-fr.ts"),
      import("../content/names-fr-translated.ts"),
      import("../srd/class-resources-fr-data.ts"),
    ]).then(([catalog, names, translated, resources]) => {
      installFrTables({ names: names.FR_NAMES_BY_TABLE, translated: translated.FR_TRANSLATED_NAMES_BY_TABLE, resources: resources.RESOURCE_FR });
      return catalog;
    }),
  es: () => import("./es.json"),
  de: () =>
    Promise.all([import("./de.json"), import("../content/names-de.ts")]).then(([catalog, names]) => {
      installNameTables("de", names.DE_NAMES_BY_TABLE);
      return catalog;
    }),
  ru: () => Promise.all([
    import("./ru.json"), import("../content/names-ru.ts"),
    import("../srd/class-resources-ru.json"), import("./ru-display.json"), import("./printed-abilities-ru.json"), import("./spell-material-sources-ru.json"),
    import("./printed-source-repairs-ru.json"), import("./published-creature-descriptions-ru.json"), import("./published-class-source-repairs-ru.json"),
  ]).then(([catalog, names, resources, display, printedAbilities, spellMaterials, printedSourceRepairs, creatureDescriptions, classSourceRepairs]) => {
    installRuTables({ names: names.RU_NAMES_BY_TABLE, translated: {}, resources: resources.default, display: display.default, printedAbilities: printedAbilities.default as PrintedAbilityTranslations, spellMaterials: spellMaterials.default, printedSourceRepairs: printedSourceRepairs.default as PrintedSourceRepair[], creatureDescriptions: creatureDescriptions.default, classSourceRepairs: classSourceRepairs.default });
    return catalog;
  }),
  zh: () => Promise.all([import("./zh.json"), import("../content/names-zh.json")]).then(([catalog, names]) => {
    installNameTables("zh", names.default);
    return catalog;
  }),
  tr: () => Promise.all([import("./tr.json"), import("../content/names-tr.json")]).then(([catalog, names]) => {
    installNameTables("tr", names.default);
    return catalog;
  }),
};

export function loadCatalog(locale: Locale): Promise<void> {
  let pending = loading.get(locale);
  if (pending) {
    return pending;
  }
  if (catalogInstalled(locale)) {
    pending = Promise.resolve();
    loading.set(locale, pending);
    return pending;
  }
  pending = FETCH[locale]()
    .then((catalog) => {
      installCatalog(locale, (catalog as { default?: unknown }).default ?? catalog);
    })
    .catch((error) => {
      // A failed fetch leaves English on screen and lets a later ask retry.
      loading.delete(locale);
      console.error(`[i18n] the ${locale} catalog did not load`, error);
    });
  loading.set(locale, pending);
  return pending;
}
