import { compareNames, searchKey, textKey } from "@/lib/language/text-logic";

// The transcript view's rules (the Story > Transcript panel and the export's
// voice transcript), with no database: which session a line belongs to,
// what a search finds, and who may change a line. The table's sessions are
// the ones src/lib/dm/session-hold.ts ends and starts; there is no other
// notion of a session.

// A line as the view and the export read it.
export type ViewLine = {
  id: string;
  userId: string;
  speaker: string;
  text: string;
  // When it was said (the speaker's own clock), ISO.
  startedAt: string;
  // When the server stored it, ISO: the server's clock, the one the session
  // events are stamped with.
  createdAt: string;
  clockLabel: string;
  // The session an upload named for it; null for a line heard live.
  sessionNumber: number | null;
  editedAt: string | null;
  // The session upload it came in with (src/lib/session-upload); null for a
  // line heard live.
  uploadId: string | null;
};

// Whether a line is in the transcript yet. An upload's lines wait in its
// review until the upload reaches the story and names their session: they
// were said when the session was played, often weeks back, so placed by time
// they would land in some old session. IN_TRANSCRIPT_SQL is the same rule
// for the queries that read voice_transcript.
export function inTranscript(line: Pick<ViewLine, "uploadId" | "sessionNumber">): boolean {
  return line.uploadId === null || line.sessionNumber !== null;
}

export const IN_TRANSCRIPT_SQL = "(upload_id IS NULL OR session_number IS NOT NULL)";

// A session_started or session_ended event, as campaign_events stores it.
export type SessionMark = { type: "session_started" | "session_ended"; number: number; at: string; seq: number };

export type SessionSpan = {
  number: number;
  // The first and last moment of the session on the server's clock; null
  // for the open end of the session in play (or the next one).
  startedAt: string | null;
  endedAt: string | null;
  // The chronicle's sequence numbers the session covers; toSeq is null while
  // it is in play.
  fromSeq: number;
  toSeq: number | null;
  ended: boolean;
};

// Every session the table has had, in order, and the one in play or next.
// Session 1 begins with the campaign. Session N ends at its session_ended;
// everything after that belongs to session N+1, since the table cannot play
// between sessions (the hold refuses every move), so what is said there is
// the talk before the next one starts.
export function sessionSpans(marks: readonly SessionMark[]): SessionSpan[] {
  const sorted = [...marks].sort((a, b) => a.seq - b.seq);
  const spans: SessionSpan[] = [];
  let current: SessionSpan = { number: 1, startedAt: null, endedAt: null, fromSeq: 1, toSeq: null, ended: false };
  for (const mark of sorted) {
    if (mark.type === "session_started") {
      // A start names the session it opens; the span already open becomes
      // that session (its talk before the start is part of it).
      current.number = Math.max(current.number, mark.number);
      current.startedAt ??= mark.at;
      continue;
    }
    current.number = Math.max(current.number, mark.number);
    current.endedAt = mark.at;
    current.toSeq = mark.seq;
    current.ended = true;
    spans.push(current);
    current = { number: current.number + 1, startedAt: mark.at, endedAt: null, fromSeq: mark.seq + 1, toSeq: null, ended: false };
  }
  spans.push(current);
  return spans;
}

// The session a moment on the server's clock falls in.
export function sessionAt(spans: readonly SessionSpan[], at: string): number {
  for (const span of spans) {
    if (span.endedAt === null || at <= span.endedAt) {
      return span.number;
    }
  }
  return spans.length ? spans[spans.length - 1].number : 1;
}

export function sessionOfLine(spans: readonly SessionSpan[], line: Pick<ViewLine, "createdAt" | "sessionNumber">): number {
  return line.sessionNumber ?? sessionAt(spans, line.createdAt);
}

export type SessionSummary = {
  number: number;
  startedAt: string | null;
  endedAt: string | null;
  ended: boolean;
  lines: number;
  // When the first and last lines were said, for "8:02 PM to 11:40 PM".
  firstAt: string | null;
  lastAt: string | null;
  speakers: Array<{ name: string; lines: number }>;
};

// The sessions that have something said in them, newest first, each with
// its speakers by how much they said.
export function summarizeSessions(spans: readonly SessionSpan[], lines: readonly ViewLine[]): SessionSummary[] {
  const bySession = new Map<number, ViewLine[]>();
  for (const line of lines) {
    const number = sessionOfLine(spans, line);
    const list = bySession.get(number) ?? [];
    list.push(line);
    bySession.set(number, list);
  }
  const spanOf = new Map(spans.map((span) => [span.number, span]));
  return [...bySession.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([number, list]) => {
      const span = spanOf.get(number);
      const said = list.map((line) => line.startedAt).sort();
      return {
        number,
        startedAt: span?.startedAt ?? null,
        endedAt: span?.endedAt ?? null,
        ended: span?.ended ?? true,
        lines: list.length,
        firstAt: said.length ? said.reduce((a, b) => (a < b ? a : b)) : null,
        lastAt: said.length ? said.reduce((a, b) => (a > b ? a : b)) : null,
        speakers: speakerCounts(list),
      };
    });
}

export function speakerCounts(lines: readonly Pick<ViewLine, "speaker">[]): Array<{ name: string; lines: number }> {
  const counts = new Map<string, number>();
  for (const line of lines) {
    counts.set(line.speaker, (counts.get(line.speaker) ?? 0) + 1);
  }
  return [...counts.entries()].map(([name, count]) => ({ name, lines: count })).sort((a, b) => b.lines - a.lines || compareNames(a.name, b.name));
}

export function byWhenSaid(a: Pick<ViewLine, "startedAt" | "createdAt">, b: Pick<ViewLine, "startedAt" | "createdAt">): number {
  // ISO times compare as written.
  const order = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
  return order(a.startedAt, b.startedAt) || order(a.createdAt, b.createdAt);
}

// A search reads the way people type: case, accents and extra spaces aside,
// every word anywhere in the line or its speaker ("mira key" finds Mira
// saying "the key is under the bell").
export function searchWords(query: string): string[] {
  return searchKey(query)
    .split(/\s+/)
    .map((word) => word.trim())
    .filter(Boolean)
    .slice(0, 8);
}

export function lineMatches(line: Pick<ViewLine, "speaker" | "text">, words: readonly string[]): boolean {
  if (!words.length) {
    return true;
  }
  const hay = searchKey(`${line.speaker} ${line.text}`);
  return words.every((word) => hay.includes(word));
}

// Who may remove a line. The GM (whoever steers the story) corrects a
// misheard line or the wrong speaker and removes any line; a player removes
// what they said themselves, and nothing else.
export function mayDeleteLine(line: Pick<ViewLine, "userId">, viewer: { userId: string; steersStory: boolean }): boolean {
  return viewer.steersStory || (line.userId !== "" && line.userId === viewer.userId);
}

// The names a GM picks a speaker from: the characters at the table, the
// people by the names the story knows them by, "GM", and every speaker the
// transcript already has, once each, in that order.
export function speakerChoices(input: { characters: readonly string[]; people: readonly string[]; heard: readonly string[]; gmLabel: string }): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of [...input.characters, input.gmLabel, ...input.people, ...input.heard]) {
    const trimmed = name.trim();
    const key = textKey(trimmed);
    if (!trimmed || seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

// A speaker label as stored: one line, no longer than the column allows.
export function cleanSpeaker(name: string): string {
  return name.replace(/\s+/g, " ").trim().slice(0, 80);
}

export function cleanLineText(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").trim().slice(0, 1200);
}

// Whose line it becomes when the GM names its speaker: the player behind
// that character or story name, so they can remove it themselves; a name
// nobody at the table owns leaves the line where it was.
export function ownerOfSpeaker(name: string, owners: ReadonlyMap<string, string>, fallback: string): string {
  return owners.get(textKey(name)) ?? fallback;
}
