// What the spell pickers fetched, kept for the page's life
// (src/components/sheet/useSpellPool.ts). Its own module, with nothing heavy
// behind it, so the workshop can clear it when a spell or a class is saved
// without loading the pickers: a homebrew spell made this session, or a
// class's list just edited, was missing from a pool fetched before it until
// the page was reloaded (issue #833 review).

import type { SpellFact } from "@/lib/battlemap/hand";
import type { SummonCatalogue } from "@/lib/srd/summon-spells";

export type CachedPoolSpell = {
  name: string;
  level: number;
  slug?: string;
  source?: "open5e" | "homebrew";
  documentSlug?: string;
  document?: string;
  data?: Record<string, unknown>;
};

export const poolCache = new Map<string, CachedPoolSpell[]>();
export const lookupCache = new Map<string, CachedPoolSpell | null>();

// What the Hand looked up for its spell cards
// (src/app/campaigns/[campaignId]/HandSpells.tsx): a spell's facts per table
// and name, and the creatures a summoning spell calls per character and
// spell. Kept here so the same save clears them (audit F11): in maps of the
// Hand's own, a workshop spell edited mid-session kept its old card until
// the page was reloaded.
export const handSpellCache = new Map<string, SpellFact>();
// null: the spell makes no creatures, which is an answer.
export const handSummonCache = new Map<string, SummonCatalogue | null>();

// Only a spell that was found is kept. A miss used to be remembered for the
// page's life, so a spell written (or a request refused) a moment before
// stayed cardless.
export function rememberHandSpell(key: string, fact: SpellFact | null): void {
  if (fact) {
    handSpellCache.set(key, fact);
  }
}

export function forgetSpellPools(): void {
  poolCache.clear();
  lookupCache.clear();
  handSpellCache.clear();
  handSummonCache.clear();
}
