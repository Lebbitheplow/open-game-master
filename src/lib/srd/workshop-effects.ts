import type { MagicItemEffect } from "@/lib/srd/magic-items";
import { textKey } from "@/lib/language/text-logic";

// A workshop feature's standing effects: a feat's "+1 to AC", a subclass
// feature's fire resistance, a species trait's swimming speed. A workshop
// item could carry these (src/lib/homebrew/item-data.ts normalizeEffects)
// and a published subclass feature runs the same kinds
// (src/lib/srd/authored-effects-types.ts), but a feature the GM wrote was
// words only, so the sheet, the damage engine and the saves never felt it.
//
// The words are the magic items' own (MagicItemEffect), so magicItemRiders
// (src/lib/srd/magic-items.ts) adds them with no reader of its own: the
// AC, the saves, the resistances and the speeds read one sum on the server
// and in the browser. A feature's effect needs no attunement and nothing
// worn: it holds while the character holds the feature, which the sheet
// gains at the level the class or subclass grants it.
//
// The kinds a feature may carry: an item's, less the ones a feature has no
// business with (a score set or raised outright is an Ability Score
// Improvement's or a feat's own rule, read elsewhere).
export const FEATURE_EFFECT_KINDS = [
  "ac_bonus",
  "ac_unarmored",
  "save_bonus",
  "resistance",
  "immunity",
  "condition_immunity",
  "speed",
  "spell_attack_bonus",
  "spell_dc_bonus",
  "spell_save_advantage",
  "weapon_rider",
  // Asked at the roll (src/lib/srd/situational-bonus.ts).
  "situational",
] as const;

// Whose feature it is, so a workshop copy of a published class or species
// gives its effects to its own holders only: a GM's "Dwarven Resilience"
// with an AC bonus is not every published dwarf's at the table. `ref` is
// what the sheet holds it by: a class's id, a subclass's name key, a
// species' or a background's "homebrew:<entry id>".
// A workshop option pool's option (src/lib/srd/workshop-pools.ts) is held by
// its pick on the sheet, whoever taught it: `ref` is the pool's entry id.
// An enhancement laid on the body (src/lib/homebrew/enhancement-data.ts) is
// held as a feature of its name, as a pool's pick is.
export type EffectOwner = { kind: "feat" } | { kind: "mark" } | { kind: "class" | "subclass" | "race" | "background" | "pool"; ref: string };
export type FeatureEffectEntry = { owner: EffectOwner; effects: MagicItemEffect[] };
// By the feature's name key (textKey).
export type FeatureEffectTable = ReadonlyMap<string, readonly FeatureEffectEntry[]>;

// What the engine needs to know of the character: the Wearer's fields
// (magic-items.ts) that say what it holds.
export type EffectHolder = {
  campaignId?: string | null;
  class?: string;
  classes?: Array<{ id: string; subclass?: string }>;
  subclass?: string;
  race?: string;
  background?: string;
  features?: Array<{ name: string }>;
  feats?: string[];
};

// Whether the character holds the entry a feature belongs to: a feat is
// held when its name is among the sheet's feats (`asFeat`), never through a
// class or species feature of the same name; a class or subclass feature
// when the sheet has that class or subclass; a species trait or a
// background's feature when the sheet's race or background is that entry.
function ownerHeld(owner: EffectOwner, holder: EffectHolder, asFeat: boolean): boolean {
  if (owner.kind === "feat") {
    return asFeat;
  }
  if (owner.kind === "pool" || owner.kind === "mark") {
    return !asFeat;
  }
  if (owner.kind === "class") {
    return holder.class === owner.ref || (holder.classes ?? []).some((entry) => entry.id === owner.ref);
  }
  if (owner.kind === "subclass") {
    return textKey(holder.subclass ?? "") === owner.ref || (holder.classes ?? []).some((entry) => textKey(entry.subclass ?? "") === owner.ref);
  }
  return (owner.kind === "race" ? holder.race : holder.background) === owner.ref;
}

// The table's entries for a feature the character holds by `name`, among
// those whose owner the character holds: by the whole name, and a
// background's feature by its name without its bracket. A background's
// feature is held as "Feature (Background)" cut to the sheet's 80
// characters (src/lib/db/sheets.ts withBackgroundFeature, the builder's
// submit.ts), so the bracket may be cut open; the workshop holds the
// feature's own name to 80 too, so the cut never reaches into it past a
// space or an opened bracket.
export function heldEntries<T extends { owner: EffectOwner }>(
  table: ReadonlyMap<string, readonly T[]>,
  holder: EffectHolder,
  name: string,
  asFeat: boolean,
): Array<{ key: string; entry: T }> {
  const key = textKey(name);
  const out: Array<{ key: string; entry: T }> = [];
  const take = (found: string, entries: readonly T[] | undefined, backgroundOnly: boolean) => {
    for (const entry of entries ?? []) {
      if ((!backgroundOnly || entry.owner.kind === "background") && ownerHeld(entry.owner, holder, asFeat)) out.push({ key: found, entry });
    }
  };
  take(key, table.get(key), false);
  const bare = textKey(name.replace(/\s*\([^()]*\)?\s*$/, ""));
  if (!asFeat && bare && bare !== key) take(bare, table.get(bare), true);
  return out;
}

// The key a workshop species' own speeds are kept under (src/lib/homebrew/
// species-speeds.ts): no feature's name keys to it, and every one of the
// species' people holds them, whatever their traits are called.
export const SPECIES_SPEED_KEY = "\u0000species speeds";

// ---- the table's workshop features with effects ----

// The server reads the table's authors' entries (src/lib/db/table-uses.ts,
// registered by src/lib/db/sheet-resync.ts); the browser is handed the same in the
// campaign snapshot (`featureEffects`), one table at a time.
let effectsReader: ((campaignId: string) => FeatureEffectTable) | null = null;
const browserTables = new Map<string, FeatureEffectTable>();

export function registerFeatureEffectReader(reader: (campaignId: string) => FeatureEffectTable): void {
  effectsReader = reader;
}

// The snapshot's table, as the route sends it: a plain object by name key.
export function registerBrowserFeatureEffects(table: Record<string, FeatureEffectEntry[]> | null | undefined, campaignId: string): void {
  browserTables.set(campaignId, new Map(Object.entries(table ?? {})));
}

// A table registered from a snapshot is the browser's copy, and only the
// browser registers one; the server reads its database.
function tableOf(campaignId: string): FeatureEffectTable | null {
  return browserTables.get(campaignId) ?? effectsReader?.(campaignId) ?? null;
}

// Each workshop feature the character holds that has standing effects, with
// its name as the sheet holds it: its features, and its feats by name, each
// held only through the entry it belongs to (heldEntries).
export function heldFeatureEffects(holder: EffectHolder): Array<{ name: string; effects: MagicItemEffect[] }> {
  const table = holder.campaignId ? tableOf(holder.campaignId) : null;
  if (!table?.size) {
    return [];
  }
  const out: Array<{ name: string; effects: MagicItemEffect[] }> = [];
  const seen = new Set<string>();
  const names = [...(holder.features ?? []).map((feature) => ({ name: feature.name, asFeat: false })), ...(holder.feats ?? []).map((name) => ({ name, asFeat: true }))];
  for (const { name, asFeat } of names) {
    for (const { key, entry } of heldEntries(table, holder, name, asFeat)) {
      const mark = `${entry.owner.kind}|${"ref" in entry.owner ? entry.owner.ref : ""}|${key}`;
      if (!seen.has(mark)) {
        seen.add(mark);
        out.push({ name, effects: entry.effects });
      }
    }
  }
  // The species' own speeds, held by its people with no feature to name.
  for (const entry of table.get(SPECIES_SPEED_KEY) ?? []) {
    if (entry.owner.kind === "race" && entry.owner.ref === holder.race) {
      out.push({ name: "Species speed", effects: entry.effects });
    }
  }
  return out;
}
