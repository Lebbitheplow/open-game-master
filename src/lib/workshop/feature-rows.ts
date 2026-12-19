// The class and subclass features the browser's own tables do not carry, for
// the workshop's "Borrow a feature" box (src/app/workshop/homebrew/
// BorrowFeature.tsx). The box searches the SRD's twelve classes and their
// subclasses in the browser (class-feature-catalog.ts) and was that list and
// nothing else, so a GM looking for a Netrunner's feature, a Tome of Heroes
// subclass's or one of their own found nothing. These are the rest:
//
//   - the bundled classes past the twelve (the artificer and each setting's
//     classes) with their subclasses, whose rules text is kept out of the
//     browser (src/lib/classes/feature-text-all.ts);
//   - the subclasses only the content pack has, read from their prose as a
//     copy reads them (catalog-mechanics.ts archetypeMechanicsOf);
//   - the table's own workshop classes and subclasses.
//
// Asked for with GET /api/content/features?q=, which an older host answers
// with a 404 (capabilities.ts featureSearch).

import { listArchetypes, listClasses } from "@/lib/content";
import { listHomebrew } from "@/lib/db/homebrew";
import { workshopClassId } from "@/lib/homebrew/class-data";
import { textKey } from "@/lib/language/text-logic";
import { ALL_CLASSES, findClass } from "@/lib/srd";
import { subclassNamesFor, subclassTableFor } from "@/lib/srd/features";
import { archetypeMechanicsOf } from "@/lib/workshop/catalog-mechanics";
import { bundledClassTable } from "@/lib/workshop/class-catalog";
import { FEATURE_CLASSES, featuresMatching, type CatalogFeature } from "@/lib/workshop/feature-catalog";

export type ServedFeature = Required<Omit<CatalogFeature, "reading">> & Pick<CatalogFeature, "reading">;

type Origin = Pick<ServedFeature, "slug" | "classId" | "className" | "subclass" | "source" | "document">;

// A levels map as a homebrew entry or a copy keeps it ({ "3": [{ n, d }] }),
// as rows. Read defensively: a homebrew entry's data is whatever was saved.
function rowsOf(levels: unknown, origin: Origin): ServedFeature[] {
  if (!levels || typeof levels !== "object") {
    return [];
  }
  const out: ServedFeature[] = [];
  for (const [key, features] of Object.entries(levels as Record<string, unknown>)) {
    const level = Math.min(20, Math.max(1, Math.trunc(Number(key)) || 1));
    for (const feature of Array.isArray(features) ? features : []) {
      const name = String((feature as { n?: unknown })?.n ?? "").trim();
      if (name) {
        out.push({ ...origin, slug: `${origin.slug}/${level}/${name}`, level, name, text: String((feature as { d?: unknown })?.d ?? "") });
      }
    }
  }
  return out;
}

const BROWSER_HAS = new Set<string>(FEATURE_CLASSES);

let bundled: ServedFeature[] | null = null;

// The bundled classes past the twelve, and their subclasses.
function bundledRows(): ServedFeature[] {
  if (bundled) {
    return bundled;
  }
  const out: ServedFeature[] = [];
  for (const klass of ALL_CLASSES) {
    if (BROWSER_HAS.has(klass.id)) {
      continue;
    }
    const origin: Origin = {
      slug: `bundled:${klass.id}`,
      classId: klass.id,
      className: klass.name,
      subclass: "",
      source: "bundled",
      // None of them is the SRD's: each ships with the app.
      document: "Open Game Master",
    };
    out.push(...rowsOf(bundledClassTable(klass.id)?.levels, origin));
    for (const subclass of subclassNamesFor(klass.id)) {
      const table = archetypeMechanicsOf({ name: subclass, source: "bundled", data: { desc: "" } }, klass.id);
      out.push(...rowsOf(table?.levels, { ...origin, slug: `${origin.slug}/${subclass}`, subclass }));
    }
  }
  bundled = out;
  return out;
}

// The subclasses the pack has and the bundled tables do not. One the tables
// carry is the browser's (the twelve) or bundledRows' already, under the
// names the engines run.
function packRows(): ServedFeature[] {
  const packClasses = listClasses({ unoffered: true, limit: 200 }).filter((row) => row.source === "open5e");
  const names = new Map(packClasses.map((row) => [row.slug, row.name]));
  const out: ServedFeature[] = [];
  for (const classId of new Set([...ALL_CLASSES.map((klass) => klass.id), ...names.keys()])) {
    for (const row of listArchetypes(classId, { unoffered: true, limit: 200 })) {
      if (row.source !== "open5e" || subclassTableFor(classId, row.name)) {
        continue;
      }
      out.push(
        ...rowsOf(archetypeMechanicsOf(row, classId)?.levels, {
          slug: `open5e:${row.slug}`,
          classId,
          className: findClass(classId)?.name ?? names.get(classId) ?? classId,
          subclass: row.name,
          source: "open5e",
          document: row.document ?? "",
        }),
      );
    }
  }
  return out;
}

// The workshop classes and subclasses of the people whose shelves count
// (src/lib/content/scope.ts), one entry a name as every picker lists them.
function homebrewRows(userIds: string[]): ServedFeature[] {
  const authors = [...new Set(userIds.filter(Boolean))];
  const classes = authors.flatMap((author) => listHomebrew(author, "class"));
  const classNames = new Map(classes.map((entry) => [workshopClassId(entry.id), entry.name]));
  const out: ServedFeature[] = [];
  const seen = new Set<string>();
  const once = (kind: string, name: string) => {
    const key = `${kind}/${textKey(name)}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  };
  for (const entry of classes) {
    if (once("class", entry.name)) {
      out.push(
        ...rowsOf(entry.data.levels, {
          slug: `homebrew:${entry.id}`,
          classId: workshopClassId(entry.id),
          className: entry.name,
          subclass: "",
          source: "homebrew",
          document: "Homebrew",
        }),
      );
    }
  }
  for (const entry of authors.flatMap((author) => listHomebrew(author, "archetype"))) {
    if (once("archetype", entry.name)) {
      const classId = String(entry.data.classSlug ?? "");
      out.push(
        ...rowsOf(entry.data.levels, {
          slug: `homebrew:${entry.id}`,
          classId,
          className: classNames.get(classId) ?? findClass(classId)?.name ?? classId,
          subclass: entry.name,
          source: "homebrew",
          document: "Homebrew",
        }),
      );
    }
  }
  return out;
}

const MAX_ROWS = 200;

// What the typed words find among them, the nearest first, the table's own
// ahead of a book's where they are as near. Nothing until two letters are
// typed, as the box itself waits.
export function servedFeatures(options: { userIds: string[]; q: string; limit?: number }): ServedFeature[] {
  if (textKey(options.q).length < 2) {
    return [];
  }
  const limit = Math.min(Math.max(options.limit ?? MAX_ROWS, 1), MAX_ROWS);
  return featuresMatching([...homebrewRows(options.userIds), ...bundledRows(), ...packRows()], options.q).slice(0, limit);
}
