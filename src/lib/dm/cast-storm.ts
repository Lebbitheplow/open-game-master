// Call Lightning in a storm (SRD 5.1): "If you are outdoors in stormy
// conditions when you cast this spell ... the spell's damage increases by
// 1d10." The moment that counts is the casting, so a later bolt of the same
// casting keeps what the casting had, whatever the sky does since: the cast
// guard writes it on the audit trail beside the slot.
import { getClock } from "@/lib/db/clock";
import { underOpenSky } from "@/lib/dm/place-light";
import { lastCastOf } from "@/lib/dm/spell-effects";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { runningItemSpell } from "@/lib/srd/item-cast-credit";

// Outdoors, under a storm, now.
export function stormOverhead(campaignId: string): boolean {
  return getClock(campaignId).weather?.sky === "storm" && underOpenSky(campaignId);
}

// Whether the bolt being called now is of a casting made in a storm. `repeat`:
// a later bolt of a spell still running, not a casting. A spell an item cast
// is on no trail, so its later bolts read the sky as it is.
export function castInStorm(campaignId: string, sheet: Pick<CharacterSheet, "id" | "equipment">, spell: string, repeat: boolean): boolean {
  return repeat && !runningItemSpell(sheet, spell) ? lastCastOf(sheet.id, spell)?.storm === true : stormOverhead(campaignId);
}
