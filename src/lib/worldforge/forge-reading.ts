import { textKey } from "../language/text-logic.ts";
import type { ForgeEntity, ForgeLink, ForgeNote, ForgePreview } from "./forge.ts";
import { CHUNKS_MAX, chunkLines } from "./session-proposals-logic.ts";

// A long text through the forge: a talk about the world written down, or
// pages of old notes, read whole and not cut at one call's reach. It is read
// the way From play reads a session (session-proposals-logic.ts chunkLines),
// a part at a time and each part its own call, so a small local model never
// meets more than it can hold.
//
// The page drives it: it sends one part, lays the answer onto the list on
// screen and sends the next, telling each what the parts before it found.
// So the list grows as it is read, a stop keeps what was found, and a part
// that failed is where the next press starts again. Nothing is kept on the
// server and nothing is written until rows are ticked. Pure:
// scripts/test-forge-long-notes.mjs.

// The most parts read on one press, From play's own limit for a session.
// A longer text waits for another press, so a book pasted by mistake does
// not run a model for an hour.
export const FORGE_PARTS = CHUNKS_MAX;
// How many new things make a list worth stopping to tick. The parts not
// read yet stay in the box, and are read knowing what was kept.
export const FORGE_LIST_FULL = 60;
// What one apply takes: a list may pass FORGE_LIST_FULL by one part's worth.
export const FORGE_APPLY = { entities: 150, links: 300, stubs: 150, notes: 150 } as const;

// The text in the parts the forge reads it in, none of them blank. What a
// part holds is the author's own lines, in order: the pieces of one long
// line are joined again where they fall in the same part.
export function forgeParts(text: string): string[] {
  const lines = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line, at) => ({ seq: at, who: "", text: line.trimEnd() }));
  return chunkLines(lines)
    .map((chunk) => chunk.map((line, at) => `${at === 0 ? "" : chunk[at - 1].seq === line.seq ? " " : "\n"}${line.text}`).join("").trim())
    .filter(Boolean);
}

// The parts from `at` on, as the text left to read.
export const partsLeft = (parts: string[], at: number) => parts.slice(at).join("\n\n");

// The list on screen. `said` is the name the text gave a row, kept beside
// the one the author may have changed it to, so a later part that says it
// again still finds the row.
export type ForgeRow = ForgeEntity & { said: string; keep: boolean };
export type ForgeLinkRow = ForgeLink & { keep: boolean };
export type ForgeNoteRow = ForgeNote & { keep: boolean };
export type ForgeList = { rows: ForgeRow[]; links: ForgeLinkRow[]; notes: ForgeNoteRow[] };

export const NO_LIST: ForgeList = { rows: [], links: [], notes: [] };

// How a later part is told of a thing an earlier one found.
export type FoundRow = { key: string; name: string; aliases: string[] };

export const foundSoFar = (list: ForgeList): FoundRow[] =>
  list.rows
    .filter((row) => !row.existing)
    .map((row) => {
      // A name the author has emptied and not yet retyped is told by the one
      // the text gave: the route takes no blank name, so it refused every
      // part after it.
      const name = row.name.trim() || row.said;
      return { key: row.key, name, aliases: [...(row.said === name ? [] : [row.said]), ...row.aliases] };
    });

export const newThings = (list: ForgeList) => list.rows.filter((row) => !row.existing).length + list.notes.length;

// `more` after what is there, and not at all when it is there already.
function joined(current: string, more: string, max: number): string {
  if (!more.trim() || textKey(current).includes(textKey(more.trim()))) return current;
  return (current.trim() ? `${current.trim()} ${more.trim()}` : more.trim()).slice(0, max);
}

// One part's answer laid onto the list. A thing an earlier part found is
// told more about, on its own row; everything else is a row of its own. What
// the author ticked, unticked or wrote before this part stays.
export function addToList(list: ForgeList, preview: ForgePreview): ForgeList {
  const rows = list.rows.map((row) => ({ ...row }));
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const shown = new Set(rows.map((row) => row.existing).filter(Boolean));
  for (const entity of preview.entities) {
    const before = byKey.get(entity.existing);
    if (before) {
      before.summary = joined(before.summary, entity.summary, 2_000);
      before.hiddenTruth = joined(before.hiddenTruth, entity.hiddenTruth, 1_000);
      continue;
    }
    if (entity.existing && shown.has(entity.existing)) continue;
    if (entity.existing) shown.add(entity.existing);
    const row = { ...entity, said: entity.name, keep: !entity.existing };
    rows.push(row);
    byKey.set(row.key, row);
  }
  const linkKey = (link: ForgeLink) => `${link.from}|${link.to}|${link.label}`;
  const linked = new Set(list.links.map(linkKey));
  const links = [...list.links, ...preview.links.filter((link) => !linked.has(linkKey(link))).map((link) => ({ ...link, keep: true }))].slice(0, FORGE_APPLY.links);
  const notes = [...list.notes];
  for (const note of preview.notes ?? []) {
    const about = byKey.get(note.ref);
    if (about) {
      if (note.secret) about.hiddenTruth = joined(about.hiddenTruth, note.text, 1_000);
      else about.summary = joined(about.summary, note.text, 2_000);
      continue;
    }
    if (notes.some((entry) => entry.ref === note.ref && textKey(entry.text) === textKey(note.text))) continue;
    notes.push({ ...note, keep: true });
  }
  return { rows, links, notes };
}
