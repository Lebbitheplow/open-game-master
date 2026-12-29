// Who has been on stage: the people the GM's own passages gave a line to, by
// the record of who speaks each quote (src/lib/dm/speech.ts). A roster row
// says where someone was last put and what they are after; only the played
// scenes say that the table has just talked with them. Zero model calls.
import { getDatabase, parseJson } from "@/lib/db/core";
import { normalizeSpokenLines } from "@/lib/dm/speech";

export type StageRecord = {
  // The last passage they spoke in.
  seq: number;
  at: string;
  locationId: string | null;
  // The passages they spoke in, newest first.
  passages: string[];
};

// Enough passages for the last few chapters, few enough to read at a rest.
const PASSAGES_READ = 400;

export function stageRecords(campaignId: string, limit = PASSAGES_READ): Map<string, StageRecord> {
  const rows = getDatabase()
    .prepare(
      `SELECT seq, content, speech_json, COALESCE(location_id, told_at_location_id) AS location_id, created_at FROM campaign_messages
       WHERE campaign_id = ? AND author_type = 'dm' AND speech_json IS NOT NULL ORDER BY seq DESC LIMIT ?`,
    )
    .all(campaignId, limit) as Array<{ seq: number; content: string; speech_json: string; location_id: string | null; created_at: string }>;
  const records = new Map<string, StageRecord>();
  for (const row of rows) {
    const speakers = new Set(
      normalizeSpokenLines(parseJson<unknown>(row.speech_json, null))
        // A reroll's record covers every take; only the one shown was read.
        .flatMap(({ line, speaker }) => (speaker.kind === "npc" && row.content.includes(line) ? [speaker.id] : [])),
    );
    for (const id of speakers) {
      const record = records.get(id) ?? { seq: row.seq, at: row.created_at, locationId: row.location_id, passages: [] };
      record.passages.push(row.content);
      records.set(id, record);
    }
  }
  return records;
}
