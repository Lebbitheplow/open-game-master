// A healing or bolstering feature used on someone with no sheet: a villager,
// a stray dog, an NPC met on the road. use_resource's `onNpc`, as
// use_spell_slot has it for a spell (issue 1568).
//
// Every such feature landed on a character or on its user, so a paladin's Lay
// on Hands on a wounded traveller was aimed at the paladin, refused as "at
// full hit points", and then told as healed with the pool untouched (issue
// 1681). Here the use is paid for by the feature's own rules, the turn with
// it, and the GM is told to say what it does: the server keeps no hit points
// for them.

import type { Campaign } from "@/lib/db/campaigns";
import { listRecentMessages } from "@/lib/db/messages";
import { getNpcByName } from "@/lib/db/npcs";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { asksForCure, layOnHandsCure } from "@/lib/dm/mt-srd-paladin";
import { computeUseResource } from "@/lib/dm/resource-tools";
import { prepareResourceCharge } from "@/lib/dm/resource-turn";
import { resolveSheetRef } from "@/lib/dm/rolls";
import type { ToolResult } from "@/lib/dm/tool-errors";
import { containsPhrase, textKey } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { sheetCounter } from "@/lib/srd/class-resources";

// What a refusal says to a call that named nobody, or somebody it cannot find.
// It names targetCharacterId, which every size of the tool offers: a server
// that holds a call to its tool's fields (llama.cpp's grammar) cannot send an
// `onNpc` the compact tool leaves off, so a model told to send one put the
// name in `variant` and gave up (a live 35B at a 32K window, issue 1681).
export const NPC_FEATURE = "If it is for someone with no sheet (a villager, an animal met on the road), send it again with targetCharacterId set to their name, as the story has it.";

// How far back a name is looked for in what was written at the table.
const NAMED_WITHIN = 30;

// Whether a target no sheet answers to is someone the story knows: a tracked
// NPC, or a name the last lines at the table hold. A misspelt hero or an id
// from nowhere is neither, and is refused as it always was.
export function strangerNamed(campaignId: string, ref: string | undefined): string | null {
  const name = (ref ?? "").trim();
  if (!name) {
    return null;
  }
  const known = getNpcByName(campaignId, name) !== null;
  return known || listRecentMessages(campaignId, NAMED_WITHIN).some((line) => line.authorType !== "system" && containsPhrase(line.content, name)) ? name : null;
}

// The features that do something for another creature alone.
const FOR_ANOTHER = ["heal_pool", "heal_dice_pool", "heal_target", "temp_hp", "inspire"];

export function featureHelpsAnother(sheet: CharacterSheet, resource: string): boolean {
  const def = sheetCounter(resource, sheet);
  return Boolean(def && FOR_ANOTHER.includes(def.effect.kind));
}

// Someone the server knows by name only, in the shape the feature's rules
// read: standing, unhurt by any count, under nothing. The hit points are a
// room no pool fills, so what is asked for is what is spent.
function standIn(sheet: CharacterSheet, name: string): CharacterSheet {
  return {
    ...sheet,
    id: `npc:${textKey(name)}`,
    name,
    race: "",
    features: [],
    equipment: [],
    resources: {},
    pets: [],
    conditions: [],
    conditionMeta: {},
    exhaustion: 0,
    currentHp: 1,
    maxHp: 1000,
    tempHp: 0,
    deathSaves: null,
    wildShape: null,
    summon: null,
  };
}

export function spendFeatureOnNpc(
  campaign: Campaign,
  turnId: string,
  sheet: CharacterSheet,
  resource: string,
  args: { onNpc: string; amount?: number; variant?: string; level?: number },
  party: { sheets: CharacterSheet[]; sheetsById: Map<string, CharacterSheet> },
  // The caller's audit line and its word to the open seats, as castSpell
  // (cast-guard.ts) takes them.
  on: { record: (delta: Record<string, unknown>, patch: Record<string, unknown>) => void; publish: () => void },
): ToolResult {
  const name = args.onNpc.trim();
  const member = resolveSheetRef(name, party.sheets, party.sheetsById);
  if (member) {
    return { error: `${member.name} has a sheet: send it again with targetCharacterId ${member.id} instead of onNpc. Nothing was spent.`, retry: true };
  }
  const owner = party.sheets.find((entry) => (entry.pets ?? []).some((pet) => textKey(pet.name) === textKey(name)));
  if (owner) {
    return { error: `${name} is ${owner.name}'s, and the server keeps its hit points: heal with ${owner.name}'s characterId and petName is what mends it, and this feature has no way onto it. Nothing was spent.`, refused: "rules" };
  }
  const told = `${name} has no sheet, so the server keeps no hit points or conditions of theirs: the use is paid, and you tell what it does for them, with no figure.`;
  if (textKey(resource) === "lay on hands" && asksForCure(args.variant)) {
    const cured = layOnHandsCure(campaign, sheet, { ...args, onNpc: name });
    return typeof cured.error === "string" ? cured : { ...cured, target: name, onTarget: told };
  }
  if (sheetCounter(resource, sheet) && !featureHelpsAnother(sheet, resource)) {
    return { error: `${resource} is not a feature that heals or bolsters another creature, which is all onNpc is for. Send it again without onNpc. Nothing was spent.`, retry: true };
  }
  const charge = prepareResourceCharge(campaign, sheet, resource);
  if ("error" in charge) {
    return charge;
  }
  const outcome = computeUseResource(campaign, sheet, standIn(sheet, name), resource, args.amount ?? 1, undefined, args.variant, { beforeDrop: charge.beforeDrop }, { turnId }, args.level !== undefined ? { slotLevel: args.level } : {});
  if ("error" in outcome) {
    return outcome;
  }
  patchSheet(sheet.id, outcome.patch);
  const cost = charge.commit();
  on.record({ resource, spent: args.amount ?? 1, target: name }, outcome.patch);
  on.publish();
  const left = getSheetById(sheet.id)?.resources[sheetCounter(resource, sheet)?.id ?? ""];
  const { ok, spent, refills } = outcome.result;
  return { ok, resource: outcome.result.resource, spent, left: left ? `${left.max - left.used}/${left.max}` : outcome.result.left, refills, ...cost, target: name, onTarget: told };
}
