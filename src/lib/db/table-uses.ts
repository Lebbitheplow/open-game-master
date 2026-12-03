import type { SqliteDatabase } from "./driver.ts";
import { checkWorkshopUse, type WorkshopUse } from "@/lib/srd/workshop-uses";
import { textKey } from "@/lib/language/text-logic";

// The workshop features with limited uses a table plays with, by the
// feature's lower-case name (src/lib/srd/workshop-uses.ts): its authors'
// species traits, class and subclass features, feats and background
// features, the authors src/lib/db/table-feats.ts reads. src/lib/db/core.ts
// registers this as the uses reader; it reads the database it is handed so
// the boot resync can use it before any other module loads.
//
// Kept for a minute per table; a workshop save clears it with the feats
// (table-feats.ts forgetTableFeats).

const TTL_MS = 60_000;
const cache = new Map<string, { at: number; uses: ReadonlyMap<string, WorkshopUse>; texts: ReadonlyMap<string, string> }>();

type Row = { kind: string; name: string; data_json: string };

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
    default:
      return [];
  }
}

// A workshop class's and subclass's feature rows, name and words.
function rowsOfEntry(row: Row): Array<[string, string]> {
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

export function tableUsesFrom(db: SqliteDatabase, campaignId: string): ReadonlyMap<string, WorkshopUse> {
  return tableFeaturesFrom(db, campaignId).uses;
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
  const uses = new Map<string, WorkshopUse>();
  const texts = new Map<string, string>();
  const campaign = db
    .prepare(`SELECT owner_user_id, human_dm_user_id, assistant_dm_user_id FROM campaigns WHERE id = ?`)
    .get(campaignId) as { owner_user_id: string; human_dm_user_id: string | null; assistant_dm_user_id: string | null } | undefined;
  if (campaign) {
    // The owner's entry wins a name two of the table's authors share.
    const authors = [...new Set([campaign.owner_user_id, campaign.human_dm_user_id, campaign.assistant_dm_user_id].filter(Boolean))] as string[];
    for (const author of authors) {
      const rows = db
        .prepare(`SELECT kind, name, data_json FROM homebrew_entries WHERE user_id = ? AND kind IN ('feat', 'background', 'race', 'class', 'archetype')`)
        .all(author) as Row[];
      for (const row of rows) {
        for (const [name, raw] of usesOfEntry(row)) {
          const key = textKey(name);
          const use = key && !uses.has(key) ? checkWorkshopUse(raw) : null;
          if (use) uses.set(key, use);
        }
        for (const [name, words] of rowsOfEntry(row)) {
          const key = textKey(name);
          if (key && words && !texts.has(key)) texts.set(key, words);
        }
      }
    }
  }
  const made = { at: Date.now(), uses, texts };
  cache.set(campaignId, made);
  return made;
}

export function forgetTableUses(): void {
  cache.clear();
}
