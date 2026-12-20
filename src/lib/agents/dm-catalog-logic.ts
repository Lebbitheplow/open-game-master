// odm_dm_catalog as a connected GM agent reads it (issue 1462). The console's
// catalog (GET /api/campaigns/[id]/dm/invoke) is a form for every action and
// runs to three times the result cap (agent-results.ts MAX_RESULT_CHARS), so
// bounding it handed an agent the combat group's first few actions and
// nothing else: request_roll, the checks, saves, rests and resources were
// never discovered. An agent reads an index of every action instead, a
// group at a time if it likes, and one action's fields whole by its name.
//
// Pure: it reshapes the route's answer, so the route's own GM-seat check
// still decides who reads the catalog at all.

import type { CatalogEntry, CatalogField, FieldKind } from "@/lib/dm/catalog-types";

export const CATALOG_CATEGORIES = ["combat", "party", "world", "social", "story", "table"] as const;

// How many actions one call may read whole. The largest entry is under a
// third of the result cap, so a handful fits; more is a sign of reading the
// whole catalog again, which the index is for.
export const CATALOG_NAMES_MAX = 5;

// What each field kind takes in odm_dm_invoke's args. The console renders
// these as pickers; an agent has to know which ids to send.
const KIND_TAKES: Record<FieldKind, string> = {
  character: "one character's sheet id (sheets[].id in odm_get_campaign or odm_get_table_sheets)",
  characters: "a list of sheet ids; left out, the action means everyone it can",
  enemy: "one enemy's id from the encounter (odm_get_campaign view 'encounter')",
  enemies: "a list of enemy ids from the encounter",
  combatant: "one character's sheet id or one enemy's id, on the board",
  shares: "a list of { enemyId or characterId, share }, share one of full, half, double, none",
  hitDice: "a list of { characterId, dice }, the hit dice each spends",
  list: "a list of strings",
  text: "a string",
  longtext: "a string",
  number: "a number",
  boolean: "true or false",
  select: "one of options[].value",
  dice: "a dice expression such as 2d6+3",
  summonKind: "the kind of creature the spell calls, as the spell names it (celestial, fey, fiend)",
  summonMix: "a list of { variant, count }, each target's form",
  petForm: "the creature's name",
};

// The console-only parts of a field: how it is drawn and which older app it
// fits. The current server offers all of its own features, so the field as
// it reads here is the newest form.
function agentField(field: CatalogField): Record<string, unknown> {
  const out: Record<string, unknown> = { name: field.name, kind: field.kind, label: field.label };
  if (field.required) out.required = true;
  if (field.requiredUnless) out.requiredUnless = field.requiredUnless;
  if (field.options?.length) out.options = field.options.map((option) => ({ value: option.value, label: option.label }));
  if (field.min !== undefined) out.min = field.min;
  if (field.max !== undefined) out.max = field.max;
  if (field.maxLength !== undefined) out.maxLength = field.maxLength;
  if (field.default !== undefined) out.default = field.default;
  if (field.onlyWhen) out.onlyWhen = field.onlyWhen;
  if (field.variant) out.onlyWithVariantRule = field.variant;
  if (field.other) out.alsoTakesTypedValue = true;
  if (field.help) out.help = field.help;
  return out;
}

type Group = { category: string; label: string; entries: CatalogEntry[] };

export function parseCatalog(text: string): Group[] | null {
  try {
    const parsed = JSON.parse(text) as { groups?: unknown };
    return Array.isArray(parsed.groups) ? (parsed.groups as Group[]) : null;
  } catch {
    return null;
  }
}

export type CatalogRead = { category?: string; names?: string[] };

// The action names a call asked for, from `name` and `names` together,
// without repeats. Either may be left out.
export function askedNames(args: { name?: unknown; names?: unknown }): string[] {
  const all = [args.name, ...(Array.isArray(args.names) ? args.names : [])];
  return [...new Set(all.filter((value): value is string => typeof value === "string" && value.trim() !== "").map((value) => value.trim()))];
}

export function catalogForAgent(text: string, read: CatalogRead = {}): string {
  const groups = parseCatalog(text);
  if (!groups) {
    return text;
  }
  const entries = groups.flatMap((group) => group.entries);
  if (read.names?.length) {
    const found = read.names.map((name) => entries.find((entry) => entry.name === name));
    const missing = read.names.filter((_, index) => !found[index]);
    if (missing.length) {
      return JSON.stringify({ error: `No action named ${missing.join(", ")}. Call odm_dm_catalog with no name for the list of every action.` });
    }
    const actions = (found as CatalogEntry[]).map((entry) => ({
      name: entry.name,
      label: entry.label,
      category: entry.category,
      summary: entry.summary,
      fields: entry.fields.map(agentField),
    }));
    const kinds = [...new Set(actions.flatMap((action) => action.fields.map((field) => field.kind as FieldKind)))];
    return JSON.stringify({
      actions,
      call: "odm_dm_invoke with name and args: { field name: value }. Send the required fields; leave out a field you have no value for. A field with onlyWhen counts only while that other field holds one of those values.",
      kinds: Object.fromEntries(kinds.map((kind) => [kind, KIND_TAKES[kind] ?? "see help"])),
    });
  }
  const shown = read.category ? groups.filter((group) => group.category === read.category) : groups;
  return JSON.stringify({
    total: entries.length,
    groups: shown.map((group) => ({
      category: group.category,
      label: group.label,
      actions: group.entries.map((entry) => ({ name: entry.name, label: entry.label, summary: entry.summary })),
    })),
    read: `Pass name (or names, up to ${CATALOG_NAMES_MAX}) for an action's fields before you invoke it. Checks, saves, attacks and damage a character rolls are request_roll.`,
  });
}
