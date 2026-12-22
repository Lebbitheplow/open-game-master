import { compareNames, searchKey, textKey } from "@/lib/language/text-logic";

// The Codex (notes wave C1): every person and place the party has met, how
// often the story brought them up and where, worked out by code from the
// record. Pure, so scripts/test-codex.mjs reads the rules directly; the
// database rim is src/lib/codex/codex.ts.
//
// What a player may see follows the rules every other player view keeps: a
// person is in the codex once the table knows them (met or heard, the cast
// rule of src/lib/dm/cast-logic.ts), a place once the party has stood in it
// or in one of its parts. An alias is never a player's to see or search by:
// "the Black Spider" said aloud does not tell the table who that is.

export type CodexKind = "person" | "place";

// The unit the codex counts appearances in: the table's sessions once it has
// ended one (src/lib/dm/session-hold.ts), else its chapters. A table that
// never ends a session would read "Session 1" on every entry.
export type CodexUnit = "session" | "chapter";

export type CodexSpan = { number: number; fromSeq: number; toSeq: number | null };

// One time the story named someone: where in the record, and where the party
// stood then (the last place a message moved it to).
export type CodexMention = { seq: number; placeId: string | null };

// A stored message, as far as the scan reads it.
export type CodexRecordRow = {
  seq: number;
  authorType: "player" | "dm" | "system";
  content: string;
  // Names the quoted lines were shown under, so a line spoken by someone
  // counts as them being there.
  speakers: string[];
  // Set on the message that moved the party somewhere new.
  locationId: string | null;
};

export type CodexSubject = { id: string; keys: string[] };

export type CodexScan = {
  hits: Map<string, CodexMention[]>;
  // Where the party arrived, in order.
  visits: Array<{ seq: number; placeId: string }>;
  // Where the party stood after the last row read, for the next scan.
  endPlace: string | null;
  lastSeq: number;
};

// ---- spans ----

export type SessionEvent = { type: "session_started" | "session_ended"; seq: number };

// The table's sessions as spans of its record: the first from the start, each
// next one from the start that opened it, the last open until it ends.
export function sessionSpans(events: readonly SessionEvent[]): CodexSpan[] {
  const sorted = [...events].sort((a, b) => a.seq - b.seq);
  if (!sorted.some((event) => event.type === "session_ended")) {
    return [];
  }
  const spans: CodexSpan[] = [];
  let open: CodexSpan | null = { number: 1, fromSeq: 1, toSeq: null };
  for (const event of sorted) {
    if (event.type === "session_ended") {
      if (open) {
        open.toSeq = event.seq;
        spans.push(open);
        open = null;
      }
    } else if (!open) {
      open = { number: spans.length + 1, fromSeq: event.seq, toSeq: null };
    }
  }
  if (open) {
    spans.push(open);
  }
  return spans;
}

export function chapterSpans(chapters: ReadonlyArray<{ index: number; seqStart: number; seqEnd: number | null }>): CodexSpan[] {
  return [...chapters]
    .sort((a, b) => a.index - b.index)
    .map((chapter) => ({ number: chapter.index, fromSeq: chapter.seqStart, toSeq: chapter.seqEnd }));
}

// The span a point of the record falls in, or null before the first and in a
// gap between sessions (table talk after an end, before the next start).
export function spanAt(spans: readonly CodexSpan[], seq: number): CodexSpan | null {
  let low = 0;
  let high = spans.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const span = spans[mid];
    if (seq < span.fromSeq) {
      high = mid - 1;
    } else if (span.toSeq !== null && seq > span.toSeq) {
      low = mid + 1;
    } else {
      return span;
    }
  }
  return null;
}

// ---- the scan ----

// Every name the codex looks for, keyed, indexed by first word, so a long
// record is read once whatever the number of names.
export function nameIndex(subjects: readonly CodexSubject[]): Map<string, Array<{ id: string; words: string[] }>> {
  const index = new Map<string, Array<{ id: string; words: string[] }>>();
  for (const subject of subjects) {
    for (const key of subject.keys) {
      const words = textKey(key).split(" ").filter(Boolean);
      if (!words.length) {
        continue;
      }
      const list = index.get(words[0]) ?? [];
      list.push({ id: subject.id, words });
      index.set(words[0], list);
    }
  }
  return index;
}

// The subjects a passage names, as whole words ("Al" is not in "always").
export function namedIn(index: ReturnType<typeof nameIndex>, text: string): Set<string> {
  const found = new Set<string>();
  const words = textKey(text).split(" ");
  for (let at = 0; at < words.length; at += 1) {
    const candidates = index.get(words[at]);
    if (!candidates) {
      continue;
    }
    for (const candidate of candidates) {
      if (found.has(candidate.id)) {
        continue;
      }
      let whole = true;
      for (let offset = 1; offset < candidate.words.length; offset += 1) {
        if (words[at + offset] !== candidate.words[offset]) {
          whole = false;
          break;
        }
      }
      if (whole) {
        found.add(candidate.id);
      }
    }
  }
  return found;
}

// Reads the record in order. Only what the story said counts (the GM's and
// the system's lines and the names its quoted lines were shown under): a
// player's guess typed at the table is not the story bringing someone in.
export function scanRecord(
  rows: readonly CodexRecordRow[],
  subjects: readonly CodexSubject[],
  from: Pick<CodexScan, "endPlace"> & { hits?: Map<string, CodexMention[]>; visits?: CodexScan["visits"]; lastSeq?: number } = { endPlace: null },
): CodexScan {
  const index = nameIndex(subjects);
  const hits = from.hits ?? new Map<string, CodexMention[]>();
  const visits = from.visits ?? [];
  let place = from.endPlace;
  let lastSeq = from.lastSeq ?? 0;
  for (const row of [...rows].sort((a, b) => a.seq - b.seq)) {
    lastSeq = Math.max(lastSeq, row.seq);
    if (row.locationId) {
      place = row.locationId;
      visits.push({ seq: row.seq, placeId: row.locationId });
    }
    if (row.authorType === "player") {
      continue;
    }
    const named = namedIn(index, [row.content, ...row.speakers].join("\n"));
    for (const id of named) {
      const list = hits.get(id) ?? [];
      list.push({ seq: row.seq, placeId: place });
      hits.set(id, list);
    }
  }
  return { hits, visits, endPlace: place, lastSeq };
}

// ---- appearances ----

export type CodexSeen = {
  // How many spans (sessions or chapters) they turned up in.
  count: number;
  numbers: number[];
  first: { number: number | null; placeId: string | null; seq: number };
  last: { number: number | null; placeId: string | null; seq: number };
};

// A person's or place's appearances from their mentions, plus, for a place,
// every stretch the party spent there: a party that stayed at the inn through
// two sessions saw the inn in both.
export function appearances(
  mentions: readonly CodexMention[],
  spans: readonly CodexSpan[],
  stays: ReadonlyArray<{ fromSeq: number; toSeq: number | null }> = [],
): CodexSeen | null {
  const points = [...mentions].sort((a, b) => a.seq - b.seq);
  const numbers = new Set<number>();
  for (const point of points) {
    const span = spanAt(spans, point.seq);
    if (span) {
      numbers.add(span.number);
    }
  }
  let firstSeq = points[0]?.seq ?? Infinity;
  let lastSeq = points[points.length - 1]?.seq ?? -Infinity;
  for (const stay of stays) {
    firstSeq = Math.min(firstSeq, stay.fromSeq);
    lastSeq = Math.max(lastSeq, stay.toSeq ?? stay.fromSeq);
    for (const span of spans) {
      const spanEnd = span.toSeq ?? Infinity;
      const stayEnd = stay.toSeq ?? Infinity;
      if (span.fromSeq <= stayEnd && stay.fromSeq <= spanEnd) {
        numbers.add(span.number);
      }
    }
  }
  if (!Number.isFinite(firstSeq)) {
    return null;
  }
  const firstPoint = points.find((point) => point.seq === firstSeq);
  const lastPoint = [...points].reverse().find((point) => point.seq === lastSeq);
  return {
    count: numbers.size,
    numbers: [...numbers].sort((a, b) => a - b),
    first: { number: spanAt(spans, firstSeq)?.number ?? null, placeId: firstPoint?.placeId ?? null, seq: firstSeq },
    last: { number: spanAt(spans, lastSeq)?.number ?? null, placeId: lastPoint?.placeId ?? null, seq: lastSeq },
  };
}

// The stretches the party spent at each place, from where it arrived: each
// lasts until the next arrival anywhere, the last until now.
export function staysByPlace(visits: CodexScan["visits"]): Map<string, Array<{ fromSeq: number; toSeq: number | null }>> {
  const sorted = [...visits].sort((a, b) => a.seq - b.seq);
  const stays = new Map<string, Array<{ fromSeq: number; toSeq: number | null }>>();
  sorted.forEach((visit, at) => {
    const next = sorted[at + 1];
    const list = stays.get(visit.placeId) ?? [];
    list.push({ fromSeq: visit.seq, toSeq: next ? next.seq - 1 : null });
    stays.set(visit.placeId, list);
  });
  return stays;
}

// ---- who sees what ----

export type CodexViewer = {
  // Whoever runs the story: sees every entry, each marked.
  steersStory: boolean;
};

// `shown`: a place the GM put in the players' codex before the party reached
// it (a person is introduced instead, src/lib/db/npcs.ts markNpcHeard).
export type CodexMark = { hidden: boolean; pinned: boolean; shown?: boolean };

// A person is the table's to read about once it knows them; a place once the
// party has stood in it or in one of its parts. A GM's hide keeps an entry
// out of the players' codex whatever else holds.
export function personListed(person: { known: boolean }, mark: CodexMark | undefined, viewer: CodexViewer): boolean {
  return viewer.steersStory || (person.known && !mark?.hidden);
}

export function placeListed(place: { reached: boolean }, mark: CodexMark | undefined, viewer: CodexViewer): boolean {
  return viewer.steersStory || ((place.reached || Boolean(mark?.shown)) && !mark?.hidden);
}

// The places the party has reached: where it stood, and every bigger place
// that holds one of those (a party in the vault's entrance is in the vault).
export function reachedPlaces(
  places: ReadonlyArray<{ id: string; name: string; visited: boolean; isCurrent: boolean; parentName: string | null }>,
): Set<string> {
  const byKey = new Map(places.map((place) => [textKey(place.name), place]));
  const reached = new Set<string>();
  for (const place of places) {
    if (!place.visited && !place.isCurrent) {
      continue;
    }
    let walk: (typeof places)[number] | undefined = place;
    const seen = new Set<string>();
    while (walk && !seen.has(walk.id)) {
      seen.add(walk.id);
      reached.add(walk.id);
      walk = walk.parentName ? byKey.get(textKey(walk.parentName)) : undefined;
    }
  }
  return reached;
}

// ---- the list ----

export type CodexEntry = {
  kind: CodexKind;
  id: string;
  name: string;
  // A portrait, a map, or the stand-in plate for either.
  picture: string;
  // What they do, or the bigger place this one is part of.
  subtitle: string;
  seen: CodexSeen | null;
  // Where they were last seen, by name, when the record says.
  lastPlace: string;
  pinned: boolean;
  // Story seats only.
  hidden?: boolean;
  // Story seats only: the table has not met them, or not reached it, yet.
  unknown?: boolean;
  aliases?: string[];
  // The viewer's own character's standing with them, as the Bonds tab words it.
  bond?: string;
  // A seam for the living world's "Lately" line (the NPC's recent doings and
  // a place's state, written on another branch): absent until it lands.
  lately?: string;
};

// Pinned first, then whoever was seen most recently, then by name.
export function orderEntries<T extends Pick<CodexEntry, "pinned" | "hidden" | "unknown" | "seen" | "name">>(entries: readonly T[]): T[] {
  return [...entries].sort((a, b) => {
    const rank = (entry: T) => (entry.hidden ? 2 : entry.unknown ? 1 : 0) - (entry.pinned ? 1 : 0);
    const byRank = rank(a) - rank(b);
    if (byRank) {
      return byRank;
    }
    const bySeen = (b.seen?.last.seq ?? -1) - (a.seen?.last.seq ?? -1);
    return bySeen || compareNames(a.name, b.name);
  });
}

export type CodexFilter = "all" | "person" | "place";

// What the search box finds: names, and for the story's seats the aliases,
// accents and apostrophes set aside so a phone keyboard finds "Fàbbro".
export function filterEntries<T extends Pick<CodexEntry, "kind" | "name" | "aliases" | "subtitle">>(
  entries: readonly T[],
  filter: CodexFilter,
  query: string,
): T[] {
  const wanted = searchKey(query.trim());
  return entries.filter((entry) => {
    if (filter !== "all" && entry.kind !== filter) {
      return false;
    }
    if (!wanted) {
      return true;
    }
    return [entry.name, entry.subtitle, ...(entry.aliases ?? [])].some((text) => searchKey(text).includes(wanted));
  });
}
