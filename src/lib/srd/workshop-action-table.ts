import type { FeatureAction } from "@/lib/srd/feature-actions";
import type { EffectOwner } from "@/lib/srd/workshop-effects";

// Where the table's workshop feature actions are read from: the server's
// reader (src/lib/db/core.ts) or the campaign snapshot the browser is handed.
// Kept apart from workshop-actions.ts so the campaign stream can register the
// snapshot without loading the action engine and the item catalogs behind it
// (scripts/bundle-budget.json holds the campaign page to its size).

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

export function featureActionTableOf(campaignId: string): FeatureActionTable | null {
  return browserTables.get(campaignId) ?? actionsReader?.(campaignId) ?? null;
}
