// The name a player gives the creature bound to them (arc run 2026-12-28:
// G16, G23, G25, G71, G162). Ode's imp was Ledger to the whole table and
// "Imp" on the sheet, no tool could change it, and every roll, sting and
// scouting flight asked of Ledger was refused.
//
// Two ways to it. renameCreature writes the name, from the GM's update_sheet
// or the player's own sheet. And a pet nobody has named yet takes the name
// the table already says: a call that names "Ledger" for the one creature its
// owner has is about that creature, so the server records the name and the
// call goes through.

import type { Campaign } from "@/lib/db/campaigns";
import { petRef } from "@/lib/battlemap/pet-ref";
import { getBattleMapForEncounter, renamePetToken, renameTokenByRef } from "@/lib/db/battle-maps";
import { activePublicEncounter } from "@/lib/db/encounter-view";
import { getActiveBoard, getActiveEncounter, listEnemies, saveEncounter } from "@/lib/db/encounters";
import { listRecentMessages } from "@/lib/db/messages";
import { getMounts, setMount } from "@/lib/db/mounts";
import { getSheetById, listSheets, patchSheet } from "@/lib/db/sheets";
import { copyNamed } from "@/lib/dm/encounter-logic";
import { PET_NAME_MAX, readsAsName, renamedMark, unnamed } from "@/lib/dm/pet-name-logic";
import { resolveSheetRef } from "@/lib/dm/rolls";
import type { ToolError } from "@/lib/dm/tool-errors";
import { publishEphemeral, publishPersisted } from "@/lib/events";
import { containsPhrase, textKey } from "@/lib/language/text-logic";
import type { CharacterSheet, SheetPet } from "@/lib/schemas/sheet";

// How far back the table's words are read for a name it already uses.
const TOLD_WITHIN = 80;

function publishSheet(campaignId: string, sheetId: string) {
  const sheet = getSheetById(sheetId);
  if (sheet) {
    publishPersisted(campaignId, "sheet_updated", { sheet });
  }
}

// A character's or a summoned creature's new name where the fight wrote the
// old one down: its token and its line in the initiative order. A warhorse
// named Vigil in the middle of a fight went on as Warhorse on the board.
export function renameInFight(campaignId: string, sheetId: string, name: string) {
  const encounter = getActiveEncounter(campaignId);
  if (!encounter) {
    return;
  }
  const entry = encounter.order.find((line) => line.kind === "pc" && line.characterId === sheetId);
  if (entry && entry.name !== name) {
    entry.name = name;
    saveEncounter(encounter);
    publishPersisted(campaignId, "encounter_updated", { encounter: activePublicEncounter(campaignId) });
  }
  const map = getBattleMapForEncounter(encounter.id);
  if (map) {
    renameTokenByRef(map.id, sheetId, name);
    publishEphemeral(campaignId, "battle_map_updated", {});
  }
}

// Who else at the table answers to a name: another of the owner's pets, a
// character, a foe in the fight.
function takenBy(campaignId: string, owner: CharacterSheet, name: string, except: Pick<SheetPet, "name"> | null): string | null {
  const wanted = textKey(name);
  const pet = owner.pets.find((entry) => entry.name !== except?.name && (textKey(entry.name) === wanted || textKey(entry.form) === wanted));
  const sheet = listSheets(campaignId).find((entry) => textKey(entry.name) === wanted);
  const encounter = getActiveEncounter(campaignId);
  const foe = encounter ? listEnemies(encounter.id).find((entry) => copyNamed(entry.displayName, wanted)) : undefined;
  return pet ? `${owner.name}'s ${pet.form}` : (sheet?.name ?? foe?.displayName ?? null);
}

// Everything that knows the pet by name follows it: its record, the mount
// record of a ridden drake, and this turn's marks of what it has done.
function writeName(campaign: Campaign, owner: CharacterSheet, pet: SheetPet, name: string) {
  const mount = getMounts(campaign.id)[owner.id];
  patchSheet(owner.id, { pets: owner.pets.map((entry) => (entry === pet ? { ...entry, name } : entry)) });
  if (mount && mount.ref === `pet:${textKey(pet.name)}`) {
    setMount(campaign.id, owner.id, { ...mount, ref: `pet:${textKey(name)}`, name });
  }
  const encounter = getActiveEncounter(campaign.id);
  if (encounter) {
    const budget = encounter.turnBudget;
    if (budget?.ownerId === owner.id) {
      budget.oncePerTurn = budget.oncePerTurn.map((mark) => renamedMark(mark, pet.name, name));
    }
    encounter.reactionsUsed = encounter.reactionsUsed.map((mark) => (mark.includes(owner.id) ? renamedMark(mark, pet.name, name) : mark));
    saveEncounter(encounter);
  }
  // Its token answers to its name (src/lib/battlemap/pet-ref.ts), so it is
  // renamed with it rather than cleared away and set down afresh.
  const board = getActiveBoard(campaign.id);
  const map = board ? getBattleMapForEncounter(board.id) : null;
  if (map) {
    renamePetToken(map.id, petRef(owner.id, pet.name), petRef(owner.id, name), name);
    publishEphemeral(campaign.id, "battle_map_updated", {});
  }
  publishSheet(campaign.id, owner.id);
}

// Names a pet of the owner's, or a creature their spell made (by its sheet's
// id or its name): the GM's update_sheet, and the player's own sheet.
export function renameCreature(campaign: Campaign, ownerRef: CharacterSheet, ref: string, given: string): { ok: true; was: string; name: string } | ToolError {
  const owner = getSheetById(ownerRef.id) ?? ownerRef;
  const name = given.trim().replace(/\s+/g, " ").slice(0, PET_NAME_MAX);
  if (!textKey(name)) {
    return { error: "Say the name it takes.", retry: true };
  }
  const wanted = textKey(ref);
  const pet = wanted ? owner.pets.find((entry) => textKey(entry.name) === wanted || textKey(entry.form) === wanted) : owner.pets.length === 1 ? owner.pets[0] : undefined;
  const made = pet ? undefined : listSheets(campaign.id).find((sheet) => sheet.summon?.casterId === owner.id && (sheet.id === ref || textKey(sheet.name) === wanted));
  if (!pet && !made) {
    const held = owner.pets.map((entry) => entry.name);
    return { error: `${owner.name} has no bound creature called "${ref}".${held.length ? ` Theirs: ${held.join(", ")}.` : " They have none."}`, retry: true };
  }
  const was = pet?.name ?? made!.name;
  const other = was === name ? null : takenBy(campaign.id, owner, name, pet ?? null);
  if (other && textKey(was) !== textKey(name)) {
    return { error: `${name} is already ${other}'s name here. Pick another.`, retry: true };
  }
  if (pet) {
    writeName(campaign, owner, pet, name);
  } else {
    patchSheet(made!.id, { name });
    renameInFight(campaign.id, made!.id, name);
    publishSheet(campaign.id, made!.id);
  }
  return { ok: true, was, name };
}

// The pet a call names by a name the sheet does not have, when it can only be
// one creature: its owner has a single pet, nobody has named it, and the
// table has been calling something by that name that is nobody else. The name
// goes on the record, and the call reads it there.
export function adoptPetName(campaign: Campaign, rawArguments: string, sheets: CharacterSheet[], sheetsById: Map<string, CharacterSheet>): void {
  if (!/"(?:petName|targetPet)"/.test(rawArguments)) {
    return;
  }
  let args: Record<string, unknown>;
  try {
    args = JSON.parse(rawArguments) as Record<string, unknown>;
  } catch {
    return;
  }
  const name = typeof args.petName === "string" ? args.petName.trim() : typeof args.targetPet === "string" ? args.targetPet.trim() : "";
  const stale = [args.characterId, args.targetCharacterId].map((ref) => (typeof ref === "string" ? resolveSheetRef(ref, sheets, sheetsById) : null)).find((sheet) => sheet);
  const owner = stale ? getSheetById(stale.id) : null;
  const pet = owner?.pets.length === 1 ? owner.pets[0] : null;
  if (!name || !stale || !owner || !pet || !unnamed(pet) || textKey(name) === textKey(pet.name) || !readsAsName(name, pet)) {
    return;
  }
  const told = () => listRecentMessages(campaign.id, TOLD_WITHIN).some((message) => message.authorType !== "system" && containsPhrase(message.content, name));
  if (takenBy(campaign.id, owner, name, pet) || !told()) {
    return;
  }
  writeName(campaign, owner, pet, name);
  // The call in hand was built on the sheet as it stood.
  stale.pets = getSheetById(owner.id)?.pets ?? stale.pets;
}
