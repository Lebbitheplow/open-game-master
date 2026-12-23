import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import type { Locale } from "@/lib/i18n/translate";
import { parseReader, sameReader, type StoryReader } from "@/lib/story-language-logic";

// The stored translations of the transcript, and the language each member
// reads (src/lib/dm/story-translation.ts is what makes and serves them).

export function getTranslation(messageId: string, locale: Locale, sourceHash: string): string | null {
  const row = getDatabase()
    .prepare(`SELECT content FROM message_translations WHERE message_id = ? AND locale = ? AND source_hash = ?`)
    .get(messageId, locale, sourceHash) as { content: string } | undefined;
  return row?.content ?? null;
}

// Every translation into one language of the messages named, by message and
// the words it was made from.
export function translationsOf(messageIds: readonly string[], locale: Locale): Map<string, string> {
  const rows = getDatabase()
    .prepare(
      `SELECT message_id, source_hash, content FROM message_translations
       WHERE locale = ? AND message_id IN (SELECT value FROM json_each(?))`,
    )
    .all(locale, JSON.stringify(messageIds)) as Array<{ message_id: string; source_hash: string; content: string }>;
  return new Map(rows.map((row) => [`${row.message_id}|${row.source_hash}`, row.content]));
}

export function saveTranslation(messageId: string, locale: Locale, sourceHash: string, content: string): void {
  getDatabase()
    .prepare(
      `INSERT INTO message_translations (message_id, locale, source_hash, content, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (message_id, locale, source_hash) DO UPDATE SET content = excluded.content, created_at = excluded.created_at`,
    )
    .run(messageId, locale, sourceHash, content, nowIso());
}

// Each member's reader, for those whose page has said what they read.
export function storyReaders(campaignId: string): Map<string, StoryReader> {
  const rows = getDatabase()
    .prepare(`SELECT user_id, reader_json FROM campaign_members WHERE campaign_id = ? AND reader_json IS NOT NULL`)
    .all(campaignId) as Array<{ user_id: string; reader_json: string }>;
  return new Map(
    rows.flatMap((row) => {
      const reader = parseReader(parseJson<unknown>(row.reader_json, null));
      return reader ? [[row.user_id, reader] as const] : [];
    }),
  );
}

// True when it changed: a page load writes nothing the row already says.
export function setStoryReader(campaignId: string, userId: string, reader: StoryReader): boolean {
  if (sameReader(storyReaders(campaignId).get(userId) ?? null, reader)) {
    return false;
  }
  return (
    getDatabase()
      .prepare(`UPDATE campaign_members SET reader_json = ? WHERE campaign_id = ? AND user_id = ?`)
      .run(JSON.stringify(reader), campaignId, userId).changes > 0
  );
}
