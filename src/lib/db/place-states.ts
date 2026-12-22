import { getDatabase } from "@/lib/db/core";
import {
  parsePlaceHistory,
  parsePlaceState,
  type PlaceHistoryEntry,
  type PlaceState,
} from "@/lib/world/place-state-logic";

// What has happened to each place (src/lib/world/place-state-logic.ts), on
// the place's own row (locations.state_json, state_history_json). Kept out
// of CampaignLocation on purpose: every seat is sent the places through the
// snapshot and location_updated, and a state the party has not heard is the
// GM's secret. Seats read it through /api/campaigns/[id]/places, scoped.

export type PlaceRecord = {
  locationId: string;
  name: string;
  parentName: string | null;
  state: PlaceState | null;
  history: PlaceHistoryEntry[];
};

type Row = { id: string; name: string; parent_name: string | null; state_json: string; state_history_json: string };

function mapRecord(row: Row): PlaceRecord {
  return {
    locationId: row.id,
    name: row.name,
    parentName: row.parent_name || null,
    state: parsePlaceState(row.state_json),
    history: parsePlaceHistory(row.state_history_json),
  };
}

export function getPlaceRecord(campaignId: string, locationId: string): PlaceRecord | null {
  const row = getDatabase()
    .prepare(`SELECT id, name, parent_name, state_json, state_history_json FROM locations WHERE campaign_id = ? AND id = ?`)
    .get(campaignId, locationId) as Row | undefined;
  return row ? mapRecord(row) : null;
}

// Every place that has a state now or had one once.
export function listPlaceRecords(campaignId: string): PlaceRecord[] {
  const rows = getDatabase()
    .prepare(
      `SELECT id, name, parent_name, state_json, state_history_json FROM locations
       WHERE campaign_id = ? AND (state_json != '' OR state_history_json != '[]')
       ORDER BY name`,
    )
    .all(campaignId) as Row[];
  return rows.map(mapRecord);
}

// Not a change to the place's description, so updated_at (the area list's
// order) is left alone: a town razed off screen should not jump to the top
// of the party's list and give it away.
export function savePlaceRecord(campaignId: string, locationId: string, state: PlaceState | null, history: PlaceHistoryEntry[]): void {
  getDatabase()
    .prepare(`UPDATE locations SET state_json = ?, state_history_json = ? WHERE campaign_id = ? AND id = ?`)
    .run(state ? JSON.stringify(state) : "", JSON.stringify(history), campaignId, locationId);
}
