import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import { sessionHoldFrom } from "@/lib/dm/session-hold-logic";
import type { Proposal } from "@/lib/worldforge/session-proposals-logic";

// What a session that ended proposed for its campaign's world (schema note
// in src/lib/db/schema; the reading: src/lib/dm/session-proposals.ts). One row per
// session: being read, ready with its list, or failed with why. Applying or
// dismissing a proposal marks it in the list, so a reload shows what is
// left to decide.

export type ProposalRun = {
  sessionNumber: number;
  status: "running" | "ready" | "failed";
  // "model": the storyteller's helper read the session; "names": no model
  // answered, so the list is the names the session says that the world has
  // not; with "partly" when a long session was read only so far.
  source: string;
  proposals: Proposal[];
  error: string;
  updatedAt: string;
};

type Row = { session_number: number; status: ProposalRun["status"]; source: string; proposals_json: string; error: string; updated_at: string };

const mapRow = (row: Row): ProposalRun => ({
  sessionNumber: row.session_number,
  status: row.status,
  source: row.source,
  proposals: parseJson<Proposal[]>(row.proposals_json, []),
  error: row.error,
  updatedAt: row.updated_at,
});

export function getProposalRun(campaignId: string, sessionNumber: number): ProposalRun | null {
  const row = getDatabase()
    .prepare(`SELECT session_number, status, source, proposals_json, error, updated_at FROM session_proposals WHERE campaign_id = ? AND session_number = ?`)
    .get(campaignId, sessionNumber) as Row | undefined;
  return row ? mapRow(row) : null;
}

export function listProposalRuns(campaignId: string): ProposalRun[] {
  const rows = getDatabase()
    .prepare(`SELECT session_number, status, source, proposals_json, error, updated_at FROM session_proposals WHERE campaign_id = ? ORDER BY session_number DESC`)
    .all(campaignId) as Row[];
  return rows.map(mapRow);
}

// Marks a session as being read. False when it already is, so two presses
// (or the end of a session and a press) read it once.
export function claimProposalRun(campaignId: string, sessionNumber: number): boolean {
  const db = getDatabase();
  const at = nowIso();
  const current = getProposalRun(campaignId, sessionNumber);
  if (current?.status === "running") return false;
  db.prepare(
    `INSERT INTO session_proposals (campaign_id, session_number, status, source, proposals_json, error, created_at, updated_at)
     VALUES (?, ?, 'running', '', '[]', '', ?, ?)
     ON CONFLICT (campaign_id, session_number) DO UPDATE SET status = 'running', error = '', updated_at = excluded.updated_at`,
  ).run(campaignId, sessionNumber, at, at);
  return true;
}

export function finishProposalRun(campaignId: string, sessionNumber: number, outcome: { proposals: Proposal[]; source: string } | { error: string }): void {
  const db = getDatabase();
  if ("error" in outcome) {
    db.prepare(`UPDATE session_proposals SET status = 'failed', error = ?, updated_at = ? WHERE campaign_id = ? AND session_number = ?`).run(
      outcome.error,
      nowIso(),
      campaignId,
      sessionNumber,
    );
    return;
  }
  db.prepare(`UPDATE session_proposals SET status = 'ready', source = ?, proposals_json = ?, error = '', updated_at = ? WHERE campaign_id = ? AND session_number = ?`).run(
    outcome.source,
    JSON.stringify(outcome.proposals),
    nowIso(),
    campaignId,
    sessionNumber,
  );
}

// A run a restart cut off reads as failed, so it can be read again.
export function settleStaleRuns(campaignId: string): void {
  getDatabase()
    .prepare(`UPDATE session_proposals SET status = 'failed', error = 'The server restarted while this session was being read. Read it again.' WHERE campaign_id = ? AND status = 'running' AND updated_at < ?`)
    .run(campaignId, new Date(Date.now() - 30 * 60_000).toISOString());
}

export function saveProposals(campaignId: string, sessionNumber: number, proposals: Proposal[]): void {
  getDatabase()
    .prepare(`UPDATE session_proposals SET proposals_json = ?, updated_at = ? WHERE campaign_id = ? AND session_number = ?`)
    .run(JSON.stringify(proposals), nowIso(), campaignId, sessionNumber);
}

export type SessionSpan = { number: number; fromSeq: number; toSeq: number; endedAt: number };

// Every session that ended, with the stretch of the table's sequence it
// covered: from the start that opened it (the campaign's first line, for
// the first) to the end that closed it, newest first.
export function endedSessions(campaignId: string): SessionSpan[] {
  const rows = getDatabase()
    .prepare(`SELECT seq, type, payload_json FROM campaign_events WHERE campaign_id = ? AND type IN ('session_started', 'session_ended') ORDER BY seq ASC`)
    .all(campaignId) as Array<{ seq: number; type: string; payload_json: string }>;
  const spans: SessionSpan[] = [];
  let startedAt = 0;
  for (const row of rows) {
    if (row.type === "session_started") {
      startedAt = row.seq;
      continue;
    }
    const hold = sessionHoldFrom(parseJson<unknown>(row.payload_json, null));
    spans.push({ number: hold?.number ?? spans.length + 1, fromSeq: startedAt + 1, toSeq: row.seq, endedAt: hold?.at ?? 0 });
  }
  return spans.reverse();
}
