import { displayText } from "./display";
import { translate, type Locale } from "./translate";

// Only the realms API's error field enters here. No realm names, lore,
// narration, saved rows or engine replies are rewritten.
export function realmErrorDisplay(error: string, locale: Locale): string {
  if (locale !== "ru") return error;
  const duplicate = /^There is already a realm called ([\s\S]+)\.$/.exec(error);
  if (duplicate) return translate(locale, "There is already a realm called {name}.", { name: duplicate[1] });
  const occupied = /^(\d+) place\(s\) still lie in it; move them to another realm first\.$/.exec(error);
  if (occupied) return translate(locale, "{count} place(s) still lie in it; move them to another realm first.", { count: occupied[1] });
  return displayText(locale, error);
}
