import { WORD_CHAR } from "@/lib/language/text-logic";

// Rename everywhere (notes wave C1): one person or place's name changed in
// every record the table keeps, after the GM has seen each change. Pure, so
// scripts/test-codex.mjs reads the rules directly; the database rim is
// src/lib/codex/rename.ts.
//
// The NPC review's rename keeps what was written in the words it was written
// with (src/lib/dm/entity-review-logic.ts): rewriting a hundred messages
// unseen would be destructive and unreviewable. This one is the GM asking for
// exactly that rewrite, so it is shown first, grouped, counted and sampled,
// written in one transaction, and can be undone.

// Whole words only ("Al" never changes "always"), case as the text had it
// ("MARLA" stays shouting, "marla" stays lower), any apostrophe for any
// apostrophe ("Thundertree's" finds "Thundertree’s").
function namePattern(name: string): RegExp {
  const source = name
    .trim()
    .split(/\s+/)
    .map((word) => [...word].map((letter) => (/['’ʼ]/.test(letter) ? "['’ʼ]" : letter.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join(""))
    .join("\\s+");
  return new RegExp(`(?<![${WORD_CHAR}])${source}(?![${WORD_CHAR}])`, "giu");
}

function caseLike(found: string, written: string, replacement: string): string {
  const hasLetters = found.toUpperCase() !== found.toLowerCase();
  if (hasLetters && found === found.toUpperCase() && written !== written.toUpperCase()) {
    return replacement.toUpperCase();
  }
  if (hasLetters && found === found.toLowerCase() && written !== written.toLowerCase()) {
    return replacement.toLowerCase();
  }
  return replacement;
}

export type Replaced = { text: string; count: number };

// The name changed in a passage. Where the new name already stands (Marla to
// Marla Venn, in a text that already says Marla Venn), that stretch is left
// alone, so a rename never writes "Marla Venn Venn".
export function replaceName(text: string, from: string, to: string): Replaced {
  if (!from.trim() || !text) {
    return { text, count: 0 };
  }
  const settled: Array<[number, number]> = [];
  // A change of case alone ("marla" to "Marla") finds the old name inside
  // the new one everywhere, so it settles nothing.
  if (to.trim() && to.trim().toLowerCase() !== from.trim().toLowerCase()) {
    for (const match of text.matchAll(namePattern(to))) {
      settled.push([match.index ?? 0, (match.index ?? 0) + match[0].length]);
    }
  }
  let count = 0;
  const out = text.replace(namePattern(from), (found: string, ...rest: unknown[]) => {
    const at = rest.find((value) => typeof value === "number") as number;
    if (settled.some(([start, end]) => at >= start && at + found.length <= end)) {
      return found;
    }
    count += 1;
    return caseLike(found, from, to);
  });
  return { text: count ? out : text, count };
}

// Every string inside a stored JSON value (a quest's objectives, a message's
// quoted lines and its speaker, the GM's story plan), the keys left alone.
export function replaceInJson(raw: string, from: string, to: string): Replaced {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { text: raw, count: 0 };
  }
  let count = 0;
  const walk = (value: unknown): unknown => {
    if (typeof value === "string") {
      const replaced = replaceName(value, from, to);
      count += replaced.count;
      return replaced.text;
    }
    if (Array.isArray(value)) {
      return value.map(walk);
    }
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, inner]) => [key, walk(inner)]));
    }
    return value;
  };
  const next = walk(parsed);
  return count ? { text: JSON.stringify(next), count } : { text: raw, count: 0 };
}

// ---- the preview ----

// Where a change lands, in the order the preview lists them.
export const RENAME_GROUPS = ["entries", "lore", "notes", "facts", "quests", "chapters", "story"] as const;
export type RenameGroup = (typeof RENAME_GROUPS)[number];

// One stored text the rename may touch: which row and column, and whether
// the column holds JSON.
export type RenameCell = {
  group: RenameGroup;
  table: string;
  id: string;
  column: string;
  json?: boolean;
  value: string;
  // Shown as a sample line's heading ("Chapter 3", "The Sunken Archive").
  label: string;
  // Counted and changed, never quoted: a secret this reader may not read, or
  // a copy of lines already quoted.
  quiet?: boolean;
  // A pointer rather than prose (a fact's subject, a bond's name): changed,
  // never chosen as the sample line when the record has prose that changed.
  pointer?: boolean;
};

export type RenameChange = Omit<RenameCell, "value" | "label" | "quiet" | "pointer"> & { before: string; after: string; count: number };

export type RenameSample = { label: string; before: string; after: string };

export type RenameGroupPreview = {
  group: RenameGroup;
  // How many places in this group change, and how many records hold them.
  count: number;
  records: number;
  samples: RenameSample[];
  // Records counted but not quoted.
  quiet: number;
};

export const SAMPLES_PER_GROUP = 3;
const SAMPLE_RADIUS = 60;

// The line around the first change, before and after, short enough to read
// on a phone.
export function sampleLine(before: string, after: string, from: string): { before: string; after: string } {
  const match = namePattern(from).exec(before);
  const at = match?.index ?? 0;
  const start = Math.max(0, at - SAMPLE_RADIUS);
  const head = start > 0 ? "…" : "";
  const clip = (text: string, end: number) => {
    const piece = text.slice(start, end);
    return `${head}${piece.replace(/\s+/g, " ").trim()}${end < text.length ? "…" : ""}`;
  };
  const span = (match?.[0].length ?? 0) + SAMPLE_RADIUS;
  // The new name may be longer or shorter: the after line runs as far past
  // the change as the before line does.
  const grown = after.length - before.length;
  return { before: clip(before, at + span), after: clip(after, at + span + Math.max(0, grown)) };
}

// Every change the rename would make, and the grouped preview the GM reads.
export function planRename(
  cells: readonly RenameCell[],
  from: string,
  to: string,
): { changes: RenameChange[]; groups: RenameGroupPreview[]; total: number } {
  const changes: RenameChange[] = [];
  const groups = new Map<RenameGroup, RenameGroupPreview>();
  const records = new Map<RenameGroup, Set<string>>();
  // One sample line per record, from its prose where it has some: a fact's
  // subject changing beside its text says nothing the text does not.
  const sampled = new Set<string>();
  const prose = new Set(cells.filter((cell) => !cell.pointer && !cell.json && !cell.quiet && replaceName(cell.value, from, to).count).map((cell) => `${cell.table}:${cell.id}`));
  for (const cell of cells) {
    const replaced = cell.json ? replaceInJson(cell.value, from, to) : replaceName(cell.value, from, to);
    if (!replaced.count) {
      continue;
    }
    changes.push({ group: cell.group, table: cell.table, id: cell.id, column: cell.column, json: cell.json, before: cell.value, after: replaced.text, count: replaced.count });
    const preview = groups.get(cell.group) ?? { group: cell.group, count: 0, records: 0, samples: [], quiet: 0 };
    preview.count += replaced.count;
    const seen = records.get(cell.group) ?? new Set<string>();
    if (!seen.has(`${cell.table}:${cell.id}`)) {
      seen.add(`${cell.table}:${cell.id}`);
      preview.records += 1;
      if (cell.quiet) {
        preview.quiet += 1;
      }
    }
    records.set(cell.group, seen);
    const record = `${cell.table}:${cell.id}`;
    const pointerOnly = cell.pointer && prose.has(record);
    if (!cell.quiet && !cell.json && !pointerOnly && !sampled.has(record) && preview.samples.length < SAMPLES_PER_GROUP) {
      sampled.add(record);
      preview.samples.push({ label: cell.label, ...sampleLine(cell.value, replaced.text, from) });
    }
    groups.set(cell.group, preview);
  }
  const ordered = RENAME_GROUPS.flatMap((group) => (groups.has(group) ? [groups.get(group)!] : []));
  return { changes, groups: ordered, total: ordered.reduce((sum, group) => sum + group.count, 0) };
}

// ---- undo ----

// What an undo writes back: each change whose text still reads as the rename
// left it. A record edited since keeps the edit, and is counted as kept.
export function planUndo(
  changes: readonly RenameChange[],
  current: (change: RenameChange) => string | null,
): { restore: RenameChange[]; kept: number } {
  const restore: RenameChange[] = [];
  let kept = 0;
  for (const change of changes) {
    if (current(change) === change.after) {
      restore.push(change);
    } else {
      kept += 1;
    }
  }
  return { restore, kept };
}

// A new name the rename may take: not empty, not the old one, and short
// enough for every list that shows it.
export const MAX_RENAME = 80;

export function renameRefusal(from: string, to: string, taken: readonly string[]): string {
  const name = to.trim();
  if (!name) {
    return "Write the new name.";
  }
  if (name.length > MAX_RENAME) {
    return `A name is at most ${MAX_RENAME} characters.`;
  }
  if (name === from.trim()) {
    return "That is already the name.";
  }
  const folded = name.toLowerCase();
  if (folded !== from.trim().toLowerCase() && taken.some((other) => other.trim().toLowerCase() === folded)) {
    return `${name} is already somebody or somewhere else in this campaign.`;
  }
  return "";
}
