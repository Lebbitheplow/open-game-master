// One stat-block creature striking another (issue 503, Phase 6): a dominated
// ogre clubbing the goblin it fought beside, a confused wolf biting whatever
// is nearest, a summon turned on its maker's side swinging at an enemy the
// party still faces. enemy_attack sends an attack whose target is an enemy
// row here (enemy-attack.ts); a target that is a character keeps the
// character path, with all a sheet's defences.
//
// The routine is the block's (its Multiattack, or the attack named), each
// swing an attack roll against the target's Armor Class and cover with every
// source of advantage a monster's swing at a character has (enemy-swing-odds.ts
// enemyRowSwingOdds: both sides' conditions, light, Pack Tactics and flanking
// by side, a spell left on either), the riders on its roll (Bless, Bane), the
// dice its traits add to a hit (side-allies.ts: Martial Advantage beside an
// ally of its side, Surprise Attack), an effect's damage, Enlarge/Reduce, Ray
// of Enfeeblement, the blow by type, the damage through landCreatureBlow (the
// target's resistances, Undead Fortitude, its concentration, its death and
// the end of the fight), and what the hit carries (enemy-hit-rows.ts). The
// attacker walks in first when it can (enemy-approach.ts).
//
// Must not import encounter-tools.

import type { Campaign } from "@/lib/db/campaigns";
import { fightOverRefusal } from "@/lib/dm/cast-foes-scene";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter, getEnemy, recordEncounterTarget, saveEncounter, type EncounterEnemy } from "@/lib/db/encounters";
import { landRoll } from "@/lib/db/rolls";
import { recordRoll } from "@/lib/dm/roll-record";
import type { EnemyAttack } from "@/lib/bestiary/statblock";
import { synthesizeStats } from "@/lib/bestiary/synthesize";
import { weaponSound } from "@/lib/battlemap/blow-sound-logic";
import { planAttackFx } from "@/lib/battlemap/fx-plan";
import { d20Expression, rollExpression } from "@/lib/dice";
import { actionParts, foeTarget } from "@/lib/roll-parts";
import { enemyAcWithEffects } from "@/lib/dm/ac-effects";
import { attackerUnseen, tryParry } from "@/lib/dm/enemy-reactions";
import { markEnemyActed, markEnemyBonus } from "@/lib/dm/can-act";
import { recordEnemyTurn } from "@/lib/dm/enemy-turn-logic";
import { coverFor } from "@/lib/dm/attack-spatial";
import { getBattleMapForEncounter } from "@/lib/db/battle-maps";
import { effectOutcome } from "@/lib/dm/effect-tools";
import { enemyRowSwingOdds } from "@/lib/dm/enemy-swing-odds";
import { resolveRowOnHit } from "@/lib/dm/enemy-hit-rows";
import { hitTraitDice } from "@/lib/dm/side-allies";
import { chargeAfterHit, chargeForHit, enemyRunFeet, withChargeDice } from "@/lib/dm/enemy-charge";
import { isConditionNamed } from "@/lib/srd/feature-names";
import { castAbility, enfeebledBlow, spendEnemyRiders } from "@/lib/dm/spell-retort";
import { conditionRollRiders } from "@/lib/srd/condition-effects";
import { landCreatureBlow } from "@/lib/dm/enemy-blow";
import { approachTarget, reachesThisTurn, spendEnemyAction, standUpIfProne } from "@/lib/dm/enemy-approach";
import { blowByType, sizedAttack } from "@/lib/dm/enemy-hit";
import { preferredSwing } from "@/lib/dm/preferred-attack";
import { jobSwing } from "@/lib/dm/job-swing";
import { alternativeBlow, attackNamed, enemyAttackProfile, pastRangedLimit, plannedSwings, swingMode, type EnemyAttackProfile } from "@/lib/dm/enemy-profile";
import { critDamageExpression } from "@/lib/dm/encounter-logic";
import { thrownWeaponUse } from "@/lib/dm/ally-thrown";
import { publishFx, soundOffBoard, tokenPosition } from "@/lib/dm/fx";
import { hasTrait } from "@/lib/dm/monster-abilities";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { noneNamed, type ToolResult } from "@/lib/dm/tool-errors";
import { swallowCover } from "@/lib/dm/swallow";

function leadProfile(profiles: EnemyAttackProfile[]): EnemyAttackProfile {
  const melee = profiles.filter((profile) => profile.melee);
  if (melee.length) {
    return melee.reduce((best, profile) => (profile.reachTiles < best.reachTiles ? profile : best));
  }
  return profiles.reduce((best, profile) => (profile.rangeTiles < best.rangeTiles ? profile : best));
}

export function enemyStrikesEnemy(
  campaign: Campaign,
  turn: DmTurn,
  attacker: EncounterEnemy,
  target: EncounterEnemy,
  input: {
    attack?: string;
    advantage?: "none" | "advantage" | "disadvantage";
    // One swing, not the routine (a slowed creature, a bonus action's
    // attack, Confusion's attack on a random creature).
    single?: boolean;
    // A Swallow action's bite (swallow.ts): the swallow rides it.
    swallowing?: { maxSize: string | null };
    bonus?: boolean;
    // The swing Haste's extra action buys (enemy-actions.ts).
    haste?: boolean;
    // It attacks from where it stands and never walks in (a badly hurt
    // ally nobody played, encounter-tools.ts ALLY_STAYS_AT).
    stay?: boolean;
    // One swing made with its reaction, off its turn (Infectious Fury's
    // forced attack, mt-fb-spend.ts): its action and its turn are untouched.
    reaction?: boolean;
    // No board: it ran straight at the target first (enemy-charge.ts).
    charged?: boolean;
    sheets: CharacterSheet[];
    sheetsById: Map<string, CharacterSheet>;
  },
): ToolResult {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter) {
    return fightOverRefusal(campaign.id) ?? { error: "No active encounter: an attack needs a fight.", retry: true };
  }
  const attacks = attacker.stats.attacks.length ? attacker.stats.attacks : synthesizeStats(attacker.cr).attacks;
  const named = input.attack ? attackNamed(attacks, input.attack) : null;
  const asked =
    named && input.swallowing
      ? { ...named, onHit: { ...(named.onHit ?? {}), swallow: true, ...(input.swallowing.maxSize ? { maxSize: input.swallowing.maxSize } : {}) } }
      : named;
  if (input.attack && !asked) {
    return noneNamed(`${attacker.displayName} has no attack called`, input.attack, attacks.map((attack) => attack.name));
  }
  const pool = input.bonus ? attacks : attacks.filter((attack) => !attack.bonusAction);
  if (!pool.length && !asked) {
    return { error: `${attacker.displayName} has no attack to make; narrate a different action.`, retry: true };
  }
  // Of several routines, the one whose swings land from here this turn, as
  // against a character (enemy-attack.ts).
  const reachOf = new Map<EnemyAttack, boolean>();
  const reaches = (attack: EnemyAttack) => {
    if (!reachOf.has(attack)) {
      reachOf.set(attack, reachesThisTurn(campaign, encounter.id, attacker, target.id, enemyAttackProfile(attack, attacker.stats.traits ?? [])));
    }
    return reachOf.get(attack) === true;
  };
  // No attack named: the one its prepared fight's notes say it reaches for
  // (issue 1500, preferred-attack.ts), as against a character. Not for a
  // swing made off its turn, which the feature that forced it chose.
  // With no such words, the one its job has it make (job-swing.ts).
  const preferred = !asked && !input.reaction && !input.bonus ? preferredSwing(encounter, attacker, target.id, pool, reaches) ?? jobSwing(encounter, attacker, target.id, pool, reaches) : null;
  const planned = plannedSwings(attacker.stats, pool.length ? pool : attacks, asked ?? preferred, { single: input.single, rollCount: (dice) => rollExpression(dice).total, reaches });
  // Haste's extra action is one weapon attack (SRD 5.1), on a creature's row
  // as on a character (enemy-attack.ts).
  if (input.haste && planned.some((attack) => attack.spellAttack)) {
    return { error: `Haste's extra action is one weapon attack, and ${attacker.displayName}'s ${planned[0].name} is a spell attack. Nothing was spent.`, refused: "rules" };
  }
  const profiles = planned.map((attack) => enemyAttackProfile(attack, attacker.stats.traits ?? []));
  // A prone creature stands first, then walks into reach.
  const { enemy, stood } = standUpIfProne(encounter.id, attacker);
  const spatial = approachTarget(campaign, encounter.id, enemy, target.id, leadProfile(profiles), input.stay ? { holder: enemy.displayName, trigger: "staying where it stands" } : null);
  if (spatial.blocked) {
    return spatial.blocked;
  }
  const live = getActiveEncounter(campaign.id) ?? encounter;
  // Its run at the creature this turn, for a Charge or a Pounce (enemy-charge.ts).
  const ranFeet = enemyRunFeet(encounter.id, enemy.id, target.id, input.charged === true);
  // A bonus action's swing spends the bonus action, not the action: it spent
  // the action here, so a creature that struck an enemy row with its bonus
  // attack lost its turn's action (found with issue #621).
  if (input.bonus) {
    markEnemyBonus(live, enemy.id);
  } else if (input.haste) {
    recordEnemyTurn(live, enemy.id, { hasteUsed: true });
  } else if (input.reaction) {
    live.reactionsUsed = [...live.reactionsUsed, enemy.id];
  } else if (input.single) {
    markEnemyActed(live, enemy.id);
  } else {
    spendEnemyAction(live, enemy.id);
  }
  saveEncounter(live);
  const attackerPos = tokenPosition(campaign.id, enemy.id);
  const targetPos = tokenPosition(campaign.id, target.id);
  if (attackerPos && targetPos) {
    recordEncounterTarget(encounter.id, encounter.round, enemy.id, target.id);
  }
  const notes: string[] = stood ? [`${enemy.displayName} stands up (half its speed)`] : [];
  // Cover protects whoever stands behind it, a creature as a character.
  const cover = coverFor(encounter.id, enemy.id, target.id);
  if (cover) {
    notes.push(`${target.displayName} has ${cover === 2 ? "half" : "three-quarters"} cover: +${cover} AC`);
  }
  // A spell a character left on the creature (Bless's d4 on, Bane's off).
  // Read for each swing by its own attack, as on a swing at a character.
  let weighing = enemy.conditions;
  const board = getBattleMapForEncounter(encounter.id);
  // Martial Advantage is once a turn: this call is the creature's turn.
  let martialSpent = false;
  const swings: Array<Record<string, unknown>> = [];
  let totalDamage = 0;
  let last: Record<string, unknown> = {};
  // The swings made at range (enemy-profile.ts rangedSwingsAllowed).
  let shots = 0;
  for (const [index, plannedAttack] of planned.entries()) {
    const now = getEnemy(target.id);
    if (!now || now.status !== "alive" || last.dead || last.down) {
      break;
    }
    // Swallowed by an earlier swing of this routine: total cover from
    // outside, the creature's own swings included (swallow.ts).
    const inside = swallowCover({ kind: "enemy", id: enemy.id }, { kind: "enemy", id: now.id });
    if (inside) {
      swings.push({ attack: plannedAttack.name, skipped: inside });
      break;
    }
    const mode = swingMode(profiles[index], spatial.distance);
    if (!mode) {
      swings.push({ attack: plannedAttack.name, skipped: `${now.displayName} is out of this attack's reach` });
      continue;
    }
    const past = mode.ranged ? pastRangedLimit(attacker.stats.traits, plannedAttack, shots) : null;
    if (past) {
      swings.push({ attack: plannedAttack.name, skipped: past });
      continue;
    }
    shots += mode.ranged ? 1 : 0;
    // A party ally's thrown weapon is out of its hands until taken back
    // (ally-thrown.ts).
    const thrown = thrownWeaponUse(encounter, enemy, plannedAttack, mode.ranged, { id: now.id, name: now.displayName });
    if (thrown.skipped) {
      swings.push({ attack: plannedAttack.name, skipped: thrown.skipped });
      continue;
    }
    notes.push(...thrown.notes);
    const swung: EnemyAttack = alternativeBlow(plannedAttack, { ranged: mode.ranged, bloodied: enemy.currentHp <= enemy.maxHp / 2 });
    // The charge this hit would ride, and its extra dice (enemy-charge.ts).
    const charge = chargeForHit(getActiveEncounter(campaign.id), enemy, swung, ranFeet);
    // Enlarge/Reduce on the creature: its weapons grew or shrank with it, as
    // on its swing at a character (enemy-hit.ts sizedAttack).
    const sized = sizedAttack(charge ? withChargeDice(swung, charge) : swung, enemy.conditions);
    const attack = sized.attack;
    const riders = conditionRollRiders(weighing, "attack", castAbility(plannedAttack, enemy.stats));
    notes.push(...riders.notes.filter((note) => !notes.includes(note)));
    const odds = enemyRowSwingOdds({
      campaign,
      encounterId: encounter.id,
      standing: enemy,
      target: now,
      requested: input.advantage ?? "none",
      ranged: mode.ranged,
      longRange: mode.longRange,
      distance: spatial.distance,
      outdoorsOnMap: Boolean(attackerPos && targetPos && board?.outdoors),
      spell: attack.spellAttack === true,
      riders,
    });
    const advantage = odds.advantage;
    notes.push(...odds.notes.filter((note) => !notes.includes(note)));
    const vsAc = enemyAcWithEffects(campaign.id, now, mode.ranged) + cover;
    const toHit = rollExpression(`${d20Expression(attack.toHit + odds.attackBonus, advantage)}${riders.diceSuffix}`, undefined, {
      purpose: { roller: "enemy", kind: "attack", who: enemy.displayName },
    });
    weighing = spendEnemyRiders(enemy, riders) ?? weighing;
    const hitRoll = recordRoll({
      campaignId: campaign.id,
      characterId: null,
      requestedBy: "dm",
      kind: "attack",
      parts: actionParts(attack, foeTarget(now)),
      advantage,
      result: toHit,
      attacker: { kind: "enemy", id: enemy.id, name: enemy.displayName },
      turn,
      // Thrown here, on the server's dice.
      landing: null,
    });
    const natCrit = toHit.crit === "nat20";
    const struck = toHit.crit !== "nat1" && (natCrit || toHit.total >= vsAc);
    // The target's Parry or Shield, as a character's swing meets it
    // (attack-swing.ts): a dominated creature's blow went through a mage's
    // Shield. Read on the live fight, so a reaction spent this call counts.
    const fight = struck && !natCrit ? getActiveEncounter(campaign.id) : null;
    const parry = fight ? tryParry({ encounter: fight, enemy: now, total: toHit.total, natural20: false, ac: vsAc, melee: !mode.ranged, attackerUnseen: attackerUnseen(enemy.conditions, now.conditions, null) }) : null;
    const hit = struck && !parry;
    const crit = natCrit || (hit && odds.autoCrit);
    if (attackerPos && targetPos && !attackerPos.hidden) {
      publishFx(campaign.id, planAttackFx({ from: attackerPos.at, to: targetPos.at, fromTokenId: attackerPos.tokenId, toTokenId: targetPos.tokenId, hit, crit, ranged: mode.ranged, sound: weaponSound({ ranged: mode.ranged, names: [attack.name] }), damageType: attack.type, visibility: hitRoll.visibility }));
    } else {
      soundOffBoard(campaign.id, (nowhere) => planAttackFx({ from: nowhere, to: nowhere, hit, crit, ranged: mode.ranged, sound: weaponSound({ ranged: mode.ranged, names: [attack.name] }), damageType: attack.type, visibility: hitRoll.visibility }));
    }
    if (!hit) {
      swings.push({ attack: attack.name, rolled: toHit.total, hit: false, ...(toHit.crit === "nat1" ? { fumble: true } : {}), ...(parry ? { reaction: parry.note } : {}) });
      continue;
    }
    // Martial Advantage and Surprise Attack add their dice to the blow, and
    // an active effect its amount (set_effect), doubled on a crit like the rest.
    const traits = hitTraitDice(live, enemy, now.id, attack, martialSpent);
    martialSpent ||= traits.martial;
    const effectDamage = effectOutcome(campaign.id, { kind: "enemy", id: enemy.id }, "damage").bonus;
    const withTraits = traits.dice.length ? `${attack.damage}+${traits.dice.join("+")}` : attack.damage;
    const base = effectDamage > 0 ? `${withTraits}+${effectDamage}` : effectDamage < 0 ? `${withTraits}-${-effectDamage}` : withTraits;
    const expression = crit
      ? critDamageExpression(base, 0, {
          powerfulCritical: campaign.gameSettings.variantRules.powerfulCritical,
          multiplyNumeric: campaign.gameSettings.variantRules.criticalDamageMods,
        })
      : base;
    const damage = rollExpression(expression, undefined, { purpose: { roller: "enemy", kind: "damage", who: enemy.displayName } });
    const damageRoll = recordRoll({
      campaignId: campaign.id,
      characterId: null,
      requestedBy: "dm",
      kind: "damage",
      parts: actionParts(attack, foeTarget(now)),
      result: damage,
      attacker: { kind: "enemy", id: enemy.id, name: enemy.displayName },
      turn,
      // Thrown here, on the server's dice.
      landing: null,
    });
    const blow = blowByType(attack, damage, crit);
    // Ray of Enfeeblement halves a Strength weapon's blow (spell-retort.ts).
    const dealt = enfeebledBlow(enemy, attack, mode.ranged, Math.max(sized.floor, blow.amount));
    // Stamped on the roll as it lands, so the after-fight card counts it.
    last = dealt > 0
      ? landRoll(damageRoll.id, now.id, () =>
          landCreatureBlow({
            campaign,
            turn,
            encounter: live,
            target: now,
            dealt,
            blow,
            sheets: input.sheets,
            sheetsById: input.sheetsById,
            crit,
            magical: hasTrait(enemy.stats, "magicWeapons") || attack.spellAttack === true || attack.magical === true,
          }),
        )
      : {};
    totalDamage += dealt;
    // What the hit carries besides its damage (a save or be knocked prone).
    const necrotic = blow.parts ? blow.parts.filter((part) => /necrotic/i.test(part.type)).reduce((sum, part) => sum + part.amount, 0) : /necrotic/i.test(blow.type ?? attack.type) ? dealt : 0;
    const onHit = resolveRowOnHit(campaign, turn, enemy, attack, now.id, { sheets: input.sheets, sheetsById: input.sheetsById, dealt: { total: dealt, necrotic } });
    // A Charge or a Pounce, as at a character (enemy-charge.ts).
    const charged = charge
      ? chargeAfterHit(campaign, enemy, attack, charge, { id: now.id, name: now.displayName }, (ridden) => resolveRowOnHit(campaign, turn, enemy, ridden, now.id, { sheets: input.sheets, sheetsById: input.sheetsById, dealt: { total: 0, necrotic: 0 } }), () => (getEnemy(now.id)?.conditions ?? []).some((entry) => isConditionNamed(entry, "prone")))
      : [];
    swings.push({ attack: attack.name, rolled: toHit.total, hit: true, ...(crit ? { crit: true } : {}), ...(traits.martial ? { martialAdvantage: true } : {}), damage: dealt, ...last, ...(onHit ?? {}), ...(charged.length ? { charge: charged } : {}) });
  }
  const names = [...new Set(planned.map((attack) => attack.name))];
  return {
    ok: true,
    attack: names.join(", "),
    target: target.displayName,
    vsAc: enemyAcWithEffects(campaign.id, getEnemy(target.id) ?? target),
    swings,
    hit: swings.some((swing) => swing.hit),
    ...(totalDamage > 0 ? { totalDamage } : {}),
    ...(spatial.opportunityAttacks?.length ? { opportunityAttacks: spatial.opportunityAttacks } : {}),
    ...(notes.length ? { conditionEffects: notes } : {}),
    ...(last.dead ? { dead: true, note: `${target.displayName} is slain. You may now narrate its death.` } : {}),
    ...(last.down && !last.dead ? { down: true, note: String(last.note ?? `${target.displayName} falls.`) } : {}),
    ...(last.encounterOver ? { encounterOver: true, outcome: last.outcome, ...(last.turnsOver ? { turnsOver: last.turnsOver } : {}) } : {}),
  };
}
