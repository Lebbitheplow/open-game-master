// Only the rule parser's closed category labels are inflected. An author's
// own label and the tool identifiers used to make a pick stay untouched.
import { translate, translatePlural, type Locale } from "./translate";

const CATEGORIES: Record<string, string> = {
  "musical instrument": "musical instruments",
  "artisan's tools": "sets of artisan's tools",
  "gaming set": "gaming sets",
  tool: "tools",
  "replacement tool": "replacement tools",
};

export function toolChoiceLabel(label: string, count: number, locale: Locale): string {
  if (locale !== "ru") return label;
  const parts = label.split(" or ");
  if (!parts.every((part) => Object.hasOwn(CATEGORIES, part))) return label;
  return parts.map((part) => translatePlural(locale, part, CATEGORIES[part], { count }))
    .join(translate(locale, " or "));
}
