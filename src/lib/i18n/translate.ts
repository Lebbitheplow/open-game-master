// The interface's languages. English is the source every string is written
// in; the others are catalogs keyed by the English (fr.json, es.json,
// de.json, ru.json, zh.json, tr.json).
const LOCALES = ["en", "fr", "es", "de", "ru", "zh", "tr"] as const;
export type Locale = (typeof LOCALES)[number];

export function isLocale(raw: unknown): raw is Locale {
  return typeof raw === "string" && (LOCALES as readonly string[]).includes(raw);
}

// The languages whose catalogs and name tables carry the character builder's
// own lines (play lines, spell desk sums, class and feature names). Spanish
// and German carry only a few of the same English keys for other screens, so
// there the builder would mix the two languages in one line or list ("Se
// juega como Wizard", a German label before an English sum); it keeps its
// English until their catalogs carry these lines too.
export function builderSpeaks(locale: Locale): boolean {
  return locale === "ru" || locale === "fr" || locale === "zh" || locale === "tr";
}

export type TranslateVars = Record<string, string | number> & {
  context?: string;
};

export type RussianPluralForm = "one" | "few" | "many" | "other";
type Catalog = {
  messages: Record<string, string>;
  contexts: Record<string, Record<string, string>>;
  plurals: Record<string, [string, string] | [string, string, string, string] | Record<RussianPluralForm, string>>;
};

// The French catalog is about 1 MB of JSON (340 KiB gzip). Imported here it
// rode in the first load of every page, French reader or not (the shared
// LocaleApplier and every useT pull this module in). It is installed
// instead: on the server at start (fr-catalog.ts, from instrumentation.ts,
// the root layout and request-locale.ts), in a browser on demand when the
// reader's language is French (catalog-loader.ts, its own chunk). Until a
// catalog is installed its locale reads English, the source. The store sits
// on globalThis so the server's module layers (route, page, SSR) share one.
const STORE = "__odmI18nCatalogs";

function catalogs(): Partial<Record<Locale, Catalog>> {
  const holder = globalThis as typeof globalThis & { [STORE]?: Partial<Record<Locale, Catalog>> };
  holder[STORE] ??= {};
  return holder[STORE];
}

export function installCatalog(locale: Locale, catalog: unknown): void {
  if (locale !== "en") {
    catalogs()[locale] = catalog as Catalog;
  }
}

// English is the source and needs no catalog.
export function catalogInstalled(locale: Locale): boolean {
  return locale === "en" || Boolean(catalogs()[locale]);
}

export function interpolate(template: string, vars?: TranslateVars): string {
  if (!vars) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name) => {
    if (name === "context") return match;
    return name in vars ? String(vars[name]) : match;
  });
}

// Gettext-style translation: English is the key and fallback.
// When `vars.context` is given and an override exists in `contexts`,
// that disambiguated French string wins over the default entry.
export function translate(locale: Locale, english: string, vars?: TranslateVars): string {
  let text = english;
  const catalog = locale !== "en" ? catalogs()[locale] : undefined;
  if (catalog) {
    // Some older UI counters carry a single opaque message key and count.
    // Their Russian catalog entry still needs all four grammatical forms.
    if (locale === "ru" && typeof vars?.count === "number" && catalog.plurals[`${english}\0${english}`]) {
      return translatePlural(locale, english, english, { ...vars, count: vars.count });
    }
    const ctx = vars?.context;
    const ctxMatch = ctx ? catalog.contexts[english]?.[ctx] : undefined;
    text = ctxMatch ?? catalog.messages[english] ?? english;
  }
  return interpolate(text, vars);
}

// Game data needs an exact domain entry. A component named "Save" must not
// become the unrelated Save button when its material context has no entry.
// Ordinary UI translate() deliberately keeps its existing fallback behavior.
export function translateContext(locale: Locale, english: string, context: string, vars?: TranslateVars): string {
  const text = locale === "en" ? english : catalogs()[locale]?.contexts[english]?.[context] ?? english;
  return interpolate(text, vars);
}

export function russianPluralForm(count: number): RussianPluralForm {
  if (!Number.isFinite(count) || !Number.isInteger(count)) return "other";
  const n = Math.abs(count);
  if (n % 10 === 1 && n % 100 !== 11) return "one";
  if (n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14)) return "few";
  return "many";
}

export function translatePlural(
  locale: Locale,
  englishOne: string,
  englishOther: string,
  vars: TranslateVars & { count: number },
): string {
  const isOne = locale === "fr" ? vars.count <= 1 : vars.count === 1;
  const catalog = locale !== "en" ? catalogs()[locale] : undefined;
  if (catalog) {
    const pair = catalog.plurals[`${englishOne}\0${englishOther}`];
    if (pair) {
      if (locale === "ru" && !Array.isArray(pair)) return interpolate(pair[russianPluralForm(vars.count)], vars);
      if (!Array.isArray(pair)) return interpolate(isOne ? englishOne : englishOther, vars);
      if (locale === "ru" && pair.length === 4) {
        const category = new Intl.PluralRules("ru").select(vars.count);
        const index = category === "one" ? 0 : category === "few" ? 1 : category === "many" ? 2 : 3;
        return interpolate(pair[index], vars);
      }
      return interpolate(isOne ? pair[0] : pair[1], vars);
    }
  }
  return interpolate(isOne ? englishOne : englishOther, vars);
}
