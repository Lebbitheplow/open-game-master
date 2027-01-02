// enemy_attack: an enemy's action against a character, resolved from the
// enemy's real stat block against the target's real Armor Class. Split from
// encounter-tools.ts, which dispatches to it and whose auto-act fallback
// calls it for the enemies a turn skipped. Must not import encounter-tools.
//
// The target is any combatant (src/lib/dm/combatant.ts): a character goes
// the character path below, with all a sheet's defences; an enemy fighting
// on the other side (a creature the party dominates) is struck stat block
// against stat block (src/lib/dm/enemy-strike.ts).

import { findPet } from "@/lib/dm/pet-tools";
import { petPlaceOf } from "@/lib/dm/pet-place";
import { creatureDrinks, creatureSpellHit, creatureSplash } from "@/lib/dm/creature-spell-hit";
import { noFightRefusal } from "@/lib/dm/cast-foes-scene";
import { blowWeightOf } from "@/lib/dm/blow-weight-logic";
import { parleyHolds } from "@/lib/dm/genre-cc-a-fixer";
import { endRageBound } from "@/lib/dm/rage-bound";
import { paBlowResists } from "@/lib/dm/genre-b-post-apocalyptic-blows";
import { hostileTo, resolveCombatant } from "@/lib/dm/combatant";
import { thrownWeaponUse } from "@/lib/dm/ally-thrown";
import { enemyStrikesEnemy } from "@/lib/dm/enemy-strike";
import { lashOutTarget } from "@/lib/dm/confusion";

import { weaponNamed } from "@/lib/srd/weapons";
import { readiedHolder } from "@/lib/dm/readied-release";
import { hitTraitDice } from "@/lib/dm/side-allies";
import { behindDoor, beyondReach, beyondReachWords } from "@/lib/dm/fight-away-logic";
import type { EncounterEnemy } from "@/lib/db/encounters";
import { mirrorImageDecoy, sanctuaryRefusal } from "@/lib/dm/spell-defenses";
import { castAbility, curseRider, enfeebledBlow, measureRetort, spellRetort, spendEnemyRiders } from "@/lib/dm/spell-retort";
import { joinRetorts, riderMarkOf, type WaitingAnswer } from "@/lib/dm/retort-logic";
import { z } from "zod";
import type { Campaign } from "@/lib/db/campaigns";
import {
  getActiveEncounter,
  getEnemy,
  recordEncounterTarget,
  saveEncounter,
} from "@/lib/db/encounters";
import { getBattleMapForEncounter } from "@/lib/db/battle-maps";
import type { DmTurn } from "@/lib/db/dm-turns";
import { recordRoll } from "@/lib/dm/roll-record";
import { actionParts, sheetTarget } from "@/lib/roll-parts";
import { getSheetById } from "@/lib/db/sheets";
import { d20Expression, rollExpression } from "@/lib/dice";
import { synthesizeStats } from "@/lib/bestiary/synthesize";
import type { EnemyAttack } from "@/lib/bestiary/statblock";
import { weaponSound } from "@/lib/battlemap/blow-sound-logic";
import { planAttackFx } from "@/lib/battlemap/fx-plan";
import { acWithEffects } from "@/lib/dm/ac-effects";
import { coverFor } from "@/lib/dm/attack-spatial";
import { bulwarkCoverRaise } from "@/lib/dm/genre-b-steampunk-cover";
import { canEnemyAct, markEnemyActed, markEnemyBonus } from "@/lib/dm/can-act";
import { enemyStrikesEcho } from "@/lib/dm/mt-fb-echo";
import { enemyStrikesBody } from "@/lib/dm/spirit-projection";
import { hasteActionOpen, slowedOut } from "@/lib/dm/enemy-actions";
import { heldTurnRefusal } from "@/lib/dm/flee-logic";
import { brokenRefusal } from "@/lib/dm/morale";
import { aimAtHero } from "@/lib/dm/enemy-found";
import { BY_ATTACK, givenAway } from "@/lib/dm/enemy-given-away";
import { aimableFoes, rankFoes } from "@/lib/dm/wits-turn";
import { enemyTurnEntry, rangedBackstop, recordEnemyTurn, routineAttacksLeft } from "@/lib/dm/enemy-turn-logic";
import { attackHold, spellAttackHold } from "@/lib/dm/spell-planes";
import { reachThroughProblem } from "@/lib/dm/zone-rules";
import { critDamageExpression, ordinaryOfCritical } from "@/lib/dm/encounter-logic";
import { rangedAcBonus, wornArmorTurnsCrits } from "@/lib/srd/armor";
import { resolveEnemyRef, unknownEnemyRef } from "@/lib/dm/enemy-damage";
import { approachTarget, reachesThisTurn, spendEnemyAction, standUpIfProne } from "@/lib/dm/enemy-approach";
import { blowByType, resolveOnHit, scaledParts, sizedAttack } from "@/lib/dm/enemy-hit";
import { applyPcDamage, blowDefenses, meetDefenses, type BlowFlags } from "@/lib/dm/pc-damage";
import { thoughtShieldBack } from "@/lib/dm/thought-shield";
import { effectOutcome } from "@/lib/dm/effect-tools";
import { hateAuraDamage } from "@/lib/dm/divine-auras";
import { preferredSwing } from "@/lib/dm/preferred-attack";
import { jobSwing } from "@/lib/dm/job-swing";
import { alternativeBlow, attackNamed, charmedBy, enemyAttackProfile, pastRangedLimit, plannedSwings, swingMode, type EnemyAttackProfile } from "@/lib/dm/enemy-profile";
import { publishFx, soundOffBoard, tokenPosition } from "@/lib/dm/fx";
import { hasTrait, multiattackAbilities } from "@/lib/dm/monster-abilities";
import { spendFoeHelp } from "@/lib/dm/enemy-help";
import { creatureTraitOdds, enemySwingOdds, hasFeatureNamed } from "@/lib/dm/enemy-swing-odds";
import { creatureClaim } from "@/lib/dm/first-strike";
import { openLastHit } from "@/lib/dm/last-hit";
import { authoredAfterHit } from "@/lib/dm/authored-hooks";
import { authoredWardSave } from "@/lib/dm/ar-wbf-warlock-ward";
import { critOnlyWhileUnconscious } from "@/lib/dm/condition-logic";
import { releaseGrapplesOutOfReach } from "@/lib/dm/grapple";
import { sanctuaryWard } from "@/lib/dm/enemy-conditions";
import { naturesSanctuaryRefusal } from "@/lib/dm/srd-defenses";
import { conditionRollRiders, conditionTurnShape } from "@/lib/srd/condition-effects";
import { darkFantasyWeaponWard } from "@/lib/dm/genre-a-dark-fantasy-wards";
import { isImmersed, underwaterSwing } from "@/lib/dm/underwater";
import { swimsFrom } from "@/lib/battlemap/types";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { badArguments, invalidArguments, noneNamed, toolError, type ToolResult } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import { ADVANTAGE_SOURCES } from "@/lib/dm/pc-attack-options";
import { ADVANTAGE_FIELD } from "@/lib/dm/roll-args";
import { noSuchTarget } from "@/lib/dm/summon-gone";
import { mountTargetProblem, strikeMount } from "@/lib/dm/mount-combat";
import { petTargetProblem, strikePet } from "@/lib/dm/pet-strike";
import { creatureUnderwaterSwing } from "@/lib/dm/pet-underwater";
import { riderTakesIt } from "@/lib/dm/ar-wbf-feat-doors";
import { enemySpellAttack, type EnemyUse } from "@/lib/dm/enemy-casting";
import { gripsHeldBy, swallowCover, swallowMark, swallowRefusal } from "@/lib/dm/swallow";
import { landSwing, landWaits, reactionCouldTurn } from "@/lib/dm/retort-wait";
import { swallowActionOf } from "@/lib/dm/swallow-logic";
import { sizeRank } from "@/lib/bestiary/enemy-numbers";
import { sheetSize } from "@/lib/srd";
import { fittedText } from "@/lib/dm/fitted-text";
import { reactionsAtHit, type Met } from "@/lib/dm/reaction-at-hit";
import { cloudRuneAtHit, landTurnedBlow } from "@/lib/dm/cloud-rune";
import { chargeAttackOf, chargeBonusOf } from "@/lib/dm/charge-logic";
import { chargeAfterHit, chargeForHit, enemyRunFeet, withChargeDice } from "@/lib/dm/enemy-charge";
import { conditionsOf, PRONE } from "@/lib/dm/vitals-logic";
import { isConditionNamed } from "@/lib/srd/feature-names";

const attackArgsSchema = z.object({
  enemyId: z.string(),
  targetCharacterId: z.string(),
  // "Multiattack" is the creature's whole action, which is what a call that
  // names no attack makes (enemy-profile.ts plannedSwings); it was refused as
  // no attack of its block (arc run 2026-12-28, #76).
  attack: z.preprocess((value) => (typeof value === "string" && textKey(value).replace(/[\s-]+/g, "") === "multiattack" ? undefined : value), z.string().optional()),
  advantage: ADVANTAGE_FIELD,
  advantageSource: z.enum(ADVANTAGE_SOURCES).optional(),
  advantageReason: fittedText(200).optional(),
  // A melee blow meant to knock the character out (SRD 5.1, Knocking a
  // Creature Out): dropped to 0, they fall unconscious and stable.
  nonlethal: z.coerce.boolean().optional(),
  // At the target's mount instead (SRD 5.1, Controlling a Mount: "the
  // attacker can target you or the mount"): mount-combat.ts.
  targetMount: z.coerce.boolean().optional(),
  // At the target's pet instead, by its name: reached where it stands, and
  // struck at its own AC (pet-strike.ts).
  targetPet: z.string().trim().min(1).max(60).optional(),
  // An attack-roll spell from its list (enemy-casting.ts enemySpellAttack):
  // paid as the casting is, its action, a slot or the legendary action that
  // bought it.
  spell: z.string().trim().max(80).optional(),
  // With no board to measure it: it ran straight at the target first, for a
  // Charge or a Pounce (enemy-charge.ts). On a board the squares decide.
  charged: z.coerce.boolean().optional(),
});

const liesProne = (conditions: string[]) => conditions.some((entry) => isConditionNamed(entry, PRONE));

// The profile the enemy walks in for: the shortest reach among the melee
// swings it is about to make, or the shortest range when every swing is
// ranged, so the whole routine lands from where it stops.
function leadProfile(profiles: EnemyAttackProfile[]): EnemyAttackProfile {
  const melee = profiles.filter((profile) => profile.melee);
  if (melee.length) {
    return melee.reduce((best, profile) => (profile.reachTiles < best.reachTiles ? profile : best));
  }
  return profiles.reduce((best, profile) => (profile.rangeTiles < best.rangeTiles ? profile : best));
}

// The attack the server's own play of an enemy's turn names (encounter-
// tools.ts playSkippedEnemy: the turns the AI GM left and "Play the rest for
// me" at a person's table). Its usual routine leads with a melee
// attack; when that cannot reach the target this turn, even after walking,
// and an attack of its action reaches from where it stands or steps to (a
// goblin's shortbow, a thug's heavy crossbow), it shoots instead of walking
// up and doing nothing; so too when an Antilife Shell bars the melee one.
// Undefined keeps the usual routine.
export function backstopAttack(campaign: Campaign, encounterId: string, enemy: EncounterEnemy, targetRef: string): string | undefined {
  const attacks = (enemy.stats.attacks.length ? enemy.stats.attacks : synthesizeStats(enemy.cr).attacks).filter((attack) => !attack.bonusAction);
  const traits = enemy.stats.traits ?? [];
  const planned = plannedSwings(enemy.stats, attacks, null);
  if (!planned.length) {
    return undefined;
  }
  const lead = leadProfile(planned.map((attack) => enemyAttackProfile(attack, traits)));
  const profileOf = (attack: EnemyAttack | null) => (attack ? enemyAttackProfile(attack, traits) : lead);
  // An Antilife Shell between them turns any melee attack away, a thrown
  // one in hand included; a ranged attack goes through it (SRD 5.1). Without
  // this the foe was sent on to the next target and, all of them inside,
  // made no attack though it held a bow.
  const shelled = reachThroughProblem(encounterId, enemy.id, targetRef, enemy.stats.type, enemy.displayName) !== null;
  const lands = (attack: EnemyAttack | null) => !(shelled && profileOf(attack).melee) && reachesThisTurn(campaign, encounterId, enemy, targetRef, profileOf(attack));
  return rangedBackstop(lead.melee, attacks, (attack) => profileOf(attack).ranged, lands)?.name ?? undefined;
}

// A legendary action that buys one attack (legendary-tools.ts) is exactly
// one swing, whatever the Multiattack says. Consumed when the swing is paid
// for, on the encounter about to be saved: taken before the refusals after
// it (name the attack, Antilife Shell, out of reach), a retry lost the
// legendary-only attacks and, no longer a single swing, made the whole
// Multiattack (issue #666).
function spendLegendaryStrike(encounter: { legendary: { strikes?: string[] } }, enemyId: string) {
  const strikes = encounter.legendary.strikes ?? [];
  const at = strikes.indexOf(enemyId);
  if (at >= 0) {
    encounter.legendary.strikes = [...strikes.slice(0, at), ...strikes.slice(at + 1)];
  }
}

// What one call of the routine did, for what follows it (handleEnemyAttack):
// who swung, the line its attack gave it away with, and a casting of several
// attack rolls with the one it was thrown at.
type Made = {
  by?: string;
  gaveAway?: string;
  cast?: Rays;
  at?: string;
};
type Rays = { use: EnemyUse; attack: EnemyAttack; count: number };
type Engine = { anySide?: boolean; pickAttack?: boolean; stay?: boolean; rays?: Rays };

export function handleEnemyAttack(
  campaign: Campaign,
  turn: DmTurn,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  engine: Omit<Engine, "rays"> = {},
): ToolResult {
  const made: Made = {};
  const result = attackRoutine(campaign, turn, rawArguments, sheets, sheetsById, engine, made);
  const swings = swingsOf(result);
  if (!made.by || result.error || result.heldBySlow || (swings && !swings.some((swing) => !swing.skipped))) {
    return result;
  }
  // Attacking gives the attacker away, hit or miss, whatever it struck at
  // (enemy-given-away.ts).
  const shown = made.gaveAway ?? givenAway(made.by, BY_ATTACK);
  return { ...(shown ? { gaveAway: shown } : {}), ...result, ...(made.cast && swings ? raysLeft(campaign, turn, made, made.cast, made.cast.count - swings.length, sheets, sheetsById) : {}) };
}

function swingsOf(result: ToolResult): Array<Record<string, unknown>> | null {
  return Array.isArray(result.swings) ? (result.swings as Array<Record<string, unknown>>) : null;
}

// A ray whose target already fell goes at the next foe the caster can strike
// from where it stands, whom its wits would pick (SRD 5.1, Scorching Ray:
// "You can hurl them at one target or several"). One casting, already paid.
function raysLeft(campaign: Campaign, turn: DmTurn, made: Made, cast: Rays, count: number, sheets: CharacterSheet[], sheetsById: Map<string, CharacterSheet>): Record<string, unknown> {
  let left = count;
  const restAt: ToolResult[] = [];
  const fight = getActiveEncounter(campaign.id);
  const caster = getEnemy(cast.use.enemy.id);
  if (left <= 0 || !fight || caster?.status !== "alive") {
    return {};
  }
  const aims = rankFoes(campaign, fight, caster, aimableFoes(campaign, fight, caster).filter((foe) => foe.kind === "sheet" && foe.id !== made.at));
  for (const { id } of aims) {
    if (left <= 0 || getEnemy(caster.id)?.status !== "alive") {
      break;
    }
    const out = attackRoutine(campaign, turn, JSON.stringify({ enemyId: caster.id, targetCharacterId: id, spell: cast.use.name }), sheets, sheetsById, { stay: true, rays: { ...cast, count: left } }, {});
    const thrown = out.error ? 0 : (swingsOf(out)?.length ?? 0);
    if (thrown) {
      left -= thrown;
      restAt.push(out);
    }
  }
  return {
    ...(restAt.length ? { restAt } : {}),
    ...(left > 0 ? { raysUnspent: `${left} more of ${cast.use.name}'s ${cast.count} attacks had nobody left to strike from there.` } : {}),
  };
}

function attackRoutine(
  campaign: Campaign,
  turn: DmTurn,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  // The engine's own attacks (Confusion's random creature): `anySide` lets
  // the target be on the attacker's own side. `pickAttack`: the server plays
  // the turn and names no attack, so a creature held to one swing (Slow,
  // Confusion's lash-out, a legendary strike) makes its first one instead of
  // being refused for want of a name (issue #666: a confused goblin with a
  // scimitar and a shortbow never lashed out).
  // `stay`: it attacks from where it stands and never walks in (a badly
  // hurt ally nobody played, encounter-tools.ts ALLY_STAYS_AT): out of reach, the
  // attack is refused with the stop a held ground gives.
  // `rays`: what is left of a casting already paid for, at its next target.
  engine: Engine,
  made: Made,
): ToolResult {
  // An answer still waiting on the reaction to an earlier hit lands before
  // this attack: the attack is done after the hit, so a reaction's moment has
  // passed (retort-wait.ts), and an attacker it slays makes none. A call
  // through the dispatch door has landed it already; the server's own plays
  // (the backstop, a legendary option's swings) come here first.
  landWaits(campaign, turn, { tell: true });
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter) {
    return noFightRefusal(campaign.id, "No active encounter: enemy_attack works only in a fight. Call start_encounter first.", rawArguments);
  }
  // A mark that rode a rage now over goes before the odds are read
  // (rage-bound.ts: Ancestral Protectors).
  endRageBound(campaign.id);
  let raw: unknown;
  try {
    raw = JSON.parse(rawArguments || "{}");
  } catch (error) {
    return badArguments("Invalid arguments: enemy_attack needs enemyId and targetCharacterId.", error, rawArguments);
  }
  const parsed = attackArgsSchema.safeParse(raw);
  if (!parsed.success) {
    return invalidArguments("Invalid arguments: enemy_attack needs enemyId and targetCharacterId.", parsed.error, raw);
  }
  const args = parsed.data;
  const found = resolveEnemyRef(encounter.id, args.enemyId);
  if (!found) {
    return unknownEnemyRef(encounter.id, "enemyId", args.enemyId);
  }
  made.by = found.id;
  // A Swallow action (the behir's, the remorhaz's, a toad's, the
  // tarrasque's): one bite at a creature it grapples, which a hit swallows
  // (src/lib/dm/swallow.ts). The bite is the swing, the swallow its rider.
  const swallowing = !args.spell && args.attack ? swallowActionOf(found.stats, args.attack) : null;
  const swallowBite = swallowing ? attackNamed(found.stats.attacks, swallowing.attack ?? "") : null;
  if (swallowing && !swallowBite) {
    return { error: `${found.displayName}'s ${swallowing.entry} makes a ${swallowing.attack} attack its block does not list. Nothing was spent.`, retry: true };
  }
  if (swallowBite) {
    args.attack = swallowBite.name;
  }
  // An attack-roll spell: its use was checked and is paid as a casting
  // (its action, a slot, a legendary action), not as a swing.
  const cast = engine.rays ?? (args.spell ? enemySpellAttack(campaign, found, args.spell, args.targetCharacterId) : null);
  if (cast && "error" in cast) {
    return cast;
  }
  // An attack the block prints among its Bonus Actions is the creature's
  // bonus action: one swing, beside its action, once a round.
  const printedBonus = !cast && Boolean(args.attack && attackNamed(found.stats.attacks, args.attack)?.bonusAction);
  // So is a Pounce's bite (a Trampling Charge's stomp) at the creature its
  // charge left prone this turn: "If the target is prone, the lion can make
  // one bite attack against it as a bonus action" (enemy-charge.ts).
  const pouncedOn = enemyTurnEntry(encounter, found.id).pouncedOn;
  const pounce = !cast && !printedBonus && args.attack && pouncedOn ? chargeBonusOf(found.stats, args.attack) : null;
  const bonus = printedBonus || pounce !== null;
  // One guard for the enemy side (src/lib/dm/can-act.ts): the dead, the
  // incapacitated and the surprised do nothing, and an action is one a round.
  // Haste's extra action, once its own is spent, is one weapon attack
  // (enemy-actions.ts, issue #621).
  const allowed = cast ? ({ ok: true } as const) : canEnemyAct({ enemy: found, encounter, kind: bonus ? "bonus" : "action" });
  // Its Multiattack folds in an ability it used this turn ("The dragon can
  // use its Frightful Presence. It then makes three attacks"): the routine's
  // attacks are that same action (monster-abilities.ts multiattackAbilities).
  const routineSwing = !allowed.ok && !bonus && !cast && allowed.reason === "already_acted" && routineAttacksLeft(enemyTurnEntry(encounter, found.id));
  const hasteSwing = !routineSwing && !allowed.ok && !bonus && allowed.reason === "already_acted" && hasteActionOpen(encounter, found);
  if (!allowed.ok && !hasteSwing && !routineSwing) {
    return toolError(allowed);
  }
  // Slow: an action or a bonus action on its turn, not both (SRD 5.1).
  const slow = slowedOut(encounter, found, bonus ? "bonus" : "action");
  if (slow) {
    return slow;
  }
  // A turn Command (approach, flee, halt, grovel) or Fear spends on running,
  // walking in or holding still has no attack in it, by action, bonus action
  // or a legendary strike (flee-logic.ts, issue #621).
  const commanded = heldTurnRefusal(found, "attack");
  if (commanded) {
    return { error: commanded, refused: "rules", stop: "commanded" };
  }
  // A creature whose nerve broke runs or yields: no attack (issue 1501,
  // morale.ts). A legendary strike is spent on another creature's turn and
  // is held to it all the same.
  const nerve = brokenRefusal(found, turn, "attack");
  if (nerve) {
    return nerve;
  }
  // An Echo Knight's echo, named as the board names it, is no combatant: the
  // swing is rolled against its own armor class (mt-fb-echo.ts).
  const atEcho = cast ? null : enemyStrikesEcho(campaign, turn, encounter, found, args.targetCharacterId, args.attack);
  if (atEcho) {
    return atEcho;
  }
  // A Spirit Projection's body left on the board: a blow at the warlock's
  // own hit points, at advantage (spirit-projection.ts).
  const atBody = cast ? null : enemyStrikesBody(campaign, turn, encounter, found, args.targetCharacterId, args.attack);
  if (atBody) {
    return atBody;
  }
  // The target is any combatant (src/lib/dm/combatant.ts): a character on
  // either side, or an enemy fighting on the other one (a creature the party
  // dominates, a summon gone wild).
  const aimed =
    resolveCombatant(campaign.id, encounter, args.targetCharacterId) ??
    (() => {
      const named = sheets.find((sheet) => textKey(sheet.name) === textKey(args.targetCharacterId));
      return named ? resolveCombatant(campaign.id, encounter, named.id) : null;
    })();
  if (!aimed) {
    return noSuchTarget(campaign.id, "targetCharacterId", args.targetCharacterId, sheets);
  }
  if (aimed.id === found.id) {
    return { error: `${found.displayName} cannot attack itself. Name the creature it attacks.`, retry: true };
  }
  // With no token there is no reach to fail, so the blow would land on someone
  // the fight goes on without.
  if (beyondReach(encounter, aimed.id)) {
    return { error: `${beyondReachWords([aimed.name], behindDoor(encounter, aimed.id), "no blow reaches them")} Name someone who is there.`, retry: true, stop: "target" };
  }
  // Confusion's lash-out (confusion.ts): one melee attack on the creature
  // its d10 picked, and no other, whichever side it is on.
  const lash = lashOutTarget(found, encounter.round);
  if (lash && aimed.id !== lash) {
    const picked = resolveCombatant(campaign.id, encounter, lash);
    return { error: `${found.displayName} is confused: this turn's attack is on ${picked?.name ?? "the creature Confusion picked"}, picked at random, and no other.`, refused: "rules" };
  }
  if (pounce) {
    const lying = aimed.kind === "enemy" ? aimed.enemy.conditions : conditionsOf(getSheetById(aimed.id) ?? { conditions: [], currentHp: 1 });
    if (aimed.id !== pouncedOn || !liesProne(lying)) {
      return {
        error: `${found.displayName}'s ${pounce.name} gives its bonus ${args.attack} only at the creature its charge struck this turn, while it lies prone. Nothing was spent.`,
        refused: "rules",
      };
    }
  }
  if (!engine.anySide && !lash && !hostileTo(encounter, { kind: "enemy", id: found.id }, { kind: aimed.kind, id: aimed.id })) {
    return {
      error: `${aimed.name} fights on ${found.displayName}'s side: enemy_attack does not strike an ally. Pick a creature on the other side.`,
      refused: "rules",
    };
  }
  // A creature on the other side (one the party dominates, a turncoat's
  // row) has the same cover inside a swallower, and is swallowed the same.
  const rowInside = aimed.kind === "enemy" ? swallowCover({ kind: "enemy", id: found.id }, { kind: "enemy", id: aimed.id }) : null;
  if (rowInside) {
    return { error: `${rowInside} Nothing was spent.`, retry: true, stop: "target" };
  }
  if (aimed.kind === "enemy" && swallowing) {
    const refused =
      swallowRefusal(campaign.id, found, { kind: "enemy", id: aimed.id }, swallowing) ??
      (swallowing.maxSize && sizeRank(aimed.enemy.stats.size ?? "medium") > sizeRank(swallowing.maxSize)
        ? `${aimed.name} is too big: ${found.displayName}'s ${swallowing.entry} takes a ${swallowing.maxSize} or smaller creature.`
        : null);
    if (refused) {
      return { error: `${refused} Nothing was spent.`, retry: true };
    }
  }
  if (aimed.kind === "enemy" && cast) {
    return { error: `${cast.use.name} is cast at a character here; strike a creature's row with its own attacks. Nothing was spent.`, retry: true };
  }
  if (aimed.kind === "enemy") {
    // Turned, calmed or fleeing, it strikes no creature on any side.
    const held = attackHold({ name: found.displayName, conditions: found.conditions });
    if (held) {
      return held;
    }
    if (charmedBy(found.conditions, found.conditionMeta, aimed.id)) {
      return { error: `${found.displayName} is charmed by ${aimed.name} and cannot attack it.`, retry: true, stop: "target" };
    }
    // The claim is held to the rule the character path holds
    // (enemy-swing-odds.ts), and one set aside is said back with the strike.
    const claim = creatureClaim({ requested: args.advantage, source: args.advantageSource, reason: args.advantageReason, byAi: turn.actor === "ai", attacker: found, targetName: aimed.name, ...creatureTraitOdds(campaign.id, encounter.id, found, aimed) });
    const struck = enemyStrikesEnemy(campaign, turn, found, aimed.enemy, {
      ...(args.attack ? { attack: args.attack } : {}),
      advantage: claim.requested,
      single: bonus || hasteSwing || Boolean(lash) || Boolean(swallowing) || conditionTurnShape(found.conditions).slowed,
      bonus,
      haste: hasteSwing,
      ...(swallowing ? { swallowing: { maxSize: swallowing.maxSize } } : {}),
      ...(args.charged ? { charged: true } : {}),
      ...(engine.stay ? { stay: true } : {}),
      sheets,
      sheetsById,
    });
    return claim.requested === "none" && claim.note && !("error" in struck) ? { ...struck, advantageNote: claim.note } : struck;
  }
  const aimedSheet = getSheetById(aimed.id);
  if (!aimedSheet) {
    return noSuchTarget(campaign.id, "targetCharacterId", args.targetCharacterId, sheets);
  }
  // A hero its side has not found is no target (issue 1501, enemy-found.ts):
  // asked before anything is walked, rolled or spent, Sanctuary's save
  // included, and of the mount or pet in that hero's square too. Not of
  // Confusion's lash-out: its d10 picked that creature, not the storyteller.
  // A pet on a square of its own is aimed at where it stands (pet-place.ts):
  // whatever hides or shelters its owner is the owner's alone.
  const petAimed = args.targetPet && !args.targetMount ? findPet(aimedSheet, args.targetPet) : null;
  const petAt = petAimed ? petPlaceOf(aimedSheet, petAimed) : "";
  const onSquare = petAimed ? tokenPosition(campaign.id, petAt) : null;
  const apart = Boolean(onSquare && onSquare.tokenId !== tokenPosition(campaign.id, aimedSheet.id)?.tokenId);
  const struckRef = apart ? petAt : aimed.id;
  const aim = engine.anySide || lash || apart ? null : aimAtHero(campaign, turn, encounter, found, aimedSheet);
  if (aim && "refused" in aim) {
    return aim.refused;
  }
  // Read again: the creature's clear view may just have ended their hiding,
  // and the swing must not roll at the disadvantage a hidden target gives.
  const target = aim ? (getSheetById(aimed.id) ?? aimedSheet) : aimedSheet;
  // Refused before anything is spent: no mount, or one with no numbers.
  const unmounted = args.targetMount ? mountTargetProblem(campaign.id, target) : null;
  if (unmounted) {
    return { error: unmounted, retry: true };
  }
  // A pet the call names that the character does not have, or one down.
  const noPetThere = args.targetPet ? (args.targetMount ? { error: "Name the mount or the pet, not both.", retry: true as const } : petTargetProblem(target, args.targetPet)) : null;
  if (noPetThere) {
    return noPetThere;
  }
  // Mounted Combatant: the rider takes the attack aimed at the mount
  // (src/lib/dm/ar-wbf-feat-doors.ts).
  const riderTakes = args.targetMount ? riderTakesIt(target) : null;
  if (riderTakes) {
    args.targetMount = false;
  }
  // Swallowed: total cover against everything outside the creature that
  // swallowed them (swallow.ts).
  const inside = apart ? null : swallowCover({ kind: "enemy", id: found.id }, { kind: "sheet", id: target.id });
  if (inside) {
    return { error: `${inside} Nothing was spent.`, retry: true, stop: "target" };
  }
  if (swallowing) {
    const refused =
      swallowRefusal(campaign.id, found, { kind: "sheet", id: target.id }, swallowing) ??
      (swallowing.maxSize && sizeRank(sheetSize(target)) > sizeRank(swallowing.maxSize)
        ? `${target.name} is too big: ${found.displayName}'s ${swallowing.entry} takes a ${swallowing.maxSize} or smaller creature.`
        : null);
    if (refused) {
      return { error: `${refused} Nothing was spent.`, retry: true };
    }
  }
  // SRD 5.1, Charmed: a charmed creature cannot attack its charmer.
  if (!apart && charmedBy(found.conditions, found.conditionMeta, target.id)) {
    return {
      error: `${found.displayName} is charmed by ${target.name} and cannot attack them. It may attack someone else or take another action.`,
      retry: true,
      stop: "target",
    };
  }
  // Neutral Ground: a creature that accepted the fixer's parley (genre-cc-a-fixer.ts).
  if (!apart && parleyHolds(found, target.id)) {
    return {
      error: `${found.displayName} accepted ${target.name}'s parley and cannot attack them until their next turn. It may attack someone else or take another action.`,
      retry: true,
      stop: "target",
    };
  }
  // Calm Emotions, Fear's flight; a target Blink or Etherealness took away (spell-planes.ts).
  const spellHeld = spellAttackHold({ name: found.displayName, conditions: found.conditions }, apart ? { ...target, conditions: petAimed?.conditions ?? [] } : target);
  if (spellHeld) {
    return spellHeld;
  }
  // Sanctuary turns the attacker away on a failed WIS save (spell-defenses.ts),
  // and a failure holds for the rest of its turn (enemy-conditions.ts).
  // SRD 5.1: it "must choose a new target or lose the attack", so the turn
  // the server plays tries the next one (stop "target").
  const sanctuary = apart ? null : sanctuaryWard(campaign.id, found, target, sanctuaryRefusal);
  if (sanctuary) {
    return { ...sanctuary, stop: "target" };
  }
  // Nature's Sanctuary turns a beast or plant away the same way (srd-defenses.ts).
  const natures = apart ? null : sanctuaryWard(campaign.id, found, target, naturesSanctuaryRefusal);
  if (natures) {
    return { ...natures, stop: "target" };
  }
  // A legendary action that bought an attack printed only among the legendary
  // actions (an ankheg queen's Acid Glob) may swing it, and only then.
  const owed = !cast && (encounter.legendary.strikes ?? []).includes(found.id);
  const attacks = cast
    ? [cast.attack]
    : [
        ...(found.stats.attacks.length ? found.stats.attacks : synthesizeStats(found.cr).attacks),
        ...(owed ? (found.stats.legendaryAttacks ?? []) : []),
      ];
  if (!attacks.length) {
    return { error: `${found.displayName} has no usable attacks; narrate a different action.`, retry: true };
  }
  const named = cast ? cast.attack : args.attack ? attackNamed(attacks, args.attack) : null;
  if (args.attack && !named) {
    return noneNamed(`${found.displayName} has no attack called`, args.attack, attacks.map((attack) => attack.name));
  }
  // The action's attacks: a bonus action's is never one of its swings.
  const actionAttacks = attacks.filter((attack) => !attack.bonusAction);
  if (!named && !actionAttacks.length) {
    return { error: `${found.displayName}'s attacks are bonus actions: name one in attack (${attacks.map((attack) => attack.name).join(", ")}).`, retry: true };
  }
  // Slow: no more than one attack on its turn, Multiattack or not (SRD 5.1).
  // A bonus action's attack is one swing, and spends no legendary strike.
  // Confusion's lash-out is one melee attack, not the routine.
  const strike = !bonus && !hasteSwing && !lash && owed;
  const single = Boolean(cast) || Boolean(swallowing) || bonus || hasteSwing || Boolean(lash) || strike || conditionTurnShape(found.conditions).slowed;
  // Whether a swing can land on the target this turn, each attack's reach
  // asked once: for the attack its fight's notes prefer, and for the routine
  // of several whose swings land from here (enemy-profile.ts plannedSwings).
  const reachOf = new Map<EnemyAttack, boolean>();
  const reaches = (attack: EnemyAttack) => {
    if (!reachOf.has(attack)) {
      reachOf.set(attack, reachesThisTurn(campaign, encounter.id, found, struckRef, enemyAttackProfile(attack, found.stats.traits ?? [])));
    }
    return reachOf.get(attack) === true;
  };
  // No attack named: the one its prepared fight's notes say it reaches for
  // (issue 1500, preferred-attack.ts), before the server's own pick. Not a
  // lash-out's, which Confusion's d10 chose and no habit of the creature's.
  // With no such words, the one its job in the side has it make (issue 1500,
  // part 2, job-swing.ts): an archer shoots though it could close.
  const preferred = !named && !lash ? preferredSwing(encounter, found, struckRef, actionAttacks, reaches) ?? jobSwing(encounter, found, struckRef, actionAttacks, reaches) : null;
  // The one swing the server picks when it plays the turn: a lash-out's is
  // a melee attack (SRD 5.1, Confusion), any other its first.
  // Nobody named one and its routine cannot get to the target this turn: the
  // bow it holds, as the server's own play of the turn shoots it
  // (backstopAttack). The attack was refused, the GM told of a creature
  // holding still, and the server then shot from the crossbow it knew about.
  const shoots = !named && !preferred && !single && !engine.stay ? backstopAttack(campaign, encounter.id, found, struckRef) : undefined;
  const picked =
    preferred ??
    (shoots ? attackNamed(actionAttacks, shoots) : null) ??
    (!named && single && engine.pickAttack && actionAttacks.length > 1
      ? (lash ? actionAttacks.find((attack) => enemyAttackProfile(attack, found.stats.traits ?? []).melee) : null) ?? actionAttacks[0]
      : null);
  // The Swallow action's bite carries the swallow (and the size it takes).
  const swung =
    named && swallowing ? { ...named, onHit: { ...(named.onHit ?? {}), swallow: true, ...(swallowing.maxSize ? { maxSize: swallowing.maxSize } : {}) } } : named;
  const asked = swung ?? picked;
  if (single && !asked && actionAttacks.length > 1) {
    return { error: `${found.displayName} makes one attack this turn: name it in attack (${actionAttacks.map((attack) => attack.name).join(", ")}).`, retry: true };
  }
  // Of several routines, the one whose swings land from here this turn
  // (enemy-profile.ts plannedSwings).
  // A casting makes the attack rolls its spell prints, all in this one call.
  const planned = cast
    ? Array.from({ length: engine.rays?.count ?? cast.use.attacks ?? 1 }, () => cast.attack)
    : plannedSwings(found.stats, bonus ? attacks : actionAttacks, asked, { single, rollCount: (dice) => rollExpression(dice).total, reaches });
  if (cast && !engine.rays && planned.length > 1) {
    made.cast = { use: cast.use, attack: cast.attack, count: planned.length };
    made.at = args.targetMount || args.targetPet ? undefined : target.id;
  }
  if (hasteSwing && planned.some((attack) => attack.spellAttack)) {
    return { error: `Haste's extra action is one weapon attack, and ${found.displayName}'s ${planned[0].name} is a spell attack. Nothing was spent.`, refused: "rules" };
  }
  const profiles = planned.map((attack) => enemyAttackProfile(attack, found.stats.traits ?? []));
  // Antilife Shell: no melee reaches through it (zone-rules.ts).
  const shell = leadProfile(profiles).melee ? reachThroughProblem(encounter.id, found.id, struckRef, found.stats.type, found.displayName) : null;
  if (shell) {
    return { ...shell, stop: "target" };
  }

  // A prone creature stands before it acts, for half its speed (SRD 5.1,
  // Being Prone); with too little movement left it stays down.
  const { enemy, stood } = standUpIfProne(encounter.id, found);

  // Battle-map positions are authoritative: an attacker out of reach walks
  // in along a legal path (not closer to what it fears), and the attack is
  // refused when the target is still out of reach or range.
  // A decision point inside the enemy's turn (issue 264): while a
  // character holds a readied action, an enemy out of reach stays put.
  // Only a melee blow knocks out: a guard told to spare the hero walks up to
  // them with the spear it would have thrown, wherever it gets there.
  const lead = leadProfile(profiles);
  const handToHand = { ...lead, ranged: false };
  const upClose = args.nonlethal === true && !engine.stay && lead.melee && lead.ranged && reachesThisTurn(campaign, encounter.id, enemy, struckRef, handToHand);
  const spatial = approachTarget(campaign, encounter.id, enemy, struckRef, upClose ? handToHand : lead, engine.stay ? { holder: enemy.displayName, trigger: "staying where it stands" } : readiedHolder(campaign.id));
  if (spatial.blocked) {
    // Where the walk left it and what its walk drew: dropped here, the model
    // heard of neither though the token had moved (issue #666).
    // The attack asked for cannot get there and one it holds can, from where
    // the walk left it: named, so the turn is played now and not told as a
    // creature that waits.
    const instead = !engine.stay && !single && spatial.blocked.stop === "reach" ? backstopAttack(campaign, encounter.id, enemy, target.id) : undefined;
    return {
      ...spatial.blocked,
      ...(instead ? { error: spatial.blocked.error.replace(/ Use a ranged option.*$/, ` Its ${instead} reaches them from there: call enemy_attack again with attack "${instead}" before you tell its turn.`) } : {}),
      ...(spatial.movedTo ? { movedTo: spatial.movedTo } : {}),
      ...(spatial.opportunityAttacks?.length ? { opportunityAttacks: spatial.opportunityAttacks } : {}),
    };
  }
  // A walk that took it out of a grappled creature's reach let go.
  releaseGrapplesOutOfReach(campaign);
  // How far it ran straight at the target this turn, the walk in included,
  // for a Charge or a Pounce (enemy-charge.ts). A creature of one attack a
  // turn that names none makes the one its charge rides once the run is
  // long enough: a lion bounding at its prey claws, it does not bite.
  const ranFeet = enemyRunFeet(encounter.id, enemy.id, struckRef, args.charged === true);
  const charging = !args.attack && !single && !found.stats.routines?.length && planned.length === 1 ? chargeAttackOf(found.stats, actionAttacks, ranFeet) : null;
  if (charging && !planned.includes(charging)) {
    // The routine's one swing, swapped where it stands.
    planned.splice(0, 1, charging);
    profiles.splice(0, 1, enemyAttackProfile(charging, found.stats.traits ?? []));
  }
  // The walk may have drawn an opportunity attack that killed it.
  const standing = resolveEnemyRef(encounter.id, enemy.id);
  if (!standing || standing.status !== "alive") {
    return {
      ok: true,
      attack: planned[0].name,
      target: target.name,
      swings: [],
      hit: false,
      opportunityAttacks: spatial.opportunityAttacks ?? [],
      note: `${enemy.displayName} was struck down on its way to ${target.name} and never made the attack.`,
    };
  }
  // Where the two stand after the approach, for the effect and the target
  // line every client draws (src/lib/battlemap/fx-plan.ts).
  const attackerPos = tokenPosition(campaign.id, enemy.id);
  const targetPos = tokenPosition(campaign.id, struckRef);
  if (attackerPos && targetPos) {
    recordEncounterTarget(encounter.id, encounter.round, enemy.id, struckRef);
  }
  const boardForWeather = getBattleMapForEncounter(encounter.id);
  // Cover protects whoever stands behind it.
  const cover = coverFor(encounter.id, enemy.id, struckRef);
  // Bulwark Advance: a ranged swing at an ally behind the knight meets
  // three-quarters cover (genre-b-steampunk-cover.ts), set for each swing.
  let bulwark = 0;
  // An Arrow-Catching Shield's, against a ranged swing only (armor.ts).
  let caught = 0;
  // Multiattack Defense (a Hunter's Defensive Tactics): once this creature
  // hits, +4 AC against its later attacks this turn.
  const multiattackDefense = hasFeatureNamed(target, /multiattack defense/i);
  let defended = 0;
  const targetAc = () => {
    const fresh = getSheetById(target.id) ?? target;
    return acWithEffects(campaign.id, fresh, enemy) + cover + bulwark + caught + defended;
  };
  // A spell a character left on the creature (Bane's d4 off, Bless's d4 on)
  // counts on every swing, as it would on a character's attack.
  // Read for each swing by its own attack: one routine can mix a blow, which
  // fatigue weighs on, with a spell attack, which strife does.
  let weighing = standing.conditions;
  const notes: string[] = [...(aim && "sighted" in aim ? [aim.sighted] : []), ...(riderTakes ? [riderTakes] : [])];
  if (stood) {
    notes.push(`${enemy.displayName} stands up (half its speed)`);
  }
  if (cover) {
    notes.push(`${target.name} has ${cover === 2 ? "half" : "three-quarters"} cover: +${cover} AC`);
  }

  // The action is spent by taking it, hit or miss. Read fresh: the walk up
  // to the target may have spent a character's reaction on this same row.
  // A spell's casting pays as a casting does (its slot, its action or the
  // legendary action that bought it), before the row is read.
  const waits = engine.rays ? null : cast?.use.commit();
  if (waits) {
    return waits;
  }
  const live = getActiveEncounter(campaign.id) ?? encounter;
  // An attack a legendary action bought is not a turn of the creature's,
  // and a bonus action's is its bonus action.
  if (cast) {
    // Paid above.
  } else if (bonus) {
    markEnemyBonus(live, enemy.id);
  } else if (hasteSwing) {
    recordEnemyTurn(live, enemy.id, { hasteUsed: true });
  } else if (routineSwing) {
    recordEnemyTurn(live, enemy.id, { routineSwung: true });
  } else if (single) {
    if (strike) {
      spendLegendaryStrike(live, enemy.id);
    }
    markEnemyActed(live, enemy.id);
  } else {
    spendEnemyAction(live, enemy.id);
    // The ability the routine folds in is still to come in this action.
    if (multiattackAbilities(found.stats).length) {
      recordEnemyTurn(live, enemy.id, { routineSwung: true });
    }
  }
  saveEncounter(live);
  // At the mount or the pet beside them, the routine's swings each from
  // where the creature stands: its reach, its range, its bloodied blow, and
  // its water (pet-underwater.ts), as its swing at the character reads them.
  const swingsBeside = (what: string) => {
    const bloodied = standing.currentHp <= standing.maxHp / 2;
    let shots = 0;
    return planned.map((attack, index) => {
      const mode = swingMode(profiles[index], spatial.distance);
      if (!mode) {
        return { attack, skipped: `${what} is out of this attack's reach` };
      }
      const past = mode.ranged && !cast ? pastRangedLimit(found.stats.traits, attack, shots) : null;
      if (past) {
        return { attack, skipped: past };
      }
      shots += mode.ranged ? 1 : 0;
      const blow = alternativeBlow(attack, { ranged: mode.ranged, bloodied });
      const water = creatureUnderwaterSwing(campaign.id, standing, blow, mode);
      if (water?.misses && water.note) {
        return { attack: blow, skipped: water.note };
      }
      return { attack: blow, ranged: mode.ranged, ...(water?.disadvantage && water.note ? { underwater: water.note } : {}) };
    });
  };
  // The advantage a call at the pet or the mount claims, and what the
  // creature's own traits give (enemy-swing-odds.ts creatureTraitOdds): both
  // stand in their owner's place.
  const claimBeside = () => {
    const own = creatureTraitOdds(campaign.id, encounter.id, standing, target);
    const claim = creatureClaim({ requested: args.advantage, source: args.advantageSource, reason: args.advantageReason, byAi: turn.actor === "ai", attacker: standing, targetName: target.name, ...own });
    return { requested: claim.requested, own: { ...own, notes: [...(claim.requested === "none" && claim.note ? [claim.note] : []), ...own.notes] } };
  };
  // At the pet: its own AC, conditions, save and hit points (pet-strike.ts).
  if (args.targetPet) {
    return strikePet({ campaign, turn, encounterId: encounter.id, enemy: standing, owner: target, petName: args.targetPet, swings: swingsBeside(`${target.name}'s ${args.targetPet}`), distance: spatial.distance, cover, ...claimBeside(), ...(cast ? { use: cast.use } : {}) });
  }
  // At the mount: its own AC, hit points and Dodge (mount-combat.ts). The
  // rider's own wards and reactions answer attacks on the rider only.
  if (args.targetMount) {
    return strikeMount({
      campaign,
      turn,
      encounterId: encounter.id,
      enemy: standing,
      rider: target,
      swings: swingsBeside(`${target.name}'s mount`),
      distance: spatial.distance,
      cover,
      ...claimBeside(),
      sheets,
      sheetsById,
    });
  }
  // Among the Dead: an undead saves before it may attack this warlock, and on
  // a failure the attack is lost (src/lib/dm/authored-hooks.ts).
  const warded = authoredWardSave(campaign, turn, standing, target);
  if (warded.lost) {
    return { ok: true, attack: planned[0].name, target: target.name, swings: [], hit: false, note: warded.lost };
  }
  if (warded.note) {
    notes.push(warded.note);
  }
  const hitLog = openLastHit(campaign.id, target.id);

  // The routine executes in this ONE call, each swing its own to-hit and
  // damage dice cards, stopping early if the target drops.
  const swings: Array<Record<string, unknown>> = [];
  // Martial Advantage is once a turn: this call is the creature's turn.
  let martialSpent = false;
  let dropped = false;
  let fell: { note: string; dead?: true } | null = null;
  let totalDamage = 0;
  // What the target took of it, past its defenses: Emissary of Redemption
  // answers "half the damage you take from it", not half the blow.
  let takenTotal = 0;
  let targetHp: string | undefined;
  const damageTypes = new Set<string>();
  let lastSwing: { attack: EnemyAttack; ranged: boolean } | null = null;
  // A routine step that follows only a hit (the grick's beak) is skipped
  // after a miss.
  let previousHit = false;
  const attackerSubmerged = isImmersed(campaign.id, enemy.id);
  // The swings made at range, held to what a Multiattack of melee attacks
  // leaves room for (enemy-profile.ts rangedSwingsAllowed).
  let shots = 0;
  // What a waiting answer said as it landed between swings (retort-wait.ts),
  // and why the creature swings no more once one, or an answer at once,
  // slew it.
  const answersLanded: string[] = [];
  let fallen: string | null = null;
  // Whether a reaction could still turn every hit of the attack: a
  // retaliation for the whole of it that would slay waits then too.
  let hitAny = false;
  let everyHitTurnable = true;
  planned.forEach((plannedAttack: EnemyAttack, index) => {
    let attack = plannedAttack;
    if (dropped) {
      return;
    }
    // The swing before is past its reaction now (SRD 5.1, Reactions: taken
    // right after the trigger): what waited on it lands before the creature
    // swings again, and one an answer slew makes no more attacks. Before, the
    // routine went on swinging: a goblin Fire Shield had burnt to death, or
    // whose death waited on Shield, still made its second attack.
    if (index > 0 && !fallen) {
      hitLog.rewrite((swing) => landSwing(campaign, turn, swing, answersLanded, sheets, sheetsById));
      const now = getEnemy(enemy.id);
      if (!now || now.status !== "alive" || now.currentHp <= 0) {
        fallen = `${enemy.displayName} fell to what answered its earlier swing and makes no more attacks`;
      }
      // Its first swing gave it away: the next is not made from hiding.
      const shown = lastSwing && !fallen ? givenAway(standing.id, BY_ATTACK) : null;
      const seen = shown ? getEnemy(standing.id) : null;
      if (shown && seen) {
        made.gaveAway = shown;
        standing.conditions = seen.conditions;
        standing.conditionMeta = seen.conditionMeta;
        weighing = seen.conditions;
      }
    }
    if (fallen) {
      swings.push({ attack: attack.name, skipped: fallen });
      return;
    }
    // Swallowed by an earlier swing of this routine (or by anything since
    // the call began): total cover from outside, the creature's own swings
    // included (swallow.ts).
    const inside = index > 0 ? swallowCover({ kind: "enemy", id: found.id }, { kind: "sheet", id: target.id }) : null;
    if (inside) {
      swings.push({ attack: attack.name, skipped: inside });
      dropped = true;
      return;
    }
    if (attack.onlyIfHit && !previousHit) {
      swings.push({ attack: attack.name, skipped: "it follows only a hit, and the attack before it missed" });
      return;
    }
    previousHit = false;
    const mode = swingMode(profiles[index], spatial.distance);
    if (!mode) {
      swings.push({ attack: attack.name, skipped: `${target.name} is out of this attack's reach` });
      return;
    }
    const past = mode.ranged && !cast ? pastRangedLimit(standing.stats.traits, plannedAttack, shots) : null;
    if (past) {
      swings.push({ attack: attack.name, skipped: past });
      return;
    }
    shots += mode.ranged ? 1 : 0;
    const ranged = mode.ranged;
    // A party ally's thrown weapon is out of its hands until taken back
    // (ally-thrown.ts).
    const thrown = thrownWeaponUse(encounter, enemy, plannedAttack, ranged, { id: target.id, name: target.name });
    if (thrown.skipped) {
      swings.push({ attack: attack.name, skipped: thrown.skipped });
      return;
    }
    notes.push(...thrown.notes);
    bulwark = ranged ? bulwarkCoverRaise(encounter.id, enemy.id, target.id, cover) : 0;
    caught = ranged ? rangedAcBonus((getSheetById(target.id) ?? target).equipment ?? []) : 0;
    // What the block deals instead at half its hit points or at range (a
    // swarm's weaker bite, a spear thrown), from here on the swing's blow.
    attack = alternativeBlow(plannedAttack, { ranged, bloodied: standing.currentHp <= standing.maxHp / 2 });
    // Under the water (underwater.ts): a shot past normal range misses, and
    // weapons not made for the water swing at disadvantage.
    const underwater = attackerSubmerged
      ? underwaterSwing({ weapon: attack.name, base: weaponNamed(attack.name)?.name, melee: !ranged, swims: swimsFrom(standing.stats.speed), beyondNormal: mode.longRange, spell: attack.spellAttack })
      : null;
    if (underwater?.misses) {
      swings.push({ attack: attack.name, skipped: underwater.note });
      return;
    }
    // Arrows and bolts into a Wind Wall are deflected and miss (SRD 5.1); a
    // spell attack is no projectile.
    if (ranged && !attack.spellAttack && spatial.deflected) {
      swings.push({ attack: attack.name, hit: false, missed: spatial.deflected });
      return;
    }
    lastSwing = { attack, ranged };
    const riders = conditionRollRiders(weighing, "attack", castAbility(attack, standing.stats));
    notes.push(...riders.notes.filter((note) => !notes.includes(note)));
    // Every source of advantage on this swing (src/lib/dm/enemy-swing-odds.ts).
    const odds = enemySwingOdds({
      campaign,
      turn,
      encounterId: encounter.id,
      standing,
      target,
      requested: args,
      ranged,
      longRange: mode.longRange,
      distance: spatial.distance,
      outdoorsOnMap: Boolean(attackerPos && targetPos && boardForWeather?.outdoors),
      spell: attack.spellAttack === true,
      underwater,
      riders,
      defended,
    });
    const { advantage, authored } = odds;
    // At a target lying at 0, the roll it would have made at them standing:
    // a reaction that leaves them up when this swing lands reads the hit
    // again with it (last-hit.ts standingAdvantage).
    const downed = (getSheetById(target.id) ?? target).currentHp <= 0;
    const standingAdvantage = downed
      ? enemySwingOdds({
          campaign,
          turn,
          encounterId: encounter.id,
          standing,
          target,
          requested: args,
          ranged,
          longRange: mode.longRange,
          distance: spatial.distance,
          outdoorsOnMap: Boolean(attackerPos && targetPos && boardForWeather?.outdoors),
          spell: attack.spellAttack === true,
          underwater,
          riders,
          defended,
          standingTarget: true,
        }).advantage
      : undefined;
    for (const note of odds.notes) {
      if (!notes.includes(note)) {
        notes.push(note);
      }
    }
    const hitOutcome = rollExpression(`${d20Expression(attack.toHit + odds.attackBonus, advantage)}${riders.diceSuffix}`, undefined, {
      purpose: { roller: "enemy", kind: "attack", who: enemy.displayName },
    });
    // A one-shot rider (Vicious Mockery) is spent by the roll it rode (spell-retort.ts).
    weighing = spendEnemyRiders(standing, riders) ?? weighing;
    // Another creature's Help was for the first attack roll (enemy-help.ts).
    const unhelped = spendFoeHelp(standing.id, target.id);
    if (unhelped) {
      standing.conditions = unhelped.conditions;
      standing.conditionMeta = unhelped.conditionMeta;
      weighing = unhelped.conditions;
    }
    const hitRoll = recordRoll({
      campaignId: campaign.id,
      characterId: target.id,
      requestedBy: "dm",
      kind: "attack",
      parts: actionParts(attack, sheetTarget(target)),
      advantage,
      result: hitOutcome,
      attacker: { kind: "enemy", id: enemy.id, name: enemy.displayName },
      turn,
      // Thrown here, on the server's dice.
      landing: null,
    });

    // Mirror Image: a duplicate may take the attack instead.
    const decoy = mirrorImageDecoy(campaign.id, target.id, hitOutcome.total, enemy);
    if (decoy) {
      swings.push({ attack: attack.name, rolled: hitOutcome.total, hit: false, duplicate: decoy });
      return;
    }
    const natCrit = hitOutcome.crit === "nat20";
    const hit = hitOutcome.crit !== "nat1" && (natCrit || hitOutcome.total >= targetAc());
    // Adamantine Armor turns a critical hit into a normal one (srd/armor.ts).
    const critOpen = !wornArmorTurnsCrits(target.equipment ?? []) && !authored.noCrit;
    const critAsRolled = (natCrit || (hit && odds.autoCrit)) && critOpen;
    // A swing that misses, as rolled or once a reaction turned it (`met`).
    const misses = (met?: Met) => {
      hitLog.swing(hitOutcome, targetAc(), { hit: false, crit: false, raw: 0, advantage, ranged, attack: attack.name, ...(met ? { met: met.log } : {}) });
      // Acid Arrow's miss still splashes its target (creature-spell-hit.ts).
      const splash = cast ? creatureSplash(campaign, turn, cast.use, standing, attack, target) : null;
      if (splash) {
        totalDamage += splash.taken;
        takenTotal += splash.taken;
        damageTypes.add(attack.type);
        targetHp = typeof splash.applied.hp === "string" ? splash.applied.hp : targetHp;
        dropped ||= Boolean(splash.applied.dropped);
      }
      swings.push({
        attack: attack.name,
        rolled: hitOutcome.total,
        hit: false,
        ...(hitOutcome.crit === "nat1" ? { fumble: true } : {}),
        ...(splash ? { damage: splash.taken, halfOnMiss: true } : {}),
        ...(met?.told.length ? { reactions: met.told } : {}),
      });
      if (attackerPos && targetPos && !attackerPos.hidden) {
        publishFx(
          campaign.id,
          planAttackFx({
            from: attackerPos.at,
            to: targetPos.at,
            fromTokenId: attackerPos.tokenId,
            toTokenId: targetPos.tokenId,
            hit: false,
            crit: false,
            fumble: hitOutcome.crit === "nat1",
            ranged,
            sound: weaponSound({ ranged, names: [attack.name] }),
            damageType: attack.type,
            visibility: hitRoll.visibility,
          }),
        );
      } else {
        soundOffBoard(campaign.id, (nowhere) => planAttackFx({ from: nowhere, to: nowhere, hit: false, crit: false, fumble: hitOutcome.crit === "nat1", ranged, sound: weaponSound({ ranged, names: [attack.name] }), damageType: attack.type, visibility: hitRoll.visibility }));
      }
    };
    if (!hit) {
      misses();
      return;
    }

    // Aura of Hate: a fiend or undead within an oathbreaker's aura adds the
    // paladin's Charisma to its melee weapon blows (divine-auras.ts).
    const hate = ranged || attack.spellAttack ? null : hateAuraDamage(campaign.id, standing);
    // An active effect's amount on its damage rolls (set_effect), once.
    const effectDamage = effectOutcome(campaign.id, { kind: "enemy", id: standing.id }, "damage").bonus + (hate?.bonus ?? 0);
    // Ray of Enfeeblement halves a Strength weapon's blow (spell-retort.ts).
    const shrunk = (amount: number) => Math.floor(enfeebledBlow(standing, attack, ranged, Math.max(0, amount)) / (authored.halve ? 2 : 1));
    // What the blow is made of for the target's defenses, kept with the hit
    // so a reaction's replay meets the same clauses (last-hit.ts flags).
    const flags: BlowFlags = {
      // An attack, so Heavy Armor Master's reduction answers it (pc-damage.ts).
      ...(attack.spellAttack ? {} : { attack: true }),
      // Magic Weapons: its weapon attacks are magical; so is a spell attack,
      // and a blow the block prints as magical ("magical bludgeoning").
      ...(hasTrait(standing.stats, "magicWeapons") || attack.spellAttack || attack.magical ? { magical: true } : {}),
      // A spell's attack is a spell to what answers one (ICE Pick, The Mark
      // Burns Back) and to a defence against spells: it was kept as magic only.
      ...(attack.spellAttack ? { spell: true } : {}),
      // Emissary of Redemption holds nothing against a creature the paladin attacked.
      ...(authored.spurned.length ? { exceptFeatures: authored.spurned } : {}),
      // What the post-apocalyptic classes resist of this creature's blow (One Blood).
      ...paBlowResists({ campaignId: campaign.id, encounterId: encounter.id, attacker: standing, target: getSheetById(target.id) ?? target, ranged, spellAttack: Boolean(attack.spellAttack) }),
    };
    // The Cloud Rune (cloud-rune.ts): a knight's player turns the hit onto
    // another creature before its damage is rolled, on the same roll, so the
    // target was never hit. The blow keeps its own dice; what the target's
    // place gave it (Martial Advantage, a critical for lying unconscious) is
    // not the new creature's.
    const turned = cloudRuneAtHit({ campaign, turn, encounter, attacker: standing, attackName: attack.name, struck: target, swing: index, rolled: hitOutcome.total });
    if (turned) {
      hitLog.swing(hitOutcome, targetAc(), { hit: false, crit: false, raw: 0, advantage, ranged, attack: attack.name });
      const turnedCrit = natCrit && !authored.noCrit && !(turned.taker.kind === "sheet" && wornArmorTurnsCrits(turned.taker.sheet.equipment ?? []));
      const turnedBase = effectDamage > 0 ? `${attack.damage}+${effectDamage}` : effectDamage < 0 ? `${attack.damage}-${-effectDamage}` : attack.damage;
      const expression = turnedCrit
        ? critDamageExpression(turnedBase, 0, { powerfulCritical: campaign.gameSettings.variantRules.powerfulCritical, multiplyNumeric: campaign.gameSettings.variantRules.criticalDamageMods })
        : turnedBase;
      swings.push(landTurnedBlow({ campaign, turn, encounter, attacker: standing, attack, taker: turned.taker, knight: turned.knight, expression, crit: turnedCrit, shrink: shrunk, flags, rolled: hitOutcome.total, sheets, sheetsById }));
      return;
    }

    // The reactions to the hit, taken before its damage is rolled
    // (reaction-at-hit.ts): Shield turns it, Uncanny Dodge waits for the blow.
    const met = reactionsAtHit({
      campaign,
      turn,
      encounter,
      struck: getSheetById(target.id) ?? target,
      attacker: { kind: "enemy", id: enemy.id, name: enemy.displayName },
      attack: attack.name,
      type: attack.type,
      ranged,
      flags,
      roll: { outcome: hitOutcome, vsAc: targetAc(), advantage, crit: critAsRolled, critOnTwenty: critOpen && !odds.autoCrit },
      swing: index,
    });
    if (!met.hit) {
      misses(met);
      return;
    }
    const crit = met.crit;
    // A reaction that rolled the attack again left another d20.
    const twenty = met.log.roll ? met.log.roll.natural === 20 : natCrit;

    // The charge this hit rides, once a turn, and its extra dice on the
    // blow (enemy-charge.ts).
    const charge = chargeForHit(getActiveEncounter(campaign.id), standing, attack, ranFeet);
    if (charge) {
      attack = withChargeDice(attack, charge);
    }
    // Bestow Curse's necrotic on the creature that laid it (spell-retort.ts).
    const cursedDie = curseRider(getSheetById(target.id) ?? target, standing.id);
    if (cursedDie) {
      attack = withChargeDice(attack, { extra: cursedDie });
    }
    // Enlarge/Reduce on the creature: its weapons grew or shrank with it
    // (enemy-hit.ts sizedAttack).
    const sized = sizedAttack(attack, standing.conditions);
    attack = sized.attack;
    // Martial Advantage and Surprise Attack add their dice to the blow
    // (src/lib/dm/monster-traits.ts), doubled on a critical hit like the rest.
    const bonus = hitTraitDice(encounter, standing, target.id, attack, martialSpent);
    if (bonus.martial) {
      martialSpent = true;
    }
    const withTraits = bonus.dice.length ? `${attack.damage}+${bonus.dice.join("+")}` : attack.damage;
    const baseDamage = effectDamage > 0 ? `${withTraits}+${effectDamage}` : effectDamage < 0 ? `${withTraits}-${-effectDamage}` : withTraits;
    const damageExpression = crit
      ? critDamageExpression(baseDamage, 0, {
          powerfulCritical: campaign.gameSettings.variantRules.powerfulCritical,
          multiplyNumeric: campaign.gameSettings.variantRules.criticalDamageMods,
        })
      : baseDamage;
    const damageOutcome = rollExpression(damageExpression, undefined, { purpose: { roller: "enemy", kind: "damage", who: enemy.displayName } });
    recordRoll({
      campaignId: campaign.id,
      characterId: target.id,
      requestedBy: "dm",
      kind: "damage",
      parts: actionParts(attack, sheetTarget(target)),
      result: damageOutcome,
      attacker: { kind: "enemy", id: enemy.id, name: enemy.displayName },
      turn,
      // Thrown here, on the server's dice.
      landing: null,
    });

    // Each damage type in the blow meets the target's defenses on its own
    // (a red dragon's fire halves for a tiefling, its teeth do not; a monk
    // immune to poison takes none of a bite's venom). A penalty can bring a
    // hit's damage to 0, never below it.
    const blow = blowByType(attack, damageOutcome, crit);
    // Sepulchral Aura and Numb to the Lash (genre-a-dark-fantasy-wards.ts).
    const warded = darkFantasyWeaponWard(encounter.id, standing.id, getSheetById(target.id) ?? target, attack, shrunk(Math.max(sized.floor, blow.amount)));
    // What a reaction to the hit takes off the blow before it lands.
    const dealt = met.landed({ amount: warded.amount, type: blow.type, parts: blow.parts ? scaledParts(blow.parts, warded.amount) : undefined });
    notes.push(...warded.notes);
    // A critical that came only from the target lying unconscious at 0 within
    // 5 ft (SRD 5.1) keeps the blow's ordinary damage too, read off the same
    // dice: a reaction that later leaves the target standing when it landed
    // replays it as the ordinary hit it then was (reaction-refund.ts). A
    // natural 20 is critical whatever the target.
    const struck = getSheetById(target.id) ?? target;
    const normalRoll = crit ? ordinaryOfCritical(damageOutcome, baseDamage, { multiplyNumeric: campaign.gameSettings.variantRules.criticalDamageMods }) : null;
    const normalBlow = normalRoll ? blowByType(attack, normalRoll, false) : null;
    const asNormal = normalBlow
      ? { raw: shrunk(normalBlow.amount), ...(normalBlow.parts ? { parts: scaledParts(normalBlow.parts, shrunk(normalBlow.amount)) } : {}) }
      : undefined;
    const ordinary = asNormal && !twenty && struck.currentHp <= 0 && critOnlyWhileUnconscious(struck.conditions) ? asNormal : undefined;
    // A critical the natural 20 alone made keeps the blow without its doubled
    // dice too: a reaction that rolls the attack again at disadvantage
    // (Warding Flare, Shadowy Dodge, Protection) and keeps a lower roll that
    // still hits leaves an ordinary hit (last-hit.ts plainOfReroll).
    const plain = asNormal && twenty && !odds.autoCrit ? asNormal : undefined;
    // Any critical's normal figure, for Sentinel at Death's Door (last-hit.ts).
    const normal = asNormal ? { ...asNormal, type: normalBlow?.type ?? "", from: warded.amount } : undefined;
    // What the blow is made of for the target's defenses, kept with the hit
    // so a reaction's replay meets the same clauses (last-hit.ts flags).
    // Damage lands through the damage path: the ward, each type's defenses,
    // temp HP, clamps, audit, concentration and the sheet_updated publish.
    const applied: Record<string, unknown> = dealt <= 0 ? {} : applyPcDamage(campaign, turn.id, getSheetById(target.id) ?? target, {
      amount: Math.min(dealt, 200),
      ...(blow.type ? { type: blow.type } : {}),
      ...(blow.parts ? { parts: scaledParts(blow.parts, dealt) } : {}),
      ...flags,
      // Crits against a dying target count double death-save failures.
      ...(crit ? { crit: true } : {}),
      // Only a melee attack knocks out; a ranged one drops them dying.
      ...(args.nonlethal && !ranged ? { nonlethal: true } : {}),
      reason: `${enemy.displayName}'s ${attack.name}`,
    });
    if (args.nonlethal && ranged && applied.dropped === true) {
      notes.push(`${attack.name} was thrown or shot, and only a melee attack knocks out: ${target.name} is dying, not spared`);
    }
    // Thought Shield: the psychic damage a warlock took goes back to the
    // creature, kept with the swing so a reaction that turns it into a miss
    // takes it back (spell-retort.ts measureRetort).
    // A reaction that could still turn this swing into a miss holds an answer
    // that would slay the creature until the hit is settled (retort-wait.ts).
    const waits = reactionCouldTurn(campaign.id, struck, { total: met.log.roll?.total ?? hitOutcome.total, natural20: twenty, vsAc: targetAc(), melee: !ranged, attackerId: enemy.id, asked: met.log.asked });
    hitAny = true;
    everyHitTurnable &&= waits;
    const psychicBack = measureRetort(enemy.id, () => thoughtShieldBack(campaign, turn, struck, enemy.id, { amount: Math.min(dealt, 200), type: blow.type, parts: blow.parts ? scaledParts(blow.parts, dealt) : undefined, flags }, sheets, sheetsById, waits), (back) => (back.thoughtShield && !back.waiting ? ["Thought Shield"] : []));
    Object.assign(applied, psychicBack.result);
    // What the target took after its resistances, immunities and
    // vulnerabilities (SRD 5.1: "If a creature or an object has resistance
    // to a damage type, damage of that type is halved against it"). The
    // result said the blow as rolled: a raging hero who lost 3 of a club's 6
    // was narrated 6, and the table line read "HIT for 6".
    const taken = dealt > 0 ? meetDefenses(blowDefenses(campaign.id, struck, flags), Math.min(dealt, 200), blow.type, blow.parts ? scaledParts(blow.parts, dealt) : undefined, 0).amount : 0;
    totalDamage += dealt;
    takenTotal += taken;
    previousHit = true;
    if (multiattackDefense) {
      defended = 4;
    }
    hitLog.swing(hitOutcome, targetAc(), {
      hit: true,
      crit,
      raw: dealt,
      advantage,
      type: blow.type ?? "",
      ...(blow.parts ? { parts: scaledParts(blow.parts, dealt) } : {}),
      ranged,
      attack: attack.name,
      ...(ordinary ? { ordinary } : {}),
      ...(plain ? { plain } : {}),
      ...(normal ? { normal } : {}),
      ...(standingAdvantage ? { standingAdvantage } : {}),
      // A hit that was no critical keeps its roll, so a reroll that comes up
      // 20 can make it one (authored-reactions.ts raiseToCritical).
      ...(!crit
        ? {
            critical: {
              expression: baseDamage,
              terms: damageOutcome.terms,
              ...(campaign.gameSettings.variantRules.powerfulCritical ? { powerful: true } : {}),
              ...(campaign.gameSettings.variantRules.criticalDamageMods ? { doubleFlat: true } : {}),
              attack: attack.name,
              scale: blow.amount > 0 ? Math.min(1, warded.amount / blow.amount) : 1,
              from: warded.amount,
            },
          }
        : {}),
      flags,
      met: met.log,
    });
    for (const type of attack.type.split("/")) {
      damageTypes.add(type);
    }
    if (attackerPos && targetPos && !attackerPos.hidden) {
      publishFx(
        campaign.id,
        planAttackFx({
          from: attackerPos.at,
          to: targetPos.at,
          fromTokenId: attackerPos.tokenId,
          toTokenId: targetPos.tokenId,
          hit: true,
          crit,
          ranged,
          sound: weaponSound({ ranged, names: [attack.name] }),
          damage: dealt,
          damageType: attack.type,
          visibility: hitRoll.visibility,
        }),
      );
    } else {
      soundOffBoard(campaign.id, (nowhere) => planAttackFx({ from: nowhere, to: nowhere, hit: true, crit, ranged, sound: weaponSound({ ranged, names: [attack.name] }), damageType: attack.type, visibility: hitRoll.visibility }));
    }
    if (typeof applied.hp === "string") {
      targetHp = applied.hp;
    }
    // What the hit carries besides its damage: a save against poison, a
    // shove to the ground, a grapple (SRD 5.1: the rider is part of the
    // attack, so it is the engine's to resolve).
    // The necrotic part of the blow, for a drain of the target's maximum.
    const byType = Array.isArray(applied.damageByType) ? (applied.damageByType as string[]) : null;
    const necrotic = byType
      ? byType.reduce((sum, part) => sum + (/^(\d+) necrotic\b/i.exec(part) ? Number(/^(\d+)/.exec(part)![1]) : 0), 0)
      : /necrotic/i.test(blow.type ?? attack.type) ? dealt : 0;
    const unridden = getSheetById(target.id);
    // A bite that may swallow ends the grapples its target holds: read first.
    const grips = attack.onHit?.swallow ? gripsHeldBy(campaign.id, target.id) : null;
    const onHit = resolveOnHit(campaign, turn, standing, attack, target.id, { sheets, sheetsById, dealt: { total: dealt, necrotic } });
    // What the spell leaves on whom it hits (creature-spell-hit.ts).
    const spelled = cast ? creatureSpellHit(campaign, turn, cast.use, target.id, sheets, sheetsById) : [];
    const drunk = cast ? measureRetort(standing.id, () => creatureDrinks(campaign, cast.use, taken), (line) => (line ? [cast.use.name] : [])) : null;
    // What the rider laid on the target, kept with the swing: a reaction
    // that turns it into a miss takes it off (reaction-refund.ts), a swallow
    // with the grapples it ended (swallow.ts swallowMark).
    const ridden = getSheetById(target.id);
    const own = [...(Array.isArray(onHit?.riderCondition) ? (onHit.riderCondition as string[]) : []), ...spelled];
    hitLog.laid(unridden && ridden ? (onHit?.swallowed ? swallowMark(campaign.id, unridden, ridden, target.id, grips, own) : riderMarkOf(unridden, ridden, own)) : null);
    // Charge, Pounce, Trampling Charge: the save the run and this hit force,
    // and a Pounce's bonus attack on a creature left prone (enemy-charge.ts).
    const charged = charge
      ? chargeAfterHit(campaign, standing, attack, charge, { id: target.id, name: target.name }, (ridden) => resolveOnHit(campaign, turn, standing, ridden, target.id, { sheets, sheetsById }), () => liesProne(conditionsOf(getSheetById(target.id) ?? target)))
      : [];
    // Fire Shield, Armor of Agathys and Holy Aura answer the blow
    // (spell-retort.ts), kept with the swing with Thought Shield's: a hit a
    // reaction turns into a miss never set them off (reaction-refund.ts).
    const answered = measureRetort(standing.id, () => spellRetort(campaign, turn, standing, target.id, !ranged, spatial.distance === null || spatial.distance <= 1, sheets, sheetsById, struck.tempHp ?? 0, waits), (out) => out.by, (out) => out.shares);
    // Thought Shield's line with the spells': the GM never heard it here.
    const retort = [psychicBack.result.thoughtShield, answered.result.line].filter(Boolean).join(" ") || null;
    hitLog.retort(joinRetorts(joinRetorts(psychicBack.retort, drunk?.retort ?? null), answered.retort));
    hitLog.waiting([...(psychicBack.result.waiting ? [psychicBack.result.waiting] : []), ...answered.result.waiting]);
    if (typeof onHit?.targetHp === "string") {
      targetHp = onHit.targetHp;
    }
    const after = getSheetById(target.id);
    if (applied.dropped || (after && after.currentHp <= 0)) {
      dropped = true;
    }
    // What the blow did to a character at 0 or dropped there (death.ts
    // applyDamageDeathHook): killed outright, failures on the death track,
    // knocked out. The routine said only "falls to 0 HP", so a hero killed by
    // a crit while dying was told to the GM as falling, and the story kept
    // her unconscious (play test 2026-12-19).
    if (typeof applied.note === "string" && (applied.dead === true || typeof applied.dying === "string" || applied.knockedOut === true)) {
      fell = { note: applied.note, ...(applied.dead === true ? { dead: true as const } : {}) };
    }
    // A feature that kept the target on their feet at 1 hit point (Death
    // Ward, Undying Sentinel, Relentless Endurance, Relentless Rage:
    // pc-damage.ts). The damage path said so and the swing dropped it, so
    // the GM told a hero at 1 hit point with no word of why, and a use
    // spent for the day went unsaid (arc run F105).
    const heldUp = typeof applied.relentlessRage === "string"
      ? applied.relentlessRage
      : typeof applied.note === "string" && (applied.deathWard === true || applied.undyingSentinel === true || applied.relentlessEndurance === true || typeof applied.held === "string")
        ? applied.note
        : null;
    swings.push({
      attack: attack.name,
      rolled: hitOutcome.total,
      hit: true,
      ...(crit ? { crit: true } : {}),
      damage: taken,
      ...(met.told.length ? { reactions: met.told } : {}),
      ...(heldUp ? { heldUp } : {}),
      ...(typeof applied.resistance === "string" ? { resistance: applied.resistance } : {}),
      ...(byType ? { damageByType: byType } : {}),
      // A ridden steed struck on its own sheet and gone: its rider's fall
      // (steed-fall.ts), which the swing left out.
      ...(Array.isArray(applied.riderFall) ? { riderFall: applied.riderFall } : {}),
      ...(onHit ?? {}),
      ...(spelled.length ? { riderCondition: own } : {}),
      ...(drunk?.result ? { spellEffect: drunk.result } : {}),
      ...(charged.length ? { charge: charged } : {}),
      ...(retort ? { retort } : {}),
    });
  });

  const closing = lastSwing as { attack: EnemyAttack; ranged: boolean } | null;
  hitLog.close({
    attacker: { kind: "enemy", id: enemy.id, name: enemy.displayName },
    attack: (closing?.attack ?? planned[0]).name,
    type: (closing?.attack ?? planned[0]).type,
    ranged: closing?.ranged ?? false,
  });
  // A feature's retaliation for the attack as a whole, kept with its record:
  // a reaction that leaves none of its swings a hit takes it back.
  const retaliationWaits = hitAny && everyHitTurnable ? ([] as WaitingAnswer[]) : undefined;
  const retaliation = measureRetort(standing.id, () => authoredAfterHit(campaign, { encounter, attacker: standing, target, dealt: totalDamage, taken: takenTotal, ranged: (lastSwing as { ranged: boolean } | null)?.ranged ?? false, attackName: closing?.attack.name, waiting: retaliationWaits }), (lines) => (lines.length > (retaliationWaits?.length ?? 0) ? ["A retaliation"] : []));
  hitLog.afterHit(retaliation.retort);
  hitLog.afterWaiting(retaliationWaits);
  notes.push(...retaliation.result);

  const names = [...new Set(planned.map((attack) => attack.name))];
  const weight = dropped ? null : blowWeightOf(target.name, takenTotal, targetHp);
  // Set inside the routine's callback, where the checker cannot follow it.
  const landed = fell as { note: string; dead?: true } | null;
  return {
    attack: names.join(", "),
    vsAc: targetAc(),
    target: target.name,
    ...(spatial.opportunityAttacks?.length
      ? { opportunityAttacks: spatial.opportunityAttacks }
      : {}),
    ...(planned.length > 1 && !cast ? { multiattack: planned.map((attack) => attack.name).join(", ") } : {}),
    swings,
    hit: swings.some((entry) => entry.hit),
    ...(totalDamage > 0 ? { totalDamage: takenTotal, damageType: [...damageTypes].join("/") } : {}),
    ...(notes.length ? { conditionEffects: notes } : {}),
    ...(targetHp ? { targetHp } : {}),
    // How bad it was, in words (blow-weight-logic.ts): the figures above are
    // never restated, and a hit told as a scratch took most of a hero.
    ...(weight ? { weight } : {}),
    ...(landed ? { ...(dropped ? { dropped: true } : {}), ...landed } : dropped ? { dropped: true, note: `${target.name} falls to 0 HP.` } : {}),
    ...(answersLanded.length ? { answersLanded } : {}),
  };
}

