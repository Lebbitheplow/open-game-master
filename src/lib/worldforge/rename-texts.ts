import { COMPANY_TACTICS_MAX } from "@/lib/worldforge/company";
import { LIMITS, type WorldDoc } from "@/lib/worldforge/model";

// The WorldForge document's own words, one text at a time, for Rename
// everywhere (src/lib/codex/rename.ts). The rename used to stop at the
// records (Cast, places, factions, lore), so an entry's article, a hidden
// truth, a secret, a dated event, a stub and a pin went on saying the old
// name, and the storyteller's world block (src/lib/dm/world-prompt.ts)
// quoted them. Each text is addressed by where it lives ("entries/<ref>",
// "secrets/<id>", "maps/<id>/regions/<id>") and its field, so a change is
// written to that one field and never by a replace over the stored JSON.
// Pure.

export type DocText = {
  // Where the text lives, and which field of that row it is.
  id: string;
  column: string;
  value: string;
  // The row's own name, as a sample line's heading.
  label: string;
  // The longest the field may be (the document's readers cut anything
  // longer): a rename that would outgrow it leaves the text as written.
  max: number;
  // The GM's alone: a hidden truth, the author's notes, a secret, a field
  // marked author only. Changed like any other, quoted only to a seat that
  // may read the storyteller's secrets.
  secret: boolean;
};

const ENTRY_TEXTS = [
  ["article", LIMITS.article, false],
  ["hiddenTruth", LIMITS.note, true],
  ["notes", LIMITS.note, true],
  ["tactics", COMPANY_TACTICS_MAX, true],
] as const;

// The fields of each row kind that hold prose or a name, with their caps
// (the readers in model.ts) and whether the row is the GM's alone.
const ROW_TEXTS: Record<string, { fields: ReadonlyArray<readonly [string, number]>; secret: boolean }> = {
  events: { fields: [["title", LIMITS.name], ["body", LIMITS.note], ["era", 60]], secret: false },
  secrets: { fields: [["title", LIMITS.name], ["notes", LIMITS.note]], secret: true },
  stubs: { fields: [["name", LIMITS.name], ["note", 400]], secret: false },
  maps: { fields: [["name", 80]], secret: false },
  regions: { fields: [["name", 80], ["notes", 400]], secret: false },
  pins: { fields: [["name", 80], ["notes", 400]], secret: false },
  folders: { fields: [["name", 60]], secret: false },
  calendars: { fields: [["name", 80], ["notes", 400]], secret: false },
};

const FIELD_VALUE_MAX = 400;
const FIELD_PREFIX = "fields.";

type Row = Record<string, unknown>;

// The free-text fields a type defines, by id: a pick keeps one of its
// options and a number or a year holds no name, so only these are read.
function textFields(doc: Pick<WorldDoc, "types">): Map<string, { name: string; authorOnly: boolean }> {
  const out = new Map<string, { name: string; authorOnly: boolean }>();
  for (const type of doc.types) {
    for (const field of type.fields) {
      if (field.kind === "text") out.set(field.id, { name: field.name, authorOnly: field.authorOnly });
    }
  }
  return out;
}

// Every text of the document. `names` is each live record's name by its
// ref: an entry whose record is gone is left out, as the world's own view
// drops it.
export function docTexts(doc: WorldDoc, names: ReadonlyMap<string, string>): DocText[] {
  const out: DocText[] = [];
  const add = (id: string, column: string, value: unknown, label: string, max: number, secret: boolean) => {
    if (typeof value === "string" && value) out.push({ id, column, value, label, max, secret });
  };
  const defs = textFields(doc);
  for (const [ref, entry] of Object.entries(doc.entries)) {
    const label = names.get(ref);
    if (label === undefined) continue;
    for (const [column, max, secret] of ENTRY_TEXTS) add(`entries/${ref}`, column, entry[column], label, max, secret);
    for (const [fieldId, value] of Object.entries(entry.fields)) {
      const def = defs.get(fieldId);
      if (def) add(`entries/${ref}`, `${FIELD_PREFIX}${fieldId}`, value, label, FIELD_VALUE_MAX, def.authorOnly);
    }
  }
  const rows = (slice: keyof typeof ROW_TEXTS, list: ReadonlyArray<Row & { id: string }>, prefix = `${slice}/`) => {
    const spec = ROW_TEXTS[slice];
    for (const row of list) {
      const label = String(row.title ?? row.name ?? "");
      for (const [column, max] of spec.fields) add(`${prefix}${row.id}`, column, row[column], label, max, spec.secret);
    }
  };
  rows("events", doc.events);
  rows("secrets", doc.secrets);
  rows("stubs", doc.stubs);
  rows("maps", doc.maps);
  for (const map of doc.maps) rows("regions", map.regions, `maps/${map.id}/regions/`);
  rows("pins", doc.pins);
  rows("folders", doc.folders);
  rows("calendars", doc.calendars);
  return out;
}

// The row a text's address names and the fields a rename may write there, or
// null for an address the document does not hold.
function holderOf(doc: WorldDoc, id: string): { row: Row; slice: string } | null {
  const parts = id.split("/");
  if (parts[0] === "entries" && parts.length === 2) {
    const entry = doc.entries[parts[1]];
    return entry ? { row: entry as unknown as Row, slice: "entries" } : null;
  }
  if (parts[0] === "maps" && parts.length === 4 && parts[2] === "regions") {
    const region = doc.maps.find((map) => map.id === parts[1])?.regions.find((entry) => entry.id === parts[3]);
    return region ? { row: region as unknown as Row, slice: "regions" } : null;
  }
  if (parts.length !== 2 || parts[0] === "regions" || !(parts[0] in ROW_TEXTS)) return null;
  const list = doc[parts[0] as "events" | "secrets" | "stubs" | "maps" | "pins" | "folders" | "calendars"] as ReadonlyArray<{ id: string }>;
  const row = list.find((entry) => entry.id === parts[1]);
  return row ? { row: row as unknown as Row, slice: parts[0] } : null;
}

function writable(slice: string, column: string): boolean {
  if (slice === "entries") return ENTRY_TEXTS.some(([name]) => name === column) || column.startsWith(FIELD_PREFIX);
  return ROW_TEXTS[slice]?.fields.some(([name]) => name === column) ?? false;
}

// One text as the document holds it now, or null when it is gone.
export function readDocText(doc: WorldDoc, id: string, column: string): string | null {
  const held = holderOf(doc, id);
  if (!held || !writable(held.slice, column)) return null;
  const value = column.startsWith(FIELD_PREFIX) ? (held.row.fields as Row | undefined)?.[column.slice(FIELD_PREFIX.length)] : held.row[column];
  return typeof value === "string" ? value : null;
}

// Writes one text in place. False when the address is not a text the
// document holds, so nothing but a text already there is ever written.
export function writeDocText(doc: WorldDoc, id: string, column: string, value: string): boolean {
  if (readDocText(doc, id, column) === null) return false;
  const { row } = holderOf(doc, id)!;
  if (column.startsWith(FIELD_PREFIX)) (row.fields as Row)[column.slice(FIELD_PREFIX.length)] = value;
  else row[column] = value;
  return true;
}
