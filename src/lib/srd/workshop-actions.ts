import { textKey } from "@/lib/language/text-logic";
import { readFeatureActions, type FeatureAction } from "@/lib/srd/feature-actions";
import { heldEntries, type EffectHolder, type EffectOwner } from "@/lib/srd/workshop-effects";

// The workshop features' actions a character holds (src/lib/srd/
// feature-actions.ts): the table's species traits, class and subclass
// features, feats, background features and option pool options with actions,
// each held only through the entry it belongs to (workshop-effects.ts
// heldEntries), and a workshop magic item's, held while it is equipped and,
// when it asks for one, attuned. The server reads the table's authors'
// entries (src/lib/db/table-uses.ts, registered by src/lib/db/core.ts); the
// browser is handed the same in the campaign snapshot (`featureActions`).
// Pure and client-safe.

export type FeatureActionEntry = { owner: EffectOwner; feature: string; actions: FeatureAction[] };
// By the feature's name key (textKey).
export type FeatureActionTable = ReadonlyMap<string, readonly FeatureActionEntry[]>;

let actionsReader: ((campaignId: string) => FeatureActionTable) | null = null;
const browserTables = new Map<string, FeatureActionTable>();

export function registerFeatureActionReader(reader: (campaignId: string) => FeatureActionTable): void {
  actionsReader = reader;
}

// The snapshot's table, as the route sends it: a plain object by name key.
export function registerBrowserFeatureActions(table: Record<string, FeatureActionEntry[]> | null | undefined, campaignId: string): void {
  browserTables.set(campaignId, new Map(Object.entries(table ?? {})));
}

function tableOf(campaignId: string): FeatureActionTable | null {
  return browserTables.get(campaignId) ?? actionsReader?.(campaignId) ?? null;
}

export type ActionHolder = EffectHolder & {
  equipment?: ReadonlyArray<{
    name: string;
    equipped?: boolean;
    attuned?: boolean;
    gear?: { actions?: unknown; magic?: { requiresAttunement?: boolean } } | null;
    // What an item's enhancements add (src/lib/homebrew/enhancement-data.ts).
    enhanced?: { actions?: unknown } | null;
  }>;
};

// Where a held action comes from: the feature (or item) by its name as the
// sheet holds it, and whether it is an item's, whose "use" is a charge.
// `owner`: the entry a feature's action belongs to, whose uses it may spend.
export type HeldAction = { action: FeatureAction; source: string; item: boolean; owner?: EffectOwner };

// An item's actions hold while it is in hand or worn, and attuned when it
// asks to be (SRD 5.1, Magic Items: "you must be attuned to it to use its
// magic"); one carried in a pack does nothing.
function itemWorks(row: NonNullable<ActionHolder["equipment"]>[number]): boolean {
  return row.equipped === true && (!row.gear?.magic?.requiresAttunement || row.attuned === true);
}

// Every action the character holds, each once, in the sheet's order: its
// features, its feats, then its equipped items.
export function heldFeatureActions(holder: ActionHolder): HeldAction[] {
  const out: HeldAction[] = [];
  const seen = new Set<string>();
  const take = (action: FeatureAction, source: string, item: boolean, owner?: EffectOwner) => {
    const key = textKey(action.name);
    if (!seen.has(key)) {
      seen.add(key);
      out.push({ action, source, item, ...(owner ? { owner } : {}) });
    }
  };
  const table = holder.campaignId ? tableOf(holder.campaignId) : null;
  if (table?.size) {
    const names = [...(holder.features ?? []).map((feature) => ({ name: feature.name, asFeat: false })), ...(holder.feats ?? []).map((name) => ({ name, asFeat: true }))];
    for (const { name, asFeat } of names) {
      for (const { entry } of heldEntries(table, holder, name, asFeat)) {
        for (const action of entry.actions) take(action, entry.feature, false, entry.owner);
      }
    }
  }
  for (const row of holder.equipment ?? []) {
    if (!itemWorks(row)) continue;
    for (const action of readFeatureActions(row.gear?.actions)) take(action, row.name, true);
    // A rune's or an enchantment's actions hold while the item it is on does.
    for (const action of readFeatureActions(row.enhanced?.actions)) take(action, row.name, true);
  }
  return out;
}

// The action of this name the character holds, or null.
export function heldActionNamed(holder: ActionHolder, name: string): HeldAction | null {
  const key = textKey(name);
  return key ? (heldFeatureActions(holder).find((held) => textKey(held.action.name) === key) ?? null) : null;
}

// ---- by name, for the content layer ----

// Every action the table's authors wrote, by the action's name key: what
// the content layer answers a spell name with when no spell has it
// (src/lib/content/index.ts findSpellByName). Registered by the server.
let actionIndexReader: ((authorIds: readonly string[]) => ReadonlyMap<string, FeatureAction>) | null = null;

export function registerActionIndexReader(reader: (authorIds: readonly string[]) => ReadonlyMap<string, FeatureAction>): void {
  actionIndexReader = reader;
}

export function authoredActionNamed(name: string, authorIds: readonly string[]): FeatureAction | null {
  const key = textKey(name);
  if (!key || !authorIds.length || !actionIndexReader) return null;
  return actionIndexReader(authorIds).get(key) ?? null;
}
