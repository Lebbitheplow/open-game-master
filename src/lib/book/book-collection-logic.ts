import { clearanceOf, type ExportEntry } from "../entry-export/export-entry-logic.ts";
import { compareNames } from "../language/text-logic.ts";
import { collectionOf, entryCredit } from "./book-entry-logic.ts";
import type { AdventureBook } from "./book-model.ts";
import { statBlockOf } from "./book-statblock-logic.ts";

// The ticked shelf entries as a book: creatures with their whole block and
// what was written about them, then every other kind under its own heading.
// An entry with no known licence stays out, as it does of every export.
export function collectionBook(entries: ExportEntry[], about: { title: string; author: string }): AdventureBook {
  const cleared = entries.filter((entry) => clearanceOf(entry).ok);
  const creatures = cleared
    .flatMap((entry) =>
      entry.kind === "monster" && entry.monster
        ? [{ ...statBlockOf(entry.name, entry.monster.stats), lore: typeof entry.data.desc === "string" ? entry.data.desc : "", credit: entryCredit(entry.name, entry.data) }]
        : [],
    )
    .sort((a, b) => compareNames(a.name, b.name));
  return collectionOf(cleared.filter((entry) => entry.kind !== "monster"), creatures, about);
}
