import { hasPlural, type Locale, type TranslateVars } from "@/lib/i18n/translate";
import { pluralOf } from "@/lib/messages-logic";

// The choice label is assembled from toolChoiceOf's closed categories.
// Keep the original sentence in catalogs without these noun forms.
export function countedTools(
  t: ((key: string, vars?: TranslateVars) => string) & { locale?: Locale },
  label: string,
  count: number,
): string | null {
  const tp = pluralOf(t);
  const parts: string[] = [];
  for (const kind of label.split(" or ")) {
    const [one, other] = kind === "artisan's tools"
      ? ["{count} set of artisan's tools", "{count} sets of artisan's tools"]
      : [`{count} ${kind}`, `{count} ${kind}s`];
    if (!t.locale || !hasPlural(t.locale, one, other)) return null;
    parts.push(tp(one, other, { count }));
  }
  return parts.join(` ${t("or")} `);
}
