import { forgetRecordVersions, keepRecordVersion } from "@/lib/db/record-versions";
import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import { byName } from "@/lib/language/text-logic";
import {
  EMPTY_TEMPLATE_MAP,
  expandRoster,
  normalizeTemplateExtras,
  parseRoster,
  type TemplateEnemy,
  type TemplateExtras,
  type TemplateMap,
} from "@/lib/dm/encounter-template-logic";
import { fitSetupToRoster, parseFightSetup, type FightSetup } from "@/lib/workshop/fight-setup-logic";

// Storage for prepared encounters. Rows are text: a roster, a battlefield
// hint, saved map settings and the DM's notes. Nothing here is a live
// combatant, which is the point; deploying a template runs the ordinary
// start_encounter path (src/lib/dm/encounter-templates.ts).

export type EncounterTemplate = {
  id: string;
  campaignId: string;
  name: string;
  enemies: TemplateEnemy[];
  battlefield: string;
  map: TemplateMap;
  notes: string;
  // Where each enemy starts, who is hidden, overrides and rewards
  // (src/lib/dm/encounter-template-logic.ts). Old rows read as empty.
  extras: TemplateExtras;
  // Cued by the lead of an AI-narrated table for the storyteller to run.
  cued: boolean;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
};

type TemplateRow = {
  id: string;
  campaign_id: string;
  name: string;
  enemies_json: string;
  battlefield: string;
  map_json: string;
  notes: string;
  extras_json: string | null;
  cued: number | null;
  created_by_user_id: string;
  created_at: string;
  updated_at: string;
};

function mapTemplate(row: TemplateRow): EncounterTemplate {
  return {
    id: row.id,
    campaignId: row.campaign_id,
    name: row.name,
    // Read through the roster parser, so a row a bundle wrote by hand ("goblin
    // x4", a bare name, a count of 0) counts as the editor would have saved it.
    enemies: parseRoster(parseJson<unknown>(row.enemies_json, [])),
    battlefield: row.battlefield ?? "",
    map: { ...EMPTY_TEMPLATE_MAP, ...parseJson<Partial<TemplateMap>>(row.map_json, {}) },
    notes: row.notes ?? "",
    extras: normalizeTemplateExtras(parseJson<unknown>(row.extras_json ?? "{}", {})),
    cued: row.cued === 1,
    createdByUserId: row.created_by_user_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listEncounterTemplates(campaignId: string): EncounterTemplate[] {
  const rows = getDatabase()
    .prepare(`SELECT * FROM encounter_templates WHERE campaign_id = ?`)
    .all(campaignId) as TemplateRow[];
  return rows.map(mapTemplate).sort(byName);
}

export function getEncounterTemplate(id: string): EncounterTemplate | null {
  const row = getDatabase()
    .prepare(`SELECT * FROM encounter_templates WHERE id = ?`)
    .get(id) as TemplateRow | undefined;
  return row ? mapTemplate(row) : null;
}

export function insertEncounterTemplate(input: {
  campaignId: string;
  name: string;
  enemies: TemplateEnemy[];
  battlefield: string;
  map: TemplateMap;
  notes: string;
  extras?: TemplateExtras;
  createdByUserId: string;
}): EncounterTemplate {
  const id = crypto.randomUUID();
  const now = nowIso();
  getDatabase()
    .prepare(
      `INSERT INTO encounter_templates
         (id, campaign_id, name, enemies_json, battlefield, map_json, notes, extras_json,
          created_by_user_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.campaignId,
      input.name,
      JSON.stringify(input.enemies),
      input.battlefield,
      JSON.stringify(input.map),
      input.notes,
      JSON.stringify(normalizeTemplateExtras(input.extras ?? {})),
      input.createdByUserId,
      now,
      now,
    );
  // A first prepared fight puts run_prepared_encounter on the narrator's
  // tool list: the next turn's first message is checked again (issue 942,
  // src/lib/dm/turn-warmup.ts scheduleNextTurnCheck).
  globalThis.__odmTurnHeadHook?.(input.campaignId);
  return getEncounterTemplate(id) as EncounterTemplate;
}

export function updateEncounterTemplate(
  id: string,
  patch: {
    name: string;
    enemies: TemplateEnemy[];
    battlefield: string;
    map: TemplateMap;
    notes: string;
    extras: TemplateExtras;
  },
): EncounterTemplate | null {
  // A roster edited under a saved set-up keeps the foes still in it, by kind
  // and number, and drops the rest (fight-setup-logic.ts fitSetupToRoster):
  // the set-up the Workshop describes is then the one a test lays, from
  // every door that edits a roster.
  const before = getEncounterTemplate(id);
  // The fight as it was, for "Earlier versions" (src/lib/db/record-versions.ts).
  if (before) {
    keepRecordVersion("encounter", before.campaignId, id, { name: before.name, data: encounterVersionData(before), savedAt: before.updatedAt }, { name: patch.name, data: encounterVersionData(patch) });
  }
  const setup = before ? getTemplateSetup(id) : null;
  const fitted = before && setup ? fitSetupToRoster(setup, expandRoster(before.enemies), expandRoster(patch.enemies)) : null;
  if (fitted?.dropped.length) {
    setTemplateSetup(id, fitted.setup);
  }
  getDatabase()
    .prepare(
      `UPDATE encounter_templates SET name = ?, enemies_json = ?, battlefield = ?,
         map_json = ?, notes = ?, extras_json = ?, updated_at = ? WHERE id = ?`,
    )
    .run(
      patch.name,
      JSON.stringify(patch.enemies),
      patch.battlefield,
      JSON.stringify(patch.map),
      patch.notes,
      JSON.stringify(normalizeTemplateExtras(patch.extras)),
      nowIso(),
      id,
    );
  if (before) {
    globalThis.__odmTurnHeadHook?.(before.campaignId);
  }
  return getEncounterTemplate(id);
}

export function setTemplateCued(id: string, cued: boolean) {
  getDatabase().prepare(`UPDATE encounter_templates SET cued = ? WHERE id = ?`).run(cued ? 1 : 0, id);
}

// What a saved version of a prepared fight holds: the form's own fields.
export function encounterVersionData(template: Pick<EncounterTemplate, "name" | "enemies" | "battlefield" | "map" | "notes" | "extras">): Record<string, unknown> {
  return {
    name: template.name,
    enemies: template.enemies,
    battlefield: template.battlefield,
    map: template.map,
    notes: template.notes,
    extras: normalizeTemplateExtras(template.extras),
  };
}

export function deleteEncounterTemplate(id: string) {
  const before = getEncounterTemplate(id);
  getDatabase().prepare(`DELETE FROM encounter_templates WHERE id = ?`).run(id);
  if (before) {
    forgetRecordVersions("encounter", before.campaignId, id);
    globalThis.__odmTurnHeadHook?.(before.campaignId);
  }
}

// A prepared fight's set-up (src/lib/workshop/fight-setup-logic.ts), apart
// from the row the editor saves: the editor never sends it, and a save of
// the form must not drop a set-up a test wrote.
export function getTemplateSetup(id: string): FightSetup | null {
  const row = getDatabase().prepare(`SELECT setup_json FROM encounter_templates WHERE id = ?`).get(id) as
    | { setup_json: string | null }
    | undefined;
  return row?.setup_json ? parseFightSetup(parseJson<unknown>(row.setup_json, null)) : null;
}

export function setTemplateSetup(id: string, setup: FightSetup | null) {
  getDatabase()
    .prepare(`UPDATE encounter_templates SET setup_json = ?, updated_at = ? WHERE id = ?`)
    .run(setup ? JSON.stringify(setup) : "", nowIso(), id);
}
