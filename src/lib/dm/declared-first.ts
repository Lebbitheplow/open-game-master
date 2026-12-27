// Declared first, applied first. Arc run F46: the player wrote "Rage (bonus
// action), then the greataxe"; the GM called pc_attack and only then
// use_resource Rage, so the swing was rolled without the rage's damage (13
// where 15 was due) and there was no taking it back. The order of two calls
// is the model's to get wrong, and what the player declared is on record: a
// barbarian whose player named Rage this turn, who is not raging and still
// has the bonus action and a use, enters the rage as the attack call
// arrives, before anything is rolled.
//
// Only Rage: it is the one bonus action that changes the swing it is
// declared before, costs no slot, and is never aimed at anyone. A spell
// declared first (Hunter's Mark, Divine Favor) has a target, a slot and a
// concentration to settle, which are its own call's to ask.
import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { getSheetById } from "@/lib/db/sheets";
import { ownTurnOf } from "@/lib/dm/held-turn";
import { applyDmMutation } from "@/lib/dm/mutations";
import { linesThisTurn } from "@/lib/dm/player-word";
import { resolveSheetRef } from "@/lib/dm/rolls";
import { castDeclared } from "@/lib/dm/slotless-cast-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { RAGING } from "@/lib/srd/class-resources";
import { isConditionNamed } from "@/lib/srd/feature-names";
import { holdsFeature } from "@/lib/srd/trait-rules";

const RAGE = "Rage";

// Enters the rage the attacker's player declared, and returns the line the
// attack's result carries; null when there is none to enter.
export function rageDeclaredFirst(campaign: Campaign, turn: DmTurn, rawArguments: string, sheets: CharacterSheet[], sheetsById: Map<string, CharacterSheet>): string | null {
  let characterId: unknown;
  try {
    characterId = (JSON.parse(rawArguments || "{}") as { characterId?: unknown }).characterId;
  } catch {
    return null;
  }
  const stale = typeof characterId === "string" ? resolveSheetRef(characterId, sheets, sheetsById) : null;
  const sheet = stale ? (getSheetById(stale.id) ?? stale) : null;
  const encounter = getActiveEncounter(campaign.id);
  if (!sheet || !encounter?.orderReady || !holdsFeature(sheet, "rage") || sheet.conditions.some((entry) => isConditionNamed(entry, RAGING))) {
    return null;
  }
  // On their own turn, with the bonus action still theirs to spend. A turn
  // held for the enemies before it has not begun: the attack is refused
  // there, and no rage is entered for it.
  const budget = encounter.turnBudget;
  if (!ownTurnOf(encounter, sheet.id) || (budget?.ownerId === sheet.id && budget.bonusUsed)) {
    return null;
  }
  if (!castDeclared([RAGE], linesThisTurn(campaign.id, sheet.id), campaign.gameSettings.tableLanguage)) {
    return null;
  }
  const entered = applyDmMutation(campaign, turn.id, "use_resource", JSON.stringify({ characterId: sheet.id, resource: RAGE, reason: "declared before the attack" }), sheets, sheetsById).result;
  if ("error" in entered) {
    return null;
  }
  return `${sheet.name}'s player declared Rage before this attack, so the server entered it first (bonus action, one use): the swing is a raging one. Do not call use_resource for Rage again.`;
}
