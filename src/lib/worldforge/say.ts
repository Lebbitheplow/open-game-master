// How to say a name. A WorldForge entry (a person, a place, a god, a
// faction, a lore page, an entry of any type the author made) may carry one
// short line that says how its name is spoken: "shoo-LAN". It is the
// author's own text, like the name: never translated.
//
// Where it goes, and nowhere else:
//   - the author types it beside the name (EntityEditor);
//   - a reader sees it as one small faint line under the name, only where
//     that name is the title of the entry's own page or card: the wiki's
//     page, a lore entry's card, a person's or a place's Codex page, a
//     faction's row. Never beside the name where it is only mentioned, and
//     never in what the storyteller narrates;
//   - the storyteller is given it with an entry it is already given in full
//     (src/lib/dm/world-prompt.ts), under one rule: use it when someone asks
//     how the name is said. Ask's card of the entry holds it too;
//   - the spoken voice does not read it yet (src/lib/kokoro.ts).
//
// This module owns the line: its cap, how it is read from whatever arrives,
// and the words each reader puts round it. Pure, no "@/" imports, so the
// model's floor, the scripts and the browser all use the one reader.

import { parseRef, type Shelf } from "./model.ts";

export const SAY_MAX = 80;

// The line as it is kept: one line of text, trimmed, within its cap. "" for
// anything else, which every writer takes to mean the entry has none.
export function readSay(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, SAY_MAX).trimEnd() : "";
}

type Said = { say?: string } | null | undefined;

// An entry's line, "" when it has none.
export function sayOf(entry: Said): string {
  return entry?.say ?? "";
}

// The entry's slot as a document keeps it: absent while empty, so an entry
// nobody gave a line reads, hashes and merges as it always has.
export function saySlot(value: unknown): { say?: string } {
  const say = readSay(value);
  return say ? { say } : {};
}

// What the small line is called: its tooltip and its accessible name on a
// page, and the field's own name in the editor and in a clash.
export const SAY_LABEL = "How to say it";

// Each entry's line on one shelf, by the record's own id: what a route that
// answers with the shelf's records (lore, factions, the Codex) adds to them.
export function saysOnShelf(entries: Readonly<Record<string, Said>>, shelf: Shelf): Map<string, string> {
  const out = new Map<string, string>();
  for (const [ref, entry] of Object.entries(entries)) {
    const say = sayOf(entry);
    const parsed = say ? parseRef(ref) : null;
    if (parsed?.shelf === shelf) out.set(parsed.id, say);
  }
  return out;
}

// A record as a route answers it, with its line when it has one.
export function withSay<T extends { id: string }>(record: T, says: ReadonlyMap<string, string>): T & { say?: string } {
  const say = says.get(record.id);
  return say ? { ...record, say } : record;
}

// The line as the storyteller and Ask read it, after the entry's name or
// among its facts: 'said "shoo-LAN"'. "" for an entry with none.
export function sayNote(entry: Said): string {
  const say = sayOf(entry);
  return say ? `said "${say}"` : "";
}

// The one rule the storyteller is given, and only in a turn whose note
// carries a line.
export const SAY_RULE = 'A name marked said "..." is how it is spoken: use that only when someone asks how to say it, never beside the name otherwise.';
