// use_reaction: a character's reaction, resolved by the engine.
//
// Before this the reaction was spent and the rest was a note: Uncanny Dodge
// told the model to "heal the difference back", Shield to "narrate
// accordingly", Cutting Words spent no die, a reaction spell's effect was
// "narrate its effect", and anyone could use any of them. Now:
//   - only the holder of a feature uses it, and a refusal spends nothing;
//   - a reaction to a hit that already landed re-resolves that attack from
//     the engine's record of it (src/lib/dm/last-hit.ts) and gives back what
//     the rules give back (src/lib/dm/reaction-refund.ts);
//   - a reaction spell is a cast through the one guard, and Hellish Rebuke
//     resolves as cast_at_enemy does;
//   - an opportunity attack is the server's own on a battle map, and off
//     the map is resolved here as one attack with the reaction.
// Split from action-tools.ts, which re-exports the handler.

import { wordedCard } from "@/lib/dm/roll-card";
import { dieSaid, featureParts, foeTarget, ownDieParts, recordedNote, recordedUsed, rolledAgainParts, sheetTarget } from "@/lib/roll-parts";
import { heldAuthored, authoredReactionNamed, heldReaction } from "@/lib/srd/authored-effects";
import { catchProblem } from "@/lib/dm/mt-srd-monk";
import { cuttingWordsImmunity } from "@/lib/dm/mt-srd-reach";
import { tranceFloored } from "@/lib/dm/ar-ws-trance-floor";
import { getFoe, resolveTargetFoe } from "@/lib/dm/sheet-foe";
import { defensiveDuelist, lucky, mageSlayer, orcishFury, reservesRecovery, sentinel, secondChance } from "@/lib/dm/feat-reactions";
import { z } from "zod";
import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { markReactionUsed } from "@/lib/dm/turn-budget";
import type { DmTurn } from "@/lib/db/dm-turns";
import { levenshtein } from "@/lib/dm/entity-logic";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { d20Expression } from "@/lib/dice";
import { publishPersisted } from "@/lib/events";
import { acBreakdownFor, computeSheetDerived } from "@/lib/srd";
import { martialArtsDie } from "@/lib/srd/feature-effects";
import { enemyAcWithEffects } from "@/lib/dm/ac-effects";
import { kiSpend } from "@/lib/dm/bonus-actions";
import { applyEnemyDamage, publishEncounter } from "@/lib/dm/enemy-damage";
import { classLevelFor } from "@/lib/srd/multiclass";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { spellEngineName, spellFactsFor } from "@/lib/content";
import { addSheetCondition } from "@/lib/dm/action-common";
import { tilesBetween } from "@/lib/dm/attack-spatial";
import { lostToFormRefusal, reactionRefusal } from "@/lib/dm/reaction-gate";
import { devotedGuard } from "@/lib/dm/devoted-guard";
import { petReaction, summonReaction } from "@/lib/dm/summon-reactions";
import { hawkReaction } from "@/lib/dm/spirit-totem-hawk";
import { openFailedSave, standingBeforeSave } from "@/lib/dm/save-turned";
import { reactionTimingOf, timingOfDoes, type ReactionTiming, spendsNoReaction } from "@/lib/dm/reaction-kinds";
import { removeConditions } from "@/lib/dm/condition-logic";
import { answerKey, answeredBy, attackerFoeId, cutBlow, freshLastHit, heaviestHit, heaviestRaw, hitIdOf, openHitAimed, openHits, plainOfReroll, reactedLate, rerollAttacker, withHitAim, type LastHit, type SwingRecord } from "@/lib/dm/last-hit";
import type { RollAttacker } from "@/lib/db/rolls";
import { textKey } from "@/lib/language/text-logic";
import { askedKey, hitAnswer } from "@/lib/dm/at-the-hit";
import { opportunity, reactionSpell } from "@/lib/dm/reaction-spells";
import { actionReaction } from "@/lib/dm/feature-action-reaction";
import { situationalAcAnswer } from "@/lib/dm/situational-ac";
import { mantleMove } from "@/lib/dm/ar-wbf-bard-mantle";
import { reactionPatch, settleLastHit } from "@/lib/dm/reaction-refund";
import { unseenRefusal } from "@/lib/dm/authored-saves";
import { asReaction, lateReaction } from "@/lib/dm/held-turn";
import { landingGivesWay } from "@/lib/dm/pet-spared";
import { authoredReaction } from "@/lib/dm/authored-reactions";
import { mysteryReaction } from "@/lib/dm/genre-b-mystery-reactions";
import { freeAuthoredReaction } from "@/lib/dm/authored-reactions-more";
import { lineageReaction } from "@/lib/dm/lineage-reactions";
import { srdFeatureReaction } from "@/lib/dm/srd-reactions";
import { maneuverReaction } from "@/lib/dm/maneuver-reactions";
// For the counter reactions' spend; mutations never imports back.
import { applyDmMutation } from "@/lib/dm/mutations";
import { handleTeleportToken, teleportSquareRefusal } from "@/lib/dm/map-tools";
import { getBattleMapForEncounter, getTokenByRef } from "@/lib/db/battle-maps";
import { sheetCounter } from "@/lib/srd/class-resources";
import { bareSpendRefusal } from "@/lib/dm/after-roll";
import { resolveSheetRef, unknownSheetRef } from "@/lib/dm/rolls";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { standingForDeflection } from "@/lib/dm/ar-ws-deflection";
import { PRONE } from "@/lib/dm/vitals-logic";
import { badArguments, type ToolError, type ToolResult } from "@/lib/dm/tool-errors";
import { swallowCoverBetween, swallowCoverError } from "@/lib/dm/swallow";
import { engineFeatNamed } from "@/lib/srd/feat-effects";
import { isPublishedFeatureName } from "@/lib/srd/features";
import { choiceIn, holdsFeature, isNamed } from "@/lib/srd/feature-names";
import { channelOptions } from "@/lib/dm/option-costs";
import { grantCastsFree, grantedCastOf, spellHeldProblem, spentSlotRefusal } from "@/lib/dm/cast-rules";
import { takeItemCast } from "@/lib/srd/item-cast-credit";
import { subclassNamed } from "@/lib/srd/subclass-name";
import { cutDamageRoll } from "@/lib/dm/cutting-damage";
import { infusionReaction } from "@/lib/dm/infusion-reactions";

const useReactionSchema = z.object({
  characterId: z.string(),
  feature: z.string().max(80),
  targetCharacterId: z.string().optional(),
  targetEnemyId: z.string().optional(),
  // The creatures a reaction strikes when it strikes several (Deflecting
  // Shroud's up to three: src/lib/dm/ar-ws-deflection.ts). Read from the
  // console and a card; the tool's description does not name it, so it costs
  // the model's window nothing, and with none named the engine picks.
  targetEnemyIds: z.array(z.string()).max(8).optional(),
  // Counterspell: the spell being countered.
  spell: z.string().max(80).optional(),
  // The way a counted reaction goes, when it has two (Cauterizing Flames: heal
  // or burn), for the spend it hands to use_resource.
  variant: z.string().max(40).optional(),
  // A reaction spell cast from a higher slot (Counterspell at 5th).
  level: z.coerce.number().int().min(1).max(9).optional(),
  // A reaction that moves the character (Skirmisher, Relentless Avenger):
  // the square on the battle map.
  x: z.coerce.number().int().min(0).optional(),
  y: z.coerce.number().int().min(0).optional(),
  // The hit it answers when a character has several open (issue 685): the
  // hit's id from GAME STATE or the Hand's card, or the enemyId of the
  // creature that made it.
  hit: z.string().trim().max(120).optional(),
  // The pet whose damage a bond reaction answers (Reflexive Resistance for the
  // drake). Read from the console and the Hand's card; the tool's description
  // does not name it, so it costs the model's window nothing.
  petName: z.string().trim().max(60).optional(),
  reason: z.string().optional(),
});

type Args = z.infer<typeof useReactionSchema>;
export type Ctx = {
  campaign: Campaign;
  turn: DmTurn;
  sheet: CharacterSheet;
  args: Args;
  sheets: CharacterSheet[];
  sheetsById: Map<string, CharacterSheet>;
  encounter: ReturnType<typeof getActiveEncounter>;
};

export function spendReaction(ctx: Ctx) {
  const live = ctx.encounter ? getActiveEncounter(ctx.campaign.id) : null;
  if (live && !live.reactionsUsed.includes(ctx.sheet.id)) {
    markReactionUsed(live, ctx.sheet.id);
  }
}

export const SPENT = (name: string) => `${name}'s reaction is used until the start of their next turn.`;

export function allyOf(ctx: Ctx): CharacterSheet | null {
  const ref = ctx.args.targetCharacterId
    ? resolveSheetRef(ctx.args.targetCharacterId, ctx.sheets, ctx.sheetsById)
    : null;
  return ref ? (getSheetById(ref.id) ?? ref) : null;
}

// A fall reaction sent before the fall: the fall is resolved first, then the
// reaction answers it, in the same turn.
export function noFall(who: string, feature: string): ToolError {
  return { error: `${feature} answers a fall that has landed: call apply_hazard falling for ${who} first, then send this use_reaction again. Nothing was spent.`, retry: true };
}

export function noHit(who: string, feature: string, what = "an attack that hit them"): ToolError {
  return { error: `${feature} answers ${what} this turn, and the server has none on record against ${who}. Nothing was spent.`, refused: "rules" };
}

export function settle(ctx: Ctx, record: LastHit, corrected: SwingRecord[], label: string) {
  return settleLastHit(ctx.campaign, ctx.turn.id, record, corrected, label, ctx.sheets, ctx.sheetsById);
}

// ---- features ----

function uncannyDodge(ctx: Ctx): ToolResult {
  const { sheet, campaign } = ctx;
  if (classLevelFor(sheet, "rogue") < 5 && !holdsFeature(sheet, "uncanny dodge")) {
    return { error: `${sheet.name} does not have Uncanny Dodge (a rogue's feature from 5th level). Nothing was spent.`, refused: "rules" };
  }
  // Unnamed, the heaviest blow among the open hits: the one halving helps most.
  const record = freshLastHit(campaign.id, sheet.id, (hit) => hit.source === "attack" && !hit.answered.includes("uncanny dodge") && heaviestHit(hit.swings) >= 0, (hit) => heaviestRaw(hit));
  const index = record ? heaviestHit(record.swings) : -1;
  if (!record || index < 0) {
    return noHit(sheet.name, "Uncanny Dodge");
  }
  // "An attacker that you can see."
  const unseen = unseenRefusal(ctx.encounter?.id, sheet, record.attacker, "Uncanny Dodge");
  if (unseen) return unseen;
  const dodged = record.swings[index];
  const halved = Math.floor(dodged.raw / 2);
  const corrected = record.swings.map((swing, at) => (at === index ? cutBlow(swing, "half") : swing));
  spendReaction(ctx);
  const settled = settle(ctx, record, corrected, "uncanny dodge");
  return {
    ok: true,
    reaction: "Uncanny Dodge",
    spent: SPENT(sheet.name),
    applied: `The ${dodged.attack ?? record.attack} hit's damage is halved, ${dodged.raw} to ${halved}: ${settled.given} hit points come back. HP ${settled.hp}.`,
    ...(settled.notes.length ? { notes: settled.notes } : {}),
  };
}

function deflectMissiles(ctx: Ctx): ToolResult {
  const { sheet, campaign } = ctx;
  const monk = classLevelFor(sheet, "monk");
  if (monk < 3 && !holdsFeature(sheet, "deflect missiles")) {
    return { error: `${sheet.name} does not have Deflect Missiles (a monk's feature from 3rd level). Nothing was spent.`, refused: "rules" };
  }
  // "When you are hit by a ranged weapon attack" (SRD 5.1, Deflect Missiles):
  // a spell's ranged attack (a flameskull's Fire Ray, a mage's Fire Bolt)
  // throws no missile, and its damage was turned away all the same.
  const ranged = (hit: LastHit) => (swing: SwingRecord) => (swing.ranged ?? hit.ranged) && !swing.flags?.spell;
  const record = freshLastHit(
    campaign.id,
    sheet.id,
    (hit) => hit.source === "attack" && !hit.answered.includes("deflect missiles") && heaviestHit(hit.swings, ranged(hit)) >= 0,
    (hit) => heaviestRaw(hit, ranged(hit)),
  );
  const index = record ? heaviestHit(record.swings, ranged(record)) : -1;
  if (!record || index < 0) {
    return noHit(sheet.name, "Deflect Missiles", "a ranged weapon attack that hit them");
  }
  spendReaction(ctx);
  const dex = computeSheetDerived(sheet).abilityMods.dex;
  const die = wordedCard(campaign, ctx.turn, sheet.id, "custom", ownDieParts("Deflect Missiles", sheetTarget(sheet)), "1d10", null).total;
  const reduction = die + dex + (monk || sheet.level);
  const corrected = record.swings.map((swing, at) =>
    at === index ? cutBlow(swing, reduction) : swing,
  );
  const caught = corrected[index].raw === 0;
  const settled = settle(ctx, record, corrected, "deflect missiles");
  const thrown = caught && ctx.args.targetEnemyId ? throwBack(ctx, record, monk || sheet.level) : null;
  return {
    ok: true,
    reaction: "Deflect Missiles",
    spent: SPENT(sheet.name),
    reduction: `1d10 (${die}) + DEX ${dex} + monk level ${monk || sheet.level} = ${reduction}`,
    applied: `${settled.given} hit points come back. HP ${settled.hp}.${
      caught
        ? thrown
          ? " The missile is caught and thrown back."
          : " The missile is caught: the damage is gone. With 1 ki it can be thrown back: pass targetEnemyId with the reaction."
        : ""
    }`,
    ...(thrown ? { throwBack: thrown } : {}),
  };
}

// A caught missile thrown back for 1 ki, as part of the same reaction: a
// ranged attack with it as a monk weapon, proficient, range 20/60, DEX to
// hit and damage, the Martial Arts die.
function throwBack(ctx: Ctx, record: LastHit, monkLevel: number): Record<string, unknown> {
  const { sheet, campaign, encounter } = ctx;
  const enemy = encounter && ctx.args.targetEnemyId ? resolveTargetFoe(encounter.campaignId, encounter, ctx.args.targetEnemyId) : null;
  if (!encounter || !enemy || enemy.status !== "alive") {
    return { error: "The missile can be thrown back at a living enemy from GAME STATE; it was caught and kept." };
  }
  // Not across a swallower's wall (swallow.ts).
  const uncaught = catchProblem(getSheetById(sheet.id) ?? sheet, record.attack ?? "missile");
  if (uncaught) {
    return { error: `${uncaught} No ki was spent.` };
  }
  const walled = swallowCoverBetween(sheet.id, enemy.id);
  if (walled) {
    return { error: `${walled} The missile was caught and kept.` };
  }
  const apart = tilesBetween(encounter.id, sheet.id, enemy.id);
  if (apart !== null && apart > 12) {
    return { error: `${enemy.displayName} is ${apart * 5} ft away, past the missile's 60 ft; it was caught and kept.` };
  }
  const ki = kiSpend(getSheetById(sheet.id) ?? sheet, 1, "throwing the missile back");
  if ("error" in ki) {
    return { error: `${ki.error} The missile was caught and kept.` };
  }
  reactionPatch(campaign, ctx.turn.id, sheet.id, { resources: ki.resources }, "Deflect Missiles: a ki point to throw it back");
  const derived = computeSheetDerived(sheet);
  const bonus = derived.abilityMods.dex + derived.proficiencyBonus;
  const thrower: RollAttacker = { kind: "sheet", id: sheet.id, name: sheet.name };
  const hitRoll = wordedCard(campaign, ctx.turn, sheet.id, "attack", featureParts("Caught missile", foeTarget(enemy)), tranceFloored(sheet, d20Expression(bonus, apart !== null && apart > 4 ? "disadvantage" : "none")), thrower);
  const ac = enemyAcWithEffects(campaign.id, enemy, true);
  const hit = hitRoll.crit !== "nat1" && (hitRoll.crit === "nat20" || hitRoll.total >= ac);
  if (!hit) {
    return { rolled: hitRoll.total, vsAc: ac, hit: false, ki: "1 ki spent" };
  }
  const faces = `1${martialArtsDie(monkLevel)}`;
  const damage = wordedCard(campaign, ctx.turn, sheet.id, "damage", featureParts("Caught missile", foeTarget(enemy)), hitRoll.crit === "nat20" ? `${faces}+${faces}+${derived.abilityMods.dex}` : `${faces}+${derived.abilityMods.dex}`, thrower);
  const applied = applyEnemyDamage(campaign, ctx.turn, encounter, enemy, Math.max(0, damage.total), ctx.sheets, ctx.sheetsById, record.type);
  publishEncounter(campaign.id);
  return { rolled: hitRoll.total, vsAc: ac, hit: true, damage: damage.total, ki: "1 ki spent", ...applied };
}

function bardDie(sheet: CharacterSheet): string {
  const level = classLevelFor(sheet, "bard") || sheet.level;
  return level >= 15 ? "1d12" : level >= 10 ? "1d10" : level >= 5 ? "1d8" : "1d6";
}

function cuttingWords(ctx: Ctx): ToolResult {
  const { sheet, campaign, encounter } = ctx;
  const lore = subclassNamed(sheet.subclass ?? "", "College of Lore") && classLevelFor(sheet, "bard") >= 3;
  if (!lore && !holdsFeature(sheet, "cutting words")) {
    return { error: `${sheet.name} does not have Cutting Words (a College of Lore bard's feature from 3rd level). Nothing was spent.`, refused: "rules" };
  }
  const pool = sheet.resources?.bardic_inspiration;
  if (!pool || pool.used >= pool.max) {
    return { error: `${sheet.name} has no Bardic Inspiration left to spend on Cutting Words. Nothing was spent.`, refused: "rules" };
  }
  const target = allyOf(ctx) ?? sheet;
  // The hit the prompt names (heaviestHit): the die once went off a
  // multiattack's last hit while the card offered its heaviest. "A damage
  // roll" need follow no attack: a creature's spell or breath that hurt them
  // through a save is answered by its damage alone (cutting-damage.ts).
  const record = freshLastHit(
    campaign.id,
    target.id,
    (hit) => (hit.source === "attack" ? attackerFoeId(hit) !== null : hit.dealer !== undefined) && !answeredBy(hit, answerKey("cutting words", sheet.id)) && heaviestHit(hit.swings) >= 0,
    (hit) => heaviestRaw(hit),
  );
  const index = record ? heaviestHit(record.swings) : -1;
  if (!record || index < 0) {
    return noHit(target.name, "Cutting Words", `an attack that hit ${target.name} or a creature's damage roll that hurt them`);
  }
  const maker = record.dealer ? { kind: "enemy" as const, id: record.dealer.id, name: record.dealer.name } : record.attacker;
  // The attacker has to be within 60 feet of the bard.
  const apart = encounter && maker.id ? tilesBetween(encounter.id, sheet.id, maker.id) : null;
  if (apart !== null && apart > 12) {
    return {
      error: `${maker.name} is ${apart * 5} ft from ${sheet.name}; Cutting Words reaches a creature within 60 ft. Nothing was spent.`,
      refused: "rules",
    };
  }
  // "A creature that you can see" makes the roll.
  const unseen = unseenRefusal(encounter?.id, sheet, maker, "Cutting Words");
  if (unseen) return unseen;
  // "The creature is immune if it can't hear you or if it's immune to being
  // charmed" (mt-srd-reach.ts).
  const immune = cuttingWordsImmunity(maker.id ? getFoe(maker.id) : null);
  if (immune) {
    return { error: `${maker.name} ${immune}, so Cutting Words does nothing to it. Nothing was spent.`, refused: "rules" };
  }
  // The words reach no creature across a swallower's wall (swallow.ts).
  const walled = maker.id ? swallowCoverError(sheet.id, maker.id) : null;
  if (walled) {
    return walled;
  }
  spendReaction(ctx);
  // Audited, so "Revert this turn" gives the die back with the reaction.
  reactionPatch(campaign, ctx.turn.id, sheet.id, {
    resources: { ...sheet.resources, bardic_inspiration: { max: pool.max, used: pool.used + 1 } },
  }, "Cutting Words: a Bardic Inspiration die");
  const dieExpression = bardDie(sheet);
  const die = wordedCard(campaign, ctx.turn, sheet.id, "custom", ownDieParts("Cutting Words", sheetTarget(sheet)), dieExpression, null).total;
  if (record.dealer) {
    return {
      ok: true,
      reaction: "Cutting Words",
      spent: `${SPENT(sheet.name)} One Bardic Inspiration die is spent.`,
      rolled: `${dieExpression}: ${die}`,
      ...cutDamageRoll(ctx, record, die, answerKey("cutting words", sheet.id)),
    };
  }
  const swing = record.swings[index];
  // Off the attack roll when that turns the hit into a miss (a natural 20
  // hits whatever the total), otherwise off the damage. Words held back while
  // the roll was theirs to answer (reaction-at-hit.ts) still answer the damage.
  const missed = !swing.asked?.includes(askedKey("Cutting Words", sheet.id)) && swing.natural !== 20 && swing.total - die < swing.vsAc;
  const corrected = record.swings.map((entry, at) =>
    at !== index ? entry : missed ? { ...entry, hit: false, raw: 0 } : cutBlow(entry, die),
  );
  const settled = settle(ctx, record, corrected, answerKey("cutting words", sheet.id));
  return {
    ok: true,
    reaction: "Cutting Words",
    spent: `${SPENT(sheet.name)} One Bardic Inspiration die is spent.`,
    rolled: `${dieExpression}: ${die}`,
    applied: missed
      ? `${record.attacker.name}'s roll falls from ${swing.total} to ${swing.total - die} against AC ${swing.vsAc}: the hit on ${target.name} becomes a miss, and ${settled.given} hit points come back. HP ${settled.hp}.`
      : `The roll still hits, so the die comes off the damage: ${settled.given} hit points come back to ${target.name}. HP ${settled.hp}.`,
    // What the correction undid beyond hit points: the flame or frost a miss
    // never set off, concentration kept (reaction-refund.ts).
    ...(settled.notes.length ? { notes: settled.notes } : {}),
  };
}

function protection(ctx: Ctx): ToolResult {
  const { sheet, campaign, encounter } = ctx;
  if (!holdsFeature(sheet, "protection")) {
    return { error: `${sheet.name} does not have the Protection fighting style. Nothing was spent.`, refused: "rules" };
  }
  if (!acBreakdownFor(sheet).shieldName) {
    return { error: `The Protection style needs a shield, and ${sheet.name} is not carrying one. Nothing was spent.`, refused: "rules" };
  }
  const ally = allyOf(ctx);
  if (!ally || ally.id === sheet.id) {
    return { error: "Protection covers another creature: pass the ally's targetCharacterId. Nothing was spent.", retry: true };
  }
  const apart = encounter ? tilesBetween(encounter.id, sheet.id, ally.id) : null;
  if (apart !== null && apart > 1) {
    return {
      error: `${ally.name} is ${apart * 5} ft from ${sheet.name}; Protection covers a creature within 5 ft. Nothing was spent.`,
      refused: "rules",
    };
  }
  // A shield does not reach across a swallower's wall (swallow.ts).
  const walled = swallowCoverError(sheet.id, ally.id);
  if (walled) {
    return walled;
  }
  // "A creature you can see attacks a target other than you."
  const attacked = freshLastHit(campaign.id, ally.id, (hit) => hit.source === "attack" && heaviestHit(hit.swings) >= 0);
  const unseen = attacked ? unseenRefusal(encounter?.id, sheet, attacked.attacker, "Protection") : null;
  if (unseen) return unseen;
  spendReaction(ctx);
  addSheetCondition(campaign, ally, "protected", { untilTurnOf: sheet.id });
  // The attack that called for it, already rolled: rolled again at
  // disadvantage. A straight roll takes the lower of its die and a new one;
  // a roll with advantage becomes a straight one (its first die); one
  // already at disadvantage is unchanged.
  // The hit the prompt names (heaviestHit), not the routine's first swing:
  // after a multiattack whose first swing missed, Protection rolled nothing
  // again and the hit that landed stood.
  const record = freshLastHit(campaign.id, ally.id, (hit) => hit.source === "attack" && !answeredBy(hit, answerKey("protection", sheet.id)) && heaviestHit(hit.swings) >= 0, (hit) => heaviestRaw(hit));
  const index = record ? heaviestHit(record.swings) : -1;
  const first = record && index >= 0 ? record.swings[index] : null;
  let reread = "";
  if (record && first?.hit && first.natural !== null && first.faces.length) {
    const kept =
      first.advantage === "disadvantage"
        ? first.natural
        : first.advantage === "advantage"
          ? first.faces[0]
          : Math.min(first.natural, wordedCard(campaign, ctx.turn, null, "attack", rolledAgainParts(dieSaid("again_disadvantage", { from: recordedUsed(record, first) }), "Protection", sheetTarget(ally), recordedNote(record, first)), "1d20", rerollAttacker(record)).total);
    const total = first.total - first.natural + kept;
    const missed = kept !== 20 && (kept === 1 || total < first.vsAc);
    if (missed) {
      const settled = settle(ctx, record, record.swings.map((swing, at) => (at === index ? { ...swing, hit: false, raw: 0 } : swing)), answerKey("protection", sheet.id));
      reread = ` The attack is rolled again at disadvantage: ${total} against AC ${first.vsAc} misses, and ${settled.given} hit points come back to ${ally.name}.`;
    } else {
      // Still a hit, and answered all the same; a critical the kept die no
      // longer makes lands as an ordinary hit (last-hit.ts plainOfReroll).
      const plain = plainOfReroll(first, kept);
      const settled = settle(ctx, record, record.swings.map((swing, at) => (at === index ? plain : swing)), answerKey("protection", sheet.id));
      reread = ` The attack is rolled again at disadvantage: ${total} against AC ${first.vsAc} still hits${plain !== first ? `, no longer a critical: ${settled.given} hit points come back to ${ally.name}` : ""}.`;
    }
  }
  return {
    ok: true,
    reaction: "Protection",
    spent: SPENT(sheet.name),
    applied: `${ally.name} is protected: attacks against them roll at disadvantage until ${sheet.name}'s next turn. The server applies it.${reread}`,
  };
}

// A fall answered after it landed: Slow Fall takes off five times the
// monk's level, Feather Fall all of it. Taking none of it means landing on
// their feet.
export function softenFall(ctx: Ctx, target: CharacterSheet, label: string, reduction: number | "all") {
  const record = freshLastHit(ctx.campaign.id, target.id, (hit) => hit.source === "fall" && !hit.answered.includes(label));
  if (!record) {
    return null;
  }
  const corrected = record.swings.map((swing) => ({
    ...swing,
    raw: reduction === "all" ? 0 : Math.max(0, swing.raw - reduction),
  }));
  const settled = settle(ctx, record, corrected, label);
  if (corrected.every((swing) => swing.raw === 0) && !record.before.conditions.some((c) => c.toLowerCase() === PRONE)) {
    const now = getSheetById(target.id);
    if (now?.conditions.some((c) => c.toLowerCase() === PRONE)) {
      const cleared = removeConditions(now.conditions, now.conditionMeta, [PRONE]);
      const updated = patchSheet(now.id, { conditions: cleared.conditions, conditionMeta: cleared.meta });
      if (updated) {
        publishPersisted(ctx.campaign.id, "sheet_updated", { sheet: updated });
      }
    }
  }
  return settled;
}

function slowFall(ctx: Ctx): ToolResult {
  const { sheet } = ctx;
  const monk = classLevelFor(sheet, "monk");
  if (monk < 4 && !holdsFeature(sheet, "slow fall")) {
    return { error: `${sheet.name} does not have Slow Fall (a monk's feature from 4th level). Nothing was spent.`, refused: "rules" };
  }
  const record = freshLastHit(ctx.campaign.id, sheet.id, (hit) => hit.source === "fall");
  if (!record) {
    return noFall(sheet.name, "Slow Fall");
  }
  spendReaction(ctx);
  const settled = softenFall(ctx, sheet, "slow fall", 5 * (monk || sheet.level))!;
  return {
    ok: true,
    reaction: "Slow Fall",
    ...(ctx.encounter ? { spent: SPENT(sheet.name) } : {}),
    applied: `The fall's damage drops by ${5 * (monk || sheet.level)}: ${settled.given} hit points come back. HP ${settled.hp}.`,
  };
}

// When this reaction may still be taken by a character the triggering hit
// dropped (src/lib/dm/reaction-kinds.ts, issue 233). A reaction for another
// creature is judged as the reactor is now; one for themselves by what it
// does to the hit: an authored reaction by its effect, a spell and every
// named feature by the table.
export function timingOfUseReaction(
  campaign: Campaign,
  sheet: CharacterSheet,
  args: Pick<Args, "feature" | "targetCharacterId">,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): ReactionTiming {
  if (reactsForAnother(sheet, args, sheets, sheetsById)) {
    return "after";
  }
  const feature = args.feature.trim();
  const authored = heldReaction(sheet, feature) ?? authoredReactionNamed(feature.replace(/\s*\(.*$/, ""));
  if (authored) {
    return timingOfDoes(authored.reaction.does);
  }
  const authors = spellAuthorsFor(campaign);
  const spell = spellFactsFor(feature, authors);
  if (spell?.castingTime === "reaction") {
    return reactionTimingOf(spellEngineName(spell.name, authors));
  }
  return reactionTimingOf(feature);
}

// Unaimed, a reaction to their own hit by someone at 0 answers the hit that
// dropped them, the one the gate judged them by (reaction-gate.ts). The
// heaviest or latest open hit can be a later one that found them down
// already, which they could not have answered.
function droppingHit(
  campaign: Campaign,
  sheet: CharacterSheet,
  args: Pick<Args, "targetCharacterId">,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): string | undefined {
  if (sheet.currentHp > 0 || reactsForAnother(sheet, args, sheets, sheetsById)) return undefined;
  const dropping = freshLastHit(campaign.id, sheet.id, (hit) => hit.before.currentHp > 0);
  return dropping ? hitIdOf(dropping) : undefined;
}

// Whether the call names another creature the reaction answers for.
export function reactsForAnother(
  sheet: CharacterSheet,
  args: Pick<Args, "targetCharacterId">,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): boolean {
  const other = args.targetCharacterId ? resolveSheetRef(args.targetCharacterId, sheets, sheetsById) : null;
  return Boolean(other && other.id !== sheet.id);
}

// The reactions that answer a hit on the reactor alone (SRD 5.1: Uncanny
// Dodge "an attack against you", Deflect Missiles, Slow Fall, Shield,
// Hellish Rebuke; Parry and Riposte, the Battle Master's own; Absorb
// Elements). Cutting Words, Protection, Feather Fall and the authored
// reactions for an ally take another's hit.
function answersOwnHitOnly(campaign: Campaign, feature: string): boolean {
  const name = feature.trim();
  if (isNamed(name, "uncanny dodge", "deflect missiles", "deflect missile", "slow fall", "parry", "riposte")) {
    return true;
  }
  const authors = spellAuthorsFor(campaign);
  const spell = spellFactsFor(name, authors);
  return spell?.castingTime === "reaction" && isNamed(spellEngineName(spell.name, authors), "shield", "absorb elements", "hellish rebuke");
}

// The bars that refuse a reaction spell whatever hit it answers: the caster
// does not hold it, or has no slot or free use left to cast it with. A spell an
// item has just paid for needs neither.
function barsBeforeTheHit(campaign: Campaign, sheet: CharacterSheet, feature: string, level: number | undefined): ToolError | null {
  const authors = spellAuthorsFor(campaign);
  const facts = spellFactsFor(feature, authors);
  if (facts?.castingTime !== "reaction" || takeItemCast(sheet.id, facts.name, { dryRun: true })) {
    return null;
  }
  const unheld = spellHeldProblem(sheet, feature, facts);
  if (unheld) {
    return { ...unheld, error: `${unheld.error} Nothing was spent.` };
  }
  const grant = grantedCastOf(sheet, feature, facts);
  if (facts.level === 0 || (grant && grantCastsFree(sheet, grant, facts, undefined))) {
    return null;
  }
  const lowest = Math.max(facts.level, level ?? facts.level);
  const free = Object.entries(sheet.spellcasting?.slots ?? {}).some(([key, slot]) => Number(key) >= lowest && slot.used < slot.max);
  const pact = sheet.spellcasting?.pact;
  return free || (pact && pact.level >= lowest && pact.used < pact.max)
    ? null
    : spentSlotRefusal(sheet.name, sheet.spellcasting, { level: lowest, lowest, what: facts.name, withPact: true });
}

// A reaction to the hit itself that its player was offered before the damage
// was rolled, and let go (reaction-at-hit.ts), is not theirs to take against
// that hit once the damage is known. The call goes on against a hit nobody
// was asked about, when one is open; with none it is refused.
function stillOpen(campaign: Campaign, sheet: CharacterSheet, args: Args, sheets: CharacterSheet[], sheetsById: Map<string, CharacterSheet>): Args | ToolError {
  const reaction = hitAnswer(campaign, sheet, args.feature);
  if (!reaction || isNamed(reaction, "cutting words") || textKey(args.variant ?? "") === "save") {
    return args;
  }
  const key = askedKey(reaction, sheet.id);
  const holder = args.targetCharacterId ? (resolveSheetRef(args.targetCharacterId, sheets, sheetsById) ?? sheet) : sheet;
  const hits = openHits(campaign.id, holder.id).filter((record) => record.swings.some((swing) => swing.hit));
  const aimed = args.hit ? hits.filter((record) => hitIdOf(record) === args.hit || record.attacker.id === args.hit) : hits;
  const letGo = (record: LastHit) => record.swings.every((swing) => !swing.hit || swing.asked?.includes(key));
  if (!aimed.some(letGo)) {
    return args;
  }
  const other = aimed.find((record) => !letGo(record));
  return other
    ? { ...args, hit: hitIdOf(other) }
    : { error: `${sheet.name}'s player was offered ${reaction} as that attack hit, before its damage was rolled, and let it land. ${reaction} answers the hit, not the damage it dealt. Nothing was spent.`, refused: "rules" };
}

// How far a hit id the model sent may stray from an open hit's and still be
// taken for a slip of it: the misses seen dropped one character of nine.
// Two random ids this close are about one in a billion.
const MISCOPIED_HIT = 2;

export function handleUseReaction(
  campaign: Campaign,
  turn: DmTurn,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): ToolResult {
  let args: Args;
  try {
    args = useReactionSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: use_reaction needs characterId and feature.", error, rawArguments);
  }
  const staleSheet = resolveSheetRef(args.characterId, sheets, sheetsById);
  const sheet = staleSheet ? (getSheetById(staleSheet.id) ?? staleSheet) : null;
  if (!sheet) {
    return unknownSheetRef("characterId", args.characterId, sheets);
  }
  // The hit it answers, when the call names one (issue 685): it must still be
  // open, or the reaction would quietly answer another. A hit on someone
  // else names the ally a reaction for one is taken for (Cutting Words,
  // Protection) when the call left that out.
  if (args.hit) {
    const own = openHitAimed(campaign.id, args.hit, sheet.id);
    const aimed = own ?? openHitAimed(campaign.id, args.hit);
    if (!aimed) {
      const why = `No attack still open to a reaction matches hit "${args.hit}": it has been answered, its moment to answer has passed, or that creature made none.`;
      // A model can copy an id wrongly, and told only "no" it gave up with the
      // hit still standing. It is sent back with the open hits its id is a
      // slip of (a character or two off), and never given one unasked: that
      // is the quiet answer above. An id of a hit that has closed, a card's
      // or the model's own from earlier, resembles no open one (ids are
      // random), so it is told no rather than offered another hit to spend
      // the reaction on. So is a person, and a reactor already spent.
      const encounter = getActiveEncounter(campaign.id);
      // What refuses the reaction whatever hit it names comes before the slip
      // (tool-errors.ts: the game's refusal before a retry, issue 797): the
      // model was handed the list, resent, and only then told there was no slot.
      const barred = barsBeforeTheHit(campaign, sheet, args.feature, args.level);
      if (barred) {
        return barred;
      }
      const offers = turn.actor === "ai"
        && !(encounter && (encounter.reactionsUsed.includes(sheet.id) || reactedLate(campaign.id, encounter, sheet.id)));
      const sent = args.hit.trim();
      const listed = !offers ? [] : (answersOwnHitOnly(campaign, args.feature) ? [sheet] : sheets).flatMap((holder) =>
        openHits(campaign.id, holder.id)
          .filter((record) => levenshtein(hitIdOf(record), sent) <= MISCOPIED_HIT)
          .map((record) => `hit "${hitIdOf(record)}" on ${holder.name} (${record.source === "fall" ? "a fall" : `${record.attacker.name}'s ${record.attack}`})`),
      );
      return listed.length
        ? { error: `${why} Open hits like it: ${listed.join(", ")}. Send the one this reaction answers as hit. Nothing was spent.`, retry: true }
        : { error: `${why} Nothing was spent.`, refused: "rules" };
    }
    // A reaction for the reactor alone answers only a hit on them: Uncanny
    // Dodge sent with an ally's hit once halved one of the rogue's own hits
    // in its place, quietly. The call is sent back with the reactor's own.
    if (!own && answersOwnHitOnly(campaign, args.feature)) {
      const mine = openHits(campaign.id, sheet.id);
      const holder = getSheetById(aimed.characterId)?.name ?? "another character";
      const listed = mine.map((record) => `hit "${hitIdOf(record)}" (${record.attacker.name}'s ${record.attack})`).join(", ");
      return mine.length
        ? { error: `Hit "${args.hit}" is on ${holder}, and ${args.feature.trim()} answers a hit on ${sheet.name}. ${sheet.name}'s open hits: ${listed}. Send one of those as hit. Nothing was spent.`, retry: true }
        : { error: `Hit "${args.hit}" is on ${holder}, and ${args.feature.trim()} answers a hit on ${sheet.name}, who has none open. Nothing was spent.`, refused: "rules" };
    }
    if (!own && !args.targetCharacterId) {
      args = { ...args, targetCharacterId: aimed.characterId };
    }
  }
  const open = stillOpen(campaign, sheet, args, sheets, sheetsById);
  if ("error" in open) {
    return open;
  }
  const aimedArgs = open;
  args = open;
  const result = withHitAim(args.hit ?? droppingHit(campaign, sheet, args, sheets, sheetsById), () => asReaction(sheet.id, () => useReaction(campaign, turn, sheet, aimedArgs, sheets, sheetsById)));
  // Taken against the enemies' pass after the engine began the reactor's
  // turn: it belongs before that turn (src/lib/dm/held-turn.ts).
  if (!("error" in result) && lateReaction(campaign, sheet.id)) {
    return { ...result, turnBegun: `${sheet.name}'s turn has begun since those attacks: the reaction comes back with it, and what lasts until the start of it has ended.` };
  }
  return result;
}

// A counter reaction that teleports its holder, with the square named
// (Misty Escape: "turn invisible and teleport up to 60 feet to an unoccupied
// space you can see"). The square is checked before the use is spent; the
// spend writes the teleport credit and the board's teleport takes it, so the
// move is the one door's and goes no farther than the feature allows.
function counterTeleport(ctx: Ctx, feature: string, at: { x: number; y: number }, feet: number): ToolResult {
  const { campaign, turn, sheet, args, sheets, sheetsById, encounter } = ctx;
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  const token = map ? getTokenByRef(map.id, sheet.id) : null;
  if (!map || !token) {
    return { error: `${feature} moves ${sheet.name} on the battle map, and they have no token on one: spend it without x and y. Nothing was spent.`, retry: true };
  }
  const square = teleportSquareRefusal(map, token, at.x, at.y, feet);
  if (square) {
    return { ...square, error: `${square.error} Nothing was spent.` };
  }
  const spent = applyDmMutation(campaign, turn.id, "use_resource", JSON.stringify({ characterId: sheet.id, resource: feature, ...(args.variant ? { variant: args.variant } : {}), reason: args.reason ?? feature }), sheets, sheetsById).result;
  if (typeof spent.error === "string") {
    return spent;
  }
  const moved = handleTeleportToken(campaign, JSON.stringify({ token: sheet.id, x: at.x, y: at.y, spell: feature, casterCharacterId: sheet.id, reason: feature }), sheets, sheetsById, turn);
  const { teleport: _credit, ...rest } = spent;
  void _credit;
  return { ...rest, moved: typeof moved.error === "string" ? `The teleport did not land: ${moved.error}` : `${sheet.name} teleports to (${at.x},${at.y}).` };
}

function useReaction(
  campaign: Campaign,
  turn: DmTurn,
  sheet: CharacterSheet,
  args: Args,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): ToolResult {
  const encounter = getActiveEncounter(campaign.id);
  const feature = args.feature.trim();
  const formLost = lostToFormRefusal(sheet, feature);
  if (formLost) {
    return formLost;
  }
  // War God's Blessing and Flash of Genius answer a roll from the card it
  // waits on: taken here they spent the reaction, and the first a use of
  // Channel Divinity, with no roll to add to (after-roll.ts, issue #1732).
  const afterRoll = bareSpendRefusal(sheet, "use_reaction", [feature, args.variant ?? ""], sheetCounter(feature, sheet)?.id ?? null);
  if (afterRoll) {
    return afterRoll;
  }
  // Lucky against an attack spends a luck point and no reaction: a reaction
  // already used, or a condition that bars reactions, refused it, so the
  // point could not be spent where the feat allows it.
  if (spendsNoReaction(feature)) {
    return lucky({ campaign, turn, sheet, args, sheets, sheetsById, encounter });
  }
  // A situational bonus to AC the player says holds: no reaction spent
  // (src/lib/dm/situational-ac.ts).
  const situational = situationalAcAnswer({ campaign, turn, sheet, args, sheets, sheetsById, encounter });
  if (situational) {
    return situational;
  }
  // A pet's own reaction (the drake's Infused Strikes) is judged by the pet,
  // and leaves its owner's reaction theirs (summon-reactions.ts).
  const pets = petReaction({ campaign, turn, sheet, args, sheets, sheetsById, encounter });
  if (pets) {
    return pets;
  }
  // Arcane Deflection's answer to a failed save is judged before that failure (ar-ws-deflection.ts).
  // So is a reaction made "immediately before" the save it answers (Slayer's
  // Counter): its holder is judged as they stood before that save failed
  // (save-turned.ts), so a failure that paralyzed them does not bar it.
  const answered = heldReaction(sheet, feature)?.reaction.does;
  const failedSave = answered?.kind === "attack" && answered.turnsSave ? openFailedSave(campaign.id, sheet.id, args.targetEnemyId?.trim() || null) : null;
  const standing = failedSave ? standingBeforeSave(sheet, failedSave) : sheet;
  const refused = reactionRefusal(campaign.id, standingForDeflection(campaign.id, standing, encounter, feature, args.variant), encounter, feature, timingOfUseReaction(campaign, sheet, args, sheets, sheetsById), reactsForAnother(sheet, args, sheets, sheetsById));
  if (refused) {
    return refused;
  }
  // Each rule below is the reaction its whole name is (src/lib/srd/
  // feature-names.ts): Sentinel at Death's Door is no Sentinel, and a
  // homebrew Arcane Protection no Protection.
  const falling = isNamed(feature, "slow fall", "feather fall");
  if (!encounter && !falling) {
    return { error: "Reactions only exist in combat; there is no active encounter.", refused: "rules" };
  }
  // Part of a reaction already taken (Relentless Avenger's move after the
  // opportunity attack): src/lib/dm/authored-reactions-more.ts.
  const free = freeAuthoredReaction({ campaign, turn, sheet, args, sheets, sheetsById, encounter });
  if (free) {
    return free;
  }
  // A reaction is spent on someone ELSE's turn, so it cannot live in the
  // acting combatant's turn budget. Both sides of the table share
  // encounter.reactionsUsed; a combatant's entry leaves it as their own turn
  // starts (advancePointer).
  // The rider of a drake that fell spent it landing on their feet: sparing the
  // drake undoes the fall, and takes that reaction (pet-spared.ts).
  const landing = landingGivesWay(campaign.id, sheet, feature);
  if (encounter && !landing && (encounter.reactionsUsed.includes(sheet.id) || reactedLate(campaign.id, encounter, sheet.id))) {
    return {
      error: `${sheet.name} has already used their reaction; it comes back at the start of their next turn. ${feature} does not happen.`,
      refused: "rules",
    };
  }
  const ctx: Ctx = { campaign, turn, sheet, args, sheets, sheetsById, encounter };
  // A devoted companion's Take the Blow (src/lib/dm/devoted-guard.ts).
  const guarded = devotedGuard(ctx);
  if (guarded) {
    return guarded;
  }

  // The Hawk spirit's reaction, taken before an attack roll (spirit-totem-hawk.ts).
  const hawk = hawkReaction(ctx);
  if (hawk) {
    return hawk;
  }
  // A summoned creature's own reaction (the steel defender's Deflect Attack).
  const summoned = summonReaction(ctx);
  if (summoned) {
    return summoned;
  }
  if (isNamed(feature, "opportunity attack", "attack of opportunity")) {
    return opportunity(ctx);
  }
  // Mantle of Inspiration's move, taken by a creature the mantle chose
  // (src/lib/dm/ar-wbf-bard-mantle.ts).
  const stride = mantleMove(ctx);
  if (stride) {
    return stride;
  }
  // Second Chance (a halfling's feat) rerolls the attack itself; its counter
  // is spent there, never as a bare use_resource (feat-reactions.ts).
  if (isNamed(feature, "second chance")) {
    return secondChance(ctx);
  }
  // Orcish Fury's attack costs no use of the feat's counter, which the
  // authored rows below would spend (feat-reactions.ts).
  if (isNamed(feature, "orcish fury")) {
    return orcishFury(ctx);
  }
  // A lineage's own reaction (a swiftstride shifter's step):
  // src/lib/dm/lineage-reactions.ts.
  const lineage = lineageReaction(ctx);
  if (lineage) {
    return lineage;
  }
  // The authored subclass reactions (Spirit Shield, Spectral Defense, Storm's
  // Fury, Divine Allegiance...): src/lib/dm/authored-reactions.ts.
  const authored = mysteryReaction(ctx) ?? authoredReaction(ctx);
  if (authored) {
    return authored;
  }
  // Retaliation, Stand Against the Tide (src/lib/dm/srd-reactions.ts).
  const srd = srdFeatureReaction(ctx);
  if (srd) {
    return srd;
  }
  // An artificer's infused Radiant Weapon, Repulsion Shield and Armor of
  // Magical Strength (src/lib/dm/infusion-reactions.ts).
  const infused = infusionReaction(ctx);
  if (infused) {
    return infused;
  }
  // A workshop feature's reaction action (src/lib/dm/feature-action-reaction.ts).
  const workshopAction = actionReaction(ctx);
  if (workshopAction) {
    return workshopAction;
  }
  // A reaction that is a spell is a cast: the caster must hold it and pay
  // its slot through the one guard (src/lib/dm/cast-guard.ts), which
  // refuses before the reaction is spent.
  const spell = spellFactsFor(feature, spellAuthorsFor(campaign));
  if (spell?.castingTime === "reaction") {
    return reactionSpell(ctx, spell.name);
  }
  // A limited-use reaction with a counter (Stone's Endurance, Misty Escape,
  // Warding Maneuver, Strength before Death...) is a use_resource spend: the
  // use, the reaction and the effect go together there, where before this
  // branch let use_reaction spend the reaction and leave the counter full.
  const counter = sheetCounter(feature, sheet);
  if (counter?.action === "reaction" && sheet.resources?.[counter.id]) {
    // A reaction that teleports its holder (Misty Escape) moves them now when
    // the square is named, through move_token's teleport, which takes the
    // credit the spend wrote and holds the move to its range.
    if (counter.effect.kind === "buff" && counter.effect.teleportFeet && args.x !== undefined && args.y !== undefined) {
      return counterTeleport({ campaign, turn, sheet, args, sheets, sheetsById, encounter }, counter.displayName, { x: args.x, y: args.y }, counter.effect.teleportFeet);
    }
    return applyDmMutation(
      campaign,
      turn.id,
      "use_resource",
      JSON.stringify({
        characterId: sheet.id,
        resource: feature,
        ...(args.variant ? { variant: args.variant } : {}),
        ...(args.targetCharacterId ? { targetCharacterId: args.targetCharacterId } : {}),
        ...(args.targetEnemyId ? { targetEnemyId: args.targetEnemyId } : {}),
        // The square a reaction moves its holder to (Swarming Dispersal's teleport).
        ...(args.x !== undefined && args.y !== undefined ? { x: args.x, y: args.y } : {}),
        reason: args.reason ?? feature,
      }),
      sheets,
      sheetsById,
    ).result;
  }
  // Parry, Riposte and Brace, and the ally's side of Maneuvering Attack and
  // Commander's Strike (src/lib/dm/maneuver-reactions.ts).
  const maneuver = maneuverReaction(ctx);
  if (maneuver) {
    return maneuver;
  }
  if (isNamed(feature, "uncanny dodge")) {
    return uncannyDodge(ctx);
  }
  if (isNamed(feature, "deflect missiles", "deflect missile")) {
    return deflectMissiles(ctx);
  }
  if (isNamed(feature, "cutting words")) {
    return cuttingWords(ctx);
  }
  if (isNamed(feature, "protection")) {
    return protection(ctx);
  }
  if (isNamed(feature, "slow fall")) {
    return slowFall(ctx);
  }
  // The feats with a reaction (src/lib/dm/feat-reactions.ts).
  if (isNamed(feature, "defensive duelist")) {
    return defensiveDuelist(ctx);
  }
  if (isNamed(feature, "mage slayer")) {
    return mageSlayer(ctx);
  }
  if (isNamed(feature, "sentinel", "guarded warrior")) {
    return sentinel(ctx);
  }
  if (isNamed(feature, "boundless reserves")) {
    return reservesRecovery(ctx, "ki");
  }
  if (isNamed(feature, "sorcerous vigor")) {
    return reservesRecovery(ctx, "sorcery_points");
  }
  // Any other reaction must be one the sheet holds; the reaction is spent
  // and the effect is the feature's own text.
  const held = sheet.features.find((entry) => isNamed(entry.name, feature) || isNamed(feature, entry.name));
  if (!held) {
    // A spell, feat or feature the rules know is one they lack; a name nobody
    // knows is the call's to fix, from what is on their sheet.
    return spellFactsFor(feature, spellAuthorsFor(ctx.campaign)) || engineFeatNamed(feature) || isPublishedFeatureName(feature)
      ? {
          error: `${sheet.name} has no reaction called "${feature}" on their sheet: no feature by that name, and no reaction spell they can cast. Nothing was spent.`,
          refused: "rules",
        }
      : {
          error: `No reaction called "${feature}" is known. ${sheet.name}'s features are ${sheet.features.map((entry) => entry.name).join(", ") || "none"}: send the one meant, by the name on the sheet. Nothing was spent.`,
          retry: true,
        };
  }
  // A Channel Divinity option taken as a reaction (War God's Blessing) spends a
  // use like any other option: this path spent only the reaction, so a cleric
  // could bless every round. Rebuke the Violent pays through its own row.
  // A feature the engine applies by itself when its moment comes (its authored
  // row says where: Hold the Line's opportunity attack as a creature moves) is
  // no reaction to take on the call's word.
  const applied = heldAuthored(sheet).find((entry) => isNamed(held.name, entry.feature) && entry.entry.heldBy && !entry.entry.reactions?.length);
  if (applied) {
    return { error: `${held.name} is not a reaction taken by name: the server applies it when its moment comes. Nothing was spent.`, refused: "rules" };
  }
  const option = choiceIn(held.name, "Channel Divinity");
  const isChannel = option !== null;
  // An option that is no reaction (Vow of Enmity, Turn Undead) does nothing here:
  // its effect is use_resource's, so spending on it here would burn the use.
  if (isChannel && channelOptions(sheet).find((entry) => isNamed(entry.name, option))?.cost !== "reaction") {
    return { error: `${option} is not a reaction: use_resource with resource "Channel Divinity" and variant "${option}". Nothing was spent.`, retry: true };
  }
  const channel = isChannel ? sheet.resources?.channel_divinity : null;
  if (isChannel && (!channel || channel.max - channel.used < 1)) {
    return { error: `${sheet.name} has no Channel Divinity left for ${held.name}; it comes back on a rest. Nothing was spent.`, refused: "rules" };
  }
  if (channel) {
    reactionPatch(campaign, ctx.turn.id, sheet.id, { resources: { ...sheet.resources, channel_divinity: { max: channel.max, used: channel.used + 1 } } }, `${held.name}: a use spent`);
  }
  spendReaction(ctx);
  return {
    ok: true,
    reaction: held.name,
    spent: SPENT(sheet.name),
    ...(channel ? { left: `${channel.max - channel.used - 1}/${channel.max}` } : {}),
    note: `${held.name} is resolved from its own text; anything it rolls or changes goes through its own tool.`,
  };
}
