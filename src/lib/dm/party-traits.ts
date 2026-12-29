// A pet's own traits, and what the party's creatures do with the two that
// answer damage: Undead Fortitude (a zombie Animate Dead raised) and
// Regeneration (a character in a troll's form). The foes' are in
// enemy-damage.ts and legendary-tools.ts; the party's own fell and stayed
// hurt as if the trait were only a name.

import type { Campaign } from "@/lib/db/campaigns";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { effectiveMaxHp } from "@/lib/dm/condition-logic";
import { regainBlockedBy } from "@/lib/dm/vitals-logic";
import { hasTrait, type TraitFlag } from "@/lib/dm/monster-abilities";
import { keenNote, partyRegeneration } from "@/lib/dm/party-traits-logic";
import { petSaveBlockFor } from "@/lib/dm/pet-save-roll";
import { REGENERATION_STOPPED } from "@/lib/dm/regeneration-text";
import { publishPersisted, publishWithSeq } from "@/lib/events";
import { insertCampaignMessage } from "@/lib/db/messages";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import type { CharacterSheet, SheetPet } from "@/lib/schemas/sheet";

const petTraits = (campaign: Campaign, owner: CharacterSheet, pet: SheetPet) => [...petSaveBlockFor(campaign, owner, pet).traits];

export function petTrait(campaign: Campaign, owner: CharacterSheet, pet: SheetPet, flag: TraitFlag): boolean {
  return hasTrait({ traits: petTraits(campaign, owner, pet) }, flag);
}

export const petKeen = (campaign: Campaign, owner: CharacterSheet, pet: SheetPet, by?: string) => keenNote(petTraits(campaign, owner, pet), by);

// "If damage reduces the zombie to 0 hit points, it must make a Constitution
// saving throw with a DC of 5 + the damage taken, unless the damage is radiant
// or from a critical hit."
export function fortitudeAnswers(blow: { types: string; crit?: boolean }): boolean {
  return blow.crit !== true && !/radiant/i.test(blow.types);
}

// The damage that stops a Regeneration (a troll's acid or fire), kept until
// the start of its own turn as on a foe. Returns the sheet as it stands.
export function stopPartyRegeneration(campaign: Campaign, sheet: CharacterSheet, dealt: number, types: string): CharacterSheet {
  const stoppers = dealt > 0 ? (partyRegeneration(sheet)?.stoppedBy ?? []) : [];
  if (!stoppers.some((type) => types.toLowerCase().includes(type)) || sheet.conditions.includes(REGENERATION_STOPPED)) {
    return sheet;
  }
  return patchSheet(sheet.id, {
    conditions: [...sheet.conditions, REGENERATION_STOPPED],
    conditionMeta: { ...sheet.conditionMeta, [REGENERATION_STOPPED]: { untilTurnOf: sheet.id } },
  }) ?? sheet;
}

// The hit points it gives back as its turn starts: the form's own while one
// is worn, the creature's otherwise. Asked as each turn begins, before what
// lasts until then ends with it (REGENERATION_STOPPED among it): on a held
// turn that is once the enemies before it have acted (held-turn.ts).
export function partyRegenerates(campaign: Campaign, ids: readonly string[]) {
  const lines = ids.flatMap((id) => regenerate(campaign, id));
  if (lines.length) {
    const seq = tableNoteSeq(campaign.id);
    const message = insertCampaignMessage({ campaignId: campaign.id, seq, authorType: "system", glyph: "cue-heal", content: lines.join(" ") });
    publishWithSeq(campaign.id, seq, "message_added", { message });
  }
}

function regenerate(campaign: Campaign, sheetId: string): string[] {
  const sheet = getSheetById(sheetId);
  const regeneration = sheet ? partyRegeneration(sheet) : null;
  if (!sheet || !regeneration || sheet.currentHp <= 0) {
    return [];
  }
  const worn = sheet.wildShape;
  const hp = worn ? worn.beastHp : sheet.currentHp;
  const cap = worn ? worn.beastMaxHp : effectiveMaxHp(sheet);
  if (hp <= 0 || (regeneration.whileBloodied && hp > Math.floor(cap / 2))) {
    return [];
  }
  if (sheet.conditions.includes(REGENERATION_STOPPED) || regainBlockedBy({ conditions: sheet.conditions, currentHp: 1 }) !== null) {
    return [`${sheet.name} does not regenerate this turn.`];
  }
  const healed = Math.min(cap, hp + regeneration.amount);
  if (healed <= hp) {
    return [];
  }
  const patched = patchSheet(sheet.id, worn ? { wildShape: { ...worn, beastHp: healed } } : { currentHp: healed });
  if (patched) {
    publishPersisted(campaign.id, "sheet_updated", { sheet: patched });
  }
  return [`${sheet.name} regenerates ${healed - hp} hit points (${healed}/${cap}).${regeneration.onlyIf ? ` The Regeneration works only if ${regeneration.onlyIf}.` : ""}`];
}
