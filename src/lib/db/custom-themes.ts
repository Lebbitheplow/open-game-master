import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import { copiesFrom, recordOrigin } from "@/lib/db/content-origins";
import { customThemeIdOf, isCustomThemeChoice } from "@/lib/custom-themes/client";
import { customThemeDefinitionSchema, customThemePictures, type CustomThemeDefinition } from "@/lib/custom-themes/definition";
import { customThemeLook, type CustomThemeLook } from "@/lib/custom-themes/look";
import { compareNames, textKey } from "@/lib/language/text-logic";
import { dedupeName } from "@/lib/workshop/import";

// The themes players make (docs/custom-themes.md). A workshop holds the ones
// its author is working on; a campaign holds a copy of each one its table has
// worn, so a table keeps its look when the workshop changes or goes.

export type CustomTheme = {
  id: string;
  campaignId: string;
  name: string;
  definition: CustomThemeDefinition;
  createdAt: string;
  updatedAt: string;
};

type ThemeRow = { id: string; campaign_id: string; name: string; definition_json: string; created_at: string; updated_at: string };

// A definition this build cannot read (written by a newer one, or copied
// from a theme that has since gone) is a plain copy of Arcane, so the row
// still shows and can be opened or deleted.
function toTheme(row: ThemeRow): CustomTheme {
  const parsed = customThemeDefinitionSchema.safeParse(parseJson<unknown>(row.definition_json, {}));
  return {
    id: row.id,
    campaignId: row.campaign_id,
    name: row.name,
    definition: parsed.success ? parsed.data : { base: "arcane", colors: null, art: {}, artDay: {} },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listCustomThemes(campaignId: string): CustomTheme[] {
  const rows = getDatabase().prepare(`SELECT * FROM campaign_themes WHERE campaign_id = ?`).all(campaignId) as ThemeRow[];
  return rows.map(toTheme).sort((a, b) => compareNames(a.name, b.name));
}

export function getCustomTheme(themeId: string): CustomTheme | null {
  const row = getDatabase().prepare(`SELECT * FROM campaign_themes WHERE id = ?`).get(themeId) as ThemeRow | undefined;
  return row ? toTheme(row) : null;
}

function freeName(campaignId: string, name: string, exceptId = ""): string {
  const rows = getDatabase().prepare(`SELECT name FROM campaign_themes WHERE campaign_id = ? AND id <> ?`).all(campaignId, exceptId) as Array<{ name: string }>;
  return dedupeName(name, new Set(rows.map((row) => textKey(row.name))));
}

export function insertCustomTheme(campaignId: string, name: string, definition: CustomThemeDefinition): CustomTheme {
  const id = crypto.randomUUID();
  const now = nowIso();
  getDatabase()
    .prepare(`INSERT INTO campaign_themes (id, campaign_id, name, definition_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(id, campaignId, freeName(campaignId, name), JSON.stringify(definition), now, now);
  return getCustomTheme(id)!;
}

export function updateCustomTheme(themeId: string, change: { name?: string; definition?: CustomThemeDefinition }): CustomTheme | null {
  const theme = getCustomTheme(themeId);
  if (!theme) return null;
  getDatabase()
    .prepare(`UPDATE campaign_themes SET name = ?, definition_json = ?, updated_at = ? WHERE id = ?`)
    .run(
      change.name === undefined ? theme.name : freeName(theme.campaignId, change.name, themeId),
      JSON.stringify(change.definition ?? theme.definition),
      nowIso(),
      themeId,
    );
  return getCustomTheme(themeId);
}

export function deleteCustomTheme(themeId: string): void {
  getDatabase().prepare(`DELETE FROM campaign_themes WHERE id = ?`).run(themeId);
}

export const picturesOfTheme = (theme: CustomTheme) => customThemePictures(theme.definition);

// The look a campaign's setting names, or null for a built-in theme, the
// genre's, or an id that is not one of this campaign's own themes.
export function campaignThemeLook(campaign: { id: string; gameSettings: { appearanceTheme: string } }): CustomThemeLook | null {
  const choice = campaign.gameSettings.appearanceTheme;
  if (!isCustomThemeChoice(choice)) return null;
  const theme = getCustomTheme(customThemeIdOf(choice));
  return theme && theme.campaignId === campaign.id ? customThemeLook(theme) : null;
}

// The campaign's copy of each theme a workshop holds, by the workshop's id.
export function themeCopiesIn(campaignId: string, workshopId: string): Map<string, string> {
  return new Map(
    [...copiesFrom(campaignId, workshopId)].filter(([key]) => key.startsWith("themes:")).map(([key, id]) => [key.slice("themes:".length), id]),
  );
}

// A campaign copied from another holds copies of that one's copies. Each is
// tied to the workshop its theme came from, as the first one is, so picking
// the theme again brings it up to date instead of adding a second.
export function keepThemeOrigins(sourceId: string, campaignId: string, idMap: ReadonlyMap<string, string>): void {
  const rows = getDatabase().prepare(`SELECT row_id, origin_id, origin_row_id FROM content_origins WHERE campaign_id = ? AND kind = 'themes'`).all(sourceId) as Array<{ row_id: string; origin_id: string; origin_row_id: string }>;
  for (const row of rows) {
    const copy = idMap.get(`themes:${row.row_id}`);
    if (copy) recordOrigin(campaignId, "themes", copy, row.origin_id, row.origin_row_id);
  }
}

// A workshop's theme as this campaign's own: the copy it already has, brought
// up to date, or a new one. The same theme picked twice is one row, so the
// table's setting keeps naming it.
export function takeThemeIntoCampaign(theme: CustomTheme, campaignId: string): CustomTheme {
  if (theme.campaignId === campaignId) return theme;
  const copy = themeCopiesIn(campaignId, theme.campaignId).get(theme.id);
  const updated = copy ? updateCustomTheme(copy, { name: theme.name, definition: theme.definition }) : null;
  if (updated) return updated;
  const created = insertCustomTheme(campaignId, theme.name, theme.definition);
  recordOrigin(campaignId, "themes", created.id, theme.campaignId, theme.id);
  return created;
}
