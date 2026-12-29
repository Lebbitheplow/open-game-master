// A World Health finding the author has chosen to leave (health.ts finds
// them; HealthView.tsx offers "Leave it"). This module owns two things and
// nothing else does: what a finding's id is, and whether a finding is left
// alone.
//
// A finding is named by its kind and what it is about: the entries (refs)
// and, for an event or a secret, that row's id. Its id is built from those
// here, and a silence is kept as those same parts rather than as the id's
// text, because a copy of the world renumbers its entries and may renumber
// its rows: the parts are moved (moveSilences) and the id is built again.
//
// Three rules, decided by Smoebo:
//   - a silence belongs to the world: it is in the world's document, every
//     co-author sees it, and it travels with a copy, a bundle and a file;
//   - a silence is forgotten once its finding is gone (keptSilences in
//     health.ts, applied where the editor's answer is made), so a finding
//     that comes back shows again and the list cannot grow without end;
//   - every kind can be left, a contradiction as much as a loose end.
//
// Pure, and imports nothing: model.ts reads a stored silence through here.

export const CONTRADICTION_KINDS = ["dies-before-born", "event-outside-life", "born-before-parent"] as const;
export const LOOSE_END_KINDS = ["empty-place", "empty-faction", "unkept-secret", "blank-fields"] as const;
export type HealthKind = (typeof CONTRADICTION_KINDS)[number] | (typeof LOOSE_END_KINDS)[number];

// What a finding is about. `refs` in the order its kind names them (a
// parent before the child); `row` is "" for a kind about entries alone.
export type FindingKey = { kind: HealthKind; refs: string[]; row: string };
export type Silence = FindingKey & { id: string };

// The slices whose rows a finding can be about.
export type SilenceRowSlice = "events" | "secrets";

// Each kind's id: its first word, then its row, then its refs.
const SHAPES: Record<HealthKind, { word: string; refs: number; row: SilenceRowSlice | null }> = {
  "dies-before-born": { word: "dies", refs: 1, row: null },
  "event-outside-life": { word: "event", refs: 1, row: "events" },
  "born-before-parent": { word: "parent", refs: 2, row: null },
  "empty-place": { word: "place", refs: 1, row: null },
  "empty-faction": { word: "faction", refs: 1, row: null },
  "unkept-secret": { word: "secret", refs: 0, row: "secrets" },
  "blank-fields": { word: "fields", refs: 1, row: null },
};

// The most refs any kind names, for a reader's cap.
export const SILENCE_REFS_MAX = 2;

const shapeOf = (kind: unknown) => (typeof kind === "string" && Object.hasOwn(SHAPES, kind) ? SHAPES[kind as HealthKind] : null);

export function findingId(key: FindingKey): string {
  return [SHAPES[key.kind].word, ...(key.row ? [key.row] : []), ...key.refs].join(":");
}

// A finding's parts as health.ts writes them on a finding.
export function findingOf(kind: HealthKind, refs: string[], row = ""): { id: string; kind: HealthKind; key: FindingKey } {
  const key = { kind, refs, row };
  return { id: findingId(key), kind, key };
}

// A silence from parts that may be anything: null unless the kind is one,
// it names as many entries as its kind does, and it has a row exactly when
// its kind is about one. The id is always built here, never taken.
export function silenceOf(kind: unknown, refs: readonly string[], row: string): Silence | null {
  const shape = shapeOf(kind);
  if (!shape || refs.length !== shape.refs || refs.some((ref) => !ref) || Boolean(row) !== Boolean(shape.row)) return null;
  const key: FindingKey = { kind: kind as HealthKind, refs: [...refs], row };
  return { id: findingId(key), ...key };
}

// The ids left alone, for a reader that asks of many findings.
export function silencedIds(silences: readonly Pick<Silence, "id">[] | undefined): Set<string> {
  return new Set((silences ?? []).map((silence) => silence.id));
}

// Silences moved with their world: each ref through `ref` and each row id
// through `row` (absent, rows keep their ids). One whose entry or row did
// not come along is dropped, and two that land on one finding are one.
export function moveSilences(
  silences: readonly Silence[],
  ref: (value: string) => string | null,
  row?: (slice: SilenceRowSlice, id: string) => string | null,
): Silence[] {
  const moved = new Map<string, Silence>();
  for (const silence of silences) {
    const slice = shapeOf(silence.kind)?.row;
    const at = slice && row ? row(slice, silence.row) ?? "" : silence.row;
    const landed = silenceOf(silence.kind, silence.refs.map((value) => ref(value) ?? ""), at);
    if (landed) moved.set(landed.id, landed);
  }
  return [...moved.values()];
}

// `more` added to `own`, each finding once, up to `max`.
export function joinSilences(own: readonly Silence[], more: readonly Silence[], max: number): Silence[] {
  const all = new Map<string, Silence>();
  for (const silence of [...own, ...more]) if (!all.has(silence.id)) all.set(silence.id, silence);
  return [...all.values()].slice(0, max);
}
