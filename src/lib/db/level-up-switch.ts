// Whether a campaign plays with the Level Up add-on, and what of it a stored
// row shows a table that does not (src/lib/srd/level-up-logic.ts). The two
// readers of a creature's conditions (db/sheets.ts mapSheet, db/encounters.ts
// mapEnemy) and the two writers go through here, so the levels a table had
// gained wait on the row, out of sight of every rule, until it is on again.

import { getDatabase, parseJson } from "@/lib/db/core";
import { keptDormant, mayHoldLevelUp, shownConditions } from "@/lib/srd/level-up-logic";
import type { ConditionMetaMap } from "@/lib/dm/condition-logic";

// Read from the row and not through getCampaignById: a sheet is mapped on
// every read, and only one that holds something of the add-on's gets here.
export function levelUpOn(campaignId: string): boolean {
  const row = getDatabase()
    .prepare(`SELECT json_extract(game_settings_json, '$.levelUp') AS chosen FROM campaigns WHERE id = ?`)
    .get(campaignId) as { chosen: unknown } | undefined;
  return row?.chosen === 1;
}

type Held = { conditions: string[]; meta: ConditionMetaMap };

function parsed(conditionsJson: string | null, metaJson: string | null): Held {
  return {
    conditions: parseJson<string[]>(conditionsJson, []),
    meta: parseJson<ConditionMetaMap>(metaJson, {}),
  };
}

export function shownFromRow(campaignId: string, conditionsJson: string | null, metaJson: string | null): Held {
  const held = parsed(conditionsJson, metaJson);
  return mayHoldLevelUp(conditionsJson ?? "") && !levelUpOn(campaignId) ? shownConditions(held.conditions, held.meta) : held;
}

// The list a write puts on the row: what was written, and what the row holds
// that its writer was not shown.
export function withDormant(table: "character_sheets" | "encounter_enemies", id: string, written: Held): Held {
  const row = getDatabase()
    .prepare(`SELECT campaign_id, conditions_json, condition_meta_json FROM ${table} WHERE id = ?`)
    .get(id) as { campaign_id: string; conditions_json: string | null; condition_meta_json: string | null } | undefined;
  if (!row || !mayHoldLevelUp(row.conditions_json ?? "") || levelUpOn(row.campaign_id)) {
    return written;
  }
  return keptDormant(written, parsed(row.conditions_json, row.condition_meta_json));
}
