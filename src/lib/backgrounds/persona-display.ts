import { BUNDLED_PERSONA, GENERAL_PERSONA } from "./persona-data";
import { displayText } from "@/lib/i18n/display";
import type { Locale } from "@/lib/i18n/translate";

// Only built-in suggestions have translations. A player's own words and a
// pack's suggestions keep their wording. Picking a translated suggestion
// still submits its original value.
const suggested = new Set([...Object.values(BUNDLED_PERSONA), GENERAL_PERSONA].flatMap(lists => Object.values(lists).flat()));

export function personaSuggestionLabel(text: string, locale: Locale): string {
  return locale === "ru" && suggested.has(text) ? displayText(locale, text) : text;
}
