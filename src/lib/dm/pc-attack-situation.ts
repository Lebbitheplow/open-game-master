// Where attacker and target stand and what that does to a player's attack
// roll: the Armor Class to beat with cover, whether the attack is made at
// range, and every source of advantage and disadvantage with the note that
// explains it. Split from pc-attack.ts, which decides the attack. Read-only:
// the board, the conditions, the effects and the settings are looked at,
// nothing is written and nothing is refused.

import { goadedAway } from "@/lib/dm/goaded";
import { cursedAgainst } from "@/lib/dm/spell-retort";
import { attackRollExtras } from "@/lib/dm/attack-roll-extras";
import { whisperedNameHolds } from "@/lib/dm/genre-gh-names";
import { bondRider } from "@/lib/dm/emboldening-bond";
import { shootsFreelyInMelee } from "@/lib/srd/feat-combat";
import type { Campaign } from "@/lib/db/campaigns";
import { inDirectSunlight } from "@/lib/dm/sunlight";
import { partyTrait } from "@/lib/dm/party-traits-logic";
import { hasSunlightSensitivity } from "@/lib/srd/trait-rules";
import type { Encounter, EncounterEnemy } from "@/lib/db/encounters";
import type { Advantage } from "@/lib/dice";
import { enemyAcWithEffects } from "@/lib/dm/ac-effects";
import type { AttackProfile } from "@/lib/dm/attack-logic";
import { thrownAtRange } from "@/lib/dm/attack-rules";
import { attackSightVerdict } from "@/lib/dm/attack-sight";
import {
  characterFlanks,
  characterHasPackmate, grovelingAllyNear,
  characterShootsInMelee,
  creatureCover,
  tilesBetween,
} from "@/lib/dm/attack-spatial";
import { normalizeClock } from "@/lib/dm/calendar";
import { attackContext, exhaustionRollState, mergeAdvantage } from "@/lib/dm/condition-logic";
import type { effectOutcome } from "@/lib/dm/effect-tools";
import { pcAttackSpatials } from "@/lib/dm/map-tools";
import type { FeatureRider } from "@/lib/dm/pc-attack-damage";
import type { ManeuverPick } from "@/lib/dm/pc-attack-plan";
import type { BuiltAttack } from "@/lib/dm/pc-attack-profile";
import { heavyInSmallHands } from "@/lib/dm/attack-burdens";
import { wearsUntrainedArmor } from "@/lib/srd/armor";
import { heavyLoadOnAttack } from "@/lib/dm/load-rules";
import type { CombatRiders } from "@/lib/srd/feature-effects";
import { weatherRangedRider } from "@/lib/srd/weather";
import { characterSwims, isImmersed, underwaterSwing } from "@/lib/dm/underwater";
import type { XY } from "@/lib/battlemap/types";
import { getBattleMapForEncounter, getTokenByRef } from "@/lib/db/battle-maps";
import { footprintDistance } from "@/lib/battlemap/footprint";
import { tokenFootprint } from "@/lib/dm/board-reach";
import type { CharacterSheet } from "@/lib/schemas/sheet";

import { heldHelp } from "@/lib/dm/help-logic";
import { holdsFeature } from "@/lib/srd/feature-names";
import { authoredAttackSituation } from "@/lib/dm/authored-hooks";
import { featUsable } from "@/lib/srd/feat-use";
import { effectiveAbilities } from "@/lib/srd/magic-items";
import { sheetCreatureType } from "@/lib/dm/summon-rules";

export type AttackGeometry = ReturnType<typeof attackGeometry>;

export function attackGeometry(
  campaignId: string,
  encounterId: string,
  sheetId: string,
  enemy: EncounterEnemy,
  profile: AttackProfile,
  // The square the strike is made from when it is not the attacker's own
  // (Spiritual Weapon's weapon, issue 659): cover, the distance, and a prone
  // target's "within 5 feet" are all read from there. Sight stays the
  // attacker's: they make the roll.
  from?: XY,
) {
  // Terrain cover raises the AC to beat; a shot past normal range is taken
  // at disadvantage.
  const spatials = pcAttackSpatials(encounterId, sheetId, enemy.id, {
    ranged: profile.ranged,
    rangeTiles: profile.rangeTiles,
    thrown: profile.thrown,
  }, from);
  // A creature in the line gives half cover; the better cover counts.
  const screen = spatials.cover < 5 ? creatureCover(encounterId, sheetId, enemy.id, from) : null;
  const cover: 0 | 2 | 5 = screen && spatials.cover < 2 ? 2 : spatials.cover;
  // How far apart the two stand, when the board knows. A thrown weapon is a
  // ranged attack once it leaves the hand, a melee one inside its reach
  // (buildAttackProfile asks the same for a versatile weapon's die).
  const apart = from ? squaresFrom(encounterId, from, enemy.id) : tilesBetween(encounterId, sheetId, enemy.id);
  const atRange = profile.ranged || thrownAtRange(profile, apart);
  const effectiveAc = enemyAcWithEffects(campaignId, enemy, atRange) + cover;
  const withinFiveFeet = apart === null ? !profile.ranged : apart <= 1;
  return { spatials, cover, screen, effectiveAc, apart, atRange, withinFiveFeet, from: from ?? null };
}

// Tiles from a square to a creature's nearest square, or null off the board.
function squaresFrom(encounterId: string, from: XY, refId: string): number | null {
  const map = getBattleMapForEncounter(encounterId);
  const target = map ? getTokenByRef(map.id, refId) : null;
  return target ? footprintDistance(from, 1, target, tokenFootprint(target)) : null;
}

type EffectOutcome = ReturnType<typeof effectOutcome>;

// Every note and advantage source for the roll, in the order the table
// reads them.
export function attackSituation(input: {
  campaign: Campaign;
  encounter: Encounter;
  sheet: CharacterSheet;
  enemy: EncounterEnemy;
  requested: Advantage | undefined;
  geometry: AttackGeometry;
  profile: AttackProfile;
  kind: BuiltAttack["kind"];
  special: BuiltAttack["special"];
  scalingNote: string | null;
  riders: CombatRiders;
  rageBonus: number;
  attackEffect: EffectOutcome;
  damageEffect: EffectOutcome;
  onHitNotes: string[];
  featureRiders: FeatureRider[];
  maneuver: ManeuverPick | null;
  // Reckless Attack's advantage on this swing (pc-attack-options.ts).
  recklessAdvantage?: boolean;
  // What became of the caller's advantage claim, for the notes.
  claimNote?: string | null;
  // Inspiration spent on this roll.
  inspired?: boolean;
}) {
  const { campaign, encounter, sheet, enemy, geometry, profile, kind, maneuver } = input;
  const { spatials, apart, atRange } = geometry;

  // Conditions on both sides drive advantage and auto-crits; the model's
  // situational claim merges in as one more source.
  // Light on a mapped fight, blindsight or truesight past an invisible side,
  // Feral Senses and a fear out of sight: attack-sight.ts, which the board
  // view's edges send to the Hand's preview as well.
  const seen = attackSightVerdict({ campaignId: campaign.id, encounterId: encounter.id, sheet, enemy });
  const sight = seen.sight;
  const conditionContext = attackContext({
    ...seen.senses,
    attackerConditions: seen.attackerConditions,
    targetConditions: seen.targetConditions,
    melee: !atRange,
    adjacent: geometry.withinFiveFeet,
    requested: input.requested ?? "none",
    // What the attacker is, for a ward against some kinds (Protection from
    // Evil and Good on the target turns a fiend steed's hoof aside).
    attackerType: sheetCreatureType(sheet),
    targetSeesAttacker: sight?.targetSees !== false,
  });
  const light = { sources: seen.light };
  conditionContext.notes.push(...seen.notes);
  const exhaustion = exhaustionRollState(sheet.exhaustion ?? 0, "attack");
  if (exhaustion.note) {
    conditionContext.notes.push(exhaustion.note);
  }
  if (input.rageBonus) {
    conditionContext.notes.push(`raging: +${input.rageBonus} melee damage`);
  }
  for (const note of profile.riderNotes) {
    conditionContext.notes.push(note);
  }
  if (input.scalingNote) {
    conditionContext.notes.push(input.scalingNote);
  }
  if (input.attackEffect.sources.length) {
    conditionContext.notes.push(`on attack rolls: ${input.attackEffect.sources.join("; ")}`);
  }
  if (input.damageEffect.sources.length) {
    conditionContext.notes.push(`on damage rolls: ${input.damageEffect.sources.join("; ")}`);
  }
  if (geometry.cover) {
    conditionContext.notes.push(
      `${enemy.displayName} has ${geometry.cover === 2 ? "half" : "three-quarters"} cover${
        geometry.screen && geometry.cover === 2 ? ` behind ${geometry.screen}` : ""
      }: +${geometry.cover} AC`,
    );
  }
  if (spatials.longRange) {
    conditionContext.notes.push("beyond normal range: disadvantage");
  }
  // A ranged attack with a hostile creature at the attacker's elbow.
  // Crossbow Expert and Gunner shoot freely with a foe at their elbow.
  // A shot from something the attacker made (the Force Ballista from its
  // cannon) is not taken from the attacker's elbow (issue 659).
  const crowded = atRange && !geometry.from && !shootsFreelyInMelee(sheet) && characterShootsInMelee(encounter.id, sheet.id, sheet.conditions);
  if (crowded) {
    conditionContext.notes.push("a hostile creature is within 5 feet: disadvantage on ranged attacks");
  }
  // The lance is unwieldy up close.
  const lanceClose = input.special === "lance" && apart !== null && apart <= 1;
  if (lanceClose) {
    conditionContext.notes.push("a lance against a target within 5 feet: disadvantage");
  }
  // Variant: Flanking. An ally on the far side of the target. A weapon a
  // spell made is no creature and flanks nobody (issue 659).
  const flanking =
    campaign.gameSettings.variantRules.flanking &&
    !atRange &&
    kind !== "spell" &&
    !geometry.from &&
    characterFlanks(encounter.id, sheet.id, enemy.id);
  if (flanking) {
    conditionContext.notes.push("flanking: advantage");
  }
  // Pack Tactics (a kobold, a wolf's shape, a conjured wolf: party-traits.ts):
  // advantage on an attack roll against a creature with an ally of the
  // attacker, not incapacitated, within 5 feet of it. Any attack roll, a
  // spell's too; before this it was a name on the sheet.
  const packTactics = (holdsFeature(sheet, "pack tactics") || partyTrait(sheet, "packTactics")) && characterHasPackmate(encounter.id, sheet.id, enemy.id);
  if (packTactics) {
    conditionContext.notes.push("Pack Tactics: an ally beside the target, advantage");
  }
  // Grovel, Cower, and Beg: a pleading ally (a kobold) within 10 feet of the
  // target, which can see it; any attack roll, a spell's too.
  const groveler = grovelingAllyNear(encounter.id, sheet.id, enemy.id);
  if (groveler) {
    conditionContext.notes.push(`${groveler} grovels within 10 feet of the target: advantage`);
  }
  // A held Help: advantage on this attack, which spends it.
  // Only a Help given against this enemy (src/lib/dm/help-logic.ts).
  const helped = heldHelp(sheet, { enemyId: enemy.id });
  if (helped) {
    conditionContext.notes.push("spends the Help their ally gave them: advantage");
  }
  if (input.claimNote) {
    conditionContext.notes.push(input.claimNote);
  }
  if (input.recklessAdvantage) {
    conditionContext.notes.push("attacking recklessly: advantage");
  }
  if (input.inspired) {
    conditionContext.notes.push("spends their Inspiration: advantage");
  }
  // The Grappler feat: advantage against the creature its holder grapples,
  // while their Strength still meets its 13 (srd/feat-use.ts).
  const grappling =
    featUsable(sheet, "Grappler", effectiveAbilities(sheet.abilities, sheet.equipment ?? [], sheet)) &&
    enemy.conditions.some(
      (entry) =>
        entry.trim().toLowerCase() === "grappled" &&
        (enemy.conditionMeta as Record<string, { source?: string } | undefined>)[entry]?.source === sheet.id,
    );
  // Authored subclass features (Assassinate, Avenging Angel, the wolf totem): authored-hooks.ts.
  const authored = authoredAttackSituation({ campaignId: campaign.id, encounter, sheet, enemy, melee: !atRange });
  conditionContext.notes.push(...authored.notes);
  conditionContext.autoCrit = conditionContext.autoCrit || Boolean(authored.autoCrit);
  if (grappling) {
    conditionContext.notes.push(`Grappler: advantage against the creature ${sheet.name} grapples`);
  }
  if (maneuver) {
    conditionContext.notes.push(
      `${maneuver.name}: +1${maneuver.die} ${
        maneuver.precision ? "to the attack roll, the Superiority Die spent on the roll" : "damage on a hit, which spends the Superiority Die"
      }${maneuver.rider ? `, ${maneuver.rider.save.toUpperCase()} save rider on a hit` : ""}`,
    );
  }

  // Effect conditions on the attacker's own roll: Bless's +1d4, Bane's
  // -1d4, True Strike's one-shot advantage, a mote's inspiration die
  // (attack-roll-extras.ts, which the Hand's cards print from too).
  const attackRiders = attackRollExtras(sheet, bondRider(campaign.id, sheet), kind === "weapon" ? profile : undefined, kind === "weapon" ? null : (sheet.spellcasting?.ability ?? null));
  // A mark an authored feature leaves for one attack (Entropic Ward's).
  attackRiders.spent.push(...authored.spent);
  conditionContext.notes.push(...attackRiders.notes, ...input.onHitNotes);
  for (const rider of input.featureRiders) {
    conditionContext.notes.push(
      `${rider.feature}: +${rider.dice}${rider.type ? ` ${rider.type}` : ""} damage`,
    );
  }
  if (input.riders.magicalAttacks && kind !== "spell") {
    conditionContext.notes.push("their attacks count as magical for overcoming resistance");
  }
  // SRD heavy property: Small creatures swing oversized weapons at
  // disadvantage.
  // Giant Foe lifts the Small character's heavy-weapon disadvantage (feat-combat.ts).
  const smallWithHeavy = heavyInSmallHands(sheet, profile);
  // Sunlight Sensitivity: in direct sunlight, disadvantage (sunlight.ts).
  const sunlit = (hasSunlightSensitivity(sheet) || partyTrait(sheet, "sunlightSensitivity")) && inDirectSunlight(campaign.id);
  if (sunlit) {
    conditionContext.notes.push(`${sheet.name} is in direct sunlight (Sunlight Sensitivity): disadvantage`);
  }
  // Bestow Curse on this character, by the creature they now attack.
  const cursed = cursedAgainst(sheet, enemy.id);
  if (cursed) {
    conditionContext.notes.push(`${sheet.name} is cursed by ${enemy.displayName} (Bestow Curse): disadvantage on attack rolls against it`);
  }
  // A character of the other side goaded by one of the party (goaded.ts):
  // Compelled Duel, Goading Attack or Panache, as an enemy's own swing reads it.
  const goaded = goadedAway(sheet, enemy.id) !== null;
  if (goaded) {
    conditionContext.notes.push(`${sheet.name} is goaded: disadvantage on attacks at anyone but the one who goaded them`);
  }
  if (smallWithHeavy) {
    conditionContext.notes.push(
      `${profile.weapon} is a heavy weapon and ${sheet.name} is Small: disadvantage`,
    );
  }
  // SRD armor: worn without the training for it, every attack that uses
  // Strength or Dexterity is made at disadvantage. A spell attack uses the
  // casting ability and is the cast guard's business.
  const armorUntrained = kind !== "spell" && wearsUntrainedArmor(sheet);
  if (armorUntrained) {
    conditionContext.notes.push(
      `${sheet.name} wears armor they are not trained in: disadvantage`,
    );
  }
  // Variant: Encumbrance. A heavily loaded character swings at disadvantage
  // like any other physical roll (load-rules.ts heavyLoadOnAttack).
  const heavyLoad = heavyLoadOnAttack(campaign, sheet);
  if (heavyLoad) {
    conditionContext.notes.push(heavyLoad);
  }
  // A gale over an outdoor board: disadvantage on ranged weapon attacks. A
  // handaxe swung at whoever stands beside its bearer is no ranged one.
  const gale = spatials.outdoors
    ? weatherRangedRider(normalizeClock(campaign.clock).weather, { ranged: atRange, spell: kind === "spell" })
    : { disadvantage: false, note: null };
  if (gale.note) {
    conditionContext.notes.push(gale.note);
  }
  // Under the water: weapons not made for it (src/lib/dm/underwater.ts).
  const underwater = kind !== "spell" && isImmersed(campaign.id, sheet.id)
    ? underwaterSwing({ weapon: profile.weapon, base: profile.base, melee: !atRange, swims: characterSwims(sheet), beyondNormal: spatials.longRange })
    : null;
  if (underwater?.note) {
    conditionContext.notes.push(underwater.note);
  }
  // Whispered Names: the occultist's first spell attack this fight on a
  // creature whose name they know (genre-gh-names.ts).
  const whispered = kind === "spell" && whisperedNameHolds(encounter, sheet, enemy);
  if (whispered) {
    conditionContext.notes.push("Whispered Names: advantage, knowing its name");
  }
  // Every source, kept for the plan's last ones (a feint, Powerful
  // Attacker): advantage and disadvantage cancel once over them all.
  const sources: Advantage[] = [
    ...conditionContext.sources,
    exhaustion.advantage,
    ...(heavyLoad ? ["disadvantage" as const] : []),
    ...attackRiders.advantageSources,
    ...(input.attackEffect.advantage ? ["advantage" as const] : []),
    ...(input.attackEffect.disadvantage ? ["disadvantage" as const] : []),
    ...(helped ? ["advantage" as const] : []),
    ...(cursed ? ["disadvantage" as const] : []),
    ...(goaded ? ["disadvantage" as const] : []),
    ...(flanking ? ["advantage" as const] : []),
    ...(packTactics ? ["advantage" as const] : []),
    ...(groveler ? ["advantage" as const] : []),
    ...(input.recklessAdvantage ? ["advantage" as const] : []),
    ...(input.inspired ? ["advantage" as const] : []),
    ...(whispered ? ["advantage" as const] : []),
    ...light.sources,
    ...(grappling ? ["advantage" as const] : []),
    ...authored.sources,
    ...(spatials.longRange ? ["disadvantage" as const] : []),
    ...(crowded ? ["disadvantage" as const] : []),
    ...(lanceClose ? ["disadvantage" as const] : []),
    ...(smallWithHeavy ? ["disadvantage" as const] : []),
    ...(sunlit ? ["disadvantage" as const] : []),
    ...(armorUntrained ? ["disadvantage" as const] : []),
    ...(gale.disadvantage ? ["disadvantage" as const] : []),
    ...(underwater?.disadvantage ? ["disadvantage" as const] : []),
  ];
  return { context: conditionContext, advantage: mergeAdvantage(sources), sources, helped, attackRiders, sight };
}
