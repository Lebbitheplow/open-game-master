// The text of a carried magic item, whole: what the book, the content pack or
// the workshop wrote of it. GAME STATE's line for an item is a summary of it
// (src/lib/dm/item-summary.ts), and the summary was once all the GM had: asked
// what Agile Armor does for Dexterity, it answered from the first sentence of
// three that the armor changes nothing (issue 1668). What reads it whole is
// named-rules.ts.
import { searchItems } from "@/lib/content";
import { rowEntryFinder } from "@/lib/db/homebrew";
import { textKey } from "@/lib/language/text-logic";
import { bundledItemRows } from "@/lib/rulebook/catalog-rows";
import type { EquipmentItem } from "@/lib/schemas/sheet";
import { isWorkshopRow, rowName } from "@/lib/srd/item-row";
import { gearDefFor } from "@/lib/srd/magic-gear";
import { matchMagicItem } from "@/lib/srd/magic-items";

export type TextItem = Pick<EquipmentItem, "name" | "slug" | "srdName" | "infusion" | "identified" | "gear">;

// The workshop entry a line is, at the table that carries it. One finder for
// a whole pack, so the workshop is read once.
export type EntryOf = ReturnType<typeof rowEntryFinder>;
export const entriesAt = (campaignId: string): EntryOf => rowEntryFinder(campaignId);

// The pack marks italics with underscores and the book with asterisks; both
// are dropped, as the model reads them as text.
function plain(desc: unknown): string {
  return String(desc ?? "")
    .replace(/(\*+|_+)(?=\S)([^*_]+?)(?<=\S)\1/g, "$2")
    .replace(/[ \t]+/g, " ")
    .trim();
}

// The published row a line is: by its slug, else its whole name, in the
// content pack, else the bundled SRD 5.1 book, so a table with no pack still
// tells the model what a Bag of Holding does. A composite is its entry's: a
// "Flame Tongue Scimitar" is in no book, and Flame Tongue is.
function publishedText(item: TextItem): string {
  const names = new Set([rowName(item), gearDefFor(item)?.name, matchMagicItem(item)?.name].filter((name): name is string => Boolean(name?.trim())));
  for (const name of names) {
    const wanted = textKey(name);
    // By its own name, whatever it needs: the hero holds it already.
    const rows = searchItems({ q: name.trim(), kind: "magic_item", limit: 5, unoffered: true });
    const row =
      rows.find((found) => item.slug && found.slug === item.slug) ??
      rows.find((found) => textKey(found.name) === wanted) ??
      bundledItemRows(name.trim()).find((found) => textKey(found.name) === wanted);
    const text = plain(row?.data?.desc);
    if (text) {
      return text;
    }
  }
  return "";
}

// Whether a row of the magic item table is the SRD's own, whose every number
// the engines apply. Another document's row is read for the common ones (a
// bonus, a base, charges), and the rest of its text is the GM's to run.
let book: Set<string> | null = null;
export function isBookItem(def: { name: string }): boolean {
  book ??= new Set(bundledItemRows().map((page) => textKey(page.name)));
  return book.has(textKey(def.name));
}

// Null for an ordinary item, and for one the party has not identified, whose
// text is its secret. A workshop entry is not the published item it may share
// a name with, so its line reads its entry or nothing.
export function itemText(item: TextItem, entryOf?: EntryOf): string | null {
  if (item.identified === false) {
    return null;
  }
  const published = isWorkshopRow(item) || item.gear ? "" : publishedText(item);
  return published || plain(entryOf?.(item)?.data.desc) || null;
}
