import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import { publishPersisted } from "@/lib/events";
import { clampInstant } from "@/lib/dm/calendar";

// Story chapters: closed spans of the campaign transcript, each with an AI
// title, summary, and highlights. Exactly one chapter per campaign is open
// and accumulates messages until a scene break or size cap closes it.

export type Chapter = {
  id: string;
  campaignId: string;
  index: number;
  title: string;
  summary: string;
  highlights: string[];
  seqStart: number;
  seqEnd: number | null;
  status: "open" | "closed";
  // The in-world date it closed on, for the timeline; "" while open.
  clockLabel: string;
  // The clock's moment it closed on (src/lib/dm/calendar.ts Instant); null
  // while open and on a chapter closed before moments were kept.
  clockInstant: number | null;
  // The story act this chapter belongs to and the saga it counts from,
  // stamped from the arc at close (the open chapter once the next act is
  // planned). null before acts were tracked and on campaigns with no arc.
  act: number | null;
  saga: number | null;
  createdAt: string;
  updatedAt: string;
  // Set on a closed chapter the table snapshot sent without its summary and
  // highlights (listChaptersForSnapshot); the story panel reads the whole
  // list from /api/campaigns/[id]/chapters when it opens.
  abridged?: boolean;
};

type ChapterRow = {
  id: string;
  campaign_id: string;
  chapter_index: number;
  title: string;
  summary: string;
  highlights_json: string;
  seq_start: number;
  seq_end: number | null;
  status: "open" | "closed";
  clock_label: string | null;
  clock_instant: number | null;
  act: number | null;
  saga: number | null;
  created_at: string;
  updated_at: string;
};

// Explicit column list so the embedding BLOB never rides along on ordinary
// chapter reads (listChapters runs every DM turn).
const CHAPTER_COLUMNS =
  "id, campaign_id, chapter_index, title, summary, highlights_json, seq_start, seq_end, status, clock_label, clock_instant, act, saga, created_at, updated_at";

function mapChapter(row: ChapterRow): Chapter {
  return {
    id: row.id,
    campaignId: row.campaign_id,
    index: row.chapter_index,
    title: row.title,
    summary: row.summary,
    highlights: parseJson<string[]>(row.highlights_json, []),
    clockLabel: row.clock_label ?? "",
    clockInstant: row.clock_instant ?? null,
    act: row.act ?? null,
    saga: row.saga ?? null,
    seqStart: row.seq_start,
    seqEnd: row.seq_end,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listChapters(campaignId: string): Chapter[] {
  const rows = getDatabase()
    .prepare(`SELECT ${CHAPTER_COLUMNS} FROM chapters WHERE campaign_id = ? ORDER BY chapter_index ASC`)
    .all(campaignId) as ChapterRow[];
  return rows.map(mapChapter);
}

// What the table snapshot carries: every chapter, but only the newest
// closed ones (and the open one) with their summary and highlights. A long
// campaign's every summary rode in each snapshot and each reconnect, though
// the table shows them only in the story panel, which fetches the full list
// itself when it opens.
export const SNAPSHOT_FULL_CHAPTERS = 12;

export function listChaptersForSnapshot(campaignId: string, keepFull = SNAPSHOT_FULL_CHAPTERS): Chapter[] {
  const chapters = listChapters(campaignId);
  const closed = chapters.filter((chapter) => chapter.status === "closed");
  const abridgeBelow = closed.length > keepFull ? closed[closed.length - keepFull].index : -Infinity;
  return chapters.map((chapter) =>
    chapter.status === "closed" && chapter.index < abridgeBelow
      ? { ...chapter, summary: "", highlights: [], abridged: true }
      : chapter,
  );
}

export function getChapter(chapterId: string): Chapter | null {
  const row = getDatabase()
    .prepare(`SELECT ${CHAPTER_COLUMNS} FROM chapters WHERE id = ?`)
    .get(chapterId) as ChapterRow | undefined;
  return row ? mapChapter(row) : null;
}

export function getOpenChapter(campaignId: string): Chapter | null {
  const row = getDatabase()
    .prepare(`SELECT ${CHAPTER_COLUMNS} FROM chapters WHERE campaign_id = ? AND status = 'open'`)
    .get(campaignId) as ChapterRow | undefined;
  return row ? mapChapter(row) : null;
}

// The open chapter, created lazily at index 1 (covering the whole log so
// far) for campaigns that predate the chapter system.
export function ensureOpenChapter(campaignId: string): Chapter {
  const existing = getOpenChapter(campaignId);
  if (existing) {
    return existing;
  }
  const db = getDatabase();
  const last = db
    .prepare(
      `SELECT chapter_index, seq_end FROM chapters WHERE campaign_id = ? ORDER BY chapter_index DESC LIMIT 1`,
    )
    .get(campaignId) as { chapter_index: number; seq_end: number | null } | undefined;
  const now = nowIso();
  const id = crypto.randomUUID();
  db.prepare(
    `
      INSERT INTO chapters (
        id, campaign_id, chapter_index, seq_start, status, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, 'open', ?, ?)
    `,
  ).run(id, campaignId, (last?.chapter_index ?? 0) + 1, (last?.seq_end ?? -1) + 1, now, now);
  const chapter = getChapter(id)!;
  // A table whose snapshot was taken before this chapter existed (a campaign
  // just started, where the setup jobs run first) learns of it the way it
  // learns of every other chapter change, instead of at its next reload.
  publishPersisted(campaignId, "chapter_updated", { chapter });
  return chapter;
}

// Closes the open chapter with its generated title/summary/highlights and
// opens the next one, atomically.
export function closeChapterRow(
  chapterId: string,
  input: {
    title: string;
    summary: string;
    highlights: string[];
    seqEnd: number;
    clockLabel?: string;
    clockInstant?: number;
    act?: number | null;
    saga?: number | null;
    // What the chapter still owes of the work written behind play.
    upkeep?: ChapterUpkeep;
  },
): { closed: Chapter; opened: Chapter } | null {
  const db = getDatabase();
  const chapter = getChapter(chapterId);
  if (!chapter || chapter.status !== "open") {
    return null;
  }
  const now = nowIso();
  const nextId = crypto.randomUUID();
  db.transaction(() => {
    db.prepare(
      `
        UPDATE chapters
        SET status = 'closed', title = ?, summary = ?, highlights_json = ?,
            seq_end = ?, clock_label = ?, clock_instant = ?, act = ?, saga = ?, upkeep = ?, updated_at = ?
        WHERE id = ? AND status = 'open'
      `,
    ).run(
      input.title.slice(0, 120),
      input.summary.slice(0, 8_000),
      JSON.stringify(input.highlights.slice(0, 6).map((entry) => entry.slice(0, 300))),
      input.seqEnd,
      (input.clockLabel ?? "").slice(0, 120),
      input.clockInstant === undefined ? null : clampInstant(input.clockInstant),
      input.act ?? null,
      input.saga ?? null,
      input.upkeep ?? "",
      now,
      chapterId,
    );
    db.prepare(
      `
        INSERT INTO chapters (
          id, campaign_id, chapter_index, seq_start, status, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, 'open', ?, ?)
      `,
    ).run(nextId, chapter.campaignId, chapter.index + 1, input.seqEnd + 1, now, now);
  })();
  return { closed: getChapter(chapterId)!, opened: getChapter(nextId)! };
}

// ---- what a closed chapter still owes (src/lib/dm/chapter-upkeep.ts) ----
//
// A chapter is sealed the moment the story earns its close, and everything a
// model writes about it follows behind play. The row says what is still
// owed, so a restart or a rewind picks the work up where it stood. Kept off
// the Chapter the table is sent: it is the server's own bookkeeping.
export type ChapterUpkeep = "" | "summary" | "arc" | "kept";

export function getChapterUpkeep(chapterId: string): ChapterUpkeep {
  const row = getDatabase().prepare(`SELECT upkeep FROM chapters WHERE id = ?`).get(chapterId) as { upkeep: string | null } | undefined;
  return row?.upkeep === "summary" || row?.upkeep === "arc" || row?.upkeep === "kept" ? row.upkeep : "";
}

export function setChapterUpkeep(chapterId: string, upkeep: ChapterUpkeep) {
  getDatabase().prepare(`UPDATE chapters SET upkeep = ? WHERE id = ?`).run(upkeep, chapterId);
}

// The closed chapters with work still owed, oldest first.
export function listChaptersOwed(campaignId: string): Array<{ chapter: Chapter; upkeep: "summary" | "arc" }> {
  const rows = getDatabase()
    .prepare(
      `SELECT ${CHAPTER_COLUMNS}, upkeep FROM chapters
       WHERE campaign_id = ? AND status = 'closed' AND upkeep IN ('summary', 'arc')
       ORDER BY chapter_index ASC`,
    )
    .all(campaignId) as Array<ChapterRow & { upkeep: "summary" | "arc" }>;
  return rows.map((row) => ({ chapter: mapChapter(row), upkeep: row.upkeep }));
}

// The act a chapter is in, stamped on the open chapter once the arc says
// which act it starts (chapter-close.ts, after the refresh that plans it).
export function setChapterAct(chapterId: string, act: number | null, saga: number | null): Chapter | null {
  getDatabase()
    .prepare(`UPDATE chapters SET act = ?, saga = ?, updated_at = ? WHERE id = ?`)
    .run(act, saga, nowIso(), chapterId);
  return getChapter(chapterId);
}

// Semantic-index support: the chapter summary's embedding, used for
// phase-1 chapter picking in recall (src/lib/dm/memory-index.ts).
export function setChapterEmbedding(chapterId: string, embedding: Buffer) {
  getDatabase()
    .prepare(`UPDATE chapters SET embedding = ? WHERE id = ?`)
    .run(embedding, chapterId);
}

// title and summary come along so phase-1 recall can score chapters
// lexically as well as by embedding; a chapter whose summary names the person
// being asked about should place even when its vector does not stand out.
export function listChapterEmbeddings(
  campaignId: string,
): Array<{ id: string; index: number; title: string; summary: string; embedding: Buffer | null }> {
  return getDatabase()
    .prepare(
      `SELECT id, chapter_index, title, summary, embedding FROM chapters
       WHERE campaign_id = ? AND status = 'closed'
       ORDER BY chapter_index ASC`,
    )
    .all(campaignId)
    .map((row) => {
      const raw = row as {
        id: string;
        chapter_index: number;
        title: string | null;
        summary: string | null;
        embedding: Buffer | null;
      };
      return {
        id: raw.id,
        index: raw.chapter_index,
        title: raw.title ?? "",
        summary: raw.summary ?? "",
        embedding: raw.embedding,
      };
    });
}

// Party lead edits to a closed chapter's title/summary/highlights.
export function updateChapter(
  chapterId: string,
  patch: { title?: string; summary?: string; highlights?: string[] },
): Chapter | null {
  const chapter = getChapter(chapterId);
  if (!chapter) {
    return null;
  }
  getDatabase()
    .prepare(
      `UPDATE chapters SET title = ?, summary = ?, highlights_json = ?, updated_at = ? WHERE id = ?`,
    )
    .run(
      (patch.title ?? chapter.title).slice(0, 120),
      (patch.summary ?? chapter.summary).slice(0, 8_000),
      JSON.stringify((patch.highlights ?? chapter.highlights).slice(0, 6)),
      nowIso(),
      chapterId,
    );
  return getChapter(chapterId);
}
