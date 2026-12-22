import { convertedProvenance, isPrivateProvenance, privateMarkOf, withProvenance, type Licence, type Provenance } from "../provenance/provenance-logic.ts";
import { textKey } from "../language/text-logic.ts";
import { FILE_FORMAT_LABELS, type EntryKind, type FileFormat, type ForeignEntry, type SourceCredit, type TableRow } from "./format-logic.ts";

// What the server made of each entry (src/lib/format-import/review.ts), the
// GM's ticks over them, and the workshop bundle the ticked ones become.
// The bundle is an ordinary one: the import route reads it through the
// same schema and checks as a bundle file (/api/workshops/import), and its
// preview is the same card. Pure.

export type MatchOption = { name: string; detail: string };

export type EntryReview = {
  id: string;
  kind: EntryKind;
  // As it will land: a spell that would take a published spell's name is
  // named "<name> Variant", as the paste names it.
  name: string;
  // One line: "CR 2 aberration", "3rd-level evocation", "rare ring".
  summary: string;
  // Lands as it is; false with `problem` when the server would refuse it.
  ok: boolean;
  problem?: string;
  // The server's notes beside the reader's (format-logic.ts ForeignEntry).
  notes: string[];
  // Ticked to start with: everything that reads, except a 2024 printing of
  // something the SRD 5.1 already has under its name.
  ticked: boolean;
  // Creatures: Match to SRD 5.1, as the paste offers it.
  match?: { suggested: string | null; how: "name" | "guess" | "based" | "none"; options: MatchOption[]; current: string | null };
  // Spells and items: the SRD 5.1 entry of this name.
  published?: string;
  monster?: { stats: unknown; desc: string; extraDamagePerRound: number };
  homebrew?: { kind: Exclude<EntryKind, "monster" | "table">; name: string; data: Record<string, unknown> };
  table?: { name: string; entries: TableRow[] };
};

export const REVIEW_BATCH = 40;

export const KIND_LABELS: Record<EntryKind, { one: string; many: string }> = {
  monster: { one: "creature", many: "Creatures" },
  spell: { one: "spell", many: "Spells" },
  item: { one: "item", many: "Items" },
  feat: { one: "feat", many: "Feats" },
  background: { one: "background", many: "Backgrounds" },
  race: { one: "species", many: "Species" },
  option_pool: { one: "option pool", many: "Option pools" },
  class: { one: "class", many: "Classes" },
  archetype: { one: "subclass", many: "Subclasses" },
  table: { one: "roll table", many: "Roll tables" },
};

// Option pools before the classes that teach them.
export const KIND_ORDER: EntryKind[] = ["monster", "spell", "item", "feat", "background", "race", "option_pool", "class", "archetype", "table"];

// The workshop bundle's own ceilings (bundle-schema.ts BUNDLE_LIMITS) the
// ticks are held to.
export const IMPORT_CEILINGS = { monsters: 1_000, homebrew: 2_000, tables: 200 } as const;

export type ImportedFile = { fileName: string; format: FileFormat; title: string; credits: SourceCredit[] };

// An entry's provenance: converted from the file's format, crediting its
// source's authors, converters, version, address and release, with the
// licence the GM picked (unknown unless they say).
export function entryProvenance(file: ImportedFile, entry: Pick<ForeignEntry, "credit">, licence: Licence, at: string): Provenance {
  const credit = file.credits.find((candidate) => candidate.key === entry.credit);
  return convertedProvenance({
    format: FILE_FORMAT_LABELS[file.format],
    file: file.fileName,
    at,
    licence,
    ...(credit
      ? {
          source: credit.name,
          ...(credit.authors.length ? { authors: credit.authors } : {}),
          ...(credit.url ? { url: credit.url } : {}),
          ...(credit.version ? { version: credit.version } : {}),
          ...(credit.convertedBy.length ? { convertedBy: credit.convertedBy } : {}),
          ...(credit.released ? { released: credit.released } : {}),
        }
      : {}),
  });
}

// What the review route is sent of an entry: what it checks, without the
// reader's own notes, and with the spells the same file brings left out of
// those it looks up (`fileSpells` holds their textKey).
export function reviewRequest(entry: ForeignEntry, fileSpells: Set<string>): Omit<ForeignEntry, "unread" | "notes"> {
  const rest: Partial<ForeignEntry> = { ...entry };
  delete rest.unread;
  delete rest.notes;
  delete rest.refs;
  const spell = (entry.refs?.spell ?? []).filter((name) => !fileSpells.has(textKey(name))).slice(0, 60);
  const creature = (entry.refs?.creature ?? []).slice(0, 60);
  return { ...(rest as Omit<ForeignEntry, "unread" | "notes">), ...(spell.length || creature.length ? { refs: { ...(spell.length ? { spell } : {}), ...(creature.length ? { creature } : {}) } } : {}) };
}

export type BuiltBundle = { bundle: Record<string, unknown>; counts: Record<string, number>; over: string[] };

const cut = (value: string, max: number) => value.slice(0, max);

// The ticked entries as a workshop bundle: creatures and shelf entries with
// their provenance, roll tables as the new workshop's own. Entries past the
// bundle's ceilings are left out and named in `over`.
export function bundleFromReviews(file: ImportedFile, entries: ForeignEntry[], reviews: Map<string, EntryReview>, ticked: Set<string>, licence: Licence, at: string): BuiltBundle {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const monsters: Array<Record<string, unknown>> = [];
  const homebrew: Array<Record<string, unknown>> = [];
  const tables: Array<Record<string, unknown>> = [];
  const over: string[] = [];
  const privateNames: string[] = [];
  for (const [id, review] of reviews) {
    if (!ticked.has(id) || !review.ok) continue;
    const entry = byId.get(id);
    if (!entry) continue;
    const provenance = entryProvenance(file, entry, licence, at);
    if (review.monster) {
      if (monsters.length >= IMPORT_CEILINGS.monsters) {
        over.push(review.name);
        continue;
      }
      monsters.push({ name: cut(review.name, 120), desc: cut(review.monster.desc, 8_000), stats: review.monster.stats, extraDamagePerRound: review.monster.extraDamagePerRound, provenance });
    } else if (review.homebrew) {
      if (homebrew.length >= IMPORT_CEILINGS.homebrew) {
        over.push(review.name);
        continue;
      }
      homebrew.push({ kind: review.homebrew.kind, name: cut(review.homebrew.name, 80), data: withProvenance(review.homebrew.data, provenance) });
    } else if (review.table) {
      if (tables.length >= IMPORT_CEILINGS.tables) {
        over.push(review.name);
        continue;
      }
      tables.push({ name: cut(review.table.name, 120), entries: review.table.entries });
    } else continue;
    if (isPrivateProvenance(provenance)) privateNames.push(review.name);
  }
  const counts = { monsters: monsters.length, homebrew: homebrew.length, tables: tables.length };
  const credit = file.credits.length === 1 ? file.credits[0] : null;
  const what = [
    monsters.length ? `${monsters.length} creature${monsters.length === 1 ? "" : "s"}` : "",
    homebrew.length ? `${homebrew.length} ${homebrew.length === 1 ? "entry" : "entries"} for the shelf` : "",
    tables.length ? `${tables.length} roll table${tables.length === 1 ? "" : "s"}` : "",
  ].filter(Boolean);
  const bundle = {
    kind: "odm.workshop",
    version: 1,
    manifest: {
      name: cut(file.title || file.fileName, 70) || "Imported file",
      blurb: cut(`Converted from ${FILE_FORMAT_LABELS[file.format]}: ${what.join(", ") || "nothing ticked"}.`, 200),
      version: "1.0.0",
      author: cut(credit?.authors.join(", ") ?? "", 80),
      homepage: cut(credit?.url ?? "", 300),
      inspiredBy: cut(`${file.title || file.fileName}, converted from ${file.fileName}${privateNames.length ? " for private use" : ""}`, 200),
      rightsHolder: "",
      shelf: "all",
    },
    monsters,
    homebrew,
    tables,
    // Brought in with no known licence: the new workshop and anything it
    // hands on are its owner's own, as an export marks them.
    privateSource: privateMarkOf(privateNames),
  };
  return { bundle, counts, over };
}
