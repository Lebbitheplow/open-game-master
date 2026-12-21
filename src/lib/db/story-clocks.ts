import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import {
  MAX_CLOCKS,
  normalizeClock,
  type ClockDraft,
  type StoryClock,
} from "@/lib/story/clocks-logic";

// Progress clocks, stored. The decisions (what a clock accepts, how it
// moves, what a day is worth) are src/lib/story/clocks-logic.ts; this file
// only reads and writes rows. Moving a clock at the table, with its event and
// its notice, is src/lib/dm/story-progress.ts.

type Row = {
  id: string;
  campaign_id: string;
  name: string;
  segments: number;
  filled: number;
  attach_kind: string;
  attach_id: string;
  fills: string;
  pace: string;
  carry: number;
  history_json: string;
  filled_at: string | null;
  sort: number;
  created_at: string;
  updated_at: string;
};

function mapRow(row: Row): StoryClock {
  const clock = normalizeClock(
    {
      id: row.id,
      name: row.name,
      segments: row.segments,
      filled: row.filled,
      attachKind: row.attach_kind,
      attachId: row.attach_id,
      fills: row.fills,
      pace: row.pace,
      carry: row.carry,
      history: parseJson<unknown[]>(row.history_json, []),
      filledAt: row.filled_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    },
    row.updated_at,
  );
  // A row that no longer reads as a clock (written by hand, or by a build
  // that allowed an empty "fills") still lists, named as it is.
  return (
    clock ?? {
      id: row.id,
      name: row.name || "Clock",
      segments: Math.max(2, row.segments),
      filled: Math.max(0, row.filled),
      attachKind: "threat",
      attachId: "",
      fills: row.fills || "something happens.",
      pace: "manual",
      carry: 0,
      history: [],
      filledAt: row.filled_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  );
}

export function listStoryClocks(campaignId: string): StoryClock[] {
  return (
    getDatabase()
      .prepare(`SELECT * FROM story_clocks WHERE campaign_id = ? ORDER BY sort, created_at, rowid`)
      .all(campaignId) as Row[]
  ).map(mapRow);
}

export function countStoryClocks(campaignId: string): number {
  return (getDatabase().prepare(`SELECT COUNT(*) AS n FROM story_clocks WHERE campaign_id = ?`).get(campaignId) as { n: number }).n;
}

export function getStoryClock(campaignId: string, clockId: string): StoryClock | null {
  const row = getDatabase()
    .prepare(`SELECT * FROM story_clocks WHERE campaign_id = ? AND id = ?`)
    .get(campaignId, clockId) as Row | undefined;
  return row ? mapRow(row) : null;
}

export function insertStoryClock(
  campaignId: string,
  draft: ClockDraft & Partial<Pick<StoryClock, "filled" | "history" | "carry" | "filledAt">>,
): StoryClock | { error: string } {
  if (countStoryClocks(campaignId) >= MAX_CLOCKS) {
    return { error: `A campaign holds at most ${MAX_CLOCKS} clocks. Delete one that has played out first.` };
  }
  const now = nowIso();
  const id = crypto.randomUUID();
  const filled = Math.min(draft.segments, Math.max(0, draft.filled ?? 0));
  const sort = (getDatabase().prepare(`SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM story_clocks WHERE campaign_id = ?`).get(campaignId) as { n: number }).n;
  getDatabase()
    .prepare(
      `INSERT INTO story_clocks
         (id, campaign_id, name, segments, filled, attach_kind, attach_id, fills, pace, carry, history_json, filled_at, sort, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      campaignId,
      draft.name,
      draft.segments,
      filled,
      draft.attachKind,
      draft.attachId,
      draft.fills,
      draft.pace,
      draft.carry ?? 0,
      JSON.stringify(draft.history ?? []),
      filled >= draft.segments ? draft.filledAt ?? now : null,
      sort,
      now,
      now,
    );
  globalThis.__odmTurnHeadHook?.(campaignId);
  return getStoryClock(campaignId, id) as StoryClock;
}

// The author's fields. A clock cut to fewer segments than it has filled is
// full, not over-full.
export function updateStoryClockDraft(campaignId: string, clockId: string, draft: ClockDraft): StoryClock | null {
  const current = getStoryClock(campaignId, clockId);
  if (!current) return null;
  const filled = Math.min(draft.segments, current.filled);
  const now = nowIso();
  getDatabase()
    .prepare(
      `UPDATE story_clocks SET name = ?, segments = ?, filled = ?, attach_kind = ?, attach_id = ?, fills = ?, pace = ?,
         filled_at = ?, updated_at = ? WHERE campaign_id = ? AND id = ?`,
    )
    .run(
      draft.name,
      draft.segments,
      filled,
      draft.attachKind,
      draft.attachId,
      draft.fills,
      draft.pace,
      filled >= draft.segments ? current.filledAt ?? now : null,
      now,
      campaignId,
      clockId,
    );
  return getStoryClock(campaignId, clockId);
}

// The clock as a move left it (src/lib/story/clocks-logic.ts moveClock).
export function saveStoryClockState(campaignId: string, clock: StoryClock): void {
  getDatabase()
    .prepare(
      `UPDATE story_clocks SET filled = ?, carry = ?, history_json = ?, filled_at = ?, updated_at = ?
        WHERE campaign_id = ? AND id = ?`,
    )
    .run(clock.filled, clock.carry, JSON.stringify(clock.history), clock.filledAt, clock.updatedAt, campaignId, clock.id);
}

export function deleteStoryClock(campaignId: string, clockId: string): boolean {
  return getDatabase().prepare(`DELETE FROM story_clocks WHERE campaign_id = ? AND id = ?`).run(campaignId, clockId).changes > 0;
}

// A faction or quest that is deleted takes its clocks' attachment with it:
// the clock becomes a threat of its own rather than vanishing, because a
// clock half-filled by play is the table's history.
export function detachStoryClocks(campaignId: string, attachKind: "faction" | "quest", attachId: string): void {
  getDatabase()
    .prepare(
      `UPDATE story_clocks SET attach_kind = 'threat', attach_id = '', updated_at = ?
        WHERE campaign_id = ? AND attach_kind = ? AND attach_id = ?`,
    )
    .run(nowIso(), campaignId, attachKind, attachId);
}

// Copies every clock into another campaign, state and history whole, with
// each attachment mapped through `attach` (null leaves the clock a threat).
// Used by a campaign clone and by a workshop's import into a campaign.
export function copyStoryClocks(
  fromCampaignId: string,
  toCampaignId: string,
  attach: (clock: StoryClock) => { kind: StoryClock["attachKind"]; id: string } | null,
  only?: (clock: StoryClock) => boolean,
): number {
  const taken = new Set(listStoryClocks(toCampaignId).map((clock) => clock.name.toLowerCase()));
  let copied = 0;
  for (const clock of listStoryClocks(fromCampaignId)) {
    if ((only && !only(clock)) || taken.has(clock.name.toLowerCase())) {
      continue;
    }
    const target = attach(clock);
    const made = insertStoryClock(toCampaignId, {
      name: clock.name,
      segments: clock.segments,
      attachKind: target?.kind ?? "threat",
      attachId: target?.id ?? "",
      fills: clock.fills,
      pace: clock.pace,
      filled: clock.filled,
      carry: clock.carry,
      history: clock.history,
      filledAt: clock.filledAt,
    });
    if (!("error" in made)) {
      taken.add(clock.name.toLowerCase());
      copied += 1;
    }
  }
  return copied;
}
