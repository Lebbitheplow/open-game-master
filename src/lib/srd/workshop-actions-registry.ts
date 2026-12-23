import type { FeatureAction } from "@/lib/srd/feature-actions";
import type { EffectOwner } from "@/lib/srd/workshop-effects";

// Where the table's workshop feature actions are kept for the readers in
// src/lib/srd/workshop-actions.ts: the server's reader of the table's
// authors' entries (registered by src/lib/db/sheet-resync.ts) and, in the browser,
// the campaign snapshot's `featureActions`. Its own module, with types
// alone from the rest, because the campaign stream registers the snapshot
// on every campaign page while only the table page reads the actions, and
// the readers bring the action checker and the dice parser with them. Pure.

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

// A workshop item's actions as its gear carries them. The server checks them
// whole (feature-actions-check.ts readFeatureActions, registered by
// src/lib/db/sheet-resync.ts); the browser reads what the server already checked
// and sent, keeping only what has an action's shape.
let gearReader: ((raw: unknown) => FeatureAction[]) | null = null;

export function registerGearActionReader(reader: (raw: unknown) => FeatureAction[]): void {
  gearReader = reader;
}

export function gearActions(raw: unknown): FeatureAction[] {
  if (gearReader) return gearReader(raw);
  if (!Array.isArray(raw)) return [];
  return raw.filter((entry): entry is FeatureAction => Boolean(entry) && typeof entry === "object" && typeof (entry as FeatureAction).name === "string" && Array.isArray((entry as FeatureAction).steps) && Boolean((entry as FeatureAction).cost) && Boolean((entry as FeatureAction).target));
}

export function featureActionTableOf(campaignId: string): FeatureActionTable | null {
  return browserTables.get(campaignId) ?? actionsReader?.(campaignId) ?? null;
}
