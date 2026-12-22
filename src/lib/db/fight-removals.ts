import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import type { FightTraces } from "@/lib/dm/fight-removal-logic";
import type { KeptRow } from "@/lib/db/turn-rows";

// The creatures a person took out of the running fight
// (src/lib/dm/fight-removal.ts). The creature's own row leaves
// encounter_enemies, so everything that counts the fight (its experience, its
// summary, who is left standing, an NPC's record, the storyteller's GAME
// STATE) reads a fight it was never in, with no reader having to know. What
// went with it is kept here, for as long as the fight runs, so it can be put
// back. The rows go with the fight's own row (cascade), and the ones of a
// fight that is over go when the next creature is taken out.

export type RemovalSnapshot = {
  // Its place in the fight's own records.
  traces: FightTraces;
  // The spell each caster in the fight was holding: a hold on the creature
  // that has ended since does not come back with it.
  spells: Record<string, string>;
  // Every row its going changed, as it was before and as it was left
  // (src/lib/db/turn-rows.ts): its own, and what it held on others.
  rows: KeptRow[];
  // Where it stood, or null when it had no place on the board.
  stood: { mapId: string; x: number; y: number } | null;
  // Whose turn it was once it had gone (encounters.ts turnKey): what it held
  // on others comes back only while that turn still runs.
  turn: string;
};

export type FightRemoval = {
  id: string;
  encounterId: string;
  enemyId: string;
  name: string;
  // The table never saw it: only who runs the fight reads its name.
  hidden: boolean;
  snapshot: RemovalSnapshot;
};

type RemovalRow = {
  id: string;
  encounter_id: string;
  enemy_id: string;
  name: string;
  hidden: number;
  snapshot_json: string;
};

function mapRow(row: RemovalRow): FightRemoval | null {
  const snapshot = parseJson<RemovalSnapshot | null>(row.snapshot_json, null);
  return snapshot
    ? { id: row.id, encounterId: row.encounter_id, enemyId: row.enemy_id, name: row.name, hidden: row.hidden === 1, snapshot }
    : null;
}

export function recordRemoval(input: {
  campaignId: string;
  encounterId: string;
  enemyId: string;
  name: string;
  hidden: boolean;
  snapshot: RemovalSnapshot;
}) {
  const db = getDatabase();
  db.prepare(`DELETE FROM fight_removals WHERE campaign_id = ? AND encounter_id <> ?`).run(input.campaignId, input.encounterId);
  db.prepare(
    `INSERT OR REPLACE INTO fight_removals (id, campaign_id, encounter_id, enemy_id, name, hidden, snapshot_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    crypto.randomUUID(),
    input.campaignId,
    input.encounterId,
    input.enemyId,
    input.name,
    input.hidden ? 1 : 0,
    JSON.stringify(input.snapshot),
    nowIso(),
  );
}

export function listRemovals(encounterId: string): FightRemoval[] {
  const rows = getDatabase()
    .prepare(`SELECT * FROM fight_removals WHERE encounter_id = ? ORDER BY created_at ASC, rowid ASC`)
    .all(encounterId) as RemovalRow[];
  return rows.flatMap((row) => mapRow(row) ?? []);
}

export function getRemoval(encounterId: string, enemyId: string): FightRemoval | null {
  const row = getDatabase()
    .prepare(`SELECT * FROM fight_removals WHERE encounter_id = ? AND enemy_id = ?`)
    .get(encounterId, enemyId) as RemovalRow | undefined;
  return row ? mapRow(row) : null;
}

export function updateRemoval(id: string, snapshot: RemovalSnapshot) {
  getDatabase().prepare(`UPDATE fight_removals SET snapshot_json = ? WHERE id = ?`).run(JSON.stringify(snapshot), id);
}

export function forgetRemoval(id: string) {
  getDatabase().prepare(`DELETE FROM fight_removals WHERE id = ?`).run(id);
}
