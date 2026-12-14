"use client";

import { useLocale } from "@/lib/locale";
import { displayText } from "@/lib/i18n/display";
import { translate } from "@/lib/i18n/translate";

// A client leaf also renders during SSR under LocaleProvider, keeping the
// source literal intact in server components and in the two older locales.
export function LocalizedText({ children, context }: { children: string; context?: string }) {
  const locale = useLocale();
  const text = locale === "ru" && context ? translate(locale, children.trim(), { context }) : displayText(locale, children);
  // JSX used to decode these entities before rendering the source literal.
  // Keep the raw spelling for the translation lookup, then decode for React.
  const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", middot: "·", mdash: "—", ndash: "–", hellip: "…", lsaquo: "‹", rsaquo: "›" };
  return <>{text.replace(/&([a-z]+|#\d+);/g, (entity, name: string) => {
    if (name.startsWith("#")) {
      const code = Number(name.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    }
    return entities[name] ?? entity;
  })}</>;
}

export function useDisplayT() {
  const locale = useLocale();
  return (english: string) => displayText(locale, english);
}
