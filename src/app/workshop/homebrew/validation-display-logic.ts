import { workshopOptionLabel, workshopSystemText as commonSystemText } from "@/lib/i18n/workshop-display-logic";
import { translate, type Locale } from "@/lib/i18n/translate";

// Match only the new normalizers' generated diagnostics. Author text and
// suggested canonical trait headings remain unchanged inside the message.
const templates = [
  'Heals: "{v0}" is not a number or dice the table can roll (5, or 2d4+2).',
  'Heals: "{v0}" never heals anything.',
  'Heals: an item heals {v0} at most on its best roll, and "{v1}" can roll {v2}.',
  '{v0}: a weapon\'s die is a d{v1} at most, and "{v2}" rolls a d{v3}.',
  '{v0} says it resists {v1} damage, but not in a sentence the table reads as always true: pick it under "Add a resistance", or call the trait "{v2}".',
] as const;

const patterns = templates.map((key) => ({
  key,
  pattern: new RegExp(`^${key.split(/\{v\d+\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("([\\s\\S]*?)")}$`),
}));

export function workshopSystemText(text: string, locale: Locale): string {
  if (locale !== "ru") return text;
  for (const { key, pattern } of patterns) {
    const found = pattern.exec(text);
    if (!found) continue;
    const vars = Object.fromEntries(found.slice(1).map((value, index) => [`v${index}`, value]));
    if (key.startsWith("{v0} says")) {
      vars.v1 = vars.v1.split(" and ").map((type) => workshopOptionLabel(type, locale)).join(" и ");
    }
    return translate(locale, key, vars);
  }
  return commonSystemText(text, locale);
}
