import type { SqliteDatabase } from "./driver.ts";
import { checkWorkshopUse, type WorkshopUseEntry } from "@/lib/srd/workshop-uses";
import { textKey } from "@/lib/language/text-logic";
import { normalizeFeatureEffects } from "@/lib/homebrew/feature-effect-data";
import { workshopClassId } from "@/lib/homebrew/class-data";
import { SPECIES_SPEED_KEY, type EffectOwner, type FeatureEffectEntry } from "@/lib/srd/workshop-effects";
import { poolOptionFeatureName, readPoolDef } from "@/lib/srd/workshop-pools";
import { speciesSpeedEffects, variantSpeedEffects } from "@/lib/homebrew/species-speeds";
import { type FeatureAction } from "@/lib/srd/feature-actions";
import { readFeatureActions } from "@/lib/srd/feature-actions-check";
import type { FeatureActionEntry } from "@/lib/srd/workshop-actions";

// The workshop features with limited uses a table plays with, by the
// feature's lower-case name, each with the entry it belongs to
// (src/lib/srd/workshop-uses.ts): its authors' species traits, class and
// subclass features, feats and background features, the authors
// src/lib/db/table-feats.ts reads. src/lib/db/sheet-resync.ts
// registers this as the uses reader; it reads the database it is handed so
// the boot resync can use it before any other module loads.
//
// Kept for a minute per table; a workshop save clears it with the feats
// (table-feats.ts forgetTableFeats).

const TTL_MS = 60_000;
const cache = new Map<
  string,
  {
    at: number;
    uses: ReadonlyMap<string, WorkshopUseEntry[]>;
    texts: ReadonlyMap<string, string>;
    effects: ReadonlyMap<string, FeatureEffectEntry[]>;
    actions: ReadonlyMap<string, FeatureActionEntry[]>;
  }
>();

type Row = { id: string; kind: string; name: string; data_json: string };

// Whose feature an entry's are, as a sheet holds it: a class's and a
// species' or a background's by the entry's id, a subclass's by its name.
function ownerOf(row: Row): EffectOwner | null {
  switch (row.kind) {
    case "feat":
      return { kind: "feat" };
    case "background":
    case "race":
      return { kind: row.kind, ref: `homebrew:${row.id}` };
    case "class":
      return { kind: "class", ref: workshopClassId(row.id) };
    case "archetype":
      return { kind: "subclass", ref: textKey(row.name) };
    // A pool's option is held by its pick on the sheet, "<noun>: <option>".
    case "option_pool":
      return { kind: "pool", ref: row.id };
    // An enhancement laid on the body (a tattoo, an inscription on the
    // skin) is held as a feature of its name, which the server writes when
    // it is laid (src/lib/dm/enhance-item.ts). One laid on an item is read
    // off the item's row instead (hydrateHomebrewGear).
    case "enhancement":
      return /"appliesTo":\["body"\]/.test(row.data_json) ? { kind: "mark" } : null;
    default:
      return null;
  }
}

// A pool's options, each by the name its pick is held by.
function poolRows(row: Row, data: Record<string, unknown>) {
  const def = row.kind === "option_pool" ? readPoolDef(row.id, row.name, data) : null;
  return def ? def.options.map((option) => ({ name: poolOptionFeatureName(def, option), option })) : [];
}

// Each named feature an entry gives uses to.
function usesOfEntry(row: Row): Array<[string, unknown]> {
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(row.data_json) as Record<string, unknown>;
  } catch {
    // A row that does not parse grants nothing.
    return [];
  }
  switch (row.kind) {
    case "feat":
      return [[row.name, data.uses]];
    case "background":
      return typeof data.feature === "string" && data.feature ? [[data.feature, data.featureUses]] : [];
    case "race":
      return Array.isArray(data.traitUses)
        ? data.traitUses.map((entry) => [String((entry as { trait?: unknown })?.trait ?? ""), entry] as [string, unknown])
        : [];
    case "class":
    case "archetype":
      return Object.values((data.levels ?? {}) as Record<string, unknown>).flatMap((rows) =>
        Array.isArray(rows) ? rows.map((feature) => [String((feature as { n?: unknown })?.n ?? ""), (feature as { uses?: unknown })?.uses] as [string, unknown]) : [],
      );
    case "option_pool":
      return poolRows(row, data).map(({ name, option }) => [name, option.uses] as [string, unknown]);
    default:
      return [];
  }
}

// A workshop class's and subclass's feature rows, name and words.
function rowsOfEntry(row: Row): Array<[string, string]> {
  if (row.kind === "option_pool") {
    try {
      return poolRows(row, JSON.parse(row.data_json) as Record<string, unknown>).map(({ name, option }) => [name, option.d] as [string, string]);
    } catch {
      return [];
    }
  }
  if (row.kind !== "class" && row.kind !== "archetype") return [];
  try {
    const data = JSON.parse(row.data_json) as { levels?: Record<string, unknown> };
    return Object.values(data.levels ?? {}).flatMap((rows) =>
      Array.isArray(rows) ? rows.map((feature) => [String((feature as { n?: unknown })?.n ?? ""), String((feature as { d?: unknown })?.d ?? "")] as [string, string]) : [],
    );
  } catch {
    return [];
  }
}

// Each named feature an entry gives standing effects to
// (src/lib/srd/workshop-effects.ts), with whose feature it is (ownerOf).
function effectsOfEntry(row: Row): Array<[string, FeatureEffectEntry]> {
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(row.data_json) as Record<string, unknown>;
  } catch {
    return [];
  }
  const owner = ownerOf(row);
  const entry = (name: unknown, raw: unknown): Array<[string, FeatureEffectEntry]> => {
    const effects = owner ? normalizeFeatureEffects(raw) : [];
    return owner && typeof name === "string" && name.trim() && effects.length ? [[name, { owner, effects }]] : [];
  };
  switch (row.kind) {
    case "feat":
      return entry(row.name, data.effects);
    case "background":
      return entry(data.feature, data.featureEffects);
    case "race": {
      // Its flying, swimming and climbing speeds, held by every one of its
      // people (SPECIES_SPEED_KEY), and the ones an option of its player's
      // choice gives, held by that pick's record.
      const own = owner && speciesSpeedEffects(data.speed).length ? [[SPECIES_SPEED_KEY, { owner, effects: speciesSpeedEffects(data.speed) }] as [string, FeatureEffectEntry]] : [];
      const variants = owner ? variantSpeedEffects(data.variants).map(({ record, effects }) => [record, { owner, effects }] as [string, FeatureEffectEntry]) : [];
      return [
        ...own,
        ...variants,
        ...(Array.isArray(data.traitEffects) ? data.traitEffects.flatMap((held) => entry((held as { trait?: unknown })?.trait, (held as { effects?: unknown })?.effects)) : []),
      ];
    }
    case "class":
    case "archetype":
      return Object.values((data.levels ?? {}) as Record<string, unknown>).flatMap((rows) =>
        Array.isArray(rows) ? rows.flatMap((feature) => entry((feature as { n?: unknown })?.n, (feature as { effects?: unknown })?.effects)) : [],
      );
    case "option_pool":
      return poolRows(row, data).flatMap(({ name, option }) => entry(name, option.effects));
    case "enhancement":
      return entry(row.name, data.effects);
    default:
      return [];
  }
}

// Each named feature an entry gives actions to (src/lib/srd/feature-actions.ts).
function actionsOfEntry(row: Row): Array<[string, FeatureAction[]]> {
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(row.data_json) as Record<string, unknown>;
  } catch {
    return [];
  }
  const entry = (name: unknown, raw: unknown): Array<[string, FeatureAction[]]> => {
    const actions = readFeatureActions(raw);
    return typeof name === "string" && name.trim() && actions.length ? [[name, actions]] : [];
  };
  switch (row.kind) {
    case "feat":
      return entry(row.name, data.actions);
    case "background":
      return entry(data.feature, data.featureActions);
    case "race":
      return Array.isArray(data.traitActions) ? data.traitActions.flatMap((held) => entry((held as { trait?: unknown })?.trait, (held as { actions?: unknown })?.actions)) : [];
    case "class":
    case "archetype":
      return Object.values((data.levels ?? {}) as Record<string, unknown>).flatMap((rows) =>
        Array.isArray(rows) ? rows.flatMap((feature) => entry((feature as { n?: unknown })?.n, (feature as { actions?: unknown })?.actions)) : [],
      );
    case "option_pool": {
      // The pool's reader keeps an option's words, uses and effects; its
      // actions are read off the stored option of that id.
      const stored = new Map((Array.isArray(data.options) ? data.options : []).map((option) => [String((option as { id?: unknown })?.id ?? ""), option as { actions?: unknown }]));
      return poolRows(row, data).flatMap(({ name, option }) => entry(name, stored.get(option.id)?.actions));
    }
    case "item":
    case "enhancement":
      return entry(row.name, data.actions);
    default:
      return [];
  }
}

export function tableUsesFrom(db: SqliteDatabase, campaignId: string): ReadonlyMap<string, WorkshopUseEntry[]> {
  return tableFeaturesFrom(db, campaignId).uses;
}

// The standing effects of the table's workshop features, by the feature's
// name key: every author's, since each holds only for its own holders.
export function tableFeatureEffectsFrom(db: SqliteDatabase, campaignId: string): ReadonlyMap<string, FeatureEffectEntry[]> {
  return tableFeaturesFrom(db, campaignId).effects;
}

// The actions of the table's workshop features, by the feature's name key
// (src/lib/srd/workshop-actions.ts): every author's, each held only by its
// own entry's holders.
export function tableFeatureActionsFrom(db: SqliteDatabase, campaignId: string): ReadonlyMap<string, FeatureActionEntry[]> {
  return tableFeaturesFrom(db, campaignId).actions;
}

// The words of the table's workshop class and subclass features, by name.
export function tableFeatureTextsFrom(db: SqliteDatabase, campaignId: string): ReadonlyMap<string, string> {
  return tableFeaturesFrom(db, campaignId).texts;
}

function tableFeaturesFrom(db: SqliteDatabase, campaignId: string) {
  const held = cache.get(campaignId);
  if (held && Date.now() - held.at < TTL_MS) {
    return held;
  }
  const uses = new Map<string, WorkshopUseEntry[]>();
  const texts = new Map<string, string>();
  const effects = new Map<string, FeatureEffectEntry[]>();
  const actions = new Map<string, FeatureActionEntry[]>();
  const campaign = db
    .prepare(`SELECT owner_user_id, human_dm_user_id, assistant_dm_user_id FROM campaigns WHERE id = ?`)
    .get(campaignId) as { owner_user_id: string; human_dm_user_id: string | null; assistant_dm_user_id: string | null } | undefined;
  if (campaign) {
    // The owner's entry is read first where two of the table's authors give
    // one feature, a class or a species alike.
    const authors = [...new Set([campaign.owner_user_id, campaign.human_dm_user_id, campaign.assistant_dm_user_id].filter(Boolean))] as string[];
    for (const author of authors) {
      const rows = db
        .prepare(`SELECT id, kind, name, data_json FROM homebrew_entries WHERE user_id = ? AND kind IN ('feat', 'background', 'race', 'class', 'archetype', 'option_pool', 'enhancement')`)
        .all(author) as Row[];
      for (const row of rows) {
        const owner = ownerOf(row);
        for (const [name, raw] of usesOfEntry(row)) {
          const key = textKey(name);
          const use = key && owner ? checkWorkshopUse(raw) : null;
          if (use && owner) uses.set(key, [...(uses.get(key) ?? []), { owner, name, use }]);
        }
        for (const [name, words] of rowsOfEntry(row)) {
          const key = textKey(name);
          if (key && words && !texts.has(key)) texts.set(key, words);
        }
        for (const [name, entry] of effectsOfEntry(row)) {
          // The species' own speeds keep their key as it is: no feature's
          // name may key to it.
          const key = name === SPECIES_SPEED_KEY ? name : textKey(name);
          if (key) effects.set(key, [...(effects.get(key) ?? []), entry]);
        }
        for (const [feature, held] of owner ? actionsOfEntry(row) : []) {
          const key = textKey(feature);
          if (key && owner) actions.set(key, [...(actions.get(key) ?? []), { owner, feature, actions: held }]);
        }
      }
    }
  }
  const made = { at: Date.now(), uses, texts, effects, actions };
  cache.set(campaignId, made);
  return made;
}

export function forgetTableUses(): void {
  cache.clear();
  actionIndex.clear();
}

// Every action the authors wrote, items' too, by the action's name key: the
// content layer's answer for a name no spell has (src/lib/content/index.ts
// findSpellByName). An author's own entries first, in the order given.
const actionIndex = new Map<string, { at: number; index: ReadonlyMap<string, FeatureAction> }>();

export function actionIndexFrom(db: SqliteDatabase, authorIds: readonly string[]): ReadonlyMap<string, FeatureAction> {
  const cacheKey = authorIds.join("|");
  const held = actionIndex.get(cacheKey);
  if (held && Date.now() - held.at < TTL_MS) {
    return held.index;
  }
  const index = new Map<string, FeatureAction>();
  for (const author of authorIds) {
    const rows = db
      .prepare(`SELECT id, kind, name, data_json FROM homebrew_entries WHERE user_id = ? AND kind IN ('feat', 'background', 'race', 'class', 'archetype', 'option_pool', 'item')`)
      .all(author) as Row[];
    for (const row of rows) {
      for (const [, list] of actionsOfEntry(row)) {
        for (const action of list) {
          const key = textKey(action.name);
          if (key && !index.has(key)) index.set(key, action);
        }
      }
    }
  }
  actionIndex.set(cacheKey, { at: Date.now(), index });
  return index;
}
