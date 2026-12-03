import { normalizeEffects } from "@/lib/homebrew/item-data";
import type { MagicItemEffect } from "@/lib/srd/magic-items";
import { FEATURE_EFFECT_KINDS } from "@/lib/srd/workshop-effects";

// A workshop feature's standing effects as stored (src/lib/srd/workshop-effects.ts):
// held to an item's numbers and count by the item's own normalizer, so a
// feature can grant no more than a magic item could, and kept to the kinds a
// feature may carry. Its own module so the engines that read the effects
// never load the item normalizer behind it.
const KINDS: ReadonlySet<string> = new Set(FEATURE_EFFECT_KINDS);

export function normalizeFeatureEffects(raw: unknown): MagicItemEffect[] {
  return normalizeEffects(Array.isArray(raw) ? raw.filter((entry) => KINDS.has(String((entry as { kind?: unknown } | null)?.kind))) : []);
}
