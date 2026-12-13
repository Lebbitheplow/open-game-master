import { getDatabase, nowIso } from "@/lib/db/core";
import { mergeEarlierEvents } from "@/lib/sequel-logic";

export const CHARACTER_EVENT_KINDS = [
  "achievement",
  "item",
  "relationship",
  "death",
  "level_up",
  "story",
] as const;
export type CharacterEventKind = (typeof CHARACTER_EVENT_KINDS)[number];

export type CharacterEvent = {
  id: string;
  libraryCharacterId: string | null;
  campaignCharacterId: string;
  campaignId: string;
  seq: number;
  kind: CharacterEventKind;
  summary: string;
  createdAt: string;
};

type EventRow = {
  id: string;
  library_character_id: string | null;
  campaign_character_id: string;
  campaign_id: string;
  seq: number;
  kind: CharacterEventKind;
  summary: string;
  created_at: string;
};

function mapEvent(row: EventRow): CharacterEvent {
  return {
    id: row.id,
    libraryCharacterId: row.library_character_id,
    campaignCharacterId: row.campaign_character_id,
    campaignId: row.campaign_id,
    seq: row.seq,
    kind: row.kind,
    summary: row.summary,
    createdAt: row.created_at,
  };
}

export function insertCharacterEvent(input: {
  libraryCharacterId: string | null;
  campaignCharacterId: string;
  campaignId: string;
  seq: number;
  kind: CharacterEventKind;
  summary: string;
}): CharacterEvent {
  const id = crypto.randomUUID();
  getDatabase()
    .prepare(
      `
        INSERT INTO character_events (
          id, library_character_id, campaign_character_id, campaign_id, seq,
          kind, summary, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
    )
    .run(
      id,
      input.libraryCharacterId,
      input.campaignCharacterId,
      input.campaignId,
      input.seq,
      input.kind,
      input.summary,
      nowIso(),
    );
  const row = getDatabase()
    .prepare(`SELECT * FROM character_events WHERE id = ?`)
    .get(id) as EventRow;
  return mapEvent(row);
}

export function listEventsForLibraryCharacter(
  libraryCharacterId: string,
  limit = 200,
): CharacterEvent[] {
  const rows = getDatabase()
    .prepare(
      `
        SELECT * FROM character_events
        WHERE library_character_id = ?
        ORDER BY created_at DESC LIMIT ?
      `,
    )
    .all(libraryCharacterId, limit * 2) as EventRow[];
  // A sequel keeps its own copy of the deeds it continues
  // (src/lib/db/sequel.ts), so while the earlier campaign stands the same
  // deed is on record twice: it is one deed.
  const seen = new Set<string>();
  return rows
    .filter((row) => {
      const key = `${row.kind}|${row.created_at}|${row.summary}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit)
    .map(mapEvent);
}

// Recent events per campaign character, for the GAME STATE block.
export function listRecentEventsForCampaign(
  campaignId: string,
  perCharacter = 3,
): Map<string, CharacterEvent[]> {
  const rows = getDatabase()
    .prepare(
      `SELECT * FROM character_events WHERE campaign_id = ? AND seq >= 0 ORDER BY seq DESC LIMIT 100`,
    )
    .all(campaignId) as EventRow[];
  const byCharacter = new Map<string, CharacterEvent[]>();
  for (const row of rows) {
    const list = byCharacter.get(row.campaign_character_id) ?? [];
    if (list.length < perCharacter) {
      list.push(mapEvent(row));
      byCharacter.set(row.campaign_character_id, list);
    }
  }
  return byCharacter;
}

// Latest milestones campaign-wide, oldest first, for the session event log.
export function listRecentCampaignEvents(campaignId: string, limit = 30): CharacterEvent[] {
  const rows = getDatabase()
    .prepare(
      `
        SELECT * FROM (
          SELECT * FROM character_events WHERE campaign_id = ? AND seq >= 0 ORDER BY seq DESC LIMIT ?
        ) ORDER BY seq ASC
      `,
    )
    .all(campaignId, limit) as EventRow[];
  return rows.map(mapEvent);
}

// Dedupe helper: has this character already recorded an identical summary?
export function hasRecentIdenticalEvent(
  campaignCharacterId: string,
  summary: string,
): boolean {
  const row = getDatabase()
    .prepare(
      `
        SELECT 1 FROM character_events
        WHERE campaign_character_id = ? AND summary = ?
        ORDER BY created_at DESC LIMIT 1
      `,
    )
    .get(campaignCharacterId, summary);
  return row !== undefined;
}

// Each hero's earlier deeds, newest first: what its library character did in
// the campaigns before this one, and the copies a sequel keeps of them
// (src/lib/sequel-logic.ts EARLIER_EVENT_SEQ), one line per deed. Level-ups
// are left out: the sheet already says the level. Keyed by the sheet id.
export function listEarlierEventsBySheet(
  campaignId: string,
  sheets: ReadonlyArray<{ id: string; libraryCharacterId: string | null }>,
  perCharacter = 3,
): Map<string, string[]> {
  const byLibrary = new Map(sheets.filter((sheet) => sheet.libraryCharacterId).map((sheet) => [sheet.libraryCharacterId as string, sheet.id]));
  const out = new Map<string, string[]>();
  if (!byLibrary.size) {
    return out;
  }
  const ids = [...byLibrary.keys()];
  const rows = getDatabase()
    .prepare(
      `SELECT library_character_id, summary FROM character_events
        WHERE library_character_id IN (${ids.map(() => "?").join(", ")})
          AND (campaign_id <> ? OR seq < 0) AND kind <> 'level_up'
        ORDER BY created_at DESC LIMIT ?`,
    )
    .all(...ids, campaignId, ids.length * perCharacter * 4) as Array<{ library_character_id: string; summary: string }>;
  for (const row of rows) {
    const sheetId = byLibrary.get(row.library_character_id);
    if (!sheetId) continue;
    const list = out.get(sheetId) ?? [];
    if (list.length < perCharacter && !list.includes(row.summary)) {
      list.push(row.summary);
      out.set(sheetId, list);
    }
  }
  return out;
}

// The events line the GM reads per hero (src/lib/dm/turn.ts, recap.ts):
// this table's own recent events, topped up with the hero's earlier deeds
// while it has fewer than `perCharacter` here, so a sequel's first scenes
// know what the heroes did before and the line costs no more than it did.
export function eventsForPrompt(
  campaignId: string,
  sheets: ReadonlyArray<{ id: string; libraryCharacterId: string | null }>,
  perCharacter = 3,
): Map<string, string[]> {
  const own = listRecentEventsForCampaign(campaignId, perCharacter);
  const earlier = listEarlierEventsBySheet(campaignId, sheets.filter((sheet) => (own.get(sheet.id)?.length ?? 0) < perCharacter), perCharacter);
  const out = new Map<string, string[]>();
  for (const id of new Set([...own.keys(), ...earlier.keys()])) {
    out.set(id, mergeEarlierEvents((own.get(id) ?? []).map((event) => event.summary), earlier.get(id) ?? [], perCharacter));
  }
  return out;
}
