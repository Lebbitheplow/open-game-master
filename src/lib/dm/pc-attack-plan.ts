// Everything that can refuse a player's attack, asked in one place and in
// one order, and then what the attack carries once nothing can: its
// profile and damage dice, the notes and advantage of the roll, and the
// turn budget it will spend. Split from pc-attack.ts, which spends what
// this plans and rolls it. Nothing is spent here: the cast is a dry run,
// the quiver is only counted, the maneuver's pool and the smite's slot are
// only looked at, and the budget is a copy until pc-attack.ts stores it.

import { engineSituational } from "@/lib/dm/situational-auto";
import { shotDistanceNote } from "@/lib/dm/shot-distance";
import { silverTideRider } from "@/lib/dm/genre-cc-a-dark-fantasy";
import { secondSneakKey } from "@/lib/dm/mt-mr-turn";
import { luckPointsLeft } from "@/lib/srd/class-resources";
import { ownTurnOf } from "@/lib/dm/held-turn";
import { mergeAdvantage } from "@/lib/dm/condition-logic";
import { mountedAdvantage } from "@/lib/dm/ar-wbf-feat-doors";
import { steampunkAttackCover } from "@/lib/dm/genre-b-steampunk-cover";
import { goreDriftRefusal } from "@/lib/dm/genre-gb-gore-drift";
import { coverFeatName, damageShakesConcentration, elementalAdeptApplies, flamesOfPhlegethosApplies, floorDamageDice, rerollOnesDice, hasSkulker, polearmButtDamage, powerAttackFeat, shotIgnoresCover, shotIgnoresLongRange, spellIgnoresCover, stunningSniperApplies } from "@/lib/srd/feat-combat";
import { underwaterRangeMiss } from "@/lib/dm/underwater";
import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { listEnemies, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import type { Advantage } from "@/lib/dice";
import { budgetApplies, spendAction, spendAttack, type TurnBudget } from "@/lib/dm/action-budget";
import { pactWeaponAttack } from "@/lib/srd/pact-weapon";
import type { AttackProfile } from "@/lib/dm/attack-logic";
import { dualWields, isUndeadOrFiend, offHandProblem, slotFree, smiteDice } from "@/lib/dm/attack-rules";
import { drawRow, gearKindOf, guessedRehand, handsFor, handsFullError, rehandLine, spendInteraction } from "@/lib/dm/gear-hands";
import { aiPlaysSheet } from "@/lib/dm/companion-command";
import { askPlayerWords, noteHandsFullAsk } from "@/lib/dm/hands-full-ask";
import { wearingIsExplicit } from "@/lib/srd/armor";
import type { EquipmentItem, CharacterSheet } from "@/lib/schemas/sheet";
import { planMarks, type MarkPlan } from "@/lib/dm/attack-marks";
import type { TypedRider } from "@/lib/dm/damage-parts";
import { itemRidersAgainst } from "@/lib/dm/gear-attack";
import { oathbowShot, swornElsewhere, withOathDice } from "@/lib/dm/oathbow";
import { checkPcAttackRange } from "@/lib/dm/map-tools";
import type { PcAttackArgs } from "@/lib/dm/pc-attack";
import { graveTouchedType } from "@/lib/dm/ar-wbf-warlock-grave-logic";
import {
  claimOncePerTurnRiders,
  foldDamageRiders,
  withSneakAttack,
} from "@/lib/dm/pc-attack-damage";
import { gatePcAttack } from "@/lib/dm/pc-attack-gate";
import { checkAttackOptions, claimedAdvantage, type AttackOptions } from "@/lib/dm/pc-attack-options";
import { spendAttackEconomy } from "@/lib/dm/pc-attack-spend";
import { ambushAttackDie, distantStrikeRefusal } from "@/lib/dm/turn-extra-attacks-logic";
import { tilesBetween } from "@/lib/dm/attack-spatial";
import { buildAttackProfile, type BuiltAttack } from "@/lib/dm/pc-attack-profile";
import { pickManeuver, type OnHitSpends } from "@/lib/dm/pc-attack-riders";
import type { ManeuverUse } from "@/lib/dm/maneuver-rules";
import type { Sight } from "@/lib/dm/attack-light";
import { attackGeometry, attackSituation } from "@/lib/dm/pc-attack-situation";
import { missileDeflection, reachThroughProblem } from "@/lib/dm/zone-rules";
import { planConjuredStrike, type ConjuredStrike } from "@/lib/dm/conjured-strike";
import { sheetCreatureType } from "@/lib/dm/summon-rules";
import { spellWardOn } from "@/lib/dm/cast-reach";
import { spellDamageFor, spellFactsFor } from "@/lib/content";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { castFromElsewhere } from "@/lib/dm/cast-origin";
import { checkAttackSpell } from "@/lib/dm/pc-attack-spell";
import { attacksAllowedFor, budgetFor } from "@/lib/dm/turn-budget";
import { ranStraight } from "@/lib/dm/ar-wbf-feat-turn";
import { partyChargeFor } from "@/lib/dm/party-charge";
import { sheetBlock, sheetNaturalName, withChargeProfile } from "@/lib/dm/party-charge-logic";
import type { ChargeTrait } from "@/lib/dm/charge-logic";
import { textKey } from "@/lib/language/text-logic";
import { acBreakdownFor } from "@/lib/srd";
import { foeSlayerBonus } from "@/lib/dm/attack-features";
import { carriesPoison, type OpenHandChoice } from "@/lib/dm/attack-onhit";
import { rapidStrike, rapidStrikeOwed, secondWeaponProblem } from "@/lib/dm/authored-attacks";
import { curseRider } from "@/lib/dm/spell-retort";
import type { AmmoSpend } from "@/lib/srd/ammunition";
import { spendAmmo } from "@/lib/srd/ammunition";
import { conditionTurnShape } from "@/lib/srd/condition-effects";
import { conditionsSpentAgainst } from "@/lib/srd/condition-effect-queries";
import type { ConditionRollRiders } from "@/lib/srd/condition-effects";
import { toolError, type ToolError } from "@/lib/dm/tool-errors";
import { spentSlotRefusal } from "@/lib/dm/cast-rules";
import { infusionWorn, makesOwnAmmunition } from "@/lib/srd/infusions";
import { genreCastsAtMaximum } from "@/lib/dm/genre-a-casts";
import { maximumOf } from "@/lib/dm/heal-spell";
import { bundledSpellFacts } from "@/lib/srd/spell-facts";

// A Battle Master maneuver riding the swing.
export type ManeuverPick = {
  name: string;
  die: string;
  precision: boolean;
  rider: { condition: string; save: "str" | "wis" } | null;
  // How it is taken beyond the die (src/lib/dm/maneuver-rules.ts).
  use: ManeuverUse;
};

// One attack, checked and assembled. `profile`, `maneuver` and the notes
// change as the attack is paid for and rolled.
export type AttackPlan = {
  // The square a conjured weapon strikes from, moved there once the attack
  // is paid for (src/lib/dm/conjured-strike.ts), or null.
  conjured: ConjuredStrike | null;
  campaign: Campaign;
  turn: DmTurn;
  encounter: Encounter;
  sheet: CharacterSheet;
  sheets: CharacterSheet[];
  sheetsById: Map<string, CharacterSheet>;
  args: PcAttackArgs;
  enemy: EncounterEnemy;
  derived: BuiltAttack["derived"];
  riders: BuiltAttack["riders"];
  kind: BuiltAttack["kind"];
  special: BuiltAttack["special"];
  profile: AttackProfile;
  castsSpell: boolean;
  spellSlotLevel: number | null;
  // Overchannel: the spell's dice land at their maximum (caster-features.ts).
  overchannel: boolean;
  weaponAttack: boolean;
  ammo: AmmoSpend | null;
  // An Oathbow shot that swears its target, written once the shot is made
  // (pc-attack.ts, oathbow.ts).
  swearOath?: boolean;
  // A magic ammunition line spent by the shot, as the fight's tally names it
  // (pc-attack.ts, ammo-tally.ts): its hit is counted there.
  magicAmmo?: string;
  // A weapon not in hand, drawn as part of the attack (issue #424): the pack
  // after the draw, and the line the result says.
  drawn: { equipment: EquipmentItem[]; note: string } | null;
  typedRiders: TypedRider[];
  // Once-per-turn riders already used this turn: they left the expression.
  droppedRiders: string[];
  // The once-per-turn riders this attack carries, spent only by a hit
  // (pc-attack-damage.ts claimHitRiders).
  hitClaims: string[];
  effectiveAc: number;
  atRange: boolean;
  context: { advantage: Advantage; autoCrit: boolean; notes: string[] };
  helped: string | null;
  attackRiders: ConditionRollRiders;
  // Who the light lets see whom (attack-light.ts): null off the board.
  sight: Sight | null;
  maneuver: ManeuverPick | null;
  smite: OnHitSpends["smite"];
  // The feature options the attack carries (src/lib/dm/pc-attack-options.ts).
  options: AttackOptions;
  // Hunter's Mark and Hex: whose die rides this hit, and the marks it places.
  marks: MarkPlan;
  // The attacker's conditions the first hit uses up (the smites).
  hitSpent: string[];
  // The target's conditions this attack roll uses up (Guiding Bolt).
  targetSpent: string[];
  advantage: Advantage;
  budget: TurnBudget | null;
  // Elemental Adept covers this attack spell's damage type (feat-combat.ts).
  elementalAdept: boolean;
  // A two-type spell's other type the feat covers (Ice Storm's cold for a cold
  // adept): that part's resistance is set aside, the first type's is not.
  adeptOthers: string[];
  // A Mage Slayer's melee weapon hit from within 5 feet: the target's
  // concentration save is at disadvantage (feat-combat.ts).
  mageSlayer: boolean;
  // The features and effects that ride this attack beyond its damage
  // (src/lib/dm/attack-features.ts, attack-onhit.ts).
  extras: AttackExtras;
  // Why the attack is made, and spent, and misses with no roll (SRD 5.1):
  // an arrow into a Wind Wall, a shot past normal range underwater, a spell
  // a ward or the target's own immunity turns. Null for a rolled attack.
  missesBecause: string | null;
};

export type AttackExtras = {
  // Inspiration spent for the roll's advantage.
  inspired: boolean;
  // Stunning Sniper's stun in place of the doubled damage (resolve).
  stunShot?: boolean;
  // A luck point on the attack roll: an extra d20, the best kept.
  luck?: boolean;
  // Stroke of Luck declared: a miss becomes a hit and spends the use.
  strokeOfLuck: boolean;
  // Foe Slayer's bonus open to this attack (0 when none).
  foeSlayer: number;
  // Open Hand Technique on this Flurry of Blows strike, and its ki DC.
  openHand: { choice: OpenHandChoice; dc: number; waits?: boolean } | null;
  // Hurl Through Hell on the hit.
  hurl: boolean;
  // The weapon carries a coat of basic poison.
  poison: boolean;
  // Temporary hit points the hit gives the attacker (Hungry Jaws).
  tempHp?: { amount: number; feature: string };
  // The reaction attack is Giant Killer's.
  giantKiller: boolean;
  // A reaction feature's attack (pc-attack.ts): no readied action spends with it.
  reactionAttack: boolean;
  // The holder's own turn, kept for its once-a-turn riders alone.
  turnRiders: TurnBudget | null;
  // The charge this hit rides (party-charge.ts).
  charge?: ChargeTrait;
};

export function planPcAttack(input: {
  campaign: Campaign;
  turn: DmTurn;
  encounter: Encounter;
  sheet: CharacterSheet;
  args: PcAttackArgs;
  sheets: CharacterSheet[];
  sheetsById: Map<string, CharacterSheet>;
  // A dry run asking whether the attack would stand once its attacker walked
  // into reach (pc_attack's approach, src/lib/dm/pc-attack-approach.ts).
  skipReach?: boolean;
  // A target the rules chose, on either side (pc-attack-gate.ts).
  anySide?: boolean;
  reactionAttack?: boolean;
}): AttackPlan | { refused: ToolError } {
  const { campaign, turn, encounter, sheet, sheets, sheetsById } = input;
  // A Flurry of Blows strike is a bonus-action unarmed strike the ki already
  // paid for (src/lib/dm/bonus-actions.ts): one sent as Martial Arts' or a
  // feature's bonus attack while the flurry has strikes left is one of
  // them, not a second bonus action.
  const flurryLeft = budgetFor(encounter, sheet.id, attacksAllowedFor(sheet))?.flurryStrikes ?? 0;
  const args =
    flurryLeft > 0 && (input.args.bonusAttack === "martial arts" || input.args.bonusAttack === "feature") && textKey(input.args.weapon ?? "") === "unarmed strike"
      ? { ...input.args, bonusAttack: undefined }
      : input.args;

  // ---- refusals: everything that can stop this attack, before any spend ----

  // Whether the attacker may attack now and the target can be attacked at
  // all (src/lib/dm/pc-attack-gate.ts).
  const gate = gatePcAttack({ campaign, encounter, sheet, args, anySide: input.anySide, reactionAttack: input.reactionAttack });
  if ("refused" in gate) {
    return gate;
  }
  const { enemy, giantKiller } = gate;

  const built = buildAttackProfile(campaign.id, sheet, args, { apart: tilesBetween(encounter.id, sheet.id, enemy.id), ownTurn: ownTurnOf(encounter, sheet.id), creature: enemy });
  if ("error" in built) {
    return { refused: built };
  }
  // Hooves and stomps that strike "one prone creature" (an elk's, an
  // elephant's): a standing target is out of their reach.
  if (built.profile.proneTargetsOnly && !enemy.conditions.includes("prone")) {
    return { refused: { error: `${built.profile.weapon} strikes only a prone creature, and ${enemy.displayName} is not prone. Nothing was rolled.`, refused: "rules" } };
  }
  const { riders, kind, grantedBonusAction } = built;

  // An attack-roll spell is a cast: the guard's dry run (src/lib/dm/pc-attack-spell.ts).
  const spell = checkAttackSpell({
    campaign,
    turn,
    sheet,
    args,
    kind,
    profile: built.profile,
    creature: enemy,
    sheets,
    sheetsById,
  });
  if ("refused" in spell) {
    return spell;
  }
  let profile = spell.profile;
  const weaponAttack = kind === "weapon" || kind === "natural";
  // Cast from a higher slot, or out of a ring at the level it was stored, the
  // spell rolls that level's dice (cast-reach.ts spellAttackReach), and the line
  // naming its dice says so: it said "4d6 at its base level" over a 5d6 Guiding
  // Bolt, and the narrator read it.
  const upcastNote =
    kind === "spell" && args.spell && built.scalingNote && spell.spellSlotLevel
      ? spellDamageFor({ spell: args.spell, userIds: spellAuthorsFor(campaign), casterLevel: sheet.level, slotLevel: spell.spellSlotLevel, target: enemy })?.note ?? null
      : null;

  // Ammunition, when the table asked for it: an empty quiver is a refused
  // attack, not a missed one. Only looked at here; the round leaves the
  // quiver in pc-attack.ts, once nothing else can refuse the shot.
  // Repeating Shot makes its own ammunition (src/lib/srd/infusions.ts).
  // A shot that names its ammunition (a +1 arrow) spends that piece whether
  // or not the table counts arrows: the magic piece is a thing the hero
  // has a few of, and unspent it would add its bonus to every shot.
  const ammo =
    (campaign.gameSettings.variantRules.ammunition || args.ammo) && profile.base && !makesOwnAmmunition(sheet.equipment, profile.weapon)
      ? spendAmmo(sheet.equipment, { base: profile.base, name: profile.weapon }, sheet.name, args.ammo)
      : null;
  if (ammo && !ammo.ok) {
    return { refused: toolError(ammo) };
  }

  // A strike from something the spell made is measured from it: Spiritual
  // Weapon's weapon flies up to 20 feet and strikes a creature within 5 feet
  // of itself, wherever its cleric stands (issue 659). Measured from the
  // cleric, the GM walked the cleric up to the foe instead.
  const conjuredPlan = built.conjured && !input.skipReach ? planConjuredStrike({ encounter, sheet, enemy, attackName: profile.weapon, from: built.conjured }) : null;
  if (conjuredPlan && "refused" in conjuredPlan) {
    return conjuredPlan;
  }
  const conjured = conjuredPlan?.strike ?? null;
  // Battle-map positions are authoritative; players move their own tokens,
  // so an out-of-reach attack is refused rather than auto-approached.
  const reachOptions = {
    ranged: profile.ranged,
    rangeTiles: profile.rangeTiles,
    reachTiles: profile.reachTiles,
    thrown: profile.thrown,
    longRangeTiles: profile.longRangeTiles,
  };
  let rangeError = input.skipReach || built.conjured ? null : checkPcAttackRange(encounter.id, sheet.id, enemy.id, reachOptions);
  // An attack-roll spell cast from another square when it does not reach
  // from their own (cast-origin.ts: a Scribes wizard's spellbook mind, a
  // wildfire spirit).
  const mindAt = rangeError && kind === "spell" && args.spell
    ? castFromElsewhere({ encounterId: encounter.id, casterId: sheet.id, facts: spellFactsFor(args.spell, spellAuthorsFor(campaign)), reachesFrom: (from) => checkPcAttackRange(encounter.id, sheet.id, enemy.id, { ...reachOptions, from }) === null })
    : null;
  if (mindAt) {
    rangeError = null;
  }
  if (rangeError) {
    return { refused: rangeError };
  }
  // Attacks the rules make and miss: an arrow or a bolt into a Wind Wall
  // (zone-rules.ts), a shot past normal range underwater (underwater.ts), a
  // spell a Globe of Invulnerability or an Antimagic Field turns, or the
  // target's Limited Magic Immunity (pc-attack-spell.ts).
  const missesBecause =
    (profile.ranged && weaponAttack ? missileDeflection(encounter.id, sheet.id, enemy.id, enemy.displayName) : null) ??
    (weaponAttack ? underwaterRangeMiss(campaign.id, encounter.id, sheet.id, profile, enemy) : null) ??
    (kind === "spell" && args.spell ? spellWardOn({ encounterId: encounter.id, casterId: sheet.id, targetId: enemy.id, targetName: enemy.displayName, facts: spellFactsFor(args.spell, spellAuthorsFor(campaign)) }) : null) ??
    // A granted strike a spell makes (Spiritual Weapon) is that spell's: a
    // Globe of Invulnerability or an Antimagic Field turns it too.
    (kind === "granted" && built.grantedSpell ? spellWardOn({ encounterId: encounter.id, casterId: sheet.id, targetId: enemy.id, targetName: enemy.displayName, facts: spellFactsFor(built.grantedSpell, spellAuthorsFor(campaign)) }) : null) ??
    spell.noEffect;
  let geometry = attackGeometry(campaign.id, encounter.id, sheet.id, enemy, profile, conjured?.at ?? mindAt ?? undefined);
  const { atRange } = geometry;
  // Antilife Shell: a living creature cannot reach through it in melee. Only
  // enemies' attacks asked it, so a character's sword went through. A weapon
  // a spell made is no creature and is not held back.
  if (!atRange && !built.conjured) {
    const shell = reachThroughProblem(encounter.id, sheet.id, enemy.id, sheetCreatureType(sheet), sheet.name);
    if (shell) {
      return { refused: shell };
    }
  }
  // Gore Drift's extra attack goes to another creature (genre-gb-gore-drift.ts).
  const drift = weaponAttack && budgetApplies(encounter.turnBudget, sheet.id, encounter.round) ? goreDriftRefusal(encounter.turnBudget, enemy.id, enemy.displayName) : null;
  if (drift) {
    return { refused: { error: drift, refused: "rules" as const } };
  }
  const featNotes: string[] = [];
  // Sharpshooter's shot and Spell Sniper's spell pass half and
  // three-quarters cover; Sharpshooter's shot takes no disadvantage at long
  // range (src/lib/srd/feat-combat.ts).
  const ignoresCover = (weaponAttack && atRange && shotIgnoresCover(sheet)) || (kind === "spell" && spellIgnoresCover(sheet));
  if (ignoresCover && geometry.cover) {
    featNotes.push(`${kind === "spell" ? "Spell Sniper" : coverFeatName(sheet)}: ${enemy.displayName}'s ${geometry.cover === 2 ? "half" : "three-quarters"} cover does not count`);
    geometry = { ...geometry, effectiveAc: geometry.effectiveAc - geometry.cover, cover: 0, screen: null };
  }
  // An artificer's Enhanced Arcane Focus, held and attuned: "spells ignore
  // half cover" (src/lib/srd/infusions.ts).
  const focus = kind === "spell" && geometry.cover === 2 ? infusionWorn(sheet.equipment, "Enhanced Arcane Focus") : null;
  if (focus) {
    featNotes.push(`${focus.name} (Enhanced Arcane Focus): ${enemy.displayName}'s half cover does not count`);
    geometry = { ...geometry, effectiveAc: geometry.effectiveAc - geometry.cover, cover: 0, screen: null };
  }
  // Powder Discipline's shot and Precision Engineering's schematic
  // (src/lib/dm/genre-b-steampunk-cover.ts).
  const steamCover = steampunkAttackCover(sheet, { spell: kind === "spell", weapon: weaponAttack, base: profile.base }, geometry.cover, enemy.displayName);
  if (steamCover) {
    featNotes.push(steamCover.note);
    geometry = { ...geometry, effectiveAc: geometry.effectiveAc - (geometry.cover - steamCover.cover), cover: steamCover.cover, screen: steamCover.cover ? geometry.screen : null };
  }
  if (weaponAttack && atRange && geometry.spatials.longRange && shotIgnoresLongRange(sheet)) {
    featNotes.push("Sharpshooter: no disadvantage at long range");
    geometry = { ...geometry, spatials: { ...geometry.spatials, longRange: false } };
  }
  // Where the shooter stands, for the telling (shot-distance.ts): a shot told
  // as a search of the foe's body put the story and the board 45 feet apart.
  const shotFrom = atRange && !built.conjured ? shotDistanceNote(encounter.id, sheet, enemy) : null;
  if (shotFrom) {
    featNotes.push(shotFrom);
  }
  // The Oathbow's sworn enemy: no cover but total, no long-range
  // disadvantage, advantage and 3d6 below (oathbow.ts).
  const oath = weaponAttack ? oathbowShot(sheet, profile, enemy.id, atRange) : null;
  if (oath?.waits) {
    featNotes.push("Oathbow: the sworn enemy died; no new one is sworn before the next dawn");
  }
  if (oath?.sworn) {
    featNotes.push(`Oathbow: ${enemy.displayName} is the sworn enemy${geometry.cover ? ", its cover does not count" : ""}`);
    geometry = { ...geometry, effectiveAc: geometry.effectiveAc - geometry.cover, cover: 0, screen: null, spatials: { ...geometry.spatials, longRange: false } };
  }
  let budget = input.reactionAttack ? null : budgetFor(
    encounter,
    sheet.id,
    attacksAllowedFor(sheet),
    conditionTurnShape(sheet.conditions),
  );
  // An option that cannot ride this swing says the attack can go without
  // it; on a weapon swing the turn can no longer pay for, the turn's
  // refusal is the true one (a spell's casting was asked above). A swing
  // that is not the Attack action's (a bonus, off-hand or Horde Breaker
  // attack) is paid for its own way.
  const optionRefused = (refused: ToolError): { refused: ToolError } => {
    if ("retry" in refused && budget && kind !== "spell" && !built.weaponSpell && !grantedBonusAction && !args.offHand && !args.bonusAttack && !args.hordeBreaker) {
      const swing = spendAttack(budget, sheet.name, { unarmed: profile.weapon === "Unarmed strike", pact: pactWeaponAttack(sheet, kind, profile) });
      if (!swing.ok) {
        return { refused: toolError(swing) };
      }
    }
    return { refused };
  };
  // The -5/+10 trade of Great Weapon Master and Sharpshooter, asked for
  // before the roll.
  let powerDisadvantage = false;
  if (args.powerAttack) {
    const power = powerAttackFeat(sheet, { weaponAttack, ranged: atRange, heavy: profile.heavy, proficient: profile.proficient, proficiencyBonus: built.derived.proficiencyBonus });
    if ("refused" in power) {
      return optionRefused({ ...power.refused, error: `${sheet.name}: ${power.refused.error} Nothing was spent.` });
    }
    profile = { ...profile, toHit: profile.toHit + power.toHit, damageExpression: `${profile.damageExpression}+${power.damage}` };
    powerDisadvantage = power.disadvantage;
    featNotes.push(power.note);
  }
  // Elemental Adept on an attack-roll spell of its type: every 1 on the
  // damage dice counts as 2, and the target's resistance to that type is
  // ignored. A spell of two types counts for either (the feat's text: "Your
  // spells of that damage type ... their damage dice"): all its dice floor,
  // and only the chosen type's resistance is set aside.
  const adeptOthers = kind === "spell" ? (profile.gearTyped ?? []).map((rider) => rider.type).filter((type, index, all) => all.indexOf(type) === index && type !== profile.damageType && elementalAdeptApplies(sheet, type)) : [];
  const elementalAdept = kind === "spell" && elementalAdeptApplies(sheet, profile.damageType);
  // Mage Slayer's melee hit, or any damage from a Spellbreaker, shakes the
  // target's concentration (enemy-damage.ts).
  const mageSlayer = damageShakesConcentration(sheet, { weaponAttack, melee: !atRange, withinFiveFeet: geometry.withinFiveFeet }) !== null;
  // Flames of Phlegethos: a fire spell's 1s on its damage dice are rolled
  // again, before Elemental Adept's floor reads them.
  if (kind === "spell" && flamesOfPhlegethosApplies(sheet, profile.damageType)) {
    profile = { ...profile, damageExpression: rerollOnesDice(profile.damageExpression) };
    featNotes.push("Flames of Phlegethos: every 1 on the fire damage dice is rolled again");
  }
  if (elementalAdept || adeptOthers.length) {
    profile = { ...profile, damageExpression: floorDamageDice(profile.damageExpression) };
    featNotes.push(`Elemental Adept: ${[...(elementalAdept ? [profile.damageType] : []), ...adeptOthers].join(" and ")} ignores resistance and every 1 on the dice is a 2`);
  }
  // Their Power, Your Hands: the stigmata it pays for at its maximum (genre-a-casts.ts).
  // A cast no slot pays for names no slot level: the spell's own level.
  const castLevel = spell.spellSlotLevel ?? (args.spell ? bundledSpellFacts(args.spell)?.level : undefined);
  const genreMaximum = kind === "spell" && castLevel ? genreCastsAtMaximum(sheet, castLevel) : null;
  if (genreMaximum) {
    profile = { ...profile, damageExpression: String(maximumOf(profile.damageExpression)) };
    featNotes.push(`${genreMaximum}: the spell deals its maximum damage`);
  }

  // A Battle Master maneuver riding this swing. The pick and the pool are
  // checked here; the die is spent on the roll for Precision Attack and on
  // the hit for every other maneuver.
  const picked = pickManeuver(sheet, args.maneuver, weaponAttack);
  if ("refused" in picked) {
    return optionRefused(picked.refused);
  }
  const maneuver = picked.maneuver;
  // What the maneuver asks of the swing beyond its die (maneuver-rules.ts).
  if (maneuver?.use === "feint" && !geometry.withinFiveFeet) {
    return optionRefused({ error: `Feinting Attack feints at a creature within 5 feet of ${sheet.name}, and ${enemy.displayName} is not. They can make the attack without it. Nothing was spent.`, retry: true });
  }
  if (maneuver?.use === "grapple" && (atRange || !weaponAttack)) {
    return optionRefused({ error: "Grappling Strike follows a hit with a melee attack. They can make the attack without it. Nothing was spent.", retry: true });
  }
  if (maneuver?.use === "bonus_swing" && (!atRange || !(profile.properties ?? []).includes("thrown"))) {
    return optionRefused({ error: `Quick Toss is a ranged attack with a weapon that has the thrown property, and ${profile.weapon} thrown at range is not. They can make the attack without it. Nothing was spent.`, retry: true });
  }

  // Divine Smite: checked here, paid for on the hit. 2d8 at 1st level, 1d8
  // more per slot level above to 5d8, and 1d8 more against undead and fiends.
  let smite: OnHitSpends["smite"];
  if (args.smite) {
    if (!riders.canSmite) {
      return optionRefused({ error: `${sheet.name} has no Divine Smite. They can make the attack without it.`, retry: true });
    }
    if (atRange || !weaponAttack) {
      return optionRefused({ error: "Divine Smite rides on a melee weapon attack, not a ranged one or a spell. They can make the attack without it.", retry: true });
    }
    if (!slotFree(sheet, args.smite)) {
      // The smite's slot is taken before the roll, so the question comes
      // before the attack; with no slot left the attack goes without it.
      return optionRefused(
        spentSlotRefusal(sheet.name, sheet.spellcasting, {
          level: args.smite,
          lowest: 1,
          what: "Divine Smite",
          withPact: true,
          none: {
            error: `${sheet.name} has no spell slot left to smite with. They can make the attack without Divine Smite.`,
            retry: true,
          },
        }),
      );
    }
    const undeadOrFiend = isUndeadOrFiend(enemy);
    smite = { slot: args.smite, dice: smiteDice(args.smite, undeadOrFiend), undeadOrFiend };
  }

  // The action economy: the first swing spends the Attack action, the rest
  // come out of Extra Attack, the off-hand swing is a bonus action, a spell
  // is the whole action, and off their own turn the attack is the reaction.
  // The second blade a feature's weapon grants (authored-attacks.ts).
  const secondWeapon = args.offHand ? secondWeaponProblem(sheet, args.weapon, budget) : undefined;
  if (secondWeapon) {
    return { refused: secondWeapon };
  }
  if (args.offHand && !grantedBonusAction && secondWeapon === undefined) {
    const problem = offHandProblem({
      who: sheet.name,
      profile,
      budget,
      inFight: true,
      equipment: sheet.equipment,
      feats: sheet.feats,
      campaignId: sheet.campaignId,
      shieldName: acBreakdownFor(sheet).shieldName,
    });
    if (problem) {
      return { refused: problem };
    }
  }
  // The feature options riding the swing: a bonus attack a feature grants,
  // Stunning Strike, Reckless Attack, a knockout blow.
  const checked = checkAttackOptions({
    sheet,
    args,
    profile,
    kind,
    atRange,
    derived: built.derived,
    budget,
    targetId: enemy.id,
    targetSize: enemy.stats.size,
    targetConditions: enemy.conditions,
    feetFrom: (otherId) => {
      const apart = tilesBetween(encounter.id, otherId, enemy.id);
      return apart === null ? null : apart * 5;
    },
    besideEarlierTarget: (earlierId) => {
      const apart = tilesBetween(encounter.id, earlierId, enemy.id);
      return apart === null || apart <= 1;
    },
    creaturesBeside: (earlierId) =>
      listEnemies(encounter.id)
        .filter((other) => other.status === "alive" && other.id !== earlierId && (tilesBetween(encounter.id, earlierId, other.id) ?? Infinity) <= 1)
        .map((other) => other.displayName),
  });
  if ("refused" in checked) {
    return optionRefused(checked.refused);
  }
  const options = checked.options;
  // A feature bonus attack's extra damage (Unwavering Mark: half the fighter
  // level).
  if (options.featureBonus?.damage) {
    profile = { ...profile, damageExpression: `${profile.damageExpression}+${options.featureBonus.damage}` };
    featNotes.push(`${options.featureBonus.feature}: +${options.featureBonus.damage} damage on a hit`);
  }
  // Polearm Master's butt end strikes for 1d4 bludgeoning; Charger's attack
  // after a 10-foot straight run deals 5 more (the player says they ran
  // straight: charged).
  if (options.bonusFeat === "Polearm Master") {
    profile = { ...profile, damageExpression: polearmButtDamage(profile.damageExpression), damageType: "bludgeoning", heavy: false };
    featNotes.push("Polearm Master: the butt end, 1d4 bludgeoning, as the bonus action");
  } else if (options.bonusFeat === "Charger") {
    // The run is the caller's word, or the walk the board itself saw end in
    // 10 feet on one heading (ar-wbf-feat-turn.ts).
    if (args.charged || ranStraight(encounter, sheet.id)) {
      profile = { ...profile, damageExpression: `${profile.damageExpression}+5` };
      featNotes.push("Charger: +5 damage after a 10-foot straight charge");
    } else {
      featNotes.push("Charger: the bonus-action attack after a Dash (charged: true adds 5 damage when they ran at least 10 feet straight at the target first)");
    }
  } else if (options.bonusFeat === "Crossbow Expert") {
    featNotes.push("Crossbow Expert: the hand crossbow shot as the bonus action");
  }
  // A form's or a summoned creature's Charge, Pounce or Trampling Charge
  // (party-charge.ts): the run's extra dice on the blow; its save, push and
  // bonus attack once it lands (attack-blow.ts).
  const charge = kind === "natural" && !input.reactionAttack
    ? partyChargeFor({ encounter, budget, block: sheetBlock(sheet), attack: sheetNaturalName(sheet, args.weapon), who: sheet.name, walkerId: sheet.id, enemyId: enemy.id, claimed: args.charged === true })
    : null;
  if (charge) {
    profile = withChargeProfile(profile, charge);
  }
  // A weapon the sheet does not hold is drawn as part of the attack, with
  // the turn's free object interaction (issue #424); a second draw would be
  // the Use an Object action, which an attack cannot be as well. Only on the
  // attacker's own turn and on a sheet that says what it holds.
  let drawn: AttackPlan["drawn"] = null;
  if (budget && kind === "weapon" && wearingIsExplicit(sheet.equipment)) {
    const row = sheet.equipment.find((item) => item.name === profile.weapon) ?? null;
    // While the hands are still the engine's guess (held-default.ts), the
    // first weapon taken up is free, and the guessed ones in its way go
    // away with it: no interaction, no refusal, nothing to ask.
    const guessed = row && row.equipped !== true ? guessedRehand(sheet.equipment, row) : null;
    if (row && guessed) {
      const throws = atRange && (profile.properties ?? []).includes("thrown");
      drawn = {
        equipment: throws ? guessed.equipment.map((item, at) => (at === sheet.equipment.indexOf(row) ? { ...item, equipped: row.equipped } : item)) : guessed.equipment,
        note: rehandLine(sheet.name, guessed.putAway, row.name),
      };
    } else if (row && row.equipped !== true && gearKindOf(row) === "weapon") {
      const swap = drawRow(sheet.equipment, row, null);
      if (swap.full.length) {
        // What to let go of is the player's choice (hands-full-ask.ts); a
        // companion the storyteller runs is the storyteller's to settle.
        const theirs = !aiPlaysSheet(campaign, sheet);
        if (theirs) {
          noteHandsFullAsk(turn.id, sheet.id);
        }
        return { refused: { error: `${handsFullError(sheet.name, row.name, swap.full)}${theirs ? askPlayerWords(sheet.name) : ""}`, refused: "rules" } };
      }
      const draw = spendInteraction(budget, {
        what: `drawing ${row.name}`,
        who: sheet.name,
        oneHandedWeapon: handsFor(row) === 1,
        dualWielder: dualWields(sheet.feats, sheet.campaignId),
        withAction: false,
      });
      if (!draw.ok) {
        return { refused: toolError(draw) };
      }
      budget = draw.budget;
      // A thrown weapon leaves the hand that drew it: the draw is spent, and
      // the hand is free again after the throw.
      const throws = atRange && (profile.properties ?? []).includes("thrown");
      drawn = {
        equipment: throws ? [...sheet.equipment] : swap.equipment,
        note: `${sheet.name} draws ${row.name}${throws ? " and throws it" : ""}: their free object interaction this turn`,
      };
    }
  }
  // A swing of the Attack action a ranger's archetype added: Distant
  // Strike's goes at a third creature, Dread Ambusher's deals 1d8 more
  // (src/lib/dm/turn-extra-attacks-logic.ts).
  const madeBefore = budget?.attacksMade ?? 0;
  const actionSwing = Boolean(budget) && weaponAttack && !built.weaponSpell && !grantedBonusAction && !args.offHand && !args.bonusAttack && !args.hordeBreaker;
  const thirdOnly = actionSwing && budget ? distantStrikeRefusal(sheet, budget, encounter.round, madeBefore, attacksAllowedFor(sheet), enemy.displayName) : null;
  if (thirdOnly) {
    return { refused: { error: thirdOnly, refused: "rules" } };
  }
  // The part of the turn the attack spends (src/lib/dm/pc-attack-spend.ts).
  const spent = spendAttackEconomy({
    sheet,
    args,
    profile,
    kind,
    atRange,
    weaponAttack,
    budget,
    options,
    grantedBonusAction,
    grantedWholeAction: built.grantedWholeAction,
    grantedWithActivation: built.grantedWithActivation,
    grantedActivation: built.grantedActivation,
    castSwing: Boolean(built.weaponSpell),
    bonusSwing: maneuver?.use === "bonus_swing" ? "Quick Toss" : undefined,
    encounterId: encounter.id,
    enemyId: enemy.id,
  });
  if ("refused" in spent) {
    return { refused: spent.refused };
  }
  budget = spent.budget;
  // Feinting Attack is the bonus action, taken before the swing; Grappling
  // Strike's grapple will need it after the hit.
  if (maneuver?.use === "feint" && budget) {
    const feint = spendAction(budget, "bonus", "Feinting Attack", sheet.name);
    if (!feint.ok) {
      return { refused: toolError(feint) };
    }
    budget = feint.budget;
  }
  if (maneuver?.use === "grapple" && budget?.bonusUsed) {
    return { refused: { error: `Grappling Strike's grapple is a bonus action, and ${sheet.name} has used theirs this turn. They can make the attack without it. Nothing was spent.`, retry: true } };
  }
  const { spendNote, notes: context0 } = spent;

  // Hunter's Mark and Hex ride hits on their marked creature only; moving a
  // mark off a fallen creature is the bonus action (attack-marks.ts).
  let marks = planMarks({ sheet, enemy, encounterEnemies: listEnemies(encounter.id), budget });
  if (marks.movesMark && budget) {
    const moved = spendAction(budget, "bonus", "moving the mark", sheet.name);
    if (moved.ok) {
      budget = moved.budget;
    } else {
      marks = { applies: new Set(), assign: [], movesMark: false, notes: [] };
    }
  }

  // ---- what the attack carries: nothing below refuses it ----

  // The advantage the caller claims for the roll: the AI names a
  // circumstance the engine does not already decide (pc-attack-options.ts).
  const claim = claimedAdvantage({
    requested: args.advantage,
    source: args.advantageSource,
    reason: args.advantageReason,
    byAi: turn.actor === "ai",
  });
  const folded = foldDamageRiders({
    campaignId: campaign.id,
    sheet,
    profile,
    riders,
    kind,
    enemy,
    marked: marks.applies,
    surprised: encounter.round === 1 && encounter.surprisedIds.includes(enemy.id),
    atRange,
    // A readied swing or a reaction's attack has no turn budget of its own.
    offTurn: !budget,
  });
  // A magic weapon's dice against this target (src/lib/dm/gear-attack.ts).
  const gear = itemRidersAgainst(oath?.sworn ? withOathDice(folded.profile) : folded.profile, enemy.stats.type, atRange);
  profile = gear.profile;
  const ambush = actionSwing ? ambushAttackDie(sheet, encounter.round, madeBefore, attacksAllowedFor(sheet)) : null;
  if (ambush) {
    profile = { ...profile, damageExpression: `${profile.damageExpression}+${ambush}`, riderNotes: [...profile.riderNotes, `Dread Ambusher: +${ambush} on the first turn's extra attack`] };
  }
  // Bestow Curse's necrotic rides its caster's hits on the cursed (spell-retort.ts).
  const curse = curseRider(enemy, sheet.id);
  if (curse) {
    profile = { ...profile, damageExpression: `${profile.damageExpression}+${curse.dice}` };
  }
  // Silver Tide's radiant on a witch hunter's branded quarry (genre-cc-a-dark-fantasy.ts).
  const tide = silverTideRider(campaign.id, encounter.id, sheet, enemy, weaponAttack);
  if (tide) {
    profile = { ...profile, damageExpression: `${profile.damageExpression}+${tide.dice}`, riderNotes: [...profile.riderNotes, tide.note] };
  }
  // A bonus that holds only when something does, on a sheet the storyteller
  // plays: what the engine can read, it settles (situational-auto.ts).
  const auto = {
    attack: engineSituational(sheet, "attack", { encounterId: encounter.id, target: enemy }),
    damage: engineSituational(sheet, "damage", { encounterId: encounter.id, target: enemy }),
  };
  if (auto.attack.notes.length || auto.damage.notes.length) {
    const extra = [...(auto.damage.flat ? [String(auto.damage.flat)] : []), ...auto.damage.dice];
    profile = {
      ...profile,
      toHit: profile.toHit + auto.attack.flat,
      ...(extra.length ? { damageExpression: `${profile.damageExpression}+${extra.join("+")}` } : {}),
      riderNotes: [...profile.riderNotes, ...auto.attack.notes, ...auto.damage.notes],
    };
  }
  const situation = attackSituation({
    campaign,
    encounter,
    sheet,
    enemy,
    requested: claim.requested,
    geometry,
    profile,
    kind,
    special: built.special,
    scalingNote: upcastNote ?? built.scalingNote,
    riders,
    rageBonus: folded.rageBonus,
    attackEffect: folded.attackEffect,
    damageEffect: folded.damageEffect,
    onHitNotes: folded.onHitNotes,
    featureRiders: folded.featureRiders,
    maneuver,
    recklessAdvantage: options.recklessAdvantage,
    claimNote: claim.note,
    inspired: args.useInspiration === true,
  });
  const context = situation.context;
  context.notes.push(...context0, ...featNotes);
  // Rapid Strike: the advantage of this attack traded for one more attack of
  // the action, once a turn (src/lib/dm/authored-attacks.ts).
  // The last sources join the situation's own, and all of them cancel once.
  const sources = [...situation.sources];
  if (oath?.sworn) {
    sources.push("advantage");
  } else if (weaponAttack && swornElsewhere(sheet, profile)) {
    sources.push("disadvantage");
    context.notes.push("Oathbow: disadvantage with any other weapon while the sworn enemy lives");
  }
  if (maneuver?.use === "feint") {
    sources.push("advantage");
    context.notes.push("Feinting Attack: advantage on this attack, for their bonus action");
  }
  if (options.featureBonus?.advantage) {
    sources.push("advantage");
    context.notes.push(`${options.featureBonus.feature}: advantage on this attack`);
  }
  // Mounted Combatant: advantage in melee against an unmounted creature
  // smaller than the mount (src/lib/dm/ar-wbf-feat-doors.ts).
  // A melee attack is one made in reach: a handaxe thrown from the saddle is
  // a ranged attack and gets nothing (as Rage's bonus, X01).
  const ridden = mountedAdvantage(campaign.id, sheet, enemy, !atRange);
  if (ridden) {
    sources.push("advantage");
    context.notes.push(ridden);
  }
  // Powerful Attacker's trade: the roll at disadvantage (feat-combat.ts).
  if (powerDisadvantage) {
    sources.push("disadvantage");
  }
  let advantage = mergeAdvantage(sources);
  // The attack a Rapid Strike bought is owed to the creature it was traded on.
  if (budget && weaponAttack && !(options.bonusAttack || args.offHand || grantedBonusAction)) {
    const owed = rapidStrikeOwed(budget, enemy.id);
    if ("refused" in owed) {
      return { refused: owed.refused };
    }
    budget = owed.budget;
  }
  if (args.rapidStrike) {
    const traded = rapidStrike({ sheet, budget, advantage, weaponAttack, targetId: enemy.id, bonus: Boolean(options.bonusAttack || args.offHand || grantedBonusAction) });
    if ("refused" in traded) {
      return { refused: traded.refused };
    }
    advantage = "none";
    budget = traded.budget;
    context.notes.push(traded.note);
  }
  const sneak = withSneakAttack({
    encounterId: encounter.id,
    sheetId: sheet.id,
    enemyId: enemy.id,
    profile,
    riders,
    advantage,
    notes: context.notes,
  });
  profile = sneak.profile;
  if (smite) {
    context.notes.push(
      `Divine Smite (level ${smite.slot} slot): +${smite.dice}d8 radiant on a hit${
        smite.undeadOrFiend ? ", against an undead or fiend" : ""
      }; a miss spends nothing`,
    );
  }
  if (spendNote) {
    context.notes.push(spendNote);
  }
  context.notes.push(...marks.notes);
  let droppedRiders: string[] = [];
  let hitClaims: string[] = [];
  // A reaction attack on the holder's own turn spends none of the turn, and a
  // once-a-turn rider is still once a turn: Sneak Attack landed twice without this.
  const turnRiders = input.reactionAttack ? budgetFor(encounter, sheet.id, attacksAllowedFor(sheet), conditionTurnShape(sheet.conditions)) : null;
  const riderBudget = budget ?? turnRiders;
  if (riderBudget) {
    const claimed = claimOncePerTurnRiders({
      budget: riderBudget,
      profile,
      notes: context.notes,
      sneak: sneak.sneak,
      sneakAttackDice: sneak.dice,
      featureRiders: folded.featureRiders,
      secondSneak: secondSneakKey(sheet, riderBudget, enemy.id),
    });
    profile = claimed.profile;
    context.notes = claimed.notes;
    droppedRiders = claimed.droppedRiders;
    hitClaims = claimed.hitClaims;
  }
  // Grave Touched: the hit's own damage made necrotic when asked, once a turn
  // (ar-wbf-warlock-grave-logic.ts). The coat of poison below reads the blade.
  const forged = profile.damageType;
  ({ profile, hitClaims } = graveTouchedType({ sheet, profile, asked: args.damageType, budget: riderBudget, hitClaims, notes: context.notes }));

  return {
    conjured,
    campaign,
    turn,
    encounter,
    sheet,
    sheets,
    sheetsById,
    args,
    enemy,
    elementalAdept,
    adeptOthers,
    mageSlayer,
    derived: built.derived,
    riders,
    kind,
    special: built.special,
    profile,
    castsSpell: spell.castsSpell,
    spellSlotLevel: spell.spellSlotLevel,
    overchannel: spell.overchannel,
    missesBecause,
    weaponAttack,
    // Curving Shot's reroll is the same arrow.
    ammo: options.featureBonus?.noAmmo ? null : ammo,
    ...(oath?.swear ? { swearOath: true } : {}),
    drawn,
    typedRiders: [...folded.typedRiders, ...gear.typed, ...(curse ? [curse] : []), ...(tide ? [{ dice: tide.dice, type: tide.type }] : [])],
    droppedRiders,
    hitClaims,
    effectiveAc: geometry.effectiveAc,
    atRange,
    context,
    helped: situation.helped,
    attackRiders: auto.attack.dice.length ? { ...situation.attackRiders, diceSuffix: `${situation.attackRiders.diceSuffix}+${auto.attack.dice.join("+")}` } : situation.attackRiders,
    sight: situation.sight,
    marks,
    // Skulker: a ranged attack from hiding gives them away only when it
    // hits (pc-attack.ts leaves the hiding in place for the roll).
    hitSpent: [
      ...folded.hitSpent,
      // A dagger thrown from hiding is a ranged weapon attack too.
      ...(hasSkulker(sheet) && atRange && weaponAttack && sheet.conditions.some((entry) => entry.toLowerCase() === "hidden") ? ["hidden"] : []),
    ],
    targetSpent: conditionsSpentAgainst(enemy.conditions),
    maneuver,
    smite,
    options,
    advantage,
    budget,
    extras: {
      inspired: args.useInspiration === true,
      strokeOfLuck: args.strokeOfLuck === true,
      foeSlayer: weaponAttack || kind === "spell" ? foeSlayerBonus(sheet, built.derived, enemy, budget?.oncePerTurn ?? null) : 0,
      openHand: args.openHand
        ? { choice: args.openHand, dc: 8 + built.derived.proficiencyBonus + built.derived.abilityMods.wis, ...(args.pushWaits ? { waits: true } : {}) }
        : null,
      hurl: args.hurlThroughHell === true,
      // Stunning Sniper: a ranged critical hit stuns instead of doubling
      // (feat-combat.ts), when the shooter asked for it.
      stunShot: args.stunShot === true && stunningSniperApplies(sheet, { weaponAttack, ranged: profile.ranged }),
      // Lucky's point on this roll, when one is left.
      luck: args.luck === true && luckPointsLeft(sheet.resources) > 0,
      poison: carriesPoison(sheet, weaponAttack, forged),
      giantKiller,
      reactionAttack: Boolean(input.reactionAttack),
      turnRiders,
      ...(charge ? { charge } : {}),
      ...(options.featureBonus?.tempHpOnHit ? { tempHp: { amount: options.featureBonus.tempHpOnHit, feature: options.featureBonus.feature } } : {}),
    },
  };
}
