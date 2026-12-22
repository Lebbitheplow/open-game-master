// A workshop feature's action, paid for by the cast guard
// (src/lib/dm/cast-guard.ts castSpell) in place of a spellcaster's casting.
//
// An action plays through the spell tools by its name (cast_at_enemy,
// pc_attack, aoe_damage, heal, cast_buff; src/lib/srd/feature-actions.ts),
// which resolve its block as they resolve a spell's. What they would spend
// for a spell is the action's own: the part of the turn its activation
// takes, never the bonus-action spell rule or a component, and its cost (one
// of the feature's uses, points from a counter, a spell slot, an item's
// charge, or nothing). Its numbers are its holder's (src/lib/srd/index.ts
// heldActionNumbers), never a spellcasting class's.
//
// It must not import mutations.ts or cast-guard.ts (which import it).

import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { patchSheet } from "@/lib/db/sheets";
import type { CharacterSheet, FullPatchSheetInput } from "@/lib/schemas/sheet";
import type { SpellFacts } from "@/lib/srd/spell-facts";
import type { HeldAction } from "@/lib/srd/workshop-actions";
import { actionPrice, actionPriceShort } from "@/lib/srd/action-cost";
import { chargeRuleOf } from "@/lib/srd/item-charge-rules";
import { feedSpentCharges, spendChargesMath } from "@/lib/dm/item-charges";
import { slotPlan, type SlotPlan } from "@/lib/dm/cast-rules";
import { prepareActionCharge } from "@/lib/dm/resource-turn";
import { canAct } from "@/lib/dm/can-act";
import { toolError, type ToolResult } from "@/lib/dm/tool-errors";
import { heldActionNumbers } from "@/lib/srd";
import { textKey } from "@/lib/language/text-logic";
import { answeringReaction } from "@/lib/dm/feature-action-answering";
import { noteStriker } from "@/lib/dm/acting-party";

export type ActionCastInput = { level?: number; dryRun?: boolean; via?: string };
export type ActionCastHooks = {
  record: (delta: Record<string, unknown>, patch: Record<string, unknown>) => void;
  publish: () => void;
};

function slotsAfter(sheet: CharacterSheet, plan: SlotPlan): CharacterSheet["spellcasting"] {
  const casting = sheet.spellcasting;
  if (!casting || plan.kind === "none") return casting;
  return plan.kind === "pact" ? { ...casting, pact: { level: plan.level, ...plan.state } } : { ...casting, slots: { ...casting.slots, [String(plan.level)]: plan.state } };
}

export function castFeatureAction(
  campaign: Campaign,
  sheet: CharacterSheet,
  held: HeldAction,
  facts: SpellFacts | null,
  input: ActionCastInput,
  hooks: ActionCastHooks,
): ToolResult {
  const { action } = held;
  // A reaction is taken when its trigger comes, through use_reaction, which
  // checks the trigger and spends the reaction (feature-action-reaction.ts).
  if (action.activation === "reaction" && !answeringReaction(sheet.id, action.name)) {
    return { error: `${action.name} is a reaction: use_reaction with feature "${action.name}" when its trigger comes; the server checks the trigger and applies it. Nothing was spent.`, retry: true };
  }
  const encounter = getActiveEncounter(campaign.id);
  const inFight = Boolean(encounter && encounter.status === "active" && (encounter.kind ?? "fight") === "fight");
  // A minute or an hour is no part of a fight's turn: SRD 5.1's longer
  // casting times hold a spell across turns, and an action has no casting to hold.
  if (inFight && (action.activation === "minute" || action.activation === "hour")) {
    return { error: `${action.name} takes ${action.activation === "minute" ? "a minute" : "an hour"}, which a fight's turn cannot hold. Use it once the fight is over. Nothing was spent.`, refused: "rules" };
  }
  // The turn: use_reaction already spent the reaction for one that answers
  // its trigger; out of a fight the user still has to be able to act.
  const turnPart = action.activation === "bonus" ? "bonus" : action.activation === "action" ? "action" : "none";
  if (!inFight && action.activation !== "reaction") {
    const able = canAct({ sheet, encounter: null, kind: turnPart === "none" ? "free" : turnPart });
    if (!able.ok) return toolError(able);
  }
  const charge = action.activation === "reaction" ? { commit: () => ({}) } : prepareActionCharge(campaign, sheet, action.name, turnPart);
  if ("error" in charge) return charge;

  // The price, checked before anything is spent.
  const price = actionPrice(sheet, held);
  if ("error" in price) return { error: `${price.error} Nothing was spent.`, refused: "rules" };
  const short = actionPriceShort(sheet, held, price);
  if (short) return { error: short, refused: "rules" };
  const slot = price.kind === "slot" ? slotPlan(sheet, action.name, facts, input.level ?? price.level) : null;
  if (slot && "error" in slot) return slot;
  const slotLevel = slot && slot.kind !== "none" ? slot.level : (facts?.level ?? 0);
  const numbers = heldActionNumbers(sheet, action.name);
  const carried = { ...(numbers?.saveDc !== undefined ? { saveDc: numbers.saveDc } : {}), ...(numbers?.attackBonus !== undefined ? { attackBonus: numbers.attackBonus } : {}) };
  if (input.dryRun) {
    return { ok: true, dryRun: true, spell: action.name, slotLevel, fromFeature: held.source, ...carried };
  }

  // ---- the spend: nothing below refuses ----
  const patch: FullPatchSheetInput = {};
  let paid = "nothing: it is at will";
  if (price.kind === "counter") {
    const state = sheet.resources[price.id];
    patch.resources = { ...sheet.resources, [price.id]: { ...state, used: state.used + price.need } };
    paid = `${price.need} ${price.name} spent (${price.left - price.need}/${price.max} left)`;
  } else if (price.kind === "charges") {
    const row = sheet.equipment.find((entry) => textKey(entry.name) === textKey(price.item));
    const rule = row ? chargeRuleOf(row) : null;
    const spent = row && rule ? spendChargesMath(row, rule, 1) : null;
    if (row && spent && !("error" in spent)) {
      patch.equipment = sheet.equipment.map((entry) => (entry === row ? { ...entry, charges: spent.charges } : entry));
      paid = `a charge of ${price.item} spent (${spent.charges} left)`;
    }
  } else if (slot && slot.kind !== "none") {
    patch.spellcasting = slotsAfter(sheet, slot);
    paid = `a level ${slot.level} ${slot.kind === "pact" ? "pact " : ""}slot spent (${slot.state.max - slot.state.used}/${slot.state.max} left)`;
  }
  if (Object.keys(patch).length) {
    patchSheet(sheet.id, patch);
    hooks.record({ action: action.name, feature: held.source, cost: paid }, patch);
    hooks.publish();
    // A charge an item's action spent feeds the item if it grows by them.
    if (patch.equipment) feedSpentCharges(sheet.campaignId, sheet, patch.equipment);
  }
  const turn = charge.commit();
  // A kill the action makes in the rest of this call is the item's, or no
  // item's for a feature's action (src/lib/dm/item-growth.ts).
  noteStriker({ sheetId: sheet.id, item: held.item ? held.source : null });
  return {
    ok: true,
    spell: action.name,
    slotLevel,
    fromFeature: held.source,
    paid,
    ...turn,
    ...carried,
  };
}
