import { contentName } from "@/lib/content/names";
import { textKey } from "@/lib/language/text-logic";
import { armorDisplayLabel, isWorkshopRow, magicItemBonus, rowName, withoutBonus, type RowItem } from "@/lib/srd/item-row";
import type { Locale } from "@/lib/i18n/translate";

// The table translates a known row carried under that row's own name,
// never a workshop item, a mystery description, or a name a player chose.
// The displayed label is not a lookup key and is never written to the sheet.
export function carriedItemLabel(item: RowItem, locale: Locale): string {
  if (locale === "en") return armorDisplayLabel(item);
  if (item.identified === false || isWorkshopRow(item) || item.gear) return item.name;
  const base = rowName(item);
  if (textKey(base) !== textKey(withoutBonus(item.name))) return item.name;
  const localized = contentName("items", { name: base, slug: item.slug ?? undefined }, locale);
  if (localized === base) return item.name;
  const bonus = magicItemBonus(item.name);
  return bonus ? `${localized} +${bonus}` : localized;
}
