// A workshop feature's reaction action (src/lib/srd/feature-actions.ts),
// taken through use_reaction when its trigger comes: the trigger is the
// engine's own record (trigger-table.ts, through reaction-triggers.ts), and
// the action resolves through the spell tool its block names, as Hellish
// Rebuke does through cast_at_enemy and an opportunity attack through
// pc_attack. The reaction is spent here; the action's own cost in the cast
// guard (feature-action-cast.ts), which takes it only from this door.
import { handleCastAtEnemy } from "@/lib/dm/cast-tools";
import { handleCastBuff } from "@/lib/dm/cast-buff";
import { handlePcAttack } from "@/lib/dm/pc-attack";
import { applyDmMutation } from "@/lib/dm/mutations";
import { addSheetCondition } from "@/lib/dm/action-common";
import { READIED } from "@/lib/dm/object-actions";
import { removeConditions } from "@/lib/dm/condition-logic";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { publishPersisted } from "@/lib/events";
import { answerKey } from "@/lib/dm/last-hit";
import { answerTriggers, openTriggersFor, triggerRefusal, triggerSpecOf, type TriggerAsk } from "@/lib/dm/reaction-triggers";
import { spendReaction, type Ctx } from "@/lib/dm/reaction-tools";
import type { ToolResult } from "@/lib/dm/tool-errors";
import { heldActionNamed } from "@/lib/srd/workshop-actions";
import { actionMech } from "@/lib/srd/feature-actions";
import { textKey } from "@/lib/language/text-logic";
import { whileAnswering } from "@/lib/dm/feature-action-answering";
import { handleAoeDamage } from "@/lib/dm/aoe-damage";
import { furtherAllies, furtherFoes, reactionPlacement } from "@/lib/dm/feature-action-reach";

export function actionReaction(ctx: Ctx): ToolResult | null {
  const held = heldActionNamed(ctx.sheet, ctx.args.feature);
  if (!held || held.action.activation !== "reaction") {
    return null;
  }
  const { campaign, sheet } = ctx;
  const name = held.action.name;
  const ask: TriggerAsk = { campaignId: campaign.id, reactor: sheet, name, targetEnemyId: ctx.args.targetEnemyId, label: answerKey(textKey(name), sheet.id) };
  const unanswered = triggerRefusal(ask);
  if (unanswered) {
    return unanswered;
  }
  const spec = triggerSpecOf(ask);
  const [latest] = spec ? openTriggersFor(ask, spec).slice(-1) : [];
  const foe = ctx.args.targetEnemyId?.trim() || latest?.creatureId || null;
  const mech = actionMech(held.action);
  const action = held.action;
  const encounter = ctx.encounter;
  const reason = `${name} (reaction)`;
  const result: ToolResult = whileAnswering(sheet.id, name, (): ToolResult => {
    if (mech.resolution === "save" || mech.resolution === "auto") {
      // An area is laid where the trigger happened, and catches whoever
      // stands in it, as aoe_damage catches a spell's (area-casting.ts).
      if (action.target.kind === "area") {
        if (!encounter) return { error: `${name} lays an area on the board, and no fight is on. Nothing was spent.`, refused: "rules" };
        const placement = reactionPlacement(encounter.id, action, foe);
        if ("error" in placement) return { error: `${placement.error} Nothing was spent.`, refused: "rules" };
        return handleAoeDamage(campaign, ctx.turn, JSON.stringify({ casterCharacterId: sheet.id, spell: name, ...placement, reason }), ctx.sheets, ctx.sheetsById);
      }
      if (!foe) return { error: `${name} acts on the creature it answers, and none is on record. Nothing was spent.`, refused: "rules" };
      // Several creatures from one use: aoe_damage takes them in one call,
      // the cost paid once, each rolling its own save.
      const others = encounter ? furtherFoes(encounter, sheet, action, foe) : [];
      if (others.length) {
        return handleAoeDamage(campaign, ctx.turn, JSON.stringify({ casterCharacterId: sheet.id, spell: name, enemyIds: [foe, ...others], reason }), ctx.sheets, ctx.sheetsById);
      }
      return handleCastAtEnemy(campaign, ctx.turn, JSON.stringify({ characterId: sheet.id, targetEnemyId: foe, spell: name, reason }), ctx.sheets, ctx.sheetsById, { asReaction: true });
    } else if (mech.resolution === "attack") {
      if (!foe) return { error: `${name} attacks the creature it answers, and none is on record. Nothing was spent.`, refused: "rules" };
      // The readied mark lets one attack through off the turn, as an
      // opportunity attack's does (reaction-spells.ts opportunity).
      addSheetCondition(campaign, sheet, READIED, { untilTurnOf: sheet.id }, name);
      const swung = handlePcAttack(campaign, ctx.turn, JSON.stringify({ characterId: sheet.id, targetEnemyId: foe, spell: name }), ctx.sheets, ctx.sheetsById, new Set(), null);
      const after = getSheetById(sheet.id);
      if (after?.conditions.some((entry) => entry.toLowerCase() === READIED)) {
        const cleared = removeConditions(after.conditions, after.conditionMeta, [READIED]);
        const unmarked = patchSheet(after.id, { conditions: cleared.conditions, conditionMeta: cleared.meta });
        if (unmarked) publishPersisted(campaign.id, "sheet_updated", { sheet: unmarked });
      }
      return swung;
    }
    // Healing or help: the ally named, else the one the trigger struck, else
    // its user; then, for several creatures or an area, the allies nearest.
    const struck = latest && ctx.sheetsById.has(latest.characterId) ? latest.characterId : null;
    const first = ctx.args.targetCharacterId?.trim() || struck || sheet.id;
    const allies = [first, ...(encounter ? furtherAllies(encounter, sheet, ctx.sheets, action, first) : [])];
    if (mech.resolution === "heal") {
      const aim = allies.length > 1 ? { targets: allies.map((characterId) => ({ characterId })) } : { characterId: first };
      return applyDmMutation(campaign, ctx.turn.id, "heal", JSON.stringify({ ...aim, casterId: sheet.id, spell: name, reason }), ctx.sheets, ctx.sheetsById).result;
    }
    return handleCastBuff(campaign, ctx.turn, JSON.stringify({ characterId: sheet.id, spell: name, targetCharacterIds: allies }), ctx.sheets, ctx.sheetsById);
  });
  if (typeof result.error === "string") {
    return result;
  }
  answerTriggers({ ...ask, targetEnemyId: foe });
  spendReaction(ctx);
  return { ...result, reaction: name, spent: `${sheet.name}'s reaction is spent.` };
}
