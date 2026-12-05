// "Start from" for a workshop subclass, across classes. The picker
// (src/app/workshop/homebrew/CatalogStart.tsx) searched the subclasses of
// the one class chosen beside it, a fighter's unless the author changed it,
// so "life domain" typed there answered "Nothing in the books matched". With
// anyClass=1 the words typed find a subclass of any class a workshop
// subclass can sit under (the SRD's twelve and the table's own workshop
// classes), and each row says whose it is, so the copy lands under its own
// class.

import { listArchetypes } from "@/lib/content";
import { listHomebrew } from "@/lib/db/homebrew";
import { workshopClassId } from "@/lib/homebrew/class-data";
import { nearestFirst } from "@/lib/language/text-logic";
import { findClass } from "@/lib/srd";
import { bundledArchetypeRows } from "@/lib/workshop/catalog-mechanics";
import { FEATURE_CLASSES } from "@/lib/workshop/feature-catalog";

type Options = { q: string; userIds: string[]; limit?: number; offset?: number; unoffered?: boolean };
type Row = Record<string, unknown> & { slug: string; name: string };

const PER_CLASS = 200;
const DEFAULT_ROWS = 50;

// `first` is the class the picker has chosen: its subclasses lead where
// they are as near. `bundled`: with no content pack, the bundled tables'
// subclasses answer, as they do for one class.
export function archetypesOfAnyClass(options: Options, first: string, bundled: boolean): Row[] {
  const workshop = new Map(
    [...new Set(options.userIds.filter(Boolean))].flatMap((author) => listHomebrew(author, "class")).map((entry) => [workshopClassId(entry.id), entry.name]),
  );
  const classIds = [...new Set([first.trim().toLowerCase(), ...FEATURE_CLASSES, ...workshop.keys()])].filter(
    (id) => workshop.has(id) || (FEATURE_CLASSES as readonly string[]).includes(id),
  );
  const seen = new Set<string>();
  const rows: Row[] = [];
  for (const classSlug of classIds) {
    const className = workshop.get(classSlug) ?? findClass(classSlug)?.name ?? classSlug;
    const found = listArchetypes(classSlug, { ...options, limit: PER_CLASS, offset: 0 }) as unknown as Row[];
    const ofClass = [...found, ...(bundled && !workshop.has(classSlug) ? (bundledArchetypeRows(classSlug, options.q, found) as Row[]) : [])];
    for (const row of ofClass) {
      // An entry that names no class of its own is listed under every class;
      // here it is one row, under the first.
      if (!seen.has(row.slug)) {
        seen.add(row.slug);
        rows.push({ ...row, classSlug, className });
      }
    }
  }
  const offset = Math.max(options.offset ?? 0, 0);
  const limit = Math.min(Math.max(options.limit ?? DEFAULT_ROWS, 1), PER_CLASS);
  return nearestFirst(rows, options.q, (row) => [row.name]).slice(offset, offset + limit);
}
