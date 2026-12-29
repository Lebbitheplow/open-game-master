// The reactions two feats grant (issue #125, src/lib/srd/feat-combat.ts):
//
// Defensive Duelist: wielding a finesse weapon the character is proficient
// with, the reaction adds the proficiency bonus to AC against one melee
// attack that hit. It answers the last attack the way Shield does
// (src/lib/dm/reaction-spells.ts): every swing of it the higher AC turns
// away becomes a miss, and the refund puts the character back where they
// stood (src/lib/dm/reaction-refund.ts).
//
// Mage Slayer: a creature within 5 feet of the character casts a spell, and
// the character makes one melee weapon attack against it with the reaction,
// through pc_attack's own rules (as the opportunity attack does).
import { getBattleMapForEncounter } from "@/lib/db/battle-maps";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { publishPersisted } from "@/lib/events";
import { addSheetCondition } from "@/lib/dm/action-common";
import { tilesBetween } from "@/lib/dm/attack-spatial";
import { removeConditions } from "@/lib/dm/condition-logic";
import { attackerFoeId, freshLastHit, plainOfReroll, type LastHit, type SwingRecord } from "@/lib/dm/last-hit";
import { READIED } from "@/lib/dm/object-actions";
import { handlePcAttack } from "@/lib/dm/pc-attack";
import { settle, spendReaction, SPENT, type Ctx } from "@/lib/dm/reaction-tools";
import { proficiencyBonusOf } from "@/lib/srd/proficiency";
import { luckPointsLeft } from "@/lib/srd/class-resources";
import { spendRollCarriers } from "@/lib/dm/forced-save";
import { LUCK_SPEND } from "@/lib/dm/roll-riders";
import { rollExpression } from "@/lib/dice";
import { reactionPatch } from "@/lib/dm/reaction-refund";
import { defensiveDuelistBonus, hasMageSlayer, hasSentinel, ORCISH_FURY_STRIKE } from "@/lib/srd/feat-combat";
import { holdsFeat } from "@/lib/srd/feat-effects";
import { listSheets } from "@/lib/db/sheets";
import type { ToolResult } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import { isNamed } from "@/lib/srd/feature-names";
import { hitDiceLeft } from "@/lib/srd/hit-dice-left";

export function defensiveDuelist(ctx: Ctx): ToolResult {
  const { campaign, sheet } = ctx;
  const bonus = defensiveDuelistBonus(sheet, proficiencyBonusOf(sheet));
  if (bonus === null) {
    return {
      error: `${sheet.name} cannot use Defensive Duelist: it takes the feat and a finesse weapon in hand (equipped on the sheet). Nothing was spent.`,
      refused: "rules",
    };
  }
  // Of several open hits, a melee hit it can still answer; failing that the
  // latest, whose refusal says why.
  const fits = (hit: LastHit) =>
    hit.source === "attack" && attackerFoeId(hit) !== null && !hit.ranged && !hit.answered.includes("defensive duelist") && hit.swings.some((swing) => swing.hit);
  const record = freshLastHit(campaign.id, sheet.id, fits) ?? freshLastHit(campaign.id, sheet.id);
  if (!record || record.source !== "attack" || attackerFoeId(record) === null) {
    return { error: `Defensive Duelist answers a melee weapon attack that just hit ${sheet.name}, and the server has no such attack on record. Nothing was spent.`, refused: "rules" };
  }
  if (record.ranged) {
    return { error: `Defensive Duelist answers a melee attack; ${record.attacker.name}'s ${record.attack} was ranged. Nothing was spent.`, refused: "rules" };
  }
  if (record.answered.includes("defensive duelist")) {
    return { error: `Defensive Duelist has already answered ${record.attacker.name}'s ${record.attack}. Nothing was spent.`, refused: "rules" };
  }
  if (!record.swings.some((swing) => swing.hit)) {
    return { error: `${record.attacker.name}'s ${record.attack} missed ${sheet.name}; there is no hit to turn away. Nothing was spent.`, refused: "rules" };
  }
  spendReaction(ctx);
  const corrected = record.swings.map((swing) =>
    swing.hit && swing.natural !== 20 && swing.total < swing.vsAc + bonus ? { ...swing, hit: false, raw: 0 } : swing,
  );
  const turned = corrected.filter((swing, at) => record.swings[at].hit && !swing.hit).length;
  const settled = settle(ctx, record, corrected, "defensive duelist");
  return {
    ok: true,
    reaction: "Defensive Duelist",
    spent: SPENT(sheet.name),
    applied: turned
      ? `Defensive Duelist: +${bonus} AC against ${record.attacker.name}'s ${record.attack}; ${turned} hit${turned === 1 ? "" : "s"} now miss${turned === 1 ? "es" : ""}: ${settled.given} hit points come back. HP ${settled.hp}.`
      : `Defensive Duelist: +${bonus} AC, but ${record.attacker.name}'s ${record.attack} still hits.`,
    ...(settled.notes.length ? { notes: settled.notes } : {}),
  };
}

export function mageSlayer(ctx: Ctx): ToolResult {
  const { campaign, encounter, sheet, args } = ctx;
  if (!hasMageSlayer(sheet)) {
    return { error: `${sheet.name} has no Mage Slayer; the reaction attack on a caster is that feat's. Nothing was spent.`, refused: "rules" };
  }
  if (!encounter) {
    return { error: "Mage Slayer's attack happens in a fight; there is no active encounter.", refused: "rules" };
  }
  if (!args.targetEnemyId) {
    return { error: "Mage Slayer answers a creature within 5 feet that just cast a spell: pass its targetEnemyId. Nothing was spent.", retry: true };
  }
  if (getBattleMapForEncounter(encounter.id)) {
    const apart = tilesBetween(encounter.id, sheet.id, args.targetEnemyId);
    if (apart !== null && apart > 1) {
      return { error: `Mage Slayer reaches a caster within 5 feet, and that creature is ${apart * 5} ft from ${sheet.name}. Nothing was spent.`, refused: "rules" };
    }
  }
  // One melee weapon attack with the reaction, through pc_attack's own
  // rules; the readied mark lets the off-turn attack through and the attack
  // spends it and the reaction.
  addSheetCondition(campaign, sheet, READIED, { untilTurnOf: sheet.id }, "Mage Slayer");
  const result = handlePcAttack(
    campaign,
    ctx.turn,
    JSON.stringify({ characterId: sheet.id, targetEnemyId: args.targetEnemyId }),
    ctx.sheets,
    ctx.sheetsById,
    new Set(),
    null,
  );
  const after = getSheetById(sheet.id);
  if (after?.conditions.some((entry) => entry.toLowerCase() === READIED)) {
    const cleared = removeConditions(after.conditions, after.conditionMeta, [READIED]);
    // Published when laid; what the attack did not spend (all of it, when
    // the attack was refused) cleared here was never told (issue #1430).
    const unmarked = patchSheet(after.id, { conditions: cleared.conditions, conditionMeta: cleared.meta });
    if (unmarked) {
      publishPersisted(campaign.id, "sheet_updated", { sheet: unmarked });
    }
  }
  return "error" in result ? result : { ...result, reaction: "Mage Slayer" };
}

// Orcish Fury: right after Relentless Endurance holds the half-orc up (the
// mark pc-damage.ts leaves until their next turn), the reaction makes one
// weapon attack, melee or ranged, through pc_attack's own rules as Mage
// Slayer's does. It costs no use of the feat's counter.
export function orcishFury(ctx: Ctx): ToolResult {
  const { campaign, encounter, sheet, args } = ctx;
  if (!holdsFeat(sheet, "Orcish Fury")) {
    return { error: `${sheet.name} has no Orcish Fury; the reaction attack after Relentless Endurance is that feat's. Nothing was spent.`, refused: "rules" };
  }
  const fresh = getSheetById(sheet.id) ?? sheet;
  if (!fresh.conditions.some((entry) => textKey(entry) === ORCISH_FURY_STRIKE)) {
    return { error: `Orcish Fury's attack comes right after Relentless Endurance holds ${sheet.name} at 1 hit point, and it has not just done so. Nothing was spent.`, refused: "rules" };
  }
  if (!encounter) {
    return { error: "Orcish Fury's attack happens in a fight; there is no active encounter.", refused: "rules" };
  }
  if (!args.targetEnemyId) {
    return { error: "Orcish Fury makes one weapon attack: pass its targetEnemyId. Nothing was spent.", retry: true };
  }
  addSheetCondition(campaign, fresh, READIED, { untilTurnOf: sheet.id }, "Orcish Fury");
  const result = handlePcAttack(campaign, ctx.turn, JSON.stringify({ characterId: sheet.id, targetEnemyId: args.targetEnemyId }), ctx.sheets, ctx.sheetsById, new Set(), null);
  const after = getSheetById(sheet.id);
  if (after) {
    const marks = "error" in result ? [READIED] : [READIED, ORCISH_FURY_STRIKE];
    const cleared = removeConditions(after.conditions, after.conditionMeta, marks);
    // Published when laid; what the attack did not spend (all of it, when
    // the attack was refused) cleared here was never told (issue #1430).
    const unmarked = patchSheet(after.id, { conditions: cleared.conditions, conditionMeta: cleared.meta });
    if (unmarked) {
      publishPersisted(campaign.id, "sheet_updated", { sheet: unmarked });
    }
  }
  return "error" in result ? result : { ...result, reaction: "Orcish Fury" };
}

// Sentinel (and Level Up's Guarded Warrior): a creature within 5 feet that
// attacks someone other than the character draws one melee weapon attack
// with the reaction. The server checks the feat, the distance and that the
// creature's last attack on record went at an ally, then swings through
// pc_attack's own rules as Mage Slayer does.
export function sentinel(ctx: Ctx): ToolResult {
  const { campaign, encounter, sheet, args } = ctx;
  if (!hasSentinel(sheet)) {
    return { error: `${sheet.name} has no Sentinel; the reaction attack on a creature that strikes an ally is that feat's. Nothing was spent.`, refused: "rules" };
  }
  if (!encounter) {
    return { error: "Sentinel's attack happens in a fight; there is no active encounter.", refused: "rules" };
  }
  if (!args.targetEnemyId) {
    return { error: "Sentinel answers a creature within 5 feet that just attacked someone else: pass its targetEnemyId. Nothing was spent.", retry: true };
  }
  if (getBattleMapForEncounter(encounter.id)) {
    const apart = tilesBetween(encounter.id, sheet.id, args.targetEnemyId);
    if (apart !== null && apart > 1) {
      return { error: `Sentinel reaches a creature within 5 feet, and that creature is ${apart * 5} ft from ${sheet.name}. Nothing was spent.`, refused: "rules" };
    }
  }
  const struckAlly = listSheets(campaign.id).some((ally) => {
    if (ally.id === sheet.id) {
      return false;
    }
    return freshLastHit(campaign.id, ally.id, (hit) => hit.source === "attack" && attackerFoeId(hit) !== null && hit.attacker.id === args.targetEnemyId) !== null;
  });
  if (!struckAlly) {
    return { error: `Sentinel answers an attack on someone other than ${sheet.name}, and the server has no such attack by that creature on record. Nothing was spent.`, refused: "rules" };
  }
  addSheetCondition(campaign, sheet, READIED, { untilTurnOf: sheet.id }, "Sentinel");
  const result = handlePcAttack(
    campaign,
    ctx.turn,
    JSON.stringify({ characterId: sheet.id, targetEnemyId: args.targetEnemyId }),
    ctx.sheets,
    ctx.sheetsById,
    new Set(),
    null,
  );
  const after = getSheetById(sheet.id);
  if (after?.conditions.some((entry) => entry.toLowerCase() === READIED)) {
    const cleared = removeConditions(after.conditions, after.conditionMeta, [READIED]);
    // Published when laid; what the attack did not spend (all of it, when
    // the attack was refused) cleared here was never told (issue #1430).
    const unmarked = patchSheet(after.id, { conditions: cleared.conditions, conditionMeta: cleared.meta });
    if (unmarked) {
      publishPersisted(campaign.id, "sheet_updated", { sheet: unmarked });
    }
  }
  return "error" in result ? result : { ...result, reaction: "Sentinel" };
}


// The hit a luck point answers. It buys one d20 against one attack roll, so
// after a multiattack it goes where it is worth most: the hit's damage times
// the chance that a fresh d20, kept as the lower, makes it miss. With one
// to-hit against one AC that is the heaviest hit, the one the reaction
// prompt names (last-hit.ts heaviestHit); a lighter hit that only just
// landed can be worth more than a heavier one far over the AC (another
// to-hit, Multiattack Defense's +4). Only a swing whose d20 is on record can
// be rolled again. -1 when none.
function luckyTarget(swings: SwingRecord[]): number {
  let best = -1;
  let bestWorth = 0;
  swings.forEach((swing, index) => {
    if (!swing.hit || swing.natural === null || swing.natural === undefined) {
      return;
    }
    const bonus = swing.total - swing.natural;
    let misses = 0;
    let saved = 0;
    for (let face = 1; face <= 20; face += 1) {
      const kept = Math.min(swing.natural, face);
      if (kept === 1 || (kept !== 20 && bonus + kept < swing.vsAc)) {
        misses += 1;
      } else {
        // A natural 20 rolled away that still hits saves the critical's extra
        // dice: scored at nothing, the point went on a lighter swing's die.
        saved += Math.max(0, swing.raw - plainOfReroll(swing, kept).raw);
      }
    }
    const worth = misses * swing.raw + saved;
    if (best < 0 || worth > bestWorth) {
      best = index;
      bestWorth = worth;
    }
  });
  return best;
}

// Lucky, against an attack: a luck point has the attacker's d20 rolled
// again and the lower face used (the feat lets the character choose which
// die the attacker uses). No reaction is spent. Answers the last attack on
// record the way Defensive Duelist does, at the hit luckyTarget picks: the
// first hit, as it was, spent the point on a dagger's 3 beside a
// scimitar's 8.
export function lucky(ctx: Ctx): ToolResult {
  const { campaign, sheet } = ctx;
  const fresh = getSheetById(sheet.id) ?? sheet;
  if (luckPointsLeft(fresh.resources) === 0) {
    return { error: `${sheet.name} has no luck point to spend${sheet.feats.some((feat) => isNamed(feat, "lucky", "fortunate")) ? " (they come back with a long rest)" : ": Lucky is not among their feats"}. Nothing was spent.`, refused: "rules" };
  }
  const fits = (hit: LastHit) => hit.source === "attack" && attackerFoeId(hit) !== null && !hit.answered.includes("lucky") && hit.swings.some((swing) => swing.hit);
  const record = freshLastHit(campaign.id, sheet.id, fits) ?? freshLastHit(campaign.id, sheet.id);
  if (!record || record.source !== "attack" || attackerFoeId(record) === null) {
    return { error: `Lucky answers an attack that just hit ${sheet.name}, and the server has no such attack on record. Nothing was spent.`, refused: "rules" };
  }
  if (record.answered.includes("lucky")) {
    return { error: `A luck point has already answered ${record.attacker.name}'s ${record.attack}. Nothing was spent.`, refused: "rules" };
  }
  if (!record.swings.some((swing) => swing.hit)) {
    return { error: `${record.attacker.name}'s ${record.attack} missed ${sheet.name}; there is no hit to turn away. Nothing was spent.`, refused: "rules" };
  }
  // Asked before the point is spent: the refusal says nothing was.
  const index = luckyTarget(record.swings);
  if (index === -1) {
    return { error: `${record.attacker.name}'s ${record.attack} has no d20 on record to roll again. Nothing was spent.`, refused: "rules" };
  }
  // Audited, so an undo of the hit (or of the turn) gives the point back:
  // a bare patch spent it with no row to undo.
  spendRollCarriers(campaign.id, sheet.id, LUCK_SPEND);
  const swing = record.swings[index] as SwingRecord & { natural: number };
  const attack = swing.attack ?? record.attack;
  const again = rollExpression("1d20").total;
  const natural = Math.min(swing.natural, again);
  const total = swing.total - swing.natural + natural;
  const stillHits = natural === 20 || (natural !== 1 && total >= swing.vsAc);
  // A natural 20 rolled away that still hits lands as an ordinary hit, as every
  // other reroll of a hit does (last-hit.ts plainOfReroll): Lucky alone kept the
  // critical's extra dice, so the point changed nothing.
  const plain = stillHits ? plainOfReroll(swing, natural) : swing;
  const corrected = record.swings.map((entry, at) => (at === index && !stillHits ? { ...entry, hit: false, natural, total, raw: 0 } : at === index ? { ...plain, natural, total } : entry));
  const settled = settle(ctx, record, corrected, "lucky");
  return {
    ok: true,
    reaction: "Lucky",
    luckPointsLeft: luckPointsLeft(getSheetById(sheet.id)?.resources),
    applied: stillHits
      ? `Lucky: ${record.attacker.name}'s d20 for the ${attack} rolled again (${swing.natural} and ${again}); the ${natural} still hits${plain !== swing ? `, no longer a critical: ${settled.given} hit points come back. HP ${settled.hp}` : ""}.`
      : `Lucky: ${record.attacker.name}'s d20 rolled again (${swing.natural} and ${again}); with the ${natural} the ${attack} misses: ${settled.given} hit points come back. HP ${settled.hp}.`,
    // What the correction undid beyond hit points: a death-save failure taken
    // back, concentration kept.
    ...(settled.notes.length ? { notes: settled.notes } : {}),
  };
}


// Second Chance (a halfling's feat): when an attack hits the character,
// the reaction makes the attacker roll that d20 again, and the new roll
// stands, whichever it is. Once until a short or long rest, or until
// initiative is rolled (resource-refills.ts initiativeRefills). Answers the
// last attack on record at the hit Lucky would pick (luckyTarget).
export const SECOND_CHANCE = "feat_second_chance";
export function secondChance(ctx: Ctx): ToolResult {
  const { campaign, sheet } = ctx;
  const fresh = getSheetById(sheet.id) ?? sheet;
  const counter = fresh.resources?.[SECOND_CHANCE];
  if (!counter) {
    return { error: `${sheet.name} has no Second Chance: it is a halfling's feat, and it is not among theirs. Nothing was spent.`, refused: "rules" };
  }
  if (counter.used >= counter.max) {
    return { error: `${sheet.name} has used Second Chance; it comes back when initiative is rolled or after a short or long rest. Nothing was spent.`, refused: "rules" };
  }
  const fits = (hit: LastHit) => hit.source === "attack" && attackerFoeId(hit) !== null && !hit.answered.includes("second chance") && hit.swings.some((swing) => swing.hit);
  const record = freshLastHit(campaign.id, sheet.id, fits) ?? freshLastHit(campaign.id, sheet.id);
  if (!record || record.source !== "attack" || attackerFoeId(record) === null || !record.swings.some((swing) => swing.hit)) {
    return { error: `Second Chance answers an attack that just hit ${sheet.name}, and the server has no such attack on record. Nothing was spent.`, refused: "rules" };
  }
  const index = luckyTarget(record.swings);
  if (index === -1) {
    return { error: `${record.attacker.name}'s ${record.attack} has no d20 on record to roll again. Nothing was spent.`, refused: "rules" };
  }
  spendReaction(ctx);
  const spent = getSheetById(sheet.id) ?? fresh;
  const chanced = patchSheet(sheet.id, { resources: { ...(spent.resources ?? {}), [SECOND_CHANCE]: { max: counter.max, used: counter.used + 1 } } });
  // Told here: a reroll that still hits changes nothing the settling below
  // publishes, and the use stayed unspent on the sheet (issue #1430).
  if (chanced) {
    publishPersisted(campaign.id, "sheet_updated", { sheet: chanced });
  }
  const swing = record.swings[index] as SwingRecord & { natural: number };
  const attack = swing.attack ?? record.attack;
  const natural = rollExpression("1d20").total;
  const total = swing.total - swing.natural + natural;
  const stillHits = natural === 20 || (natural !== 1 && total >= swing.vsAc);
  const plain = stillHits ? plainOfReroll(swing, natural) : swing;
  const corrected = record.swings.map((entry, at) => (at === index && !stillHits ? { ...entry, hit: false, natural, total, raw: 0 } : at === index ? { ...plain, natural, total } : entry));
  const settled = settle(ctx, record, corrected, "second chance");
  return {
    ok: true,
    reaction: "Second Chance",
    spent: SPENT(sheet.name),
    applied: stillHits
      ? `Second Chance: ${record.attacker.name} rolls the ${attack} again and gets ${natural}; it still hits${plain !== swing ? `, no longer a critical: ${settled.given} hit points come back. HP ${settled.hp}` : ""}.`
      : `Second Chance: ${record.attacker.name} rolls the ${attack} again and gets ${natural}; it misses: ${settled.given} hit points come back. HP ${settled.hp}.`,
    ...(settled.notes.length ? { notes: settled.notes } : {}),
  };
}

// Boundless Reserves and Sorcerous Vigor (Tome of Heroes): at the start of
// their turn with no ki (or sorcery points) left, the reaction spends one
// Hit Die; the die plus the Constitution modifier, halved (at least 1),
// comes back as points, never past the maximum. The die is gone until a
// long rest, and heals nothing.
export function reservesRecovery(ctx: Ctx, which: "ki" | "sorcery_points"): ToolResult {
  const { campaign, sheet } = ctx;
  const feat = which === "ki" ? "Boundless Reserves" : "Sorcerous Vigor";
  if (!sheet.feats.some((entry) => textKey(entry) === textKey(feat))) {
    return { error: `${sheet.name} has no ${feat}; that recovery is the feat's. Nothing was spent.`, refused: "rules" };
  }
  const fresh = getSheetById(sheet.id) ?? sheet;
  const state = fresh.resources?.[which];
  if (!state) {
    return { error: `${sheet.name} has no ${which === "ki" ? "ki points" : "sorcery points"} to recover. Nothing was spent.`, refused: "rules" };
  }
  if (state.used < state.max) {
    return { error: `${feat} works only with no ${which === "ki" ? "ki points" : "sorcery points"} left, and ${sheet.name} still has ${state.max - state.used}. Nothing was spent.`, refused: "rules" };
  }
  if (hitDiceLeft(fresh) < 1) {
    return { error: `${sheet.name} has no Hit Die left to spend on ${feat}. Nothing was spent.`, refused: "rules" };
  }
  spendReaction(ctx);
  const conMod = Math.floor((fresh.abilities.con - 10) / 2);
  const outcome = rollExpression(`1${fresh.hitDice.die}${conMod >= 0 ? `+${conMod}` : conMod}`);
  const regained = Math.min(state.max, Math.max(1, Math.floor(outcome.total / 2)));
  reactionPatch(campaign, ctx.turn.id, sheet.id, {
    hitDice: { ...fresh.hitDice, spent: fresh.hitDice.spent + 1 },
    resources: { ...(fresh.resources ?? {}), [which]: { ...state, used: Math.max(0, state.max - regained) } },
  }, `${feat}: a Hit Die spent`);
  return {
    ok: true,
    reaction: feat,
    spent: SPENT(sheet.name),
    applied: `${feat}: a Hit Die (${outcome.total} with Constitution) brings back ${regained} ${which === "ki" ? "ki point" : "sorcery point"}${regained === 1 ? "" : "s"}; the die is spent and heals nothing.`,
  };
}
