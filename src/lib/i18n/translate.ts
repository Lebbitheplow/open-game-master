// With its extension: scripts load this module with plain Node (the browser
// seed, the catalog tools), which does not guess one.
import { inMetres, readsMetres } from "./distance.ts";

// The interface's languages. English is the source every string is written
// in; the others are catalogs keyed by the English (fr.json, es.json,
// de.json, zh.json, tr.json, ru.json).
const LOCALES = ["en", "fr", "es", "de", "zh", "tr", "ru"] as const;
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
  return locale === "fr" || locale === "zh" || locale === "tr" || locale === "ru";
}

// The personality picker, sheet and all three help sentences switch
// together. Other builders retain their existing English paragraph.
export function personaSpeaks(locale: Locale): boolean {
  return hasContext(locale, "builder.persona.suggestion") &&
    hasMessage(locale, "A trait, an ideal, a bond and a flaw: four short lines the GM plays your hero by.") &&
    hasMessage(locale, "Pick from the {background}'s suggestions or write your own.") &&
    hasMessage(locale, "Pick from the suggestions or write your own.") &&
    hasMessage(locale, "Leave any of them blank. The party can read these, and you can change them later from your character sheet.");
}

export type TranslateVars = Record<string, string | number> & {
  context?: string;
};

// A plural is a pair, [one, other], or for a language with more forms (Russian
// counts 1, 2-4 and 5-20 differently) its CLDR categories by name.
type PluralForms = [string, string] | Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

type Catalog = {
  messages: Record<string, string>;
  contexts: Record<string, Record<string, string>>;
  plurals: Record<string, PluralForms>;
};

// A catalog is about 1 MB of JSON (340 KiB gzip). Imported here it
// rode in the first load of every page, whatever the reader's language (the
// shared LocaleApplier and every useT pull this module in). It is installed
// instead: on the server at start (fr-catalog.ts, es-catalog.ts and
// de-catalog.ts, from
// instrumentation.ts, the root layout and request-locale.ts), in a browser on
// demand when the reader's language needs it (catalog-loader.ts, its own
// chunk). Until a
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

// Some readers have an existing fallback (a printed label or an entire
// sentence). Prefer it to a partially translated string.
export function hasMessage(locale: Locale | undefined, english: string, context?: string): boolean {
  const catalog = locale && catalogs()[locale];
  if (!catalog) return false;
  return context
    ? Object.hasOwn(catalog.contexts, english) && Object.hasOwn(catalog.contexts[english], context)
    : Object.hasOwn(catalog.messages, english);
}

// Cache by installed catalog, so replacing a catalog cannot leave stale keys.
const senses = new WeakMap<Catalog, Set<string>>();
export function hasContext(locale: Locale | undefined, context: string): boolean {
  const catalog = locale && catalogs()[locale];
  if (!catalog) return false;
  let keys = senses.get(catalog);
  if (!keys) {
    keys = new Set(Object.values(catalog.contexts).flatMap(entry => Object.keys(entry)));
    senses.set(catalog, keys);
  }
  return keys.has(context);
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
// that disambiguated string wins over the default entry.
export function translate(locale: Locale, english: string, vars?: TranslateVars): string {
  const catalog = locale === "en" ? undefined : catalogs()[locale];
  if (catalog) {
    const ctx = vars?.context;
    const text = (ctx ? catalog.contexts[english]?.[ctx] : undefined) ?? catalog.messages[english];
    if (text !== undefined) {
      return interpolate(text, inReadersUnit(locale, english, vars));
    }
  }
  return interpolate(english, vars);
}

// A translated line's distances in the reader's unit (src/lib/i18n/
// distance.ts): metres where the rulebook counts them, read from the
// English key's "{feet} ft". A line the catalog lacks reads English, and
// keeps its feet with it: "9 ft" would be wrong in both.
function inReadersUnit(locale: Locale, english: string, vars?: TranslateVars): TranslateVars | undefined {
  return vars && readsMetres(locale) ? inMetres(locale, english, vars) : vars;
}

// Some persisted choices use the source sentence as their id. Only their
// registered sense may translate them: falling back to an unrelated UI key
// would translate a player's own line such as "Attack" on a personality sheet.
export function translateContext(locale: Locale, english: string, context: string, vars?: TranslateVars): string {
  const text = hasMessage(locale, english, context) ? catalogs()[locale]?.contexts[english][context] : undefined;
  return text === undefined ? english : interpolate(text, inReadersUnit(locale, english, vars));
}

// Which of a pair a count takes: French counts 0 and 1 as one ("0 jour"),
// English, Spanish and German only 1 ("0 days", "0 días", "0 Tage").
function isOne(locale: Locale, count: number): boolean {
  return locale === "fr" ? count <= 1 : count === 1;
}

// Some existing callers already translate a whole sentence. Use a counted
// noun inside it only when the catalog carries that inflection.
export function hasPlural(locale: Locale, one: string, other: string): boolean {
  return Boolean(catalogs()[locale]?.plurals[`${one}\0${other}`]);
}

export function translatePlural(
  locale: Locale,
  englishOne: string,
  englishOther: string,
  vars: TranslateVars & { count: number },
): string {
  const one = isOne(locale, vars.count);
  const catalog = locale === "en" ? undefined : catalogs()[locale];
  if (catalog) {
    const forms = catalog.plurals[`${englishOne}\0${englishOther}`];
    const shown = forms ? (inReadersUnit(locale, englishOther, vars) as typeof vars) : vars;
    if (Array.isArray(forms)) {
      return interpolate(one ? forms[0] : forms[1], shown);
    }
    if (forms) {
      return interpolate(forms[new Intl.PluralRules(locale).select(vars.count)] ?? forms.other, shown);
    }
  }
  return interpolate(one ? englishOne : englishOther, vars);
}
