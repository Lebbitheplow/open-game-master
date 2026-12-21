import { byName, findNamed } from "@/lib/language/text-logic";
import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import { clampPower, normalizeFactionAttitude, type Faction, type FactionAttitude } from "@/lib/dm/faction-logic";
import { isUploadedImagePath } from "@/lib/uploads";
import { normalizeFactionKind, normalizeRanks, normalizeValues, type FactionKind, type FactionRank, type FactionValues } from "@/lib/dm/faction-ranks-logic";

// Faction storage (docs/vtt-parity-implementation-plan.md section 6).

type Row = {
  id: string;
  campaign_id: string;
  name: string;
  blurb: string;
  goal: string;
  attitude_to_party: string;
  power: number;
  tags_json: string;
  portrait_path: string | null;
  kind: string | null;
  ranks_json: string | null;
  values_json: string | null;
  created_at: string;
  updated_at: string;
};

function map(row: Row): Faction {
  return {
    id: row.id,
    campaignId: row.campaign_id,
    name: row.name,
    blurb: row.blurb,
    goal: row.goal,
    attitude: normalizeFactionAttitude(row.attitude_to_party),
    power: clampPower(row.power),
    tags: parseJson<string[]>(row.tags_json, []),
    portraitPath: isUploadedImagePath(row.portrait_path) ? row.portrait_path : "",
    kind: normalizeFactionKind(row.kind),
    ranks: normalizeRanks(parseJson<unknown>(row.ranks_json ?? "[]", [])),
    values: normalizeValues(parseJson<unknown>(row.values_json ?? "{}", {})),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listFactions(campaignId: string): Faction[] {
  return (
    getDatabase()
      .prepare(`SELECT * FROM factions WHERE campaign_id = ?`)
      .all(campaignId) as Row[]
  )
    .map(map)
    .sort(byName);
}

export function getFaction(factionId: string): Faction | null {
  const row = getDatabase().prepare(`SELECT * FROM factions WHERE id = ?`).get(factionId) as Row | undefined;
  return row ? map(row) : null;
}

// The whole name, compared by Unicode case (src/lib/language), never
// SQLite's ASCII-only NOCASE; a miss is the caller's to refuse with the
// factions there are.
export function findFactionByName(campaignId: string, name: string): Faction | null {
  return findNamed(listFactions(campaignId), name, (faction) => [faction.name]);
}

export type FactionInput = {
  name: string;
  blurb?: string;
  goal?: string;
  attitude?: FactionAttitude;
  power?: number;
  tags?: string[];
  portraitPath?: string;
  kind?: FactionKind;
  // As a form or a bundle sends them: normalizeRanks and normalizeValues
  // keep what is sound.
  ranks?: readonly FactionRank[] | readonly unknown[];
  values?: FactionValues | unknown;
};

export function insertFaction(campaignId: string, input: FactionInput): Faction {
  const id = crypto.randomUUID();
  const now = nowIso();
  getDatabase()
    .prepare(
      `INSERT INTO factions (id, campaign_id, name, blurb, goal, attitude_to_party, power, tags_json, portrait_path, kind, ranks_json, values_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      campaignId,
      input.name.trim().slice(0, 80),
      (input.blurb ?? "").trim().slice(0, 400),
      (input.goal ?? "").trim().slice(0, 400),
      normalizeFactionAttitude(input.attitude),
      clampPower(input.power ?? 1),
      JSON.stringify((input.tags ?? []).map((tag) => tag.trim().slice(0, 40)).filter(Boolean).slice(0, 8)),
      input.portraitPath && isUploadedImagePath(input.portraitPath) ? input.portraitPath : "",
      normalizeFactionKind(input.kind),
      JSON.stringify(normalizeRanks(input.ranks ?? [])),
      JSON.stringify(normalizeValues(input.values ?? {})),
      now,
      now,
    );
  return getFaction(id)!;
}

export function updateFaction(factionId: string, patch: Partial<FactionInput>): Faction | null {
  const current = getFaction(factionId);
  if (!current) {
    return null;
  }
  getDatabase()
    .prepare(
      `UPDATE factions SET name = ?, blurb = ?, goal = ?, attitude_to_party = ?, power = ?, tags_json = ?, portrait_path = ?, kind = ?, ranks_json = ?, values_json = ?, updated_at = ? WHERE id = ?`,
    )
    .run(
      (patch.name ?? current.name).trim().slice(0, 80) || current.name,
      (patch.blurb ?? current.blurb).trim().slice(0, 400),
      (patch.goal ?? current.goal).trim().slice(0, 400),
      normalizeFactionAttitude(patch.attitude ?? current.attitude),
      clampPower(patch.power ?? current.power),
      JSON.stringify((patch.tags ?? current.tags).map((tag) => tag.trim().slice(0, 40)).filter(Boolean).slice(0, 8)),
      patch.portraitPath === undefined ? current.portraitPath : isUploadedImagePath(patch.portraitPath) ? patch.portraitPath : "",
      normalizeFactionKind(patch.kind ?? current.kind),
      JSON.stringify(normalizeRanks(patch.ranks ?? current.ranks)),
      JSON.stringify(normalizeValues(patch.values ?? current.values)),
      nowIso(),
      factionId,
    );
  return getFaction(factionId);
}

export function deleteFaction(factionId: string): void {
  const db = getDatabase();
  db.prepare(`UPDATE npcs SET faction_id = '' WHERE faction_id = ?`).run(factionId);
  // Its clocks stay, as threats of their own: a clock half-filled by play
  // is the table's history.
  db.prepare(`UPDATE story_clocks SET attach_kind = 'threat', attach_id = '' WHERE attach_kind = 'faction' AND attach_id = ?`).run(factionId);
  db.prepare(`DELETE FROM factions WHERE id = ?`).run(factionId);
}
