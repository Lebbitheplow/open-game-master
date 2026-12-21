import { draftFromData } from "../bestiary/monster-draft.ts";
import { clearanceOf, EXPORT_FORMAT_INFO, EXPORT_KINDS, type ExportEntry, type ExportFormat, type ExportKind } from "./export-entry-logic.ts";

// The author's shelf as the export dialog lists it: every creature, spell,
// item and feat they keep (the other kinds have no place in these formats),
// each with what the picker says beside it. Pure.

export type ShelfRow = { id: string; kind: string; name: string; data: Record<string, unknown> };

export function exportEntriesOf(rows: ShelfRow[]): ExportEntry[] {
  return rows
    .filter((row): row is ShelfRow & { kind: ExportKind } => (EXPORT_KINDS as readonly string[]).includes(row.kind))
    .map((row) => ({
      id: row.id,
      kind: row.kind,
      name: row.name,
      data: row.data ?? {},
      ...(row.kind === "monster" ? { monster: draftFromData(row.name, row.data) } : {}),
    }))
    .sort((a, b) => EXPORT_KINDS.indexOf(a.kind) - EXPORT_KINDS.indexOf(b.kind) || a.name.localeCompare(b.name));
}

export type EntryStatus =
  | { state: "ready"; ai: boolean; srd: boolean }
  | { state: "refused"; reason: string }
  | { state: "elsewhere" };

// What the picker says of an entry for the format picked: it can go, it is
// refused (no known licence), or this format holds no such kind.
export function entryStatus(entry: ExportEntry, format: ExportFormat): EntryStatus {
  const clearance = clearanceOf(entry);
  if (!clearance.ok) return { state: "refused", reason: clearance.reason };
  if (!EXPORT_FORMAT_INFO[format].kinds.includes(entry.kind)) return { state: "elsewhere" };
  return { state: "ready", ai: clearance.ai, srd: /System Reference Document 5\.1/.test(clearance.notice) };
}
