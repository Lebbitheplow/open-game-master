// Pure translation helpers re-exported from the gettext-style runtime in
// src/lib/i18n/translate.ts so existing callers and tests keep working.
import { translate, translatePlural, type Locale, type TranslateVars } from "./i18n/translate.ts";

export { translate, translatePlural, type Locale, type TranslateVars };
export type MessageKey = string;
export type MessageVars = TranslateVars;

export function pluralCategory(locale: Locale, count: number): "one" | "few" | "many" | "other" {
  if (!Number.isFinite(count)) {
    return "other";
  }
  if (locale === "ru") {
    const category = new Intl.PluralRules("ru").select(count);
    return category === "one" || category === "few" || category === "many" ? category : "other";
  }
  return locale === "fr" ? (count <= 1 ? "one" : "other") : count === 1 ? "one" : "other";
}

export function formatMessage(template: string, vars?: MessageVars): string {
  if (!vars) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (slot, key: string) =>
    Object.hasOwn(vars, key) ? String(Reflect.get(vars, key)) : slot,
  );
}

// The BCP 47 tag a locale resolves to, for toLocaleDateString and friends.
// Spanish names no country: its readers are in twenty of them. German
// neither: Germany, Austria and Switzerland write dates the same way.
const LOCALE_TAGS: Record<Locale, string> = { en: "en-US", fr: "fr-FR", es: "es", de: "de", ru: "ru-RU", zh: "zh-Hans", tr: "tr-TR" };

export function localeTag(locale: Locale): string {
  return LOCALE_TAGS[locale];
}

export type PluralTranslator = (
  englishOne: string,
  englishOther: string,
  vars: TranslateVars & { count: number },
) => string;

export function pluralOf(t?: { locale?: Locale } | ((english: string, vars?: TranslateVars) => string)): PluralTranslator {
  const locale = (t as { locale?: Locale } | undefined)?.locale;
  if (locale) {
    return (one, other, vars) => translatePlural(locale, one, other, vars);
  }
  if (typeof t === "function") {
    return (one, other, vars) => t(vars.count === 1 ? one : other, vars);
  }
  return (one, other, vars) => translatePlural("en", one, other, vars);
}
