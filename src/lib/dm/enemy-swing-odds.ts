// The odds of one enemy swing: every source of advantage and disadvantage
// on the monster's attack roll (conditions on both sides, light, weather,
// the Flanking variant, Pack Tactics, a trait that rewards striking first,
// Sunlight Sensitivity, a spell left on
// it, the target's own features) folded into one roll mode, with the notes
// that explain it. Split from enemy-attack.ts, which rolls each swing of the
// routine with what this returns. Nothing is spent or stored here.

import { goadedAway } from "@/lib/dm/goaded";
import { withStandingProtection } from "@/lib/dm/mt-srd-paladin";
import type { Campaign } from "@/lib/db/campaigns";
import { effectOutcome } from "@/lib/dm/effect-tools";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter, type EncounterEnemy } from "@/lib/db/encounters";
import { getSheetById } from "@/lib/db/sheets";
import type { Advantage } from "@/lib/dice";
import { enemyFlanks, enemyShootsInMelee } from "@/lib/dm/attack-spatial";
import { attackSenses, attackSight, characterSenses, enemySenses, fearAsRolled, lightOnAttack } from "@/lib/dm/attack-light";
import { authoredIncomingAttack } from "@/lib/dm/authored-hooks";
import { normalizeClock } from "@/lib/dm/calendar";
import { attackContext, isIncapacitated, mergeAdvantage } from "@/lib/dm/condition-logic";
import { enemyAllyNear } from "@/lib/dm/enemy-approach";
import { enemyExhaustion, hasTrait } from "@/lib/dm/monster-abilities";
import { withLiveDodge } from "@/lib/dm/opportunity";
import type { AdvantageSource } from "@/lib/dm/pc-attack-options";
import { creatureClaim, firstStrike } from "@/lib/dm/first-strike";
import { CHILL_TOUCH_DREAD } from "@/lib/dm/spell-attack-riders";
import { cursedAgainst } from "@/lib/dm/spell-retort";
import { inDirectSunlight } from "@/lib/dm/sunlight";
import { foeHelped } from "@/lib/dm/enemy-help";
import type { underwaterSwing } from "@/lib/dm/underwater";
import { conditionsOf, PRONE, UNCONSCIOUS } from "@/lib/dm/vitals-logic";
import type { ConditionRollRiders } from "@/lib/srd/condition-effects";
import { isConditionNamed } from "@/lib/srd/feature-names";
import { WILDHUNT_SHIFT } from "@/lib/srd/authored-conditions-mt-species";
import { holdsFeat } from "@/lib/srd/feat-effects";

// The Clockwork Soul's trance (authored-resources.json sub_trance_of_order).
const TRANCE_OF_ORDER = "trance of order";
import { weatherRangedRider } from "@/lib/srd/weather";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// A feature on the sheet by name (a Hunter's pick is kept as its own feature).
export function hasFeatureNamed(sheet: CharacterSheet, name: RegExp): boolean {
  return (sheet.features ?? []).some((feature) => name.test(feature.name.trim()));
}

const HELPED_NOTE = "helped by another creature: advantage";

export function enemySwingOdds(input: {
  campaign: Campaign;
  turn: DmTurn;
  encounterId: string;
  // The creature as it stands after the walk in (its live conditions).
  standing: EncounterEnemy;
  target: CharacterSheet;
  requested: { advantage?: Advantage; advantageSource?: AdvantageSource; advantageReason?: string };
  ranged: boolean;
  longRange: boolean;
  // Tiles between the two, null off the map.
  distance: number | null;
  // Both tokens are on an outdoor board, where a gale reaches the shot.
  outdoorsOnMap: boolean;
  // The attack is a spell attack, which no wind blows off its line.
  spell: boolean;
  underwater: ReturnType<typeof underwaterSwing> | null;
  riders: ConditionRollRiders;
  // Multiattack Defense's +4 is already up.
  defended: number;
  // The odds against the target as if it stood: a character at 0 without
  // the unconsciousness and the fall that lying there lays (vitals-logic.ts
  // downConditions). Kept with a hit on them at 0, for a reaction that leaves
  // them standing when it lands (last-hit.ts standingAdvantage).
  standingTarget?: boolean;
}): {
  advantage: Advantage;
  notes: string[];
  autoCrit: boolean;
  authored: ReturnType<typeof authoredIncomingAttack>;
  // An active effect's amount on its attack rolls (set_effect).
  attackBonus: number;
} {
  const { campaign, turn, encounterId, standing, target, requested, ranged, longRange, distance, underwater, riders } = input;
  const effect = effectOutcome(campaign.id, { kind: "enemy", id: standing.id }, "attack");
  // Conditions on both sides drive advantage and auto-crits; the model's
  // situational claim merges in as one more source.
  // Light on a mapped fight: who can see whom (src/lib/dm/attack-light.ts).
  const sight = attackSight({
    campaignId: campaign.id,
    encounterId,
    attacker: { refId: standing.id, senses: enemySenses(standing) },
    target: { refId: target.id, senses: characterSenses(target) },
  });
  const live = getSheetById(target.id) ?? target;
  // Blindsight or truesight past an invisible or blinded side (attack-light.ts).
  const senses = attackSenses(encounterId, { refId: standing.id, senses: enemySenses(standing) }, { refId: target.id, senses: characterSenses(target) });
  const upright = input.standingTarget ? live.conditions.filter((entry) => !isConditionNamed(entry, UNCONSCIOUS) && !isConditionNamed(entry, PRONE)) : null;
  // Alert: an attacker the character cannot see gains nothing by it.
  const alert = holdsFeat(live, "Alert");
  // A claim set aside is said back with the roll (pc-attack-options.ts):
  // dropped in silence, the GM narrated an advantage nobody rolled.
  const own = creatureTraitOdds(campaign.id, encounterId, standing, target);
  const claim = creatureClaim({ requested: requested.advantage, source: requested.advantageSource, reason: requested.advantageReason, byAi: turn.actor === "ai", attacker: standing, targetName: target.name, ...own });
  const conditionContext = attackContext({
    targetAlert: alert,
    ...senses,
    // Frightened weighs on the roll only with its source in sight.
    attackerConditions: fearAsRolled(encounterId, standing.id, standing.conditions, standing.conditionMeta),
    attackerType: standing.stats.type,
    // Dodge is lost with the dodger's speed, and a character at 0 hit
    // points is unconscious and prone whatever wrote the 0.
    // Purity of Spirit stands as the spell would (mt-srd-paladin.ts).
    targetConditions: withStandingProtection(live, withLiveDodge(upright ?? conditionsOf(live))),
    melee: !ranged,
    adjacent: distance === null ? !ranged : distance <= 1,
    // The AI names a circumstance the engine does not decide (pc-attack-options.ts).
    requested: claim.requested,
    targetSeesAttacker: sight?.targetSees !== false,
  });
  // A gale over an outdoor board: disadvantage on ranged weapon attacks, for
  // the monsters exactly as for the party.
  const gale = input.outdoorsOnMap
    ? weatherRangedRider(normalizeClock(campaign.clock).weather, { ranged, spell: input.spell })
    : { disadvantage: false, note: null };
  // A shot with a character at the shooter's elbow, and the Flanking
  // variant, for the monsters exactly as for the party.
  const crowded = ranged && enemyShootsInMelee(encounterId, standing.id, standing.conditions);
  const flanking =
    campaign.gameSettings.variantRules.flanking && !ranged && enemyFlanks(encounterId, standing.id, target.id);
  // Exhaustion 3 or worse: disadvantage on its attack rolls.
  const worn = enemyExhaustion(standing.conditions) >= 3;
  // Sunlight Sensitivity: disadvantage in direct sunlight (sunlight.ts).
  const sunlit = hasTrait(standing.stats, "sunlightSensitivity") && inDirectSunlight(campaign.id);
  const lit = lightOnAttack(sight, { attacker: standing.displayName, target: target.name });
  // The light's advantage is the target not seeing the attacker: none for Alert.
  const light = alert && sight?.targetSees === false ? { ...lit, sources: lit.sources.filter((source) => source !== "advantage") } : lit;
  const liveTarget = live;
  const marks = targetSwingMarks(standing, liveTarget, upright ?? liveTarget.conditions, distance);
  const { chilled, elusive, wildhunt } = marks;
  // Authored subclass features (Among the Dead, Fungal Body, a guardian's mark): authored-hooks.ts.
  const authored = authoredIncomingAttack({ campaignId: campaign.id, encounterId, attacker: standing, target: liveTarget });
  // Another creature's Help against this target (enemy-help.ts).
  const helped = foeHelped(standing.id, target.id);
  const sources: Advantage[] = [
    ...conditionContext.sources,
    ...light.sources,
    ...(helped ? ["advantage" as const] : []),
    ...(gale.disadvantage ? ["disadvantage" as const] : []),
    ...(crowded ? ["disadvantage" as const] : []),
    ...(longRange ? ["disadvantage" as const] : []),
    ...(sunlit ? ["disadvantage" as const] : []),
    ...(worn ? ["disadvantage" as const] : []),
    ...(flanking ? ["advantage" as const] : []),
    ...own.sources,
    ...(chilled ? ["disadvantage" as const] : []),
    ...(underwater?.disadvantage ? ["disadvantage" as const] : []),
    // Bestow Curse on its attacks against the caster (spell-retort.ts).
    ...(cursedAgainst(standing, target.id) ? ["disadvantage" as const] : []),
    // Goaded by another character (goaded.ts).
    ...(goadedAway(standing, target.id) ? ["disadvantage" as const] : []),
    ...riders.advantageSources,
    ...authored.sources,
    // An active effect on its attack rolls (set_effect): its advantage, and
    // its amount on the roll (attackBonus).
    ...(effect.advantage ? ["advantage" as const] : []),
    ...(effect.disadvantage ? ["disadvantage" as const] : []),
  ];
  const advantage: Advantage = mergeAdvantage(elusive ? sources.filter((source) => source !== "advantage") : sources);
  const notes = [
    ...(claim.requested === "none" && claim.note ? [claim.note] : []),
    ...(effect.sources.length ? [`on its attack rolls: ${effect.sources.join("; ")}`] : []),
    ...conditionContext.notes,
    ...light.notes,
    ...(gale.note ? [gale.note] : []),
    ...(crowded ? ["a hostile creature is within 5 feet: disadvantage on ranged attacks"] : []),
    ...(longRange ? ["past its normal range: disadvantage"] : []),
    ...(sunlit ? ["Sunlight Sensitivity: disadvantage in direct sunlight"] : []),
    ...(worn ? [`exhaustion ${enemyExhaustion(standing.conditions)}: disadvantage on attack rolls`] : []),
    ...(flanking ? ["flanking: advantage"] : []),
    ...own.notes,
    ...(helped ? [HELPED_NOTE] : []),
    ...(chilled ? ["Chill Touch: an undead attacks its caster at disadvantage"] : []),
    ...(goadedAway(standing, target.id) ? ["goaded: disadvantage on attacks at anyone but the one who goaded it"] : []),
    ...(underwater?.note ? [underwater.note] : []),
    ...(elusive && sources.includes("advantage") ? [`${wildhunt ? "Wildhunt" : "Elusive"}: no attack roll against ${target.name} has advantage`] : []),
    ...(input.defended ? [`Multiattack Defense: +4 AC against ${standing.displayName}'s later attacks this turn`] : []),
    ...authored.notes,
  ];
  return { advantage, notes, autoCrit: conditionContext.autoCrit || own.crit, authored, attackBonus: effect.bonus };
}

// What the creature's own block gives an attack at this target, whoever or
// whatever it is: Pack Tactics (an ally of it, up and able, beside the target)
// and a trait that rewards striking first (first-strike.ts). A pet or a mount
// is read by its owner's place in the order and square on the board.
export function creatureTraitOdds(campaignId: string, encounterId: string, enemy: EncounterEnemy, target: { id: string; name?: string; displayName?: string }) {
  const pack = hasTrait(enemy.stats, "packTactics") && enemyAllyNear(encounterId, enemy.id, target.id);
  const strike = firstStrike(getActiveEncounter(campaignId), enemy, { id: target.id, name: target.name ?? target.displayName ?? "the target" });
  return {
    pack,
    first: strike.advantage,
    crit: strike.crit,
    sources: (pack || strike.advantage ? ["advantage"] : []) as Advantage[],
    notes: [...(pack ? ["Pack Tactics: advantage"] : []), ...strike.notes],
  };
}

// What the spells and defences between a creature and the character it
// swings at bring to the roll, through whichever door the swing comes (its
// own turn above, its opportunity attack in opportunity.ts, which read none
// of them: a zombie Chill Touch had struck swung at its caster walking away
// on a plain d20, and an Elusive rogue was struck with advantage).
//   chilled  Chill Touch: an undead the caster struck attacks the caster at
//            disadvantage until the end of the caster's next turn
//            (CHILL_TOUCH_DREAD, src/lib/dm/spell-attack-riders.ts; an older
//            row carries only the spell).
//   cursed   Bestow Curse: disadvantage on its attacks at the caster
//            (spell-retort.ts).
//   goaded   a goad by another character (goaded.ts).
//   elusive  no attack roll against them has advantage: Elusive (rogue 18)
//            while not incapacitated, Trance of Order (Clockwork Soul), and a
//            wildhunt shifter's form within 30 feet ("no creature within 30
//            feet of you can make an attack roll with advantage against you,
//            unless you're incapacitated").
// `conditions`: the target's, as the roll reads them. `distance`: tiles
// between the two, null off the map.
export function targetSwingMarks(standing: EncounterEnemy, target: CharacterSheet, conditions: string[], distance: number | null) {
  const chillMeta = standing.conditionMeta as Record<string, { source?: string }>;
  const chilled =
    /undead/i.test(standing.stats.type ?? "") &&
    [CHILL_TOUCH_DREAD, "chill touch"].some(
      (name) => standing.conditions.includes(name) && chillMeta[name]?.source === target.id,
    );
  const cursed = cursedAgainst(standing, target.id);
  const goaded = goadedAway(standing, target.id) !== null;
  const wildhunt =
    target.conditions.some((entry) => isConditionNamed(entry, WILDHUNT_SHIFT)) &&
    (distance === null || distance * 5 <= 30) &&
    !isIncapacitated(conditions);
  const elusive =
    (hasFeatureNamed(target, /^elusive$/i) && !isIncapacitated(conditions)) ||
    target.conditions.some((entry) => isConditionNamed(entry, TRANCE_OF_ORDER)) ||
    wildhunt;
  return {
    chilled,
    elusive,
    wildhunt,
    sources: [...(chilled ? ["disadvantage" as const] : []), ...(cursed ? ["disadvantage" as const] : []), ...(goaded ? ["disadvantage" as const] : [])] as Advantage[],
    notes: [
      ...(chilled ? ["Chill Touch: an undead attacks its caster at disadvantage"] : []),
      ...(goaded ? ["goaded: disadvantage on attacks at anyone but the one who goaded it"] : []),
    ],
  };
}

// The same odds for a swing at another creature's row (issue 503,
// enemy-strike.ts): a dominated ogre at its old ally, a confused wolf at the
// nearest creature. What only a character brings to a defence (Elusive, a
// subclass's ward, a curse its caster laid) has no part here.
export function enemyRowSwingOdds(input: {
  campaign: Campaign;
  encounterId: string;
  standing: EncounterEnemy;
  target: EncounterEnemy;
  requested: Advantage;
  ranged: boolean;
  longRange: boolean;
  distance: number | null;
  outdoorsOnMap: boolean;
  // The attack is a spell attack, which no wind blows off its line.
  spell: boolean;
  riders: ConditionRollRiders;
}): { advantage: Advantage; notes: string[]; autoCrit: boolean; attackBonus: number } {
  const { campaign, encounterId, standing, target, ranged, distance } = input;
  const effect = effectOutcome(campaign.id, { kind: "enemy", id: standing.id }, "attack");
  const sight = attackSight({
    campaignId: campaign.id,
    encounterId,
    attacker: { refId: standing.id, senses: enemySenses(standing) },
    target: { refId: target.id, senses: enemySenses(target) },
  });
  const conditionContext = attackContext({
    ...attackSenses(encounterId, { refId: standing.id, senses: enemySenses(standing) }, { refId: target.id, senses: enemySenses(target) }),
    // Frightened weighs on the roll only with its source in sight.
    attackerConditions: fearAsRolled(encounterId, standing.id, standing.conditions, standing.conditionMeta),
    attackerType: standing.stats.type,
    targetConditions: withLiveDodge(target.conditions),
    melee: !ranged,
    adjacent: distance === null ? !ranged : distance <= 1,
    requested: input.requested,
    targetSeesAttacker: sight?.targetSees !== false,
  });
  const gale = input.outdoorsOnMap ? weatherRangedRider(normalizeClock(campaign.clock).weather, { ranged, spell: input.spell }) : { disadvantage: false, note: null };
  const crowded = ranged && enemyShootsInMelee(encounterId, standing.id, standing.conditions);
  const flanking = campaign.gameSettings.variantRules.flanking && !ranged && enemyFlanks(encounterId, standing.id, target.id);
  const own = creatureTraitOdds(campaign.id, encounterId, standing, target);
  const worn = enemyExhaustion(standing.conditions) >= 3;
  const sunlit = hasTrait(standing.stats, "sunlightSensitivity") && inDirectSunlight(campaign.id);
  const light = lightOnAttack(
    sight,
    { attacker: standing.displayName, target: target.displayName },
  );
  const marks: Array<[boolean, Advantage, string]> = [
    [gale.disadvantage, "disadvantage", gale.note ?? ""],
    [crowded, "disadvantage", "a hostile creature is within 5 feet: disadvantage on ranged attacks"],
    [input.longRange, "disadvantage", "past its normal range: disadvantage"],
    [sunlit, "disadvantage", "Sunlight Sensitivity: disadvantage in direct sunlight"],
    [worn, "disadvantage", `exhaustion ${enemyExhaustion(standing.conditions)}: disadvantage on attack rolls`],
    [flanking, "advantage", "flanking: advantage"],
    ...own.notes.map((note): [boolean, Advantage, string] => [true, "advantage", note]),
    // A goad a character laid: every other creature is "a target other than you" (goaded.ts).
    [goadedAway(standing, target.id) !== null, "disadvantage", "goaded: disadvantage on attacks at anyone but the one who goaded it"],
    [effect.advantage, "advantage", ""],
    [effect.disadvantage, "disadvantage", ""],
  ];
  const advantage = mergeAdvantage([
    ...conditionContext.sources,
    ...light.sources,
    ...input.riders.advantageSources,
    ...marks.filter(([on]) => on).map(([, mode]) => mode),
  ]);
  const notes = [
    ...(effect.sources.length ? [`on its attack rolls: ${effect.sources.join("; ")}`] : []),
    ...conditionContext.notes,
    ...light.notes,
    ...marks.filter(([on, , note]) => on && note).map(([, , note]) => note),
  ];
  return { advantage, notes, autoCrit: conditionContext.autoCrit || own.crit, attackBonus: effect.bonus };
}
