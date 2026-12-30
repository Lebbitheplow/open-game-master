import { byName, findNamed } from "@/lib/language/text-logic";
import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import { namesHeard } from "@/lib/dm/cast-logic";
import { clampPower, normalizeFactionAttitude, normalizeReach, type Faction, type FactionAttitude, type FactionReach } from "@/lib/dm/faction-logic";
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
  hidden: number | null;
  reach: string | null;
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
    hidden: Boolean(row.hidden),
    // A god has no size (type-presets.ts), whatever the group it was made
    // from, a file or a bundle said.
    reach: normalizeFactionKind(row.kind) === "deity" ? "" : normalizeReach(row.reach),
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
  hidden?: boolean;
  reach?: FactionReach;
};

export function insertFaction(campaignId: string, input: FactionInput): Faction {
  const id = crypto.randomUUID();
  const now = nowIso();
  getDatabase()
    .prepare(
      `INSERT INTO factions (id, campaign_id, name, blurb, goal, attitude_to_party, power, tags_json, portrait_path, kind, ranks_json, values_json, hidden, reach, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      input.hidden ? 1 : 0,
      normalizeReach(input.reach),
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
      `UPDATE factions SET name = ?, blurb = ?, goal = ?, attitude_to_party = ?, power = ?, tags_json = ?, portrait_path = ?, kind = ?, ranks_json = ?, values_json = ?, hidden = ?, reach = ?, updated_at = ? WHERE id = ?`,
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
      (patch.hidden ?? current.hidden) ? 1 : 0,
      normalizeReach(patch.reach ?? current.reach),
      nowIso(),
      factionId,
    );
  return getFaction(factionId);
}

// The factions and gods the party has not heard of, by id: what every reader
// for a player's seat leaves out.
export function hiddenFactionIds(campaignId: string): ReadonlySet<string> {
  const rows = getDatabase().prepare(`SELECT id FROM factions WHERE campaign_id = ? AND hidden = 1`).all(campaignId) as Array<{ id: string }>;
  return new Set(rows.map((row) => row.id));
}

// Whether a table in play has any: a workshop has no party to hear a name,
// and an import that writes its prep must not show what the author hid.
export function deliverableHidden(campaignId: string): boolean {
  return Boolean(
    getDatabase()
      .prepare(`SELECT 1 FROM factions JOIN campaigns ON campaigns.id = factions.campaign_id WHERE factions.campaign_id = ? AND factions.hidden = 1 AND campaigns.kind != 'workshop' LIMIT 1`)
      .get(campaignId),
  );
}

// A passage the table reads, keyed (heardKey): the hidden factions it names
// are known from here on. Returns the ones it named.
export function markFactionsHeard(campaignId: string, key: string): Faction[] {
  const heard = namesHeard(listFactions(campaignId).filter((faction) => faction.hidden), [key]);
  const show = getDatabase().prepare(`UPDATE factions SET hidden = 0, updated_at = ? WHERE id = ?`);
  const now = nowIso();
  for (const faction of heard) show.run(now, faction.id);
  return heard.map((faction) => ({ ...faction, hidden: false }));
}

export function deleteFaction(factionId: string): void {
  const db = getDatabase();
  db.prepare(`UPDATE npcs SET faction_id = '' WHERE faction_id = ?`).run(factionId);
  // Its clocks stay, as threats of their own: a clock half-filled by play
  // is the table's history.
  db.prepare(`UPDATE story_clocks SET attach_kind = 'threat', attach_id = '' WHERE attach_kind = 'faction' AND attach_id = ?`).run(factionId);
  db.prepare(`DELETE FROM factions WHERE id = ?`).run(factionId);
}
