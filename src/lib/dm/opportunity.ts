import { evadesOpportunityAttacksAfterMelee, MOBILE_ATTACKED, polearmReachOpportunity } from "@/lib/srd/feat-combat";
import { goadBarsOpportunity } from "@/lib/dm/goaded";
import { partyTrait } from "@/lib/dm/party-traits-logic";
import { strikesTheDisengaged } from "@/lib/srd/feat-moves";
import { budgetFor } from "@/lib/dm/turn-budget";
import { hiddenNow, shownName } from "@/lib/dm/board-hidden";
import { riderOf } from "@/lib/dm/enemy-riders";
import { allocateSeq, type Campaign } from "@/lib/db/campaigns";
import { insertCampaignMessage } from "@/lib/db/messages";
import { getActiveEncounter, getEnemy, listEnemies, saveEncounter } from "@/lib/db/encounters";
import { isSheetFoe } from "@/lib/dm/combat-sides-logic";
import { nerveBroken, sideOf } from "@/lib/dm/combatant";
import { getFoe } from "@/lib/dm/sheet-foe";
import { enemiesStrikeWalker } from "@/lib/dm/opportunity-sides";
import { echoTokens } from "@/lib/dm/mt-fb-echo";
import { entersReachAt, leavesReachAt, movesWithinReachAt, type MoverSpace } from "@/lib/dm/opportunity-reach-logic";

import { getBattleMapForEncounter, getTokenByRef } from "@/lib/db/battle-maps";
import { getSheetById, listSheets, patchSheet } from "@/lib/db/sheets";
import { recordRoll } from "@/lib/dm/roll-record";
import { actionParts, actionUsed, sheetTarget } from "@/lib/roll-parts";
import { enemyFootprint, type Footprint } from "@/lib/battlemap/footprint";
import { planAttackFx } from "@/lib/battlemap/fx-plan";
import { publishFx } from "@/lib/dm/fx";
import { captureOpportunityFx } from "@/lib/dm/resolved-area-fx";
import { characterFootprint } from "@/lib/dm/board-reach";

import { d20Expression, rollExpression, type Advantage } from "@/lib/dice";
import { publishWithSeq } from "@/lib/events";
import {
  adjudicateHit,
  weaponAttackProfile,
  type AttackProfile,
  type ResolvedWeapon,
} from "@/lib/dm/attack-logic";
import { naturalOpportunity } from "@/lib/dm/opportunity-natural";
import { opportunityWeaponFor } from "@/lib/dm/opportunity-weapon";
import { RAGING } from "@/lib/srd/class-resources";
import { computeSheetDerived } from "@/lib/srd";
import { weaponNamed } from "@/lib/srd/weapons";
import { underwaterOpportunity } from "@/lib/dm/underwater";
import { swimsFrom } from "@/lib/battlemap/types";
import { combatRiders } from "@/lib/srd/feature-effects";
import { conditionBlocksReactions } from "@/lib/srd/condition-effects";
import { critDamageExpression, ordinaryOfCritical } from "@/lib/dm/encounter-logic";

import { heldCallTurn } from "@/lib/dm/held-call";
import { reactionsAtHit } from "@/lib/dm/reaction-at-hit";
import { openLastHit } from "@/lib/dm/last-hit";
import {
  DODGING,
  attackContext,
  effectiveSpeed,
  mergeAdvantage,
  sightBlockedBy,
  type ConditionMetaMap,
} from "@/lib/dm/condition-logic";
import type { Senses } from "@/lib/srd/senses";
import { acWithEffects } from "@/lib/dm/ac-effects";
import { coverFor, reachWalled } from "@/lib/dm/attack-spatial";
import { canAct, canEnemyAct } from "@/lib/dm/can-act";
import { opportunityReactionKey } from "@/lib/srd/authored-effects-more";
import { conditionsOf } from "@/lib/dm/vitals-logic";
import { attackSenses, characterSenses, enemySenses, fearAsRolled, lightOnAttack, sensesReaching } from "@/lib/dm/attack-light";
import { charmedBy, opportunityWeapon } from "@/lib/dm/enemy-profile";
import { enemyOpportunityRiders, opportunitySight, opportunitySmiteSlot, pcOpportunitySwing, strikeCards, withOpportunityTurn } from "@/lib/dm/opportunity-strike";
import { holdsFeat } from "@/lib/srd/feat-effects";
import { opportunitySpellNow, warCasterOpportunity } from "@/lib/dm/ar-wbf-feat-warcaster";
import { martialArtsApplies } from "@/lib/dm/pc-attack-options";
import { applyPcDamage } from "@/lib/dm/pc-damage";
import { blowByType, resolveOnHit, scaledParts, sizedAttack } from "@/lib/dm/enemy-hit";
import { effectOutcome } from "@/lib/dm/effect-tools";
import { hasTrait } from "@/lib/dm/monster-abilities";
import { allyBeside } from "@/lib/dm/side-allies";
import { targetSwingMarks } from "@/lib/dm/enemy-swing-odds";
import { BY_ATTACK, givenAway } from "@/lib/dm/enemy-given-away";
import { enfeebledBlow, measureRetort, spellRetort, spendEnemyRiders } from "@/lib/dm/spell-retort";
import { joinRetorts, riderMarkOf, type WaitingAnswer } from "@/lib/dm/retort-logic";
import { gripsHeldBy, swallowMark } from "@/lib/dm/swallow";
import { landWaits, reactionCouldTurn } from "@/lib/dm/retort-wait";
import { thoughtShieldBack } from "@/lib/dm/thought-shield";
import { authoredAfterHit } from "@/lib/dm/authored-hooks";
import { holdsFeature } from "@/lib/srd/feature-names";
import { activeAuthored } from "@/lib/srd/authored-effects";
import { enemySpeedTiles } from "@/lib/dm/enemy-speed";
import { opportunityAnswer } from "@/lib/dm/opportunity-ask";
import { opportunityBlow, opportunityDecoy, opportunityWards } from "@/lib/dm/opportunity-wards";
import { strikePetsOnWalk } from "@/lib/dm/opportunity-pets";
import { letGoNote, timedOutNote, type OpportunityTrigger } from "@/lib/dm/opportunity-ask-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// Opportunity attacks: walking out of an enemy's reach is not free. Before
// this, a player could stroll away from a troll with no consequence at all,
// which is the single most-noticed missing rule in 5e combat.
//
// Resolved here rather than through handleEnemyAttack because the trigger
// fires from the player's own token-move route, which has no DM turn to
// hang tool calls on. The outcome posts as a table note, exactly like the
// death saves the server rolls between turns, and like theirs the note is
// the home of the strike's cards (opportunity-strike.ts strikeCards).
//
// The move is walked square by square: what provokes is LEAVING a reach,
// wherever the move began and ended, so a runner who passes a guard in a
// corridor is struck as they go by.

type XY = { x: number; y: number };

function tableNote(campaign: Campaign, content: string, rollIds: readonly string[] = []) {
  const seq = allocateSeq(campaign.id);
  const message = insertCampaignMessage({
    campaignId: campaign.id,
    seq,
    authorType: "system",
    glyph: "cue-battle",
    content,
    rollIds,
  });
  publishWithSeq(campaign.id, seq, "message_added", { message });
}

export type OpportunityOutcome = {
  notes: string[];
  downed: boolean;
  // Where the mover fell, when an attack on the way brought them to 0: the
  // last square they stood on inside the reach they were leaving.
  downedAt?: XY;
};

// Where a walk enters or leaves a reach (opportunity-reach-logic.ts).
export { entersReachAt, leavesReachAt };

// Only a creature the reactor can see provokes it: a blinded reactor, an
// invisible or hidden leaver, past the blindsight or truesight that reaches
// it (attack-light.ts sensesReaching, the rule every sight check reads).
// `at` is the tile the leaver left the reach from (opportunity-strike.ts
// opportunitySight).
export const unseenBy = (encounterId: string, viewer: { id: string; conditions: string[]; senses: Senses }, seen: { id: string; conditions: string[] }, at: XY) =>
  Boolean(sightBlockedBy(viewer.conditions, seen.conditions, sensesReaching(encounterId, { refId: viewer.id, senses: viewer.senses }, { refId: seen.id, at })));

// Dodge is lost with the dodger's speed (SRD 5.1, Dodge): a grappled or
// restrained dodger puts nobody at disadvantage.
export function withLiveDodge(conditions: string[]): string[] {
  if (effectiveSpeed(conditions, 30) > 0) {
    return conditions;
  }
  return conditions.filter((entry) => entry.toLowerCase() !== DODGING);
}

// Flyby (SRD 5.1: an owl, a giant owl, a pteranodon, a flying snake): "The
// owl doesn't provoke opportunity attacks when it flies out of an enemy's
// reach." Its walk aloft draws no swing on either side: an enemy row's own
// trait, a conjured creature's block (its summon record's traits), or the
// form a character wears (Wild Shape, Polymorph: the beast's traits are
// theirs while they wear it, read from the form's block). Before this a
// pteranodon swooping off the fighter was struck as any walker was, and so
// was a druid flying off as an owl.
export function fliesBy(mapId: string, refId: string): boolean {
  if (getTokenByRef(mapId, refId)?.movement !== "fly") {
    return false;
  }
  const enemy = getEnemy(refId);
  if (enemy) {
    return hasTrait(enemy.stats, "flyby");
  }
  const sheet = getSheetById(refId);
  return Boolean(sheet && partyTrait(sheet, "flyby"));
}

// Resolves the opportunity attacks a character's move provokes, applying
// damage and posting table notes. `disengaged` suppresses all of them.
// `path` is the walk, square by square after the starting one; without it
// the move is read as one step from `from` to `to`.
export function resolveOpportunityAttacks(
  campaign: Campaign,
  characterId: string,
  from: XY,
  to: XY,
  disengaged: boolean,
  path?: XY[],
): OpportunityOutcome {
  const empty: OpportunityOutcome = { notes: [], downed: false };
  // The walker's Disengage is theirs: a pet walking with them still provokes
  // (opportunity-pets.ts).
  if (disengaged) {
    return { notes: strikePetsOnWalk(campaign, characterId, [from, ...(path?.length ? path : [to])]), downed: false };
  }
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter) {
    return empty;
  }
  const map = getBattleMapForEncounter(encounter.id);
  if (!map || fliesBy(map.id, characterId)) {
    return empty;
  }
  const steps = [from, ...(path?.length ? path : [to])];
  const notes: string[] = [];
  // The cards of each strike's line, by the line's place in `notes`.
  const cards = new Map<number, string[]>();
  let downed = false;
  let downedAt: XY | undefined;
  // Only the other side reacts (src/lib/dm/combatant.ts): an enemy does not
  // strike a companion that turned to its side, and the party does.
  const moverSide = sideOf(encounter, "sheet", characterId);

  for (const enemy of listEnemies(encounter.id)) {
    if (sideOf(encounter, "enemy", enemy.id, enemy) === moverSide) {
      continue;
    }
    // A controlled mount makes no attack, an opportunity attack included
    // (issue 1055, ruling 2: enemy-riders.ts). Its rider still strikes.
    if (enemy.ledBy) {
      continue;
    }
    // Its nerve broke: it runs or yields, and swings at nobody who walks
    // away. The SRD's own creature that can only run, a turned one, has no
    // reactions either.
    if (nerveBroken(encounter, enemy)) {
      continue;
    }
    // The reacting side must be able to react (Shocking Grasp and Slow take
    // the reaction away), and to see who is leaving.
    if (
      !canEnemyAct({ enemy, encounter, kind: "reaction" }).ok ||
      conditionBlocksReactions(enemy.conditions)
    ) {
      continue;
    }
    if (encounter.reactionsUsed.includes(enemy.id)) {
      continue;
    }
    // Panache: no opportunity attack at anyone but the swashbuckler (goaded.ts).
    if (goadBarsOpportunity(enemy, characterId)) {
      continue;
    }
    // "A charmed creature can't attack the charmer" (SRD 5.1, Charmed): an
    // opportunity attack is an attack, and a bandit the bard charmed struck
    // the bard as the bard stepped away.
    if (charmedBy(enemy.conditions, enemy.conditionMeta, characterId)) {
      continue;
    }
    const token = getTokenByRef(map.id, enemy.id);
    if (!token) {
      continue;
    }
    // An opportunity attack is a melee attack: the block's first melee
    // attack, at its reach. A creature with only a bow makes none.
    const weapon = opportunityWeapon(enemy.stats);
    if (!weapon) {
      continue;
    }
    const { reachTiles: reach } = weapon;
    // Enlarge/Reduce on the creature: its weapon grew or shrank with it
    // (enemy-hit.ts sizedAttack), as on its own turn.
    const sized = sizedAttack(weapon.attack, enemy.conditions);
    const attack = sized.attack;
    const leftFrom = leavesReachAt(steps, token, reach, enemyFootprint(enemy), characterFootprint(characterId));

    // A wall between them is total cover (attack-spatial.ts reachWalled).
    if (!leftFrom || reachWalled(encounter.id, enemy.id, characterId, leftFrom)) {
      continue;
    }

    const sheet = getSheetById(characterId);
    if (!sheet || sheet.currentHp <= 0) {
      break;
    }
    if (unseenBy(encounter.id, { ...enemy, senses: enemySenses(enemy) }, sheet, leftFrom)) {
      continue;
    }
    // Mobile (and Skirmisher): a creature they attacked in melee this turn
    // makes no opportunity attack against them (pc-attack-spend.ts marks it).
    const moverBudget = budgetFor(encounter, characterId, 1);
    if (moverBudget?.oncePerTurn.includes(`${MOBILE_ATTACKED}${enemy.id}`)) {
      notes.push(`${shownName(encounter.id, enemy.id, enemy.displayName)} gets no opportunity attack on ${sheet.name}: ${evadesOpportunityAttacksAfterMelee(sheet) ?? "Mobile"} (attacked in melee this turn).`);
      continue;
    }
    // Only a creature it can see provokes it: in the dark, with no
    // darkvision and no light, the leaver slips away (attack-light.ts).
    const sight = opportunitySight({ campaignId: campaign.id, encounterId: encounter.id, enemy, sheet, enemyReacts: true, moverAt: leftFrom });
    if (sight && !sight.attackerSees) {
      continue;
    }
    // An answer still waiting on the reaction to an earlier hit lands before
    // this attack (retort-wait.ts): the moment to turn that hit has passed,
    // and a creature it slays makes no opportunity attack. The fight is read
    // again for what the landing changed; it stays open for the GM's next
    // turn, as a fall to an opportunity attack leaves it.
    const landedFirst = landWaits(campaign, null, { holdVictory: true });
    if (landedFirst.length) {
      notes.push(...landedFirst);
      Object.assign(encounter, getActiveEncounter(campaign.id) ?? encounter);
      const now = getEnemy(enemy.id);
      if (!now || now.status !== "alive" || now.currentHp <= 0) {
        continue;
      }
    }
    // The reaction is spent whether or not the swing lands. Read from the
    // stored row: a swing before this one may have cost the leaver theirs (a
    // companion's Flash of Genius on the save to keep concentrating).
    encounter.reactionsUsed = [...(getActiveEncounter(campaign.id)?.reactionsUsed ?? encounter.reactionsUsed), enemy.id];
    saveEncounter(encounter);
    // Magic Weapons, or a blow the block prints as magical ("magical
    // bludgeoning"), as enemy_attack reads it.
    const magical = hasTrait(enemy.stats, "magicWeapons") || attack.magical === true;
    // Sanctuary and Among the Dead lose the attack; the subclass wards, the
    // flank where they stood, Adamantine Armor, Heavy Armor Master shape it
    // (opportunity-wards.ts), as on its own turn.
    const wards = opportunityWards(campaign, encounter.id, enemy, sheet, leftFrom, magical);
    if (wards.lost) {
      notes.push(`${shownName(encounter.id, enemy.id, enemy.displayName)} gets no opportunity attack on ${sheet.name}: ${wards.lost}`);
      continue;
    }

    // An attack roll like any other: both sides' conditions decide it. Its
    // fear weighs only with the source in sight, and the leaver's Dodge
    // only against an attacker they can see (attack-light.ts), as on
    // enemy_attack: an opportunity attack read neither.
    const context = attackContext({
      ...attackSenses(encounter.id, { refId: enemy.id, senses: enemySenses(enemy) }, { refId: sheet.id, senses: characterSenses(sheet), at: leftFrom }),
      attackerConditions: fearAsRolled(encounter.id, enemy.id, enemy.conditions, enemy.conditionMeta),
      targetConditions: withLiveDodge(conditionsOf(sheet)),
      melee: true,
      adjacent: reach <= 1,
      requested: "none",
      targetSeesAttacker: sight?.targetSees !== false,
      targetAlert: holdsFeat(sheet, "Alert"),
    });
    const light = lightOnAttack(sight, { attacker: enemy.displayName, target: sheet.name });
    const own = enemyOpportunityRiders(campaign.id, enemy, attack);
    // Pack Tactics, as on its own turn (enemy-swing-odds.ts): an ally of the
    // creature, up and able, within 5 feet of the leaver where it left the
    // reach (SRD 5.1). The reaction's swing never read it, so a wolf beside
    // its packmate struck a fleeing hero on one die.
    const pack = hasTrait(enemy.stats, "packTactics") && allyBeside(encounter.id, { kind: "enemy", id: enemy.id }, sheet.id, leftFrom);
    // Escape the Horde (a Hunter ranger's Defensive Tactics): opportunity
    // attacks against them are made at disadvantage.
    const escapes = holdsFeature(sheet, "Escape the Horde");
    // Totem Spirit (Eagle): opportunity attacks against the raging barbarian
    // are made at disadvantage.
    const eagle = activeAuthored(sheet, "oa_disadv").length > 0;
    // An active effect on its attack and damage rolls (set_effect).
    const attackEffect = effectOutcome(campaign.id, { kind: "enemy", id: enemy.id }, "attack");
    const damageEffect = effectOutcome(campaign.id, { kind: "enemy", id: enemy.id }, "damage").bonus;
    // Chill Touch's dread, Bestow Curse at its caster, a goad, and Elusive's
    // "no attack roll against you has advantage", read as on its own turn
    // (enemy-swing-odds.ts targetSwingMarks). It strikes from beside them.
    const marks = targetSwingMarks(enemy, sheet, conditionsOf(sheet), 1);
    // Under the water, as on enemy_attack (underwater.ts).
    const underwater = underwaterOpportunity(campaign.id, enemy.id, { weapon: attack.name, base: weaponNamed(attack.name)?.name, swims: swimsFrom(enemy.stats.speed) });
    const odds: Advantage[] = [
      ...context.sources,
      ...light.sources,
      ...(escapes || underwater.disadvantage ? ["disadvantage" as const] : []),
      ...(eagle ? ["disadvantage" as const] : []),
      ...(attackEffect.advantage ? ["advantage" as const] : []),
      ...(attackEffect.disadvantage ? ["disadvantage" as const] : []),
      ...(pack ? ["advantage" as const] : []),
      ...marks.sources,
      ...own.sources,
      ...wards.sources,
    ];
    const advantage = mergeAdvantage(marks.elusive ? odds.filter((source) => source !== "advantage") : odds);
    // Cover where they stood as it swung (SRD 5.1, Cover), as enemy_attack
    // adds it: another hero between them and a 10-foot reach gives half.
    const cover = coverFor(encounter.id, enemy.id, sheet.id, leftFrom);
    const targetAc = acWithEffects(campaign.id, sheet, enemy) + cover;
    const hitOutcome = rollExpression(`${d20Expression(attack.toHit + attackEffect.bonus, advantage)}${own.riders.diceSuffix}`, undefined, {
      purpose: { roller: "enemy", kind: "attack", who: enemy.displayName },
    });
    spendEnemyRiders(enemy, own.riders);
    givenAway(enemy.id, BY_ATTACK);
    const hitRoll = recordRoll({
      campaignId: campaign.id,
      characterId: null,
      requestedBy: "dm",
      kind: "attack",
      parts: actionParts(attack, sheetTarget(sheet), "opportunity"),
      advantage,
      result: hitOutcome,
      attacker: { kind: "enemy", id: enemy.id, name: enemy.displayName },
      home: "line",
      // Thrown here, on the server's dice.
      landing: null,
    });
    // Mirror Image: a duplicate may take the attack instead (spell-defenses.ts).
    const decoy = opportunityDecoy(campaign.id, sheet.id, hitOutcome.total, enemy);
    if (decoy) {
      cards.set(notes.length, strikeCards([hitRoll.id]));
      notes.push(`${shownName(encounter.id, enemy.id, enemy.displayName)} takes an opportunity attack as ${sheet.name} pulls away: ${decoy}.`);
      continue;
    }
    const pair = hitRoll.visibility === "public" ? captureOpportunityFx(campaign, enemy.id, sheet.id, leftFrom) : undefined;
    const show = (hit: boolean, crit = false, damage?: number) => {
      if (!pair) return;
      const fx = planAttackFx({ ...pair, hit, crit, fumble: hitOutcome.crit === "nat1", damage, damageType: attack.type });
      if (fx) publishFx(campaign.id, { ...fx, ...pair });
    };
    const adjudicated = adjudicateHit(hitOutcome.total, hitOutcome.crit, targetAc);
    if (!adjudicated.hit) {
      show(false);
      cards.set(notes.length, strikeCards([hitRoll.id]));
      notes.push(
        `${shownName(encounter.id, enemy.id, enemy.displayName)} takes an opportunity attack as ${sheet.name} pulls away and misses (${hitOutcome.total} vs AC ${targetAc}).`,
      );
      continue;
    }
    // The reactions to the hit, before its damage is rolled (reaction-at-hit.ts),
    // where a GM's call walks the leaver: one their own player drags across the
    // board has no call to stop, and the hit is answered after it lands.
    const onCall = heldCallTurn();
    const met = onCall
      ? reactionsAtHit({
          campaign,
          turn: onCall,
          encounter,
          struck: sheet,
          attacker: { kind: "enemy", id: enemy.id, name: enemy.displayName },
          attack: attack.name,
          used: actionUsed(attack),
          note: "opportunity",
          type: attack.type,
          ranged: false,
          flags: wards.flags,
          roll: { outcome: hitOutcome, vsAc: targetAc, advantage, crit: (adjudicated.crit || context.autoCrit) && !wards.noCrit, critOnTwenty: !wards.noCrit && !context.autoCrit },
          swing: 0,
        })
      : null;
    const took = () => (met?.told ?? []).map((entry) => ` ${entry.by} used ${entry.reaction}: ${entry.outcome}.`).join("");
    // As the reaction left them: Shield raised, a slot spent.
    const struck = getSheetById(sheet.id) ?? sheet;
    const acNow = met ? acWithEffects(campaign.id, struck, enemy) + cover : targetAc;
    if (met && !met.hit) {
      show(false);
      cards.set(notes.length, strikeCards([hitRoll.id]));
      notes.push(`${shownName(encounter.id, enemy.id, enemy.displayName)} takes an opportunity attack as ${sheet.name} pulls away, and ${met.told.map((entry) => `${entry.by}'s ${entry.reaction}`).join(" and ")} turns it aside (${hitOutcome.total} to hit).`);
      continue;
    }
    const crit = met ? met.crit : (adjudicated.crit || context.autoCrit) && !wards.noCrit;
    const twenty = met?.log.roll ? met.log.roll.natural === 20 : adjudicated.crit;

    const rolledDamage = crit
      ? critDamageExpression(attack.damage, 0, {
          powerfulCritical: campaign.gameSettings.variantRules.powerfulCritical,
          multiplyNumeric: campaign.gameSettings.variantRules.criticalDamageMods,
        })
      : attack.damage;
    const damageOutcome = rollExpression(
      damageEffect > 0 ? `${rolledDamage}+${damageEffect}` : damageEffect < 0 ? `${rolledDamage}-${-damageEffect}` : rolledDamage,
      undefined,
      { purpose: { roller: "enemy", kind: "damage", who: enemy.displayName } },
    );
    const damageRoll = recordRoll({
      campaignId: campaign.id,
      characterId: null,
      requestedBy: "dm",
      kind: "damage",
      parts: actionParts(attack, sheetTarget(sheet), "opportunity"),
      result: damageOutcome,
      attacker: { kind: "enemy", id: enemy.id, name: enemy.displayName },
      home: "line",
      // Thrown here, on the server's dice.
      landing: null,
    });
    // What the blow goes on to roll on its short turn, for the line.
    const onTurn: string[] = [];

    // Kept so a reaction can answer the hit (src/lib/dm/last-hit.ts).
    const hitLog = openLastHit(campaign.id, sheet.id);
    // The same hit as enemy_attack lands (enemy-attack.ts): each damage type
    // meets the target's resistances on its own, Magic Weapons make the blow
    // magical, Ray of Enfeeblement halves it, and the rider the attack
    // prints (a save or be knocked prone, poison, a grapple) is resolved.
    // Damage like any other (src/lib/dm/pc-damage.ts): resistances, temporary
    // hit points, a beast form's pool first, Relentless Endurance, the rage
    // ending at 0, the death engine, and the concentration save.
    const blow = blowByType(attack, damageOutcome, crit);
    const warded = opportunityBlow(encounter.id, enemy, sheet, wards, enfeebledBlow(enemy, attack, false, Math.max(sized.floor, blow.amount)));
    // What a reaction to the hit takes off the blow before it lands.
    const rolled = met ? met.landed({ amount: warded.amount, type: blow.type, parts: blow.parts ? scaledParts(blow.parts, warded.amount) : undefined }) : warded.amount;
    // The blow without its critical dice when the natural 20 alone made it one,
    // for a reaction that rolls the attack again (last-hit.ts plainOfReroll).
    const plainRoll = crit && twenty && !context.autoCrit
      ? ordinaryOfCritical(damageOutcome, damageEffect > 0 ? `${attack.damage}+${damageEffect}` : damageEffect < 0 ? `${attack.damage}-${-damageEffect}` : attack.damage, { multiplyNumeric: campaign.gameSettings.variantRules.criticalDamageMods })
      : null;
    const plainBlow = plainRoll ? blowByType(attack, plainRoll, false) : null;
    const plainRaw = plainBlow ? enfeebledBlow(enemy, attack, false, Math.max(0, plainBlow.amount)) : 0;
    const plain = plainBlow ? { raw: plainRaw, ...(plainBlow.parts ? { parts: scaledParts(plainBlow.parts, plainRaw) } : {}) } : undefined;
    const { landed, onHit, answered, psychicBack, laid, waits } = withOpportunityTurn(campaign.id, (turn) => {
      const hitSheets = listSheets(campaign.id);
      const hitSheetsById = new Map(hitSheets.map((entry) => [entry.id, entry]));
      const applied: Record<string, unknown> =
        rolled > 0
          ? applyPcDamage(campaign, turn.id, getSheetById(sheet.id) ?? struck, {
              amount: rolled,
              ...(blow.type ? { type: blow.type } : {}),
              ...(blow.parts ? { parts: scaledParts(blow.parts, rolled) } : {}),
              ...wards.flags,
              crit,
              reason: `opportunity attack from ${enemy.displayName}`,
            })
          : {};
      // An opportunity attack is a melee attack (SRD 5.1), met by every answer
      // enemy_attack's blow meets (enemy-attack.ts): Thought Shield's psychic
      // as the damage lands, then Fire Shield, Holy Aura and Armor of Agathys,
      // which reads the temporary hit points held as the blow landed. Called
      // without them, the frost never bit here, and its line never reached
      // the GM. Each kept with the swing, so a Shield that turns it into a
      // miss takes it back (spell-retort.ts measureRetort).
      // An answer that would slay it waits on a reaction that could still
      // turn this swing into a miss (retort-wait.ts).
      const waits = reactionCouldTurn(campaign.id, sheet, { total: met?.log.roll?.total ?? hitOutcome.total, natural20: twenty, vsAc: acNow, melee: true, attackerId: enemy.id, asked: met?.log.asked });
      const psychicBack = measureRetort(enemy.id, () => (rolled > 0 ? thoughtShieldBack(campaign, turn, sheet, enemy.id, { amount: rolled, type: blow.type, parts: blow.parts ? scaledParts(blow.parts, rolled) : undefined, flags: magical ? { magical: true } : {} }, hitSheets, hitSheetsById, waits) : {}), (back) => (back.thoughtShield && !back.waiting ? ["Thought Shield"] : []));
      const unridden = getSheetById(sheet.id);
      const grips = attack.onHit?.swallow ? gripsHeldBy(campaign.id, sheet.id) : null;
      const rider = resolveOnHit(campaign, turn, enemy, attack, sheet.id, { sheets: hitSheets, sheetsById: hitSheetsById });
      // What the rider laid on them, kept with the swing (enemy-attack.ts).
      const ridden = getSheetById(sheet.id);
      const own = Array.isArray(rider?.riderCondition) ? (rider.riderCondition as string[]) : [];
      const laid = unridden && ridden ? (rider?.swallowed ? swallowMark(campaign.id, unridden, ridden, sheet.id, grips, own) : riderMarkOf(unridden, ridden, own)) : null;
      const answered = measureRetort(enemy.id, () => spellRetort(campaign, turn, enemy, sheet.id, true, reach <= 1, hitSheets, hitSheetsById, sheet.tempHp ?? 0, waits), (out) => out.by, (out) => out.shares);
      return { landed: applied, onHit: rider, answered, psychicBack, laid, waits };
    }, onTurn);
    const dealt = typeof landed.damageApplied === "number" ? landed.damageApplied : rolled;
    show(true, crit, damageRoll.visibility === "public" ? dealt : undefined);
    const updated = getSheetById(sheet.id);
    // A critical's normal figure, for Sentinel at Death's Door (last-hit.ts).
    const normalRoll = crit
      ? ordinaryOfCritical(damageOutcome, damageEffect > 0 ? `${attack.damage}+${damageEffect}` : damageEffect < 0 ? `${attack.damage}-${-damageEffect}` : attack.damage, { multiplyNumeric: campaign.gameSettings.variantRules.criticalDamageMods })
      : null;
    const normalBlow = normalRoll ? blowByType(attack, normalRoll, false) : null;
    const normalRaw = normalBlow ? enfeebledBlow(enemy, attack, false, Math.max(0, normalBlow.amount)) : 0;
    const normal = normalBlow ? { raw: normalRaw, type: normalBlow.type ?? "", ...(normalBlow.parts ? { parts: scaledParts(normalBlow.parts, normalRaw) } : {}), from: warded.amount } : undefined;
    hitLog.swing(hitOutcome, acNow, { hit: true, crit, raw: rolled, advantage, ...(blow.type ? { type: blow.type } : {}), ...(blow.parts ? { parts: scaledParts(blow.parts, rolled) } : {}), ...(plain ? { plain } : {}), ...(normal ? { normal } : {}), flags: wards.flags, ...(met ? { met: met.log } : {}) });
    hitLog.retort(joinRetorts(psychicBack.retort, answered.retort));
    hitLog.laid(laid);
    hitLog.waiting([...(psychicBack.result.waiting ? [psychicBack.result.waiting] : []), ...answered.result.waiting]);
    hitLog.close({ attacker: { kind: "enemy", id: enemy.id, name: enemy.displayName }, attack: `${attack.name} (opportunity attack)`, used: actionUsed(attack), note: "opportunity", type: attack.type, ranged: false });
    // A feature's retaliation for a melee hit (Flames of Phlegethos, a
    // retaliate row), as enemy_attack's attack meets it.
    const retaliationWaits = waits ? ([] as WaitingAnswer[]) : undefined;
    const retaliation = measureRetort(enemy.id, () => authoredAfterHit(campaign, { encounter, attacker: enemy, target: sheet, dealt: rolled, ranged: false, attackName: attack.name, waiting: retaliationWaits }), (lines) => (lines.length > (retaliationWaits?.length ?? 0) ? ["A retaliation"] : []));
    hitLog.afterHit(retaliation.retort);
    hitLog.afterWaiting(retaliationWaits);
    const answers = [psychicBack.result.thoughtShield, answered.result.line, ...retaliation.result].filter((line): line is string => Boolean(line));
    if (updated && updated.currentHp <= 0 && !updated.wildShape) {
      downed = true;
      downedAt = leftFrom;
    }
    const byType = Array.isArray(landed.damageByType) ? ` (${(landed.damageByType as string[]).join(", ")})` : typeof landed.resistance === "string" ? ` (${landed.resistance})` : "";
    const riderNote = `${Array.isArray(onHit?.riderCondition) ? ` ${sheet.name} is ${(onHit.riderCondition as string[]).join(" and ")}.` : ""}${[...wards.notes, ...warded.notes].map((line) => ` ${line}.`).join("")}`;
    cards.set(notes.length, strikeCards([hitRoll.id, damageRoll.id], onTurn));
    notes.push(
      `${shownName(encounter.id, enemy.id, enemy.displayName)} takes an opportunity attack as ${sheet.name} pulls away: ${
        crit ? "a critical hit for " : "hit for "
      }${rolled} damage${byType}.${took()}${riderNote}${answers.length ? ` ${answers.join(" ")}` : ""}`,
    );
    if (downed) {
      break;
    }
  }

  notes.forEach((note, index) => tableNote(campaign, note, cards.get(index)));
  // A pet walking with them provokes too, from a creature whose reaction is
  // still in hand (opportunity-pets.ts).
  if (!downed) {
    notes.push(...strikePetsOnWalk(campaign, characterId, steps));
  }
  // The characters of the other side strike too: a party member as a
  // turncoat walks off, a turncoat as a party member does. They post their
  // own lines.
  if (!downed) {
    const struck = resolvePcOpportunityAttacks(campaign, characterId, from, to, path);
    notes.push(...struck);
    const mover = getSheetById(characterId);
    if (struck.length && mover && mover.currentHp <= 0 && !mover.wildShape) {
      downed = true;
      downedAt = steps[steps.length - 1];
    }
  }
  return { notes, downed, ...(downedAt ? { downedAt } : {}) };
}

function stokeRage(sheet: NonNullable<ReturnType<typeof getSheetById>>) {
  const ragingAs = sheet.conditions.find((entry) => entry.trim().toLowerCase() === RAGING);
  if (!ragingAs) {
    return;
  }
  const meta = sheet.conditionMeta as ConditionMetaMap;
  patchSheet(sheet.id, {
    conditionMeta: { ...meta, [ragingAs]: { ...meta[ragingAs], stoked: true } },
  });
}

// The other side of the same rule: a creature that walks out of a
// character's reach eats a melee attack from them. Fires wherever an enemy
// walks (the DM's move_token and the approach enemy_attack makes), and for a
// character walking away from characters of the other side (a turncoat and
// the party, src/lib/dm/combatant.ts); spends the character's reaction out
// of the same list the enemy side uses. `enemyId` is the walker: an enemy
// row, or a character seen as a foe (sheet-foe.ts). Enemies of the other
// side strike an enemy walker as well (opportunity-sides.ts).
export function resolvePcOpportunityAttacks(
  campaign: Campaign,
  enemyId: string,
  from: XY,
  to: XY,
  path?: XY[],
  // The walker Disengaged: its walk draws nobody's swing but a Sentinel's
  // (src/lib/srd/feat-moves.ts). Every caller passes it rather than skipping
  // this door, or the Sentinel is skipped with everyone else.
  disengaged = false,
  // Who strikes a walker that Disengaged besides a Sentinel: Picket Stance
  // answers it all the same (src/lib/dm/genre-b-mystery-enforcer.ts).
  alsoStrikesDisengaged?: (sheet: CharacterSheet) => boolean,
): string[] {
  return resolvePcOpportunityWalk(campaign, enemyId, from, to, path, disengaged, alsoStrikesDisengaged).notes;
}

// The same swings, and where the walk ends when one of them ends it: a hit
// that leaves the walker's speed at 0 (Sentinel, Hold the Line) or drops it.
// The swings are taken in the order the walk meets them, so a character
// whose reach the walker never gets to once stopped makes none, and
// `stoppedAt` is the square the stopping swing was taken on (the last one
// inside the reach it was leaving). move_token lands the walker there.
export function resolvePcOpportunityWalk(
  campaign: Campaign,
  enemyId: string,
  from: XY,
  to: XY,
  path?: XY[],
  disengaged = false,
  alsoStrikesDisengaged?: (sheet: CharacterSheet) => boolean,
  // The walker's space at each step, for a walk it changes size on: a rider
  // getting on or off its mount (enemy-mounting.ts).
  spaces?: readonly Footprint[],
): { notes: string[]; stoppedAt?: XY } {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter) {
    return { notes: [] };
  }
  const map = getBattleMapForEncounter(encounter.id);
  if (!map) {
    return { notes: [] };
  }
  // SRD 5.1, Opportunity Attacks: "when a hostile creature that you can see
  // moves out of your reach". A creature the GM keeps off the board is one
  // no character sees, so it provokes nothing; the GM shows it to let it.
  if (hiddenNow(encounter.id).has(enemyId) || fliesBy(map.id, enemyId)) {
    return { notes: [] };
  }
  const steps = [from, ...(path?.length ? path : [to])];
  const notes: string[] = [];
  // The cards of each swing's line, by the line's place in `notes`.
  const cards = new Map<number, string[]>();
  // The walker's size: an ogre leaves a reach when its last square does.
  const moverFootprint: MoverSpace = spaces ?? enemyFootprint(getFoe(enemyId));
  const moverKind = getEnemy(enemyId) ? "enemy" : "sheet";
  const moverSide = sideOf(encounter, moverKind, enemyId);
  // Whether the walk can go no further: dropped, or its speed at 0.
  const walkEnds = () => {
    const foe = getFoe(enemyId);
    // Down at 0 is as far as it goes, a troll that will rise included.
    if (!foe || foe.status !== "alive" || foe.currentHp <= 0) {
      return true;
    }
    return !isSheetFoe(foe) && enemySpeedTiles(foe) === 0;
  };
  const endedBefore = walkEnds();

  // Who has the walker in reach somewhere on the walk, and the square it is
  // on as they swing, in the order the walk meets those squares.
  const reaches: Array<{ id: string; resolved: ResolvedWeapon | null; natural: AttackProfile | null; token: XY; reachTiles: number; moverAt: XY; step: number; trigger: OpportunityTrigger }> = [];
  for (const stale of listSheets(campaign.id)) {
    const sheet = getSheetById(stale.id) ?? stale;
    if (sheet.id === enemyId || sideOf(encounter, "sheet", sheet.id, sheet) === moverSide) {
      continue;
    }
    if (disengaged && !strikesTheDisengaged(sheet) && !alsoStrikesDisengaged?.(sheet)) {
      continue;
    }
    // Nor the charmer: a hero under its charm is not offered the swing.
    if (charmedBy(sheet.conditions, sheet.conditionMeta, enemyId)) {
      continue;
    }
    const token = getTokenByRef(map.id, sheet.id);
    if (!token) {
      continue;
    }
    // A beast form or a summoned creature swings its own natural attack
    // (opportunity-natural.ts); a form with no melee attack swings nothing.
    const shaped = naturalOpportunity(sheet);
    const natural = shaped?.profile ?? null;
    const resolved = shaped ? null : opportunityWeaponFor(sheet);
    if (shaped ? !natural : !resolved) {
      continue;
    }
    const profile = natural ?? weaponAttackProfile(computeSheetDerived(sheet), sheet.proficiencies.weapons, resolved!, {
      riders: combatRiders(sheet),
      martialArts: martialArtsApplies(sheet),
    });
    if (profile.ranged) {
      continue;
    }
    // A wall between is total cover: no swing through it (attack-spatial.ts).
    const clear = (at: XY | null) => (at && reachWalled(encounter.id, sheet.id, enemyId, at) ? null : at);
    // A rider's reach is measured from the mount's space (issue 1055).
    const mine = characterFootprint(sheet.id);
    // Polearm Master: a creature entering the polearm's reach provokes too.
    const entering = polearmReachOpportunity(sheet, resolved?.srd?.name) ? clear(entersReachAt(steps, token, profile.reachTiles, mine, moverFootprint)) : null;
    // Hold the Line (Cavalier 10): a creature that moves 5 feet or more while
    // within the reach provokes too.
    const within = holdsFeature(sheet, "Hold the Line") ? clear(movesWithinReachAt(steps, token, profile.reachTiles, mine, moverFootprint)) : null;
    // Manifest Echo: a creature that moves 5 feet or more away from the echo
    // while within 5 feet of it provokes "as if you were in the echo's space"
    // (mt-fb-echo.ts).
    const fromEcho = echoTokens(map.id, sheet.id).map((echo) => leavesReachAt(steps, echo, 1, 1, moverFootprint)).find((left) => left !== null) ?? null;
    // Where the walker is as the swing is made: the tile it left the reach
    // from, the one it entered the polearm's reach at, the one it stepped to
    // inside the reach, or the one it left the echo's side from.
    const leaving = clear(leavesReachAt(steps, token, profile.reachTiles, mine, moverFootprint));
    const moverAt = leaving ?? entering ?? within ?? fromEcho;
    if (!moverAt) {
      continue;
    }
    // Which of them it is, in the words the player is asked in (opportunity-ask-logic.ts).
    const trigger: OpportunityTrigger = leaving ? "leaves" : entering ? "enters" : within ? "within" : "echo";
    const step = steps.findIndex((entry) => entry.x === moverAt.x && entry.y === moverAt.y);
    reaches.push({ id: sheet.id, resolved, natural, token, reachTiles: profile.reachTiles, moverAt, step: step < 0 ? steps.length : step, trigger });
  }
  reaches.sort((a, b) => a.step - b.step);

  let stoppedAt: XY | undefined;
  let stopStep = Infinity;
  for (const reach of reaches) {
    // Stopped, it never reaches the squares further on.
    if (reach.step > stopStep) {
      break;
    }
    const sheet = getSheetById(reach.id);
    if (!sheet) {
      continue;
    }
    if (
      !canAct({ sheet, encounter, kind: "reaction", actingId: enemyId }).ok ||
      conditionBlocksReactions(sheet.conditions)
    ) {
      continue;
    }
    // Vigilant Defender: a reaction for each other creature's turn
    // (src/lib/srd/authored-effects-more.ts).
    const reactionKey = opportunityReactionKey(sheet, sheet.id, enemyId);
    if (encounter.reactionsUsed.includes(reactionKey)) {
      continue;
    }
    const { moverAt, resolved, natural } = reach;
    const enemy = getFoe(enemyId);
    if (!enemy || enemy.status !== "alive" || enemy.currentHp <= 0) {
      break;
    }
    if (unseenBy(encounter.id, { ...sheet, senses: characterSenses(sheet) }, enemy, moverAt)) {
      continue;
    }
    // Only a creature they can see provokes it (attack-light.ts).
    const sight = opportunitySight({ campaignId: campaign.id, encounterId: encounter.id, enemy, sheet, enemyReacts: false, moverAt });
    if (sight && !sight.attackerSees) {
      continue;
    }
    const stops = () => {
      if (!stoppedAt && !endedBefore && walkEnds()) {
        stoppedAt = moverAt;
        stopStep = reach.step;
      }
    };
    const walker = shownName(encounter.id, enemy.id, enemy.displayName);
    // A mount with a rider on its back: "the attacker can target you or the
    // mount" (SRD 5.1, Mounted Combat). The card offers both by name (issue
    // 1055, ruling 5), and a swing nobody is asked about is at the mount, the
    // creature whose move provoked it.
    const carried = moverKind === "enemy" ? riderOf(listEnemies(encounter.id), enemyId) : null;
    const rider = carried && carried.status === "alive" && !hiddenNow(encounter.id).has(carried.id) ? carried : null;
    const pair = rider ? { rider: { id: rider.id, name: shownName(encounter.id, rider.id, rider.displayName) } } : {};
    // War Caster's spell at a pair is aimed at one of the two as well, so the
    // card asks before the cast; at one creature it is cast with nobody
    // asked, as it was.
    const spell = rider ? opportunitySpellNow(encounter, sheet) : null;
    const aimed = spell
      ? opportunityAnswer(campaign, sheet, { walkerId: enemyId, walker, weapon: natural?.weapon ?? resolved?.displayName ?? "", spell, trigger: reach.trigger, ...pair })
      : null;
    if (aimed && !aimed.strike) {
      notes.push(letGoNote(sheet.name, walker));
      continue;
    }
    const castAt = rider && aimed?.targetId === rider.id ? rider : enemy;
    // War Caster: the spell they named is cast in the swing's place, null
    // when the weapon swings after all (src/lib/dm/ar-wbf-feat-warcaster.ts).
    const cast = warCasterOpportunity({ campaign, encounter, sheet, enemy: castAt, at: leavesReachAt(steps, reach.token, reach.reachTiles, characterFootprint(sheet.id), moverFootprint), reactionKey });
    if (cast) {
      notes.push(aimed?.timedOut ? timedOutNote(sheet.name, cast.note) : cast.note);
      stops();
      // A rider the spell dropped leaves its mount walking on.
      if (cast.dropped && castAt === enemy) {
        break;
      }
      continue;
    }
    // The swing is theirs to take or let go (opportunity-ask.ts): a player at
    // the table is asked here, after every check that could rule it out, so
    // the card never asks about a swing that could not be made. Let go, it
    // spends nothing and the walk goes on. A player already asked where the
    // spell should go, whose spell could not be cast after all, swings at the
    // one they chose.
    // A paladin's card offers Divine Smite too (opportunity-strike.ts).
    const smiteSlot = natural ? null : opportunitySmiteSlot(sheet);
    const answer = aimed ?? opportunityAnswer(campaign, sheet, {
      walkerId: enemyId,
      walker,
      weapon: natural?.weapon ?? resolved?.displayName ?? "",
      trigger: reach.trigger,
      ...(smiteSlot ? { smiteSlot } : {}),
      ...pair,
    });
    const struck = rider && answer?.targetId === rider.id ? rider : enemy;
    if (answer && !answer.strike) {
      notes.push(letGoNote(sheet.name, walker));
      continue;
    }
    encounter.reactionsUsed = [...encounter.reactionsUsed, reactionKey];
    saveEncounter(encounter);
    // SRD 5.1, Rage: an attack on a hostile creature since the barbarian's
    // last turn keeps the rage going, and this swing is one, hit or miss.
    // The turn budget only knows the barbarian's own turn, so the rage is
    // marked the way an off-turn pc_attack marks it (condition-tick.ts
    // endTurnRage reads the mark).
    stokeRage(sheet);

    // The swing itself, with everything their attack carries
    // (src/lib/dm/opportunity-strike.ts).
    const { note, dropped, rollIds } = pcOpportunitySwing({
      campaign,
      encounter,
      sheet,
      enemy: struck,
      resolved,
      natural,
      adjacent: reach.reachTiles <= 1,
      targetConditions: withLiveDodge(struck.conditions),
      moverAt,
      ...(answer?.smite && smiteSlot ? { smiteSlot } : {}),
    });
    cards.set(notes.length, rollIds);
    notes.push(answer?.timedOut ? timedOutNote(sheet.name, note) : note);
    stops();
    // A rider struck down leaves its mount walking, and the next reach on
    // the walk still has the mount to swing at.
    if (dropped && struck === enemy) {
      break;
    }
  }

  notes.forEach((note, index) => tableNote(campaign, note, cards.get(index)));
  // A creature the party dominates walking away from its old allies: they
  // strike it as it goes (opportunity-sides.ts posts its own lines), over
  // the squares it walked.
  if (moverKind === "enemy" && !disengaged) {
    notes.push(...enemiesStrikeWalker(campaign.id, enemyId, Number.isFinite(stopStep) ? steps.slice(0, stopStep + 1) : steps, moverFootprint));
  }
  return { notes, ...(stoppedAt ? { stoppedAt } : {}) };
}
