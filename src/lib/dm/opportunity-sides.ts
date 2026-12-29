// Opportunity attacks between two stat-block creatures (issue 503, Phase 6):
// a creature the party dominates walks away from the goblins it fought
// beside, and they strike it as it goes. The other directions are in
// opportunity.ts (characters and enemies, a turncoat and the party).
//
// Each reacting creature makes the opportunity attack its block makes
// (enemy-profile.ts opportunityWeapon), once, spending its reaction: an
// attack roll against the walker's Armor Class with both sides' conditions,
// and the damage through landCreatureBlow, the fight left open for the next
// turn to end (holdVictory, as every opportunity attack leaves it). It
// carries what the same swing at a character carries (opportunity.ts):
// Pack Tactics and the Flanking variant on the square the walker left from,
// a spell on the reactor (Bless, Bane), exhaustion, sunlight, an active
// effect, Magic Weapons against a resistance to nonmagical blows,
// Enlarge/Reduce, Ray of Enfeeblement, and the rider its attack prints. It read conditions alone,
// so a wolf's bite at a dominated goblin walking off its packmate rolled one
// d20 and never knocked it down.

import { getCampaignById } from "@/lib/db/campaigns";
import { getActiveEncounter, getEnemy, listEnemies, saveEncounter, type EncounterEnemy } from "@/lib/db/encounters";
import { getBattleMapForEncounter, getTokenByRef } from "@/lib/db/battle-maps";
import { insertCampaignMessage } from "@/lib/db/messages";
import { recordRoll } from "@/lib/dm/roll-record";
import { listSheets } from "@/lib/db/sheets";
import { enemyFootprint } from "@/lib/battlemap/footprint";
import { d20Expression, rollExpression } from "@/lib/dice";
import { publishWithSeq } from "@/lib/events";
import { actionParts, foeTarget } from "@/lib/roll-parts";
import { enemyAcWithEffects } from "@/lib/dm/ac-effects";
import { attackerUnseen, tryParry } from "@/lib/dm/enemy-reactions";
import { canEnemyAct } from "@/lib/dm/can-act";
import { nerveBroken, sideOf } from "@/lib/dm/combatant";
import { attackContext, mergeAdvantage, sightBlockedBy } from "@/lib/dm/condition-logic";
import { attackSenses, attackSight, enemySenses, fearAsRolled, sensesReaching } from "@/lib/dm/attack-light";
import { landCreatureBlow } from "@/lib/dm/enemy-blow";
import { blowByType, sizedAttack } from "@/lib/dm/enemy-hit";
import { charmedBy, opportunityWeapon } from "@/lib/dm/enemy-profile";
import { critDamageExpression } from "@/lib/dm/encounter-logic";
import { leavesReachAt, type MoverSpace } from "@/lib/dm/opportunity-reach-logic";
import { conditionBlocksReactions } from "@/lib/srd/condition-effects";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import { enemyOpportunityRiders, strikeCards, withOpportunityTurn } from "@/lib/dm/opportunity-strike";
import { BY_ATTACK, givenAway } from "@/lib/dm/enemy-given-away";
import { enfeebledBlow, spendEnemyRiders } from "@/lib/dm/spell-retort";
import { hasTrait } from "@/lib/dm/monster-abilities";
import { allyBeside } from "@/lib/dm/side-allies";
import { coverFor, enemyFlanks, reachWalled } from "@/lib/dm/attack-spatial";
import { effectOutcome } from "@/lib/dm/effect-tools";
import { resolveRowOnHit } from "@/lib/dm/enemy-hit-rows";

type XY = { x: number; y: number };


// Only a creature the reactor can see provokes it: a blinded reactor, an
// invisible or hidden walker, past the blindsight or truesight that reaches
// it (attack-light.ts sensesReaching, the rule every sight check reads).
// `at`: the tile the walker left the reach from (opportunity-strike.ts
// opportunitySight says why).
function unseenByReactor(encounterId: string, reactor: EncounterEnemy, walker: EncounterEnemy, at: XY): boolean {
  return Boolean(sightBlockedBy(reactor.conditions, walker.conditions, sensesReaching(encounterId, { refId: reactor.id, senses: enemySenses(reactor) }, { refId: walker.id, at })));
}

// The enemies of the other side whose reach the walker (an enemy row) leaves
// strike it; returns the lines it posted. `walkerFootprint` is a size for
// each step when the walker changes size on the way (a rider getting on or
// off a Large mount, enemy-mounting.ts), as the characters' swings read it.
export function enemiesStrikeWalker(campaignId: string, walkerId: string, steps: XY[], walkerFootprint: MoverSpace): string[] {
  const campaign = getCampaignById(campaignId);
  const encounter = getActiveEncounter(campaignId);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  if (!campaign || !encounter || !map) {
    return [];
  }
  const walkerSide = sideOf(encounter, "enemy", walkerId);
  const notes: string[] = [];
  // The cards of each strike's line, by the line's place in `notes`.
  const cards = new Map<number, string[]>();
  for (const reactor of listEnemies(encounter.id)) {
    const walker = getEnemy(walkerId);
    if (!walker || walker.status !== "alive") {
      break;
    }
    if (reactor.id === walkerId || sideOf(encounter, "enemy", reactor.id, reactor) === walkerSide) {
      continue;
    }
    // A creature whose nerve broke swings at nobody who walks away
    // (opportunity.ts).
    if (nerveBroken(encounter, reactor)) {
      continue;
    }
    if (!canEnemyAct({ enemy: reactor, encounter, kind: "reaction" }).ok || conditionBlocksReactions(reactor.conditions)) {
      continue;
    }
    if (encounter.reactionsUsed.includes(reactor.id)) {
      continue;
    }
    // A charmed creature makes no attack at its charmer (SRD 5.1, Charmed).
    if (charmedBy(reactor.conditions, reactor.conditionMeta, walkerId)) {
      continue;
    }
    const token = getTokenByRef(map.id, reactor.id);
    const weapon = opportunityWeapon(reactor.stats);
    const leftFrom = token && weapon ? leavesReachAt(steps, token, weapon.reachTiles, enemyFootprint(reactor), walkerFootprint) : null;
    // A wall between them is total cover (attack-spatial.ts reachWalled).
    if (!weapon || !leftFrom || reachWalled(encounter.id, reactor.id, walker.id, leftFrom) || unseenByReactor(encounter.id, reactor, walker, leftFrom)) {
      continue;
    }
    // Fear only with its source in sight, a Dodge only against an attacker
    // the dodger sees (attack-light.ts), as on every other attack. And only
    // a walker it can see provokes it: in the dark, with no darkvision and
    // no light where the walker was, it slips away, as from a character.
    const sight = attackSight({
      campaignId,
      encounterId: encounter.id,
      attacker: { refId: reactor.id, senses: enemySenses(reactor) },
      target: { refId: walker.id, senses: enemySenses(walker), at: leftFrom },
    });
    if (sight && !sight.attackerSees) {
      continue;
    }
    encounter.reactionsUsed = [...encounter.reactionsUsed, reactor.id];
    saveEncounter(encounter);
    // Enlarge/Reduce on the reactor: its weapon grew or shrank with it
    // (enemy-hit.ts sizedAttack), as on its swing at a character.
    const sized = sizedAttack(weapon.attack, reactor.conditions);
    const attack = sized.attack;
    const context = attackContext({
      ...attackSenses(encounter.id, { refId: reactor.id, senses: enemySenses(reactor) }, { refId: walker.id, senses: enemySenses(walker), at: leftFrom }),
      attackerConditions: fearAsRolled(encounter.id, reactor.id, reactor.conditions, reactor.conditionMeta),
      targetConditions: walker.conditions,
      melee: true,
      adjacent: weapon.reachTiles <= 1,
      requested: "none",
      targetSeesAttacker: sight?.targetSees !== false,
    });
    const own = enemyOpportunityRiders(campaignId, reactor, attack);
    const pack = hasTrait(reactor.stats, "packTactics") && allyBeside(encounter.id, { kind: "enemy", id: reactor.id }, walker.id, leftFrom);
    const flanking = campaign.gameSettings.variantRules.flanking && enemyFlanks(encounter.id, reactor.id, walker.id, leftFrom);
    const effect = effectOutcome(campaignId, { kind: "enemy", id: reactor.id }, "attack");
    const advantage = mergeAdvantage([
      ...context.sources,
      ...own.sources,
      ...(pack || flanking ? ["advantage" as const] : []),
      ...(effect.advantage ? ["advantage" as const] : []),
      ...(effect.disadvantage ? ["disadvantage" as const] : []),
    ]);
    // Cover where the walker stood as it swung (SRD 5.1, Cover).
    const vsAc = enemyAcWithEffects(campaign.id, walker) + coverFor(encounter.id, reactor.id, walker.id, leftFrom);
    const toHit = rollExpression(`${d20Expression(attack.toHit + effect.bonus, advantage)}${own.riders.diceSuffix}`, undefined, { purpose: { roller: "enemy", kind: "attack", who: reactor.displayName } });
    spendEnemyRiders(reactor, own.riders);
    givenAway(reactor.id, BY_ATTACK);
    const parts = actionParts(attack, foeTarget(walker), "opportunity");
    // On the line this strike posts (opportunity-strike.ts strikeCards), and
    // thrown here, on the server's dice.
    const hitRoll = recordRoll({ campaignId, characterId: null, requestedBy: "dm", kind: "attack", parts, advantage, result: toHit, attacker: { kind: "enemy", id: reactor.id, name: reactor.displayName }, home: "line", landing: null });
    const struck = toHit.crit !== "nat1" && (toHit.crit === "nat20" || toHit.total >= vsAc);
    // The walker's Parry or Shield, as on every other door (enemy-reactions.ts).
    const parry = struck && toHit.crit !== "nat20" ? tryParry({ encounter, enemy: walker, total: toHit.total, natural20: false, ac: vsAc, melee: true, attackerUnseen: attackerUnseen(reactor.conditions, walker.conditions, sight) }) : null;
    if (!struck || parry) {
      cards.set(notes.length, strikeCards([hitRoll.id]));
      notes.push(`${reactor.displayName} takes an opportunity attack as ${walker.displayName} pulls away and misses (${toHit.total} vs AC ${vsAc}${parry ? `; ${parry.note}` : ""}).`);
      continue;
    }
    const crit = toHit.crit === "nat20" || context.autoCrit;
    const effectDamage = effectOutcome(campaignId, { kind: "enemy", id: reactor.id }, "damage").bonus;
    const base = effectDamage > 0 ? `${attack.damage}+${effectDamage}` : effectDamage < 0 ? `${attack.damage}-${-effectDamage}` : attack.damage;
    const damage = rollExpression(
      crit
        ? critDamageExpression(base, 0, { powerfulCritical: campaign.gameSettings.variantRules.powerfulCritical, multiplyNumeric: campaign.gameSettings.variantRules.criticalDamageMods })
        : base,
      undefined,
      { purpose: { roller: "enemy", kind: "damage", who: reactor.displayName } },
    );
    const damageRoll = recordRoll({ campaignId, characterId: null, requestedBy: "dm", kind: "damage", parts, result: damage, attacker: { kind: "enemy", id: reactor.id, name: reactor.displayName }, home: "line", landing: null });
    // What the blow goes on to roll on its short turn, for the line.
    const onTurn: string[] = [];
    const blow = blowByType(attack, damage, crit);
    // No floor of 1: a penalty can bring a blow to nothing (SRD 5.1), as on
    // every other door; only Reduce's own "can't reduce below 1" holds one.
    const dealt = enfeebledBlow(reactor, attack, false, Math.max(sized.floor, blow.amount));
    const sheets = listSheets(campaignId);
    const sheetsById = new Map(sheets.map((sheet) => [sheet.id, sheet]));
    const magical = hasTrait(reactor.stats, "magicWeapons") || attack.magical === true;
    const { landed, rider } = withOpportunityTurn(campaignId, (turn) => {
      const hit: Record<string, unknown> = dealt > 0 ? landCreatureBlow({ campaign, turn, encounter, target: walker, dealt, blow, sheets, sheetsById, crit, magical, holdVictory: true }) : {};
      const necrotic = /necrotic/i.test(blow.type ?? attack.type) ? dealt : 0;
      return { landed: hit, rider: hit.dead ? null : resolveRowOnHit(campaign, turn, reactor, attack, walker.id, { sheets, sheetsById, dealt: { total: dealt, necrotic } }) };
    }, onTurn);
    const laid = Array.isArray(rider?.riderCondition) ? ` ${walker.displayName} is ${(rider.riderCondition as string[]).join(" and ")}.` : "";
    cards.set(notes.length, strikeCards([hitRoll.id, damageRoll.id], onTurn));
    notes.push(
      `${reactor.displayName} takes an opportunity attack as ${walker.displayName} pulls away: ${crit ? "a critical hit for " : "hit for "}${dealt} damage${landed.dead ? `, and ${walker.displayName} falls` : ""}.${laid}`,
    );
  }
  notes.forEach((content, index) => {
    const seq = tableNoteSeq(campaignId);
    const message = insertCampaignMessage({ campaignId, seq, authorType: "system", glyph: "cue-battle", content, rollIds: cards.get(index) ?? [] });
    publishWithSeq(campaignId, seq, "message_added", { message });
  });
  return notes;
}
