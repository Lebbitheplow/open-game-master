import { getDatabase, parseJson } from "@/lib/db/core";
import { listSheets } from "@/lib/db/sheets";
import {
  countTallies,
  emptyCounts,
  sessionsAttended,
  sessionsFrom,
  tallyLeaders,
  type TallyActivity,
  type TallyAudit,
  type TallyCounts,
  type TallyKey,
  type TallyRoll,
  type TallySession,
} from "@/lib/tallies-logic";

// The tallies a table reads (the sheet's Tallies, the Party tab's), from the
// record: the rolls, the sheets' change log, the fights' enemy rows, what was
// said and the session events. Counted fresh on each read: a tally is never
// stored, so a turn taken back or a change undone is gone from it too.
// src/lib/tallies-logic.ts has the rules.

export type CharacterTallies = {
  id: string;
  name: string;
  // The whole campaign so far.
  campaign: TallyCounts;
  // The latest session (the one under way, or the one last ended).
  session: TallyCounts;
};

export type TalliesView = {
  // The session `session` counts are for, or null before any record.
  session: { number: number; ongoing: boolean } | null;
  characters: CharacterTallies[];
  // Who leads each tally over the campaign, by character id.
  leaders: Partial<Record<TallyKey, string>>;
};

type RollRow = {
  character_id: string | null;
  roll_kind: string;
  total: number;
  applied: number;
  target_enemy_id: string | null;
  crit: string | null;
  attacker_json: string | null;
  used_kind: string | null;
  used_name: string | null;
  visibility: string | null;
  created_at: string;
};

// Only the fields a tally reads, so a long campaign's rolls are not parsed
// whole.
function readRolls(campaignId: string): TallyRoll[] {
  const rows = getDatabase()
    .prepare(
      `SELECT character_id, roll_kind, total, applied, target_enemy_id,
              json_extract(breakdown_json, '$.crit') AS crit, attacker_json,
              json_extract(parts_json, '$.used.kind') AS used_kind, json_extract(parts_json, '$.used.name') AS used_name,
              visibility, created_at
       FROM rolls WHERE campaign_id = ? ORDER BY created_at ASC, rowid ASC`,
    )
    .all(campaignId) as RollRow[];
  return rows.map((row) => {
    const attacker = parseJson<{ kind?: string; id?: string | null } | null>(row.attacker_json ?? "null", null);
    return {
      // Who made it (encounter-summary.ts rollerOf): the attacker when one is
      // recorded, else the sheet the roll concerns.
      rollerId: attacker ? (attacker.kind === "sheet" ? (attacker.id ?? null) : null) : row.character_id,
      kind: row.roll_kind,
      total: row.total,
      landedOn: row.applied && row.target_enemy_id ? row.target_enemy_id : null,
      crit: row.crit === "nat20" || row.crit === "nat1" ? row.crit : null,
      spell: row.used_kind === "spell" && typeof row.used_name === "string" ? row.used_name : "",
      at: row.created_at,
      open: (row.visibility ?? "public") === "public",
    };
  });
}

type AuditRow = { character_id: string; kind: string; delta_json: string; created_at: string };

function readAudits(campaignId: string): { audits: TallyAudit[]; touched: TallyActivity[] } {
  const rows = getDatabase()
    .prepare(
      `SELECT character_id, kind, delta_json, created_at FROM sheet_audit
       WHERE campaign_id = ? AND reverted_at IS NULL AND kind != 'undo' ORDER BY seq ASC`,
    )
    .all(campaignId) as AuditRow[];
  const audits: TallyAudit[] = [];
  const touched: TallyActivity[] = [];
  for (const row of rows) {
    touched.push({ characterId: row.character_id, at: row.created_at });
    if (row.kind !== "apply_damage" && row.kind !== "heal" && row.kind !== "use_spell_slot") continue;
    const delta = parseJson<Record<string, unknown>>(row.delta_json, {});
    // What the heal restored where the record says it, else what was asked.
    const amount = Number(delta.restored ?? delta.amount ?? delta.damage ?? delta.healed ?? delta.hp ?? 0);
    audits.push({
      characterId: row.character_id,
      kind: row.kind,
      amount: Number.isFinite(amount) ? amount : 0,
      by: typeof delta.by === "string" && delta.by ? delta.by : null,
      spell: typeof delta.spell === "string" ? delta.spell : "",
      at: row.created_at,
    });
  }
  return { audits, touched };
}

function readDead(campaignId: string): Set<string> {
  const rows = getDatabase()
    .prepare(`SELECT id FROM encounter_enemies WHERE campaign_id = ? AND status = 'dead'`)
    .all(campaignId) as Array<{ id: string }>;
  return new Set(rows.map((row) => row.id));
}

function readSpoken(campaignId: string): TallyActivity[] {
  const rows = getDatabase()
    .prepare(`SELECT character_id, created_at FROM campaign_messages WHERE campaign_id = ? AND author_type = 'player' AND character_id IS NOT NULL`)
    .all(campaignId) as Array<{ character_id: string; created_at: string }>;
  return rows.map((row) => ({ characterId: row.character_id, at: row.created_at }));
}

// The campaign's sessions (src/lib/dm/session-hold.ts writes their events).
export function campaignSessions(campaignId: string): TallySession[] {
  const rows = getDatabase()
    .prepare(`SELECT type, payload_json, created_at FROM campaign_events WHERE campaign_id = ? AND type IN ('session_started', 'session_ended') ORDER BY seq ASC`)
    .all(campaignId) as Array<{ type: string; payload_json: string; created_at: string }>;
  return sessionsFrom(
    rows.map((row) => {
      const payload = parseJson<{ number?: unknown }>(row.payload_json, {});
      return { type: row.type, at: row.created_at, ...(typeof payload.number === "number" ? { number: payload.number } : {}) };
    }),
  );
}

type TallyRecord = {
  sheets: Array<{ id: string; name: string }>;
  rolls: TallyRoll[];
  audits: TallyAudit[];
  dead: Set<string>;
  sessions: TallySession[];
  attended: Map<string, number[]>;
};

function readRecord(campaignId: string): TallyRecord {
  const sheets = listSheets(campaignId).map((sheet) => ({ id: sheet.id, name: sheet.name }));
  const rolls = readRolls(campaignId);
  const { audits, touched } = readAudits(campaignId);
  const sessions = campaignSessions(campaignId);
  const activity: TallyActivity[] = [
    ...rolls.filter((roll) => roll.rollerId && roll.open).map((roll) => ({ characterId: roll.rollerId!, at: roll.at })),
    ...touched,
    ...readSpoken(campaignId),
  ];
  return { sheets, rolls, audits, dead: readDead(campaignId), sessions, attended: sessionsAttended(sessions, activity) };
}

function countsFor(record: TallyRecord, session: TallySession | null): Map<string, TallyCounts> {
  const counts = countTallies({ characterIds: record.sheets.map((sheet) => sheet.id), rolls: record.rolls, audits: record.audits, dead: record.dead, session });
  for (const [id, line] of counts) {
    const seen = record.attended.get(id) ?? [];
    line.sessions = session ? (seen.includes(session.number) ? 1 : 0) : seen.length;
  }
  return counts;
}

// Every party character's tallies, for the campaign and its latest session.
export function campaignTallies(campaignId: string): TalliesView {
  const record = readRecord(campaignId);
  const latest = record.sessions.at(-1) ?? null;
  const whole = countsFor(record, null);
  const recent = countsFor(record, latest);
  const characters = record.sheets.map((sheet) => ({
    id: sheet.id,
    name: sheet.name,
    campaign: whole.get(sheet.id) ?? emptyCounts(),
    session: recent.get(sheet.id) ?? emptyCounts(),
  }));
  return {
    session: latest ? { number: latest.number, ongoing: latest.to === null } : null,
    characters,
    leaders: tallyLeaders(characters.map((character) => ({ id: character.id, counts: character.campaign }))),
  };
}

// One session's tallies, for whatever writes about that session (a recap's
// "This session: 42 damage, 2 foes down", tallies-logic.ts tallyLine). Empty
// for a session the campaign has not had.
export function sessionTallies(campaignId: string, number: number): Array<{ id: string; name: string; counts: TallyCounts }> {
  const record = readRecord(campaignId);
  const session = record.sessions.find((candidate) => candidate.number === number);
  if (!session) return [];
  const counts = countsFor(record, session);
  return record.sheets.map((sheet) => ({ id: sheet.id, name: sheet.name, counts: counts.get(sheet.id) ?? emptyCounts() }));
}
