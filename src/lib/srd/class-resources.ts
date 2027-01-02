// SRD class-resource tables: which limited-use features a class carries,
// how many uses they have at each level, and when they refill. The sheet's
// `resources` map is populated from the features list the same way
// populateFeatures grants the features themselves; use_resource spends,
// rests refill by recharge type. Pure and dependency-light so test scripts
// import it directly.

import { genreBCounterTerms } from "@/lib/srd/genre-b-counter-terms";
import { COMBAT_RESOURCE_DEFS } from "@/lib/srd/combat-rows";
import customResourcesJson from "@/lib/classes/resources.json";
import authoredResourcesJson from "@/lib/srd/authored-resources.json";
import { GENRE_COUNTER_TERMS, GENRE_EXTRA_COUNTERS } from "@/lib/srd/genre-counter-terms";
import { innateSpellCounters, racialCounterRest, racialCounterSpell, RACIAL_COUNTER_PREFIX, speciesSpellsReadable } from "@/lib/srd/racial-grants";
import { INVOCATION_COUNTER_PREFIX, invocationCounters, invocationOfCounter } from "@/lib/srd/granted-casts";
import { freeCastOf, freeCastResourceId, freeCastRestOf, freeCastSpellOf, isFreeCastResource } from "@/lib/srd/feat-spells";
import { legerdemainCounterId, legerdemainSpellsHeld } from "@/lib/srd/mt-fb-casts";
import { LATE_RESOURCE_DEFS } from "@/lib/srd/class-resources-late";
import { UNLIMITED_USES } from "@/lib/srd/resource-limits";
import { tableFeat } from "@/lib/srd/feat-effects";
import { textKey } from "@/lib/language/text-logic";
import { levelProficiencyBonus } from "@/lib/srd/proficiency";
import { choiceIn, familyOf, isNamed } from "@/lib/srd/feature-names";
import { isWorkshopClassId } from "@/lib/homebrew/class-data";
import { isWorkshopUseId, workshopUseDef, workshopUseId, workshopUseName, workshopUseOf } from "@/lib/srd/workshop-uses";
import type { EffectHolder } from "@/lib/srd/workshop-effects";

export { isUnlimited, UNLIMITED_USES } from "@/lib/srd/resource-limits";

export type Recharge = "short" | "long";

// What spending the resource actually DOES, resolved server-side by
// computeUseResource. Features whose payload the fiction decides (Ki, Action
// Surge, Channel Divinity) are "narrative": the server spends the use and
// hands the model the SRD reminder in `guidance` so it narrates the right
// thing and reaches for the right follow-up tool.
export type SaveAbilityId = "str" | "dex" | "con" | "int" | "wis" | "cha";

export type ResourceEffect =
  // Heals the spender for a rolled expression (Second Wind).
  | { kind: "heal_self"; dice: (level: number, abilityMods: Record<string, number>) => string }
  // The spent amount IS the hit points restored, to a touched target
  // (Lay on Hands).
  | { kind: "heal_pool" }
  // Each spent use is one die of healing to the target (Balm of the Summer
  // Court: a pool of d6s), and `tempPerDie` temporary hit points per die.
  // `rangeFt` and `sight`: only a creature that near, and one the spender
  // can see (Balm: "a creature you can see within 120 feet").
  | { kind: "heal_dice_pool"; die: string; tempPerDie?: number; rangeFt?: number; sight?: boolean }
  // Heals the target for a rolled expression (Healing Light-likes).
  | { kind: "heal_target"; dice: (level: number, abilityMods: Record<string, number>) => string }
  // Grants the spender (or a target) temporary hit points; 5e temp HP never
  // stacks, the higher value stands.
  | { kind: "temp_hp"; dice: (level: number, abilityMods: Record<string, number>) => string }
  // Applies a self-condition with real mechanics for a number of rounds
  // (Rage).
  | { kind: "condition"; condition: string; rounds: number }
  // Applies a condition-effects registry condition to self or a target, with
  // variants for features that offer a choice (Starry Form, Spirit Totem)
  // and optional temporary hit points granted alongside (Fighting Spirit).
  | {
      kind: "buff";
      condition: string;
      rounds: number;
      target: "self" | "ally";
      variants?: string[];
      tempHp?: (level: number, abilityMods: Record<string, number>) => string;
      // Held by the holder's concentration, as a spell is (Mantle of Majesty,
      // Spirit Projection): the spend takes it, and a broken concentration
      // ends the buff (src/lib/dm/resource-tools.ts holdConcentration).
      concentration?: boolean;
      // The holder also teleports up to this far (Misty Escape: "turn
      // invisible and teleport up to 60 feet"): a teleport credit for
      // move_token (src/lib/dm/feature-teleport.ts).
      teleportFeet?: number;
    }
  // Hands a target a bonus die their next d20 roll consumes (Bardic
  // Inspiration). `othersOnly`: never the holder ("one creature other than
  // yourself"); a die that answers any roll near them (Cosmic Omen) may be
  // their own.
  | { kind: "inspire"; die: (level: number) => string; othersOnly?: boolean }
  // A save-for-half area: the spend rolls each creature it names
  // (src/lib/dm/counter-saves.ts).
  | ({ kind: "aoe"; dice: (level: number, abilityMods?: Record<string, number>) => string; save: SaveAbilityId } & SaveTerms)
  // A save-or-suffer: the spend rolls each creature it names, the dice and
  // the condition landing on a failure (src/lib/dm/counter-saves.ts).
  | ({
      kind: "enemy_save";
      save: SaveAbilityId;
      condition?: string;
      dice?: (level: number, abilityMods: Record<string, number>) => string;
    } & SaveTerms)
  // Repositioning the server cannot fully own (maps are player-moved);
  // reported with the distance so move_token resolves it.
  // along: a willing creature within that many feet comes too (Misty Wanderer).
  // `swap`: with a willing creature named, the two change places instead
  // (Benign Transposition: src/lib/dm/ar-ws-transposition.ts).
  | { kind: "teleport"; feet: number; along?: number; swap?: boolean }
  // Extra damage onto the creature a weapon hit landed on this turn
  // (Fury of the Small: the level, against a creature larger than the
  // holder), dealt by the spend (src/lib/dm/counter-saves.ts).
  | { kind: "hit_damage"; dice: (level: number, abilityMods: Record<string, number>) => string; larger?: boolean }
  // Swaps in a beast form with its own hit point pool.
  | { kind: "wild_shape" }
  // Returns expended spell slots on a short rest (Arcane/Natural Recovery),
  // up to a total of `levels` slot levels; `most` slots at most, of
  // `maxLevel` or lower (src/lib/dm/genre-a-slots.ts recoverSlotLevels).
  // `now`: given back by the use_resource spend itself, not by a rest
  // (Overmind: "regain expended slot levels equal to your CHA modifier").
  | { kind: "recover_slots"; levels: (level: number, abilityMods?: Record<string, number>) => number; most?: number; maxLevel?: number; now?: boolean }
  // No server-enforceable payload; guidance only.
  | { kind: "narrative" };

// What a save a counter forces is held to beyond its ability, read by the
// spend that rolls it (src/lib/dm/counter-saves.ts) and the Hand's card.
export type SaveTerms = {
  // A creature that fails is pushed this far from the holder (Steamvent Burst).
  pushFeet?: number;
  // The DC: "spell" is the spell save DC, an ability 8 + proficiency + its
  // modifier. Absent, the area features' 8 + proficiency + Constitution and
  // the others' best modifier, as before.
  dcAbility?: SaveAbilityId | "spell";
  type?: string;
  // A damage type the holder chooses, named in the variant (Drake's Breath);
  // the first when none is named.
  typeFromVariant?: string[];
  half?: boolean;
  rounds?: number;
  rangeFt?: number;
  // Only creatures that can see the holder ("enemies who see you save").
  seesHolder?: boolean;
  // The area opens as a cone from the holder (Drake's Breath): the creatures
  // named must fit one (src/lib/dm/cone-logic.ts).
  cone?: boolean;
  types?: string[];
  // The most creatures one use takes: a number, or an ability's modifier
  // (at least one).
  most?: number | SaveAbilityId;
  magical?: boolean;
  // A creature that failed repeats the save at the end of each of its turns,
  // the condition ending on a success (Dragon Fear's fright).
  saveEnds?: boolean;
};

// The JSON form of an effect, carried on resource rows in resources.json /
// authored-resources.json. Dice formulas are strings with `level`, `prof`,
// and ability-mod tokens ("1d8+level", "2d6+wis") resolved at spend time, or
// a ladder of [class level, formula] steps where the last one reached wins
// (Drake's Breath: 8d6, then 10d6 from 15th level).
export type DiceFormula = string | Array<[number, string]>;

export type ResourceFx =
  | { kind: "heal_self"; dice: DiceFormula }
  | { kind: "heal_pool" }
  | { kind: "heal_dice_pool"; die: string; tempPerDie?: number; rangeFt?: number; sight?: boolean }
  | { kind: "heal_target"; dice: DiceFormula }
  | { kind: "temp_hp"; dice: DiceFormula }
  | { kind: "condition"; condition: string; rounds: number }
  | {
      kind: "buff";
      condition: string;
      rounds: number;
      target?: "self" | "ally";
      variants?: string[];
      tempHp?: DiceFormula;
      concentration?: boolean;
      teleportFeet?: number;
    }
  | { kind: "inspire"; die: string }
  | ({ kind: "aoe"; dice: DiceFormula; save: SaveAbilityId } & SaveTerms)
  | ({ kind: "enemy_save"; save: SaveAbilityId; condition?: string; dice?: DiceFormula } & SaveTerms)
  // along: a willing creature within that many feet comes too (Misty Wanderer).
  | { kind: "teleport"; feet: number; along?: number; swap?: boolean }
  | { kind: "hit_damage"; dice: DiceFormula; larger?: boolean };

// "1d8+level" at level 5 -> "1d8+5"; "2d6+wis" with WIS +3 -> "2d6+3".
// Negative modifiers fold into the sign so the dice grammar stays valid.
// "level" is the level the counter is held at (resourceLevel: the owning
// class's); "prof" and "profd4" read the character's proficiency bonus,
// `abilityMods.prof` (srd/proficiency.ts formulaMods), since SRD 5.1 takes
// it from the total level and an Ioun Stone of Mastery adds to it. Only a
// caller with no sheet falls back to the level's own bonus.
export function resolveDiceFormula(
  formula: DiceFormula,
  level: number,
  abilityMods: Record<string, number>,
): string {
  const prof = abilityMods.prof ?? levelProficiencyBonus(level);
  let text = typeof formula === "string" ? formula : (formula[0]?.[1] ?? "0");
  if (Array.isArray(formula)) {
    for (const [atLevel, value] of formula) {
      if (level >= atLevel) {
        text = value;
      }
    }
  }
  return text
    // A number of dice equal to the proficiency bonus ("profd4": Healing
    // Hands, MotM).
    .replace(/\bprofd(\d+)\b/g, (_, die) => `${prof}d${die}`)
    .replace(/\b(level|prof|str|dex|con|int|wis|cha)\b/g, (token) => {
      if (token === "level") {
        return String(Math.max(1, level));
      }
      if (token === "prof") {
        return String(prof);
      }
      return String(abilityMods[token] ?? 0);
    })
    .replace(/\+\s*-/g, "-")
    .replace(/(^|[+-])0(?=$|[+-])/g, (match, sign) => (sign === "+" ? "" : match))
    .replace(/\+$/, "");
}

function saveTermsOf(fx: SaveTerms): SaveTerms {
  const { dcAbility, type, typeFromVariant, half, rounds, rangeFt, cone, types, most, magical, saveEnds, pushFeet, seesHolder } = fx;
  return Object.fromEntries(Object.entries({ dcAbility, type, typeFromVariant, half, rounds, rangeFt, cone, types, most, magical, saveEnds, pushFeet, seesHolder }).filter(([, value]) => value !== undefined)) as SaveTerms;
}

// Lifts a JSON fx row into the executable effect shape.
export function effectFromFx(fx: ResourceFx | undefined): ResourceEffect {
  if (!fx) {
    return { kind: "narrative" };
  }
  switch (fx.kind) {
    case "heal_self":
      return { kind: "heal_self", dice: (level, mods) => resolveDiceFormula(fx.dice, level, mods) };
    case "heal_pool":
      return { kind: "heal_pool" };
    case "heal_dice_pool":
      return {
        kind: "heal_dice_pool",
        die: fx.die,
        ...(fx.tempPerDie ? { tempPerDie: fx.tempPerDie } : {}),
        // "A creature you can see within 60 feet" (Healing Light): read by
        // resource-tools.ts reachRefusal.
        ...(fx.rangeFt ? { rangeFt: fx.rangeFt } : {}),
        ...(fx.sight ? { sight: true } : {}),
      };
    case "heal_target":
      return {
        kind: "heal_target",
        dice: (level, mods) => resolveDiceFormula(fx.dice, level, mods),
      };
    case "temp_hp":
      return { kind: "temp_hp", dice: (level, mods) => resolveDiceFormula(fx.dice, level, mods) };
    case "condition":
      return { kind: "condition", condition: fx.condition, rounds: fx.rounds };
    case "buff":
      return {
        kind: "buff",
        condition: fx.condition,
        rounds: fx.rounds,
        target: fx.target ?? "self",
        ...(fx.variants ? { variants: fx.variants } : {}),
        ...(fx.concentration ? { concentration: true } : {}),
        ...(fx.teleportFeet ? { teleportFeet: fx.teleportFeet } : {}),
        ...(fx.tempHp
          ? {
              tempHp: (level: number, mods: Record<string, number>) =>
                resolveDiceFormula(fx.tempHp!, level, mods),
            }
          : {}),
      };
    case "inspire":
      return { kind: "inspire", die: () => fx.die };
    case "aoe":
      return {
        ...saveTermsOf(fx),
        kind: "aoe",
        dice: (level, mods) => resolveDiceFormula(fx.dice, level, mods ?? {}),
        save: fx.save,
      };
    case "enemy_save":
      return {
        ...saveTermsOf(fx),
        kind: "enemy_save",
        save: fx.save,
        ...(fx.condition ? { condition: fx.condition } : {}),
        ...(fx.dice
          ? { dice: (level: number, mods: Record<string, number>) => resolveDiceFormula(fx.dice!, level, mods) }
          : {}),
      };
    case "teleport":
      return { kind: "teleport", feet: fx.feet, ...(fx.along ? { along: fx.along } : {}), ...(fx.swap ? { swap: true } : {}) };
    case "hit_damage":
      return { kind: "hit_damage", dice: (level, mods) => resolveDiceFormula(fx.dice, level, mods), ...(fx.larger ? { larger: true } : {}) };
  }
}

// What spending the feature costs of a turn in a fight. "none" is a feature
// used on the character's own turn for nothing (Action Surge). "reaction"
// spends the reaction, on the character's turn or off it. Absent means the
// feature's many uses cost different things (Ki, Channel Divinity options)
// or its text names no cost, and the turn budget is left to the tool that
// resolves the effect.
export type ResourceAction = "action" | "bonus" | "reaction" | "none";

export type ResourceDef = {
  id: string;
  // The class(es) whose level scales maxFor. On multiclass sheets the
  // counter is sized by that class's level (a barbarian 3 / rogue 5 has
  // 3 rages, not 4); single-class sheets are unaffected because character
  // level = class level. Absent = scale by the level of whichever class
  // granted the matching feature (feature.classId), else character level.
  classIds?: string[];
  // Feature name(s) this resource attaches to, compared by key (textKey).
  match: string[];
  // Require the feature name to BE the match term, not merely contain it as
  // a word: "Rage" is barbarian rage, "Road Rage" (road_warrior) is not.
  exact?: boolean;
  // A feat's counter that pours into a class's (Inner Resilience's ki into
  // "ki"): the sheet carries one counter under that id, the two maxima
  // added, and the class's definition answers for it.
  into?: string;
  // The classes whose feature this counter belongs to. A feature of the
  // same name granted by any other class is not this feature: the grifter's
  // Vanish is counted, the ranger's is not.
  grantedBy?: string[];
  displayName: string;
  // classId is the class whose level sized the counter, when one did, and
  // characterLevel the whole character's: a count of the proficiency bonus
  // reads it, since the bonus follows the total level, not one class's.
  // `proficiency`: the character's proficiency bonus where the caller has the
  // sheet (an Ioun Stone of Mastery's +1 in it, src/lib/srd/proficiency.ts);
  // else the one the total level gives.
  maxFor: (level: number, abilityMods: Record<string, number>, classId?: string, characterLevel?: number, proficiency?: number) => number;
  recharge: Recharge;
  effect: ResourceEffect;
  action?: ResourceAction;
  // Never spent by choice: the server burns it on a trigger of its own, so
  // use_resource refuses rather than wasting the charge. A pool another call
  // spends (sorcery points, Lucky's points, a free casting the cast tool
  // pays with) is passive too: a bare spend of it moved the counter and did
  // nothing (WAVE1 R10).
  passive?: boolean;
  // A passive pool whose named options use_resource still spends with the
  // option in variant (Font of Magic, a Metamagic option, a maneuver that
  // rides a check): only the bare spend is refused.
  options?: boolean;
  // Used only out of a fight: a minute or more of work (Eldritch Master's
  // entreaty, an hour with tinker's tools). The Hand shuts its card in a
  // fight and use_resource refuses it there (src/lib/srd/counter-rules.ts).
  outOfFight?: boolean;
  // Used only in a fight (Draconic Presence's aura on the creatures of one).
  fightOnly?: boolean;
  // The character level the counter starts at (a tiefling's hellish rebuke
  // at 3rd); below it the sheet holds no counter.
  minLevel?: number;
  // A feat's counter: a species trait of the same name is not the feat. A
  // halfling's Lucky trait rerolls a natural 1 and has no luck points, and
  // read as the feat it gave every halfling three to spend.
  featOnly?: boolean;
  // When the refill depends on the level the counter is held at (Bardic
  // Inspiration comes back on a short rest from bard 5, Font of
  // Inspiration). Overrides `recharge` for rests that know the sheet.
  rechargeFor?: (level: number) => Recharge;
  // The use is one additional action on the holder's turn, as Action Surge's
  // (src/lib/dm/resource-turn.ts grantActionSurge): Adrenal Override.
  extraAction?: boolean;
  // Never refilled by a rest: the DM gives it back (Inspiration).
  noRefill?: boolean;
  // What a rest leaves held, in place of a refill (Power Surge: "After a long
  // rest you have one ... and you gain one at the end of a short rest if you
  // have none"): src/lib/srd/resource-refills.ts.
  restHolds?: { long?: number; shortIfNone?: number };
  // Every spent use comes back when its holder casts a spell of this school
  // and level or higher (Benign Transposition: "or when you cast a
  // conjuration spell"): src/lib/dm/ar-ws-transposition.ts castRefills, called
  // by the one door every casting passes (cast-guard.ts castSpell).
  castRefill?: { school: string; minLevel: number };
  // With no use left, this pool pays for one instead (Breath of the
  // Dragon: 2 ki).
  fallbackPool?: { id: string; amount: number };
  // With no use left, a spell slot of this level or higher pays for one
  // instead ("or by expending a spell slot of 3rd level or higher"): the slot
  // the call names (use_resource level), else the lowest such slot unspent.
  slotFallback?: number;
  // A use takes the place of one attack of the Attack action, not the whole
  // action (Breath of the Dragon: "replace one of the attacks"): the turn
  // spends a swing (resource-turn.ts spendAttack), and the Hand gates the
  // card as an attack.
  replacesAttack?: boolean;
  // Used at 0 hit points: the moment it answers happens there (Defy Death
  // on a death save the warlock succeeds on, "when you succeed on a death
  // saving throw"). Anything else at 0 is refused as unconscious.
  atZeroHp?: boolean;
  // Only while the holder has fewer than half their hit points (Unearthly
  // Recovery).
  requires?: "below_half" | "tools_in_hand";
  // The most one use may spend: half the class level (Balm of the Summer
  // Court's dice) or the Charisma modifier, at least one (Healing Light's).
  perUse?: "half_level" | "cha";
  // Spent, it comes back only after this many long rests, rolled (Limited
  // Wish, Necrotic Husk: 1d4); a marker on the sheet counts them down
  // (src/lib/dm/rest-logic.ts).
  recovers?: string;
  // One line of SRD truth handed back to the model in the tool result, so a
  // spend never leaves it guessing what the feature does.
  guidance: string;
  // Feature-name variants that RAISE the count when the character has them
  // ("Adrenal Override (2 uses)" upgrades "Adrenal Override"). Checked in
  // populateResources against the sheet's actual features.
  upgrades?: Array<{ match: string; uses: number }>;
  // A feature used as often as the character likes (One with Shadows). The
  // sheet holds no counter for it: a counter of 99 read "Uses 99/99" on the
  // Hand card and the party card, where a limited feature shows its count.
  // use_resource reads its state from the feature held (heldUnlimitedState)
  // and the Hand deals its card from the feature (heldAtWill).
  atWill?: boolean;
};

function rageUses(level: number): number {
  // Primal Champion's table row: unlimited.
  if (level >= 20) return UNLIMITED_USES;
  if (level >= 17) return 6;
  if (level >= 12) return 5;
  if (level >= 6) return 4;
  if (level >= 3) return 3;
  return 2;
}

function channelUses(level: number): number {
  if (level >= 18) return 3;
  if (level >= 6) return 2;
  return 1;
}

// The condition Rage applies. Named here because both the effect table and
// the mechanics in src/lib/dm/condition-logic.ts key off the same string.
export const RAGING = "raging";

// Rage's bonus melee damage, by barbarian level.
export function rageDamageBonus(level: number): number {
  if (level >= 16) return 4;
  if (level >= 9) return 3;
  return 2;
}

function inspirationDie(level: number): string {
  if (level >= 15) return "d12";
  if (level >= 10) return "d10";
  if (level >= 5) return "d8";
  return "d6";
}

// Dragonborn breath weapon: d6s that grow with character level. The save and
// damage type a spend reports are the ancestry's (src/lib/srd/aoe-spend.ts);
// the Dexterity save below stands for a dragonborn stored without one.
function breathDice(level: number): string {
  if (level >= 16) return "5d6";
  if (level >= 11) return "4d6";
  if (level >= 6) return "3d6";
  return "2d6";
}

const SRD_RESOURCE_DEFS: ResourceDef[] = [
  {
    id: "rage",
    classIds: ["barbarian"],
    match: ["rage"],
    exact: true,
    displayName: "Rage",
    maxFor: (level) => rageUses(level),
    recharge: "long",
    action: "bonus",
    effect: { kind: "condition", condition: RAGING, rounds: 10 },
    guidance:
      "A bonus action. Raging for up to 1 minute: resistance to bludgeoning, piercing, and slashing damage, bonus damage on melee Strength attacks, and advantage on Strength checks and saves, none of it while wearing heavy armor. The server applies all of it; the rage ends early if they end it, fall unconscious, or end a turn without having attacked or taken damage since their last one.",
  },
  {
    id: "ki",
    classIds: ["monk"],
    match: ["ki"],
    displayName: "Ki Points",
    maxFor: (level) => Math.max(1, level),
    recharge: "short",
    effect: { kind: "narrative" },
    guidance:
      "Ki fuels Flurry of Blows (a bonus-action pair of unarmed strikes: two pc_attack entries with feature 'Flurry of Blows', which spend the ki), Patient Defense (Dodge), and Step of the Wind (Dash or Disengage, doubled jump).",
  },
  {
    id: "sorcery_points",
    classIds: ["sorcerer"],
    match: ["sorcery points", "font of magic"],
    displayName: "Sorcery Points",
    maxFor: (level) => Math.max(1, level),
    recharge: "long",
    effect: { kind: "narrative" },
    // Spent through a named option, never bare (WAVE1 R10).
    passive: true,
    options: true,
    guidance:
      "Sorcery points buy Metamagic on a spell being cast (use_resource with the option the sorcerer learned as the variant, before the spell: the server charges its price, for Twinned Spell the spell's level, and applies the option to the next spell they cast), or convert to and from spell slots: call use_resource with variant 'create slot' (costs 2/3/5/6/7 points for levels 1-5) or 'convert slot' (the slot back into points equal to its level), the slot's level in amount, and the server moves the points and slots. Either conversion is a bonus action on their turn in a fight. Created slots vanish on a long rest. Quickened Spell: call use_resource with variant 'Quickened Spell' before the cast; the server spends 2 points and the next spell of one action this turn takes the bonus action. The spell itself still goes through use_spell_slot or cast_at_enemy as normal.",
  },
  // ---- the feats' counters (src/lib/srd/feat-combat.ts) ----
  {
    id: "luck_points",
    match: ["lucky", "fortunate"],
    exact: true,
    featOnly: true,
    displayName: "Luck Points",
    maxFor: () => 3,
    recharge: "long",
    effect: { kind: "narrative" },
    // Spent by the roll it changes, never on its own.
    passive: true,
    guidance:
      "Lucky (or Level Up's Fortunate): three luck points a long rest. On their own ability check or saving throw the player chooses after they see the roll: request_roll offers it and waits, so do not spend it for them. On their attack roll, or when they say so before the roll, a point rolls an extra d20 and keeps the best (pc_attack luck: true, request_roll luck: true; the server spends the point), or on an attack made against them (use_reaction 'lucky' after the hit: the attacker's d20 is rolled again and the lower kept; no reaction is spent).",
  },
  {
    id: "ki_inner_resilience",
    into: "ki",
    match: ["inner resilience"],
    exact: true,
    displayName: "Ki Points (Inner Resilience)",
    maxFor: () => 3,
    recharge: "short",
    effect: { kind: "narrative" },
    guidance: "Inner Resilience (Tome of Heroes): 3 ki points for Patient Defense or Step of the Wind, 3 more on a monk's own; back after a short rest.",
  },
  {
    id: "superiority_dice_martial_adept",
    into: "sub_superiority_dice",
    match: ["martial adept"],
    exact: true,
    displayName: "Superiority Dice (Martial Adept)",
    maxFor: () => 1,
    recharge: "short",
    effect: { kind: "narrative" },
    guidance: "Martial Adept: one superiority die (a d6) for the two maneuvers the feat taught, one more on a Battle Master's own; back after a short rest.",
  },
  {
    id: "sorcery_points_metamagic_adept",
    into: "sorcery_points",
    match: ["metamagic adept"],
    exact: true,
    displayName: "Sorcery Points (Metamagic Adept)",
    maxFor: () => 2,
    recharge: "long",
    effect: { kind: "narrative" },
    guidance: "Metamagic Adept: 2 sorcery points for the two Metamagic options the feat taught, on top of a sorcerer's own; back after a long rest.",
  },
  {
    id: "inspiring_leader",
    match: ["inspiring leader", "rallying speaker"],
    exact: true,
    displayName: "Inspiring Leader",
    maxFor: () => 6,
    recharge: "short",
    // "You can spend 10 minutes rallying": never in the middle of a fight.
    outOfFight: true,
    effect: { kind: "temp_hp", dice: (level, mods) => `${Math.max(1, level + Math.max(0, mods.cha ?? 0))}` },
    guidance:
      "Inspiring Leader (or Level Up's Rallying Speaker): ten minutes of rallying words give up to six friendly creatures within 30 feet who can hear and understand them temporary hit points equal to the speaker's level plus Charisma modifier; one use per creature (targetCharacterId), and a creature cannot benefit again until it finishes a rest.",
  },
  {
    id: "chef_treats",
    match: ["chef"],
    exact: true,
    displayName: "Chef's Treats",
    // "a number of treats equal to your proficiency bonus", made as a long
    // rest ends; what the 8 hours and the eater's bonus action ask is
    // src/lib/dm/ar-wbf-feat-treats.ts.
    maxFor: (level, _mods, _classId, characterLevel, proficiency) => proficiency ?? levelProficiencyBonus(characterLevel ?? level),
    recharge: "long",
    action: "bonus",
    // The cook's own proficiency bonus (the spend passes it as mods.prof).
    effect: { kind: "temp_hp", dice: (level, mods) => `${mods.prof ?? levelProficiencyBonus(level)}` },
    guidance:
      "Chef: the treats made as a long rest ends, as many as the cook's proficiency bonus, keeping 8 hours. The creature that eats one (targetCharacterId, else the cook) gains temporary hit points equal to the cook's proficiency bonus, for the eater's own bonus action in a fight.",
  },
  {
    id: "second_wind",
    classIds: ["fighter"],
    match: ["second wind"],
    displayName: "Second Wind",
    maxFor: () => 1,
    recharge: "short",
    action: "bonus",
    effect: { kind: "heal_self", dice: (level) => `1d10+${level}` },
    guidance: "A bonus action that restores 1d10 + fighter level hit points to the fighter.",
  },
  {
    id: "action_surge",
    classIds: ["fighter"],
    match: ["action surge"],
    displayName: "Action Surge",
    maxFor: (level) => (level >= 17 ? 2 : 1),
    recharge: "short",
    action: "none",
    effect: { kind: "narrative" },
    guidance:
      "One additional action this turn, on top of the regular one. Resolve the extra action with its own tool call (a second pc_attack, a cast, a Dash).",
  },
  {
    id: "channel_divinity",
    classIds: ["cleric", "paladin"],
    match: ["channel divinity"],
    displayName: "Channel Divinity",
    // The paladin's table gives one use at every level; only the cleric's
    // grows.
    maxFor: (level, _mods, classId) => (classId === "paladin" ? 1 : channelUses(level)),
    recharge: "short",
    effect: { kind: "narrative" },
    guidance:
      "A subclass effect. In a fight, name the option in variant: each costs what its own text says (most an action; Vow of Enmity, Champion Challenge, Turn the Tide, Emissary of Peace, Peerless Athlete and Inspiring Smite a bonus action; War God's Blessing a reaction; Rebuke the Violent goes through use_reaction, for the ally the attack hit; Guided Strike, Destructive Wrath and Touch of Death ride a roll; Artisan's Blessing is an hour's ritual). The server resolves: 'destructive wrath' (before a roll that cannot wait: the next lightning or thunder damage is at its maximum), 'vow of enmity' (targetEnemyId within 10 feet: advantage on attacks against it for a minute), 'turn undead' (each undead within 30 feet makes a WIS save against the spell DC; a failure is turned for a minute, and from cleric 5 one at or under the Destroy Undead CR is destroyed), 'sacred weapon' (Oath of Devotion: +CHA to weapon attack rolls for a minute), 'preserve life' (Life Domain: heals up to 5 x cleric level split among targetCharacterIds, none past half their maximum), 'turn the faithless', 'abjure the extraplanar' and 'arcane abjuration' (targetEnemyId; each by its creature types, turned on a failed WIS save), 'conquering presence' and 'dreadful aspect' (every enemy within 30 feet, frightened on a failed WIS save), 'abjure enemy' (targetEnemyId within 60 feet: frightened and speed 0 on a failed WIS save, half speed on a success). Never apply turned or frightened by hand: the save decides it.",
  },
  {
    id: "bardic_inspiration",
    classIds: ["bard"],
    match: ["bardic inspiration"],
    displayName: "Bardic Inspiration",
    maxFor: (_level, mods) => Math.max(1, mods.cha ?? 0),
    // SRD: refills on a long rest, and from bard 5 (Font of Inspiration) on
    // a short rest too.
    recharge: "long",
    rechargeFor: (level) => (level >= 5 ? "short" : "long"),
    action: "bonus",
    effect: { kind: "inspire", die: inspirationDie, othersOnly: true },
    guidance:
      "The target keeps the inspiration die for up to 10 minutes and adds it to one ability check, attack roll, or saving throw. The server hands it to them. On a check or save from request_roll they choose after they see the roll: the server offers it and waits, so do not spend it for them. Any other d20 roll takes it only to turn a failure into a success. From bard 5 (Font of Inspiration) the uses come back on a short rest too.",
  },
  {
    id: "wild_shape",
    classIds: ["druid"],
    match: ["wild shape"],
    displayName: "Wild Shape",
    // Archdruid, at druid 20: unlimited.
    maxFor: (level) => (level >= 20 ? UNLIMITED_USES : 2),
    recharge: "short",
    action: "action",
    effect: { kind: "wild_shape" },
    guidance:
      "The druid takes on a beast's form: its hit points, AC, and natural attacks, keeping their own mind. Damage spills back to their own hit points when the form drops.",
  },
  {
    id: "lay_on_hands",
    classIds: ["paladin"],
    match: ["lay on hands"],
    displayName: "Lay on Hands (HP pool)",
    maxFor: (level) => Math.max(5, level * 5),
    recharge: "long",
    action: "action",
    effect: { kind: "heal_pool" },
    guidance:
      "A touch that restores hit points straight from the paladin's pool: the amount spent is the amount healed. Spend 5 instead to cure one disease or neutralize one poison.",
  },
  {
    id: "divine_sense",
    classIds: ["paladin"],
    match: ["divine sense"],
    displayName: "Divine Sense",
    maxFor: (_level, mods) => Math.max(1, 1 + (mods.cha ?? 0)),
    recharge: "long",
    action: "action",
    effect: { kind: "narrative" },
    guidance:
      "Until the end of their next turn the paladin knows the location of any celestial, fiend, or undead within 60 feet that is not behind total cover, and of consecrated or desecrated ground.",
  },
  {
    id: "relentless_endurance",
    match: ["relentless endurance"],
    displayName: "Relentless Endurance",
    maxFor: () => 1,
    recharge: "long",
    // The server burns this counter itself when a hit would drop them
    // (src/lib/dm/mutations.ts, apply_damage). Nothing to spend.
    effect: { kind: "narrative" },
    passive: true,
    guidance:
      "This is not spent by choice: the server drops them to 1 hit point instead of 0 the next time damage would fell them, and burns the use itself.",
  },
  {
    id: "arcane_recovery",
    classIds: ["wizard"],
    match: ["arcane recovery"],
    displayName: "Arcane Recovery",
    maxFor: () => 1,
    recharge: "long",
    // The slots come back through take_rest, which reads the spent use.
    effect: { kind: "recover_slots", levels: (level) => Math.ceil(level / 2) },
    guidance:
      "Once a day, on a short rest, the wizard recovers expended spell slots totalling half their level (rounded up), none of them 6th level or higher.",
  },
  {
    id: "natural_recovery",
    classIds: ["druid"],
    match: ["natural recovery"],
    displayName: "Natural Recovery",
    maxFor: () => 1,
    recharge: "long",
    effect: { kind: "recover_slots", levels: (level) => Math.ceil(level / 2) },
    guidance:
      "Once a day, on a short rest, the druid recovers expended spell slots totalling half their druid level (rounded up), none of them 6th level or higher.",
  },
  {
    id: "breath_weapon",
    match: ["breath weapon"],
    displayName: "Breath Weapon",
    maxFor: () => 1,
    recharge: "short",
    action: "action",
    effect: { kind: "aoe", dice: breathDice, save: "dex" },
    guidance:
      "A cone or line of the breath's damage type, half on a save (the ancestry, or the species option the player picked, sets the type and the save). Name the creatures it catches in targetEnemyIds: the server rolls each one's save and deals the damage.",
  },
  {
    id: "indomitable",
    classIds: ["fighter"],
    // "Indomitable (1 use)"; the barbarian's Indomitable Might is another
    // feature altogether, which the granting class tells apart.
    grantedBy: ["fighter"],
    match: ["indomitable"],
    displayName: "Indomitable",
    maxFor: (level) => (level >= 17 ? 3 : level >= 13 ? 2 : 1),
    recharge: "long",
    effect: { kind: "narrative" },
    guidance:
      "The fighter rerolls the saving throw they last failed and must use the new roll. The server rerolls it; on a success the condition that save put on them comes off.",
  },
  {
    id: "cleansing_touch",
    classIds: ["paladin"],
    grantedBy: ["paladin"],
    match: ["cleansing touch"],
    displayName: "Cleansing Touch",
    maxFor: (_level, mods) => Math.max(1, mods.cha ?? 0),
    recharge: "long",
    action: "action",
    effect: { kind: "narrative" },
    guidance:
      "An action that ends one spell on the paladin or on a willing creature they touch. Clear what the spell left with clear_condition.",
  },
  {
    id: "stroke_of_luck",
    classIds: ["rogue"],
    grantedBy: ["rogue"],
    match: ["stroke of luck"],
    displayName: "Stroke of Luck",
    maxFor: () => 1,
    recharge: "short",
    effect: { kind: "narrative" },
    // Spent on the missed attack or failed check it turns (attack-swing.ts).
    passive: true,
    guidance:
      "An attack that missed a target in range hits instead, or a failed ability check is treated as a 20 on the d20. For an attack, set strokeOfLuck on the pc_attack entry before the roll: the server spends the use only on a miss. For a check, call use_resource right after the check fails.",
  },
  ...LATE_RESOURCE_DEFS,
  ...[6, 7, 8, 9].map(
    (spellLevel): ResourceDef => ({
      id: `mystic_arcanum_${spellLevel}`,
      classIds: ["warlock"],
      grantedBy: ["warlock"],
      match: [`mystic arcanum (${spellLevel}th level)`],
      exact: true,
      displayName: `Mystic Arcanum (${spellLevel}th level)`,
      maxFor: () => 1,
      recharge: "long",
      effect: { kind: "narrative" },
      // Spent by the cast that uses it (src/lib/dm/counter-cast-arcanum.ts).
      passive: true,
      guidance: `The warlock's one ${spellLevel}th level arcanum is cast once without a spell slot, and again only after a long rest: cast the spell with its own tool at ${spellLevel}th level and the cast spends this use (no use_resource call).`,
    }),
  ),
];

// The custom genre-class counters, generated from the *-features.json
// catalogs by scripts/generate-class-resources.mjs. Each is a plain
// limited-use narrative feature: the server spends the use and hands the
// model the SRD-style guidance line, exactly like Ki or Action Surge.
export type CustomResourceRow = {
  id: string;
  displayName: string;
  match: string[];
  // The genre classes that have the feature.
  classes?: string[];
  uses: number;
  ability: "str" | "dex" | "con" | "int" | "wis" | "cha" | null;
  recharge: Recharge;
  // Feature-name variants that raise the count ("Adrenal Override (2 uses)").
  upgrades: Array<{ match: string; uses: number }>;
  guidance: string;
  // Optional typed effect the spend executes server-side.
  fx?: ResourceFx;
  // What a use costs of the turn, when the catalog line names it.
  action?: ResourceAction;
};

const CUSTOM_RESOURCE_DEFS: ResourceDef[] = [
  ...(customResourcesJson as { resources: CustomResourceRow[] }).resources,
  // Limits the prose states in words the generator does not read ("1/week",
  // "one favor per day"), written per genre package (genre-counter-terms.ts).
  ...GENRE_EXTRA_COUNTERS,
].map((row) => ({
  id: row.id,
  match: row.match,
  // A genre counter belongs to the feature of exactly that name, granted by
  // the class it was written for. Containing its words is not enough: a
  // rigger's Hardened Uplink is not the road warrior's Hardened.
  exact: true,
  ...(row.classes?.length ? { grantedBy: row.classes } : {}),
  displayName: row.displayName,
  maxFor: (_level: number, mods: Record<string, number>) => {
    const abilityFloor = row.ability ? Math.max(1, mods[row.ability] ?? 0) : row.uses;
    // An upgrade line the character also has raises the ceiling.
    return Math.max(row.uses, abilityFloor);
  },
  recharge: row.recharge,
  effect: effectFromFx(row.fx),
  guidance: row.guidance,
  upgrades: row.upgrades,
  ...(row.action ? { action: row.action } : {}),
  // What the prose cannot carry: a trigger the server spends it on, a cost,
  // a recharge by level (src/lib/srd/genre-counter-terms.ts).
  ...GENRE_COUNTER_TERMS[row.id],
  // What later features of the mystery, post-apocalyptic and steampunk
  // catalogs say of the counter (src/lib/srd/genre-b-counter-terms.ts).
  ...genreBCounterTerms(row),
}));

// The limited-use features of the authored subclass layer. Same row shape as
// the custom-class rows plus two count formulas 5e leans on that the genre
// classes never needed: a multiple of the proficiency bonus, and a table that
// steps at certain levels.
type SubclassResourceRow = {
  id: string;
  displayName: string;
  match: string[];
  uses: number;
  // The character level the counter starts at (Celestial Revelation, 3rd).
  minLevel?: number;
  // Used only in a fight (Feline Agility's doubled speed for a turn).
  fightOnly?: boolean;
  ability: "str" | "dex" | "con" | "int" | "wis" | "cha" | null;
  // Uses = this multiple of the proficiency bonus (1 for most, 2 for the
  // psionic pools).
  proficiency?: number;
  // Descending [level, uses] steps, first match wins.
  scale?: Array<[number, number]>;
  // Pools sized by character level (Balm of the Summer Court, Healing Light),
  // times `levelTimes`, plus an ability modifier (the Arcane Ward: twice the
  // wizard level plus Intelligence).
  byLevel?: boolean;
  levelPlus?: number;
  levelTimes?: number;
  plusAbility?: "str" | "dex" | "con" | "int" | "wis" | "cha";
  recharge: Recharge;
  guidance: string;
  // Optional typed effect the spend executes server-side.
  fx?: ResourceFx;
  // Never spent by choice (reaction-triggered features the server or model
  // invokes at the trigger, not on the holder's turn).
  passive?: boolean;
  options?: boolean;
  outOfFight?: boolean;
  // What a use costs of the turn, when the guidance names it.
  action?: ResourceAction;
  fallbackPool?: { id: string; amount: number };
  slotFallback?: number;
  replacesAttack?: boolean;
  atZeroHp?: boolean;
  requires?: "below_half" | "tools_in_hand";
  perUse?: "half_level" | "cha";
  recovers?: string;
  restHolds?: { long?: number; shortIfNone?: number };
  castRefill?: { school: string; minLevel: number };
};

const SUBCLASS_RESOURCE_DEFS: ResourceDef[] = (
  authoredResourcesJson as { resources: SubclassResourceRow[] }
).resources.map((row) => ({
  id: row.id,
  match: row.match,
  displayName: row.displayName,
  maxFor: (level: number, mods: Record<string, number>, _classId?: string, characterLevel?: number, proficiency?: number) => {
    if (row.byLevel) {
      return Math.max(1, level * (row.levelTimes ?? 1) + (row.levelPlus ?? 0) + (row.plusAbility ? (mods[row.plusAbility] ?? 0) : 0));
    }
    if (row.proficiency) {
      // SRD 5.1, Multiclassing: the proficiency bonus is always the total
      // level's. Read from the class level, a wizard 2 / fighter 5 had two
      // Bladesongs where proficiency +3 gives three.
      return (proficiency ?? levelProficiencyBonus(characterLevel ?? level)) * row.proficiency;
    }
    if (row.scale) {
      const step = row.scale.find(([atLevel]) => level >= atLevel);
      if (step) {
        return step[1];
      }
    }
    if (row.ability) {
      return Math.max(1, mods[row.ability] ?? 0);
    }
    return row.uses;
  },
  recharge: row.recharge,
  effect: effectFromFx(row.fx),
  guidance: row.guidance,
  ...(row.passive ? { passive: true } : {}),
  ...(row.options ? { options: true } : {}),
  ...(row.outOfFight ? { outOfFight: true } : {}),
  ...(row.action ? { action: row.action } : {}),
  ...(row.minLevel ? { minLevel: row.minLevel } : {}),
  ...(row.fightOnly ? { fightOnly: true } : {}),
  ...(row.fallbackPool ? { fallbackPool: row.fallbackPool } : {}),
  ...(row.slotFallback ? { slotFallback: row.slotFallback } : {}),
  ...(row.replacesAttack ? { replacesAttack: true } : {}),
  ...(row.atZeroHp ? { atZeroHp: true } : {}),
  ...(row.requires ? { requires: row.requires } : {}),
  ...(row.perUse ? { perUse: row.perUse } : {}),
  ...(row.recovers ? { recovers: row.recovers } : {}),
  ...(row.restHolds ? { restHolds: row.restHolds } : {}),
  ...(row.castRefill ? { castRefill: row.castRefill } : {}),
}));

// One with Shadows (SRD 5.1, a warlock invocation): an action, as often as
// the warlock likes, in dim light or darkness (src/lib/dm/one-with-shadows.ts).
const INVOCATION_ACTION_DEFS: ResourceDef[] = [
  {
    id: "one_with_shadows",
    match: ["invocation: one with shadows"],
    exact: true,
    displayName: "One with Shadows",
    maxFor: () => UNLIMITED_USES,
    atWill: true,
    recharge: "long",
    action: "action",
    effect: { kind: "narrative" },
    guidance:
      "One with Shadows: an action in dim light or darkness makes the warlock invisible until they move or take an action or a reaction. The server checks the light on the battle map, applies the invisibility and ends it when they move, act or react.",
  },
];

// A Draconic Bloodline sorcerer's three spends (src/lib/dm/draconic-spends.ts),
// dealt as Hand cards from the feature held: Elemental Affinity's hour of
// resistance for a sorcery point, Dragon Wings out or away, and Draconic
// Presence's aura. Each counted in sorcery points or nothing, so no counter
// of its own (issue #833: only the GM's tool could reach them, and the wings
// and the resistance not at all).
const DRACONIC_ACTION_DEFS: ResourceDef[] = [
  {
    id: "elemental_affinity",
    match: ["elemental affinity"],
    exact: true,
    displayName: "Elemental Affinity",
    maxFor: () => UNLIMITED_USES,
    atWill: true,
    recharge: "long",
    action: "none",
    effect: { kind: "narrative" },
    guidance:
      "Elemental Affinity: when they cast a spell that deals their dragon ancestor's damage type (or the element their subclass's choice names), 1 sorcery point gives them resistance to that type for 1 hour. The server spends the point and holds the resistance.",
  },
  {
    id: "dragon_wings",
    match: ["dragon wings"],
    exact: true,
    displayName: "Dragon Wings",
    maxFor: () => UNLIMITED_USES,
    atWill: true,
    recharge: "long",
    action: "bonus",
    effect: { kind: "narrative" },
    guidance:
      "Dragon Wings: a bonus action sprouts dragon wings, a flying speed equal to their current speed, until a bonus action dismisses them. Not while wearing armor. Played again, the wings fold away.",
  },
  {
    id: "draconic_presence",
    match: ["draconic presence"],
    exact: true,
    displayName: "Draconic Presence",
    maxFor: () => UNLIMITED_USES,
    atWill: true,
    recharge: "long",
    action: "action",
    fightOnly: true,
    effect: { kind: "buff", condition: "draconic presence", rounds: 10, target: "self", variants: ["fear", "charm"] },
    guidance:
      "Draconic Presence: 5 sorcery points and the action raise an aura of fear or awe to 60 feet for a minute, held by concentration. Each hostile creature that starts its turn in it makes a WIS save against their spell save DC or is frightened (or charmed) until the aura ends; one that succeeds is immune for 24 hours.",
  },
];

// The pools whose uses cost what the option named costs (Ki's techniques,
// Channel Divinity's options, a maneuver, a psionic use, a Metamagic option):
// the tool that resolves the option charges the turn.
const COST_BY_OPTION = new Set(["ki", "sorcery_points", "channel_divinity", "sub_superiority_dice", "sub_psionic_energy"]);
// The counters whose words name a cost another call charges (the bonus
// attack a War Priest's use buys, the spell an Embodiment of the Law or a
// surge moves to the bonus action, the move a genre feature makes): their own
// spend costs nothing, and scripts/test-class-resources.mjs CHARGED_ELSEWHERE
// says why for each.
const CHARGED_BY_ANOTHER_CALL = new Set([
  "sub_war_priest", "race_hungry_jaws", "sub_unwavering_mark", "sub_embodiment_of_the_law",
  "cyberpunk_surge_momentum", "horror_the_rite_remembers", "post_apocalyptic_surge_of_change", "steampunk_surge_casting",
  "dark_fantasy_the_crown_descends", "steampunk_arc_coil", "horror_last_one_out", "mystery_general_strike", "horror_adrenaline_surge", "mystery_vanish",
  "sub_telekinetic_master", "sub_waxing_and_waning",
]);

// The cost a counter's own words state, for a row that names none: "a bonus
// action", "as an action". A row that states none costs nothing of the turn
// (it rides an attack, a hit or a roll). A reaction is never read from the
// words: a reaction counter answers a trigger, and its row says so.
export function statedAction(text: string): ResourceAction | undefined {
  if (/\bbonus[ -]action\b/i.test(text)) return "bonus";
  if (/\b(?:as an|an|use (?:an|your)|takes? (?:an|the|your)|with (?:an|your)|their|your) action\b/i.test(text.replace(/\battack action\b/gi, ""))) return "action";
  return undefined;
}

// Every counter carries its turn cost in ResourceDef.action, the one field
// the Hand's cost pill (src/lib/battlemap/hand-spells.ts featureCards) and
// use_resource's charge (src/lib/dm/resource-turn.ts prepareResourceCharge)
// both read. Before this the card read the guidance's words and the engine
// only the rows that wrote a cost, and about forty counters showed one cost
// and charged none. A cost added to a counter goes on its row; this fills
// the rows that name none from their own words.
function withStatedCost(def: ResourceDef): ResourceDef {
  if (def.action || def.into || COST_BY_OPTION.has(def.id) || CHARGED_BY_ANOTHER_CALL.has(def.id)) {
    return def;
  }
  const stated = statedAction(def.guidance);
  return stated ? { ...def, action: stated } : def;
}

export const RESOURCE_DEFS: ResourceDef[] = [
  ...SRD_RESOURCE_DEFS,
  ...CUSTOM_RESOURCE_DEFS,
  ...SUBCLASS_RESOURCE_DEFS,
  ...COMBAT_RESOURCE_DEFS,
  ...INVOCATION_ACTION_DEFS,
  ...DRACONIC_ACTION_DEFS,
].map(withStatedCost);

// The marker a counter that returns after several long rests leaves on the
// sheet while it waits: "limited wish recovering (3)".
export function recoveringPrefix(displayName: string): string {
  return `${displayName.trim().toLowerCase()} recovering`;
}

export type ResourceState = { max: number; used: number };
export type ResourceMap = Record<string, ResourceState>;

// Lucky's counter (src/lib/srd/feat-combat.ts): three points a long rest.
export const LUCK_POINTS = "luck_points";

export function luckPointsLeft(resources: ResourceMap | undefined): number {
  const state = resources?.[LUCK_POINTS];
  return state ? Math.max(0, state.max - state.used) : 0;
}

// The resources map with one luck point spent, or null when none is left.
export function spendLuckCounter(resources: ResourceMap | undefined): ResourceMap | null {
  const state = resources?.[LUCK_POINTS];
  if (!state || state.used >= state.max) {
    return null;
  }
  return { ...(resources ?? {}), [LUCK_POINTS]: { ...state, used: state.used + 1 } };
}

export function resourceDef(id: string): ResourceDef | null {
  // A workshop feature's uses (src/lib/srd/workshop-uses.ts).
  if (isWorkshopUseId(id)) {
    return workshopUseDef(id);
  }
  if (isFreeCastResource(id)) {
    return freeCastDef(id);
  }
  if (id.startsWith(RACIAL_COUNTER_PREFIX)) {
    return racialSpellDef(id);
  }
  if (id.startsWith(INVOCATION_COUNTER_PREFIX)) {
    const row = invocationOfCounter(id);
    if (row) {
      return invocationCastDef(id, row.invocation, row.spell);
    }
  }
  return RESOURCE_DEFS.find((def) => def.id === id) ?? null;
}

// What a player reads for a counter. Its id printed bare read "Sub Shadow
// Martyr 1/1" on the party roster. A counter with no row reads as its id's
// words.
export function resourceName(id: string): string {
  return resourceDef(id)?.displayName ?? id.replace(/^sub_/, "").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

// The counter behind a feat's free cast, made from its id: the spell is in
// the id, the rule is the same for every one of them.
function freeCastDef(id: string): ResourceDef {
  const spell = freeCastSpellOf(id).replace(/(^|\s)([a-z])/g, (_, before, letter) => `${before}${letter.toUpperCase()}`);
  // The rest its id names (feat-spells.ts freeCastResourceId): a short
  // rest's (Fey Teleportation's misty step) or a long one's.
  const rest = freeCastRestOf(id) === "short" ? "short" : "long";
  return {
    id,
    match: [],
    displayName: `${spell} (free cast)`,
    maxFor: () => 1,
    recharge: rest,
    effect: { kind: "narrative" },
    guidance: `${spell} once without a spell slot, at its own level, and again after a ${rest} rest; the cast tool spends this use itself when the spell is cast, so use_resource is not needed. With a slot of its level or higher it can also be cast as usual.`,
  };
}

// The counter of a spell a race casts without a slot (a tiefling's hellish
// rebuke, a Topaz ancestry's misty step, src/lib/srd/racial-grants.ts),
// made from its id like a feat's free cast. Its uses are the sheet's own
// count, which populateResources writes from the race (issue #833: every
// one was a fixed static row of one use, back on a long rest).
function racialSpellDef(id: string): ResourceDef {
  const spell = racialCounterSpell(id).replace(/(^|\s)([a-z])/g, (_, before, letter) => `${before}${letter.toUpperCase()}`);
  const rest = racialCounterRest(id);
  return {
    id,
    match: [],
    displayName: spell,
    maxFor: () => 1,
    recharge: rest,
    effect: { kind: "narrative" },
    guidance: `${spell} without a spell slot, through the species, at its own level (or the one the trait names); its uses come back after a ${rest} rest. The cast tool spends a use itself when the spell is cast, so use_resource is not needed.`,
  };
}

// The counter of an invocation that casts its spell once a long rest with a
// warlock slot (Thief of Five Fates' bane, src/lib/srd/granted-casts.ts).
function invocationCastDef(id: string, invocation: string, spell: string): ResourceDef {
  return {
    id,
    match: [],
    displayName: `${spell} (${invocation})`,
    maxFor: () => 1,
    recharge: "long",
    effect: { kind: "narrative" },
    guidance: `${spell} once through ${invocation} with a warlock spell slot, and again after a long rest; the cast tool spends this use itself when the spell is cast, so use_resource is not needed.`,
  };
}

// Words compared without their apostrophes on either side: a feature named
// "Hexblade's Curse" is also written "Hexblades Curse".
const unquoted = (text: string) => text.replace(/['‘’ʼ´`]/g, "");

// A resource by its id, its display name or a feature name it is spent
// under, whole, in the formats ODM writes (src/lib/srd/feature-names.ts):
// "rage", "Ki Points", "Bardic Inspiration (d8)", and a "Family: Choice"
// spent from its family's pool ("Channel Divinity: Turn Undead"); used by
// the use_resource tool with model-supplied names. A word of a name is none:
// "channel" is no Channel Divinity, Persistent Rage no Rage, and the tool
// lists the sheet's own.
//
// `catalog`: the classes whose features the caller means (a sheet's classes,
// sheetCatalog). Two catalogs may name a feature alike (the dirgesinger's and
// the apostate's The Rite Completed); a name alone cannot tell them apart, so
// a row granted only by other classes is passed over for the catalog's own.
// Every caller that holds a sheet passes it.
export function matchResource(term: string, catalog?: readonly string[]): ResourceDef | null {
  const wanted = textKey(term);
  if (!wanted) {
    return null;
  }
  // A counter made from its id (a free cast, a racial spell) is no row of
  // the table: its id, as the sheet lists it, finds it.
  if (/^(?:racial_|free_cast_|invocation_)[a-z0-9_]+$/.test(term.trim()) || isWorkshopUseId(term.trim())) {
    return resourceDef(term.trim());
  }
  const mine = catalog?.length ? new Set(catalog.map(textKey)) : null;
  const fits = (def: ResourceDef) => !mine || !def.grantedBy?.length || def.grantedBy.some((classId) => mine.has(textKey(classId)));
  const named = (written: string) =>
    RESOURCE_DEFS.find((def) => fits(def) && isNamed(written, def.displayName)) ??
    RESOURCE_DEFS.find((def) => fits(def) && def.match.some((name) => isNamed(unquoted(written), unquoted(name))));
  // A feature a workshop class or subclass borrowed keeps its name so the
  // engine runs it (a homebrew warden's Indomitable): no class of the
  // catalog grants it, so an SRD class's is found by its whole name alone.
  const borrowed = () =>
    mine ? RESOURCE_DEFS.find((def) => !fits(def) && whollyNamed(def, term) && def.grantedBy?.every((classId) => SRD_CLASSES.has(classId))) : undefined;
  return RESOURCE_DEFS.find((def) => textKey(def.id) === wanted) ?? named(term) ?? named(familyOf(term)) ?? borrowed() ?? null;
}

// What a sheet holds that names its counters: a workshop counter's name is
// read from its features and feats (workshop-uses.ts workshopUseName).
type CounterHolder = { resources?: ResourceMap; features?: Array<{ name: string }>; feats?: string[] };

// A counter as this sheet shows it: a workshop feature's under the
// feature's own name ("Dragon's Roar", not the "Dragons Roar" its id
// spells), every other one as resourceDef has it.
export function sheetResourceDef(id: string, sheet: CounterHolder): ResourceDef | null {
  return isWorkshopUseId(id) ? workshopUseDef(id, workshopUseName(id, sheet)) : resourceDef(id);
}

export function sheetResourceName(id: string, sheet: CounterHolder): string {
  return sheetResourceDef(id, sheet)?.displayName ?? resourceName(id);
}

// A workshop feature's counter the sheet holds, by the feature's name: its
// counter is no row of the table, so matchResource knows it only by its id,
// and a call that names "Frost Spit" (a reaction card names its feature, the
// GM names what the player said) finds it here among the sheet's own. The
// feature's own name finds it, and so does the plain spelling its id makes
// ("Dragons Roar"), which a reply written before this read may still carry.
export function heldWorkshopCounter(term: string, sheet: CounterHolder): ResourceDef | null {
  const wanted = textKey(unquoted(term));
  if (!wanted) {
    return null;
  }
  for (const id of Object.keys(sheet.resources ?? {})) {
    const def = isWorkshopUseId(id) ? sheetResourceDef(id, sheet) : null;
    const plain = def ? workshopUseDef(id)?.displayName : null;
    if (def && (textKey(unquoted(def.displayName)) === wanted || textKey(plain ?? "") === wanted)) {
      return def;
    }
  }
  return null;
}

// The counter a call names on this sheet: a published one by matchResource,
// a workshop feature's by its id or either spelling of its name, each under
// the name the sheet shows it by.
export function sheetCounter(term: string, sheet: CounterHolder & { class?: string | null; classes?: Array<{ id: string }> | null }): ResourceDef | null {
  const found = matchResource(term, sheetCatalog(sheet)) ?? heldWorkshopCounter(term, sheet);
  return found && isWorkshopUseId(found.id) ? sheetResourceDef(found.id, sheet) : found;
}

// The catalog a sheet's counters come from: its classes, for matchResource.
export function sheetCatalog(sheet: { class?: string | null; classes?: Array<{ id: string }> | null }): string[] {
  return sheet.classes?.length ? sheet.classes.map((entry) => entry.id) : sheet.class ? [sheet.class] : [];
}

// The level a resource counter scales by, and the class it came from.
// Single-class (no class list): the character level, exactly as before, from
// the class that granted the feature. Multiclass: the def's own class when
// the sheet has levels in it, else the level of the class that granted the
// matching feature, else the character level (race features like Breath
// Weapon scale by character level, per RAW).
function resourceLevelFor(
  def: ResourceDef,
  grantingClassId: string | undefined,
  level: number,
  classes: Array<{ id: string; level: number }> | undefined,
): { level: number; classId: string | undefined } {
  const granting = grantingClassId?.toLowerCase();
  if (!classes?.length || classes.length < 2) {
    return { level, classId: granting ?? classes?.[0]?.id.toLowerCase() };
  }
  const levelOf = (classId: string) =>
    classes.find((entry) => entry.id.toLowerCase() === classId.toLowerCase())?.level ?? 0;
  // A feature borrowed by a class the counter was not written for scales by
  // the class that granted it: a workshop warden 13 / fighter 2 has the
  // warden's two Indomitable uses, not the fighter's one.
  if (granting && def.grantedBy?.length && !grantedTo(def, granting) && levelOf(granting) > 0) {
    return { level: levelOf(granting), classId: granting };
  }
  for (const classId of def.classIds ?? []) {
    const held = levelOf(classId);
    if (held > 0) {
      return { level: held, classId: classId.toLowerCase() };
    }
  }
  if (granting) {
    const held = levelOf(granting);
    if (held > 0) {
      return { level: held, classId: granting };
    }
  }
  return { level, classId: granting };
}

// "Hardened (2 uses)" is the feature Hardened, grown: the suffix is what an
// upgrade line adds to the name of the feature it upgrades.
const withoutUses = (name: string) => name.replace(/\s*\((?:\d+|[a-z]+) uses?\)\s*$/i, "");

const grantedTo = (def: ResourceDef, classId: string) =>
  Boolean(def.grantedBy?.some((granting) => granting.toLowerCase() === classId.toLowerCase()));

// A feature named exactly as this counter's, by its whole name.
const whollyNamed = (def: ResourceDef, name: string) =>
  def.match.some((fragment) => textKey(fragment) === textKey(name) || textKey(fragment) === textKey(withoutUses(name)));

// A feature another class's counter belongs to, borrowed under its own name:
// the workshop's class and subclass editors promise "a borrowed feature keeps
// its name so the engine runs it", but a counter written for the fighter
// refused an Indomitable granted by a workshop class, or by a workshop
// subclass of the barbarian, so it had no counter, no card and no
// use_resource. Borrowed means an SRD class's counter named whole, by a
// workshop class or by a class none of whose own counters answers to that
// name. A genre class's counter is held to its class, a workshop class's
// borrowing too: its names are ones published classes also use for
// features of their own (a ranger's Vanish is not the grifter's). No
// bundled class or subclass holds an SRD class's counter name as its own
// feature (scripts/test-workshop-classes.mjs walks them, and the same
// features under a workshop class).
const SRD_CLASSES = new Set(["barbarian", "bard", "cleric", "druid", "fighter", "monk", "paladin", "ranger", "rogue", "sorcerer", "warlock", "wizard"]);
function borrowedBy(def: ResourceDef, feature: { name: string; classId?: string }): boolean {
  const own = feature.classId;
  if (!own || !whollyNamed(def, feature.name) || !def.grantedBy?.every((classId) => SRD_CLASSES.has(classId))) {
    return false;
  }
  return isWorkshopClassId(own) || !RESOURCE_DEFS.some((other) => other !== def && grantedTo(other, own) && whollyNamed(other, feature.name));
}

// Whether a feature on a sheet is the one this counter belongs to: the name
// matches (exactly for the defs that ask for it, else whole after a
// "Prefix:" or with a bracket note, src/lib/srd/feature-names.ts), and the
// class that granted the feature is one the counter was written for.
// A feature that names no class (story grants, sheets written before the
// class was kept) is matched on its name alone.
function featureHolds(def: ResourceDef, feature: { name: string; classId?: string; source?: string }): boolean {
  if (def.featOnly && feature.source === "race") {
    return false;
  }
  // A subclass's counter is never a lineage trait's of the same name: a
  // changeling's "Shapechanger (alter your appearance...)" is not the
  // Transmuter's Shapechanger, and held as it gave every changeling a free
  // Polymorph to cast.
  if (feature.source === "race" && def.id.startsWith("sub_")) {
    return false;
  }
  if (def.grantedBy?.length && feature.classId && !grantedTo(def, feature.classId) && !borrowedBy(def, feature)) {
    return false;
  }
  const name = textKey(feature.name);
  return def.match.some((fragment) => {
    if (name === textKey(fragment) || textKey(withoutUses(feature.name)) === textKey(fragment)) {
      return true;
    }
    if (def.upgrades?.some((upgrade) => textKey(upgrade.match) === name)) {
      return true;
    }
    // "Channel Divinity: Turn Undead" is spent from Channel Divinity.
    return !def.exact && (isNamed(unquoted(feature.name), unquoted(fragment)) || choiceIn(feature.name, fragment) !== null);
  });
}

// A feature with no limit on its uses that the sheet holds but has no counter
// for (an at-will one, whose counter is never written, or a pick added by
// hand): its state, so the use is not refused for want of a counter that
// would only say "unlimited". Null otherwise.
export function heldUnlimitedState(
  def: ResourceDef,
  sheet: { level: number; features: Array<{ name: string; classId?: string }> },
): ResourceState | null {
  const holds = sheet.features.some((feature) => featureHolds(def, feature));
  return holds && def.maxFor(sheet.level, {}) === UNLIMITED_USES ? { max: UNLIMITED_USES, used: 0 } : null;
}

// The at-will features the sheet holds (ResourceDef.atWill), each with the
// state use_resource reads for it, so the Hand deals their cards though the
// sheet holds no counter for them.
export function heldAtWill(sheet: {
  level: number;
  features: Array<{ name: string; classId?: string }>;
}): Array<[string, ResourceState]> {
  const out: Array<[string, ResourceState]> = [];
  for (const def of RESOURCE_DEFS) {
    const state = def.atWill ? heldUnlimitedState(def, sheet) : null;
    if (state) out.push([def.id, state]);
  }
  return out;
}

// The "(N uses)" a feature's own name states, which is the count its class
// table gives at that level.
function usesNamed(name: string): number | null {
  const stated = /\((\d+) uses?\)\s*$/i.exec(name.trim());
  return stated ? Number(stated[1]) : null;
}

// The level a resource's scaling functions should receive for this sheet:
// the def's own class's level on a multiclass sheet (Arcane Recovery reads
// the wizard levels), else the character level. For engines that hold a
// full sheet at spend time.
export function resourceLevel(
  def: ResourceDef,
  sheet: {
    level: number;
    classes?: Array<{ id: string; level: number }>;
    features?: Array<{ name: string; classId?: string }>;
  },
): number {
  const matched = sheet.features?.find((feature) => featureHolds(def, feature));
  return resourceLevelFor(def, matched?.classId, sheet.level, sheet.classes).level;
}

// The rest a counter comes back on as this sheet holds it: Bardic
// Inspiration's long rest is any rest from bard 5 (Font of Inspiration).
// Read from `recharge` alone, GAME STATE, a spend's result and the Hand told
// a 5th-level bard their uses waited for a long rest.
export function rechargeOf(
  def: ResourceDef,
  sheet?: {
    level: number;
    classes?: Array<{ id: string; level: number }>;
    features?: Array<{ name: string; classId?: string }>;
  },
): Recharge {
  return def.rechargeFor && sheet ? def.rechargeFor(resourceLevel(def, sheet)) : def.recharge;
}

// Builds the resources map from the features list: features that map to a
// known resource get a counter sized for the level; existing used counts
// are preserved (clamped to the new max) so level-ups never refund spent
// uses. Resources whose feature disappeared are dropped. On multiclass
// sheets each counter is sized by ITS class's level (ki = monk level).
export function populateResources(
  features: Array<{ name: string; classId?: string; source?: string }>,
  level: number,
  abilityMods: Record<string, number>,
  existing: ResourceMap | undefined,
  classes?: Array<{ id: string; level: number }>,
  // The feats on the sheet: the ones with a counter of their own (Lucky's
  // points, Inspiring Leader's uses) are read like features.
  feats?: string[],
  // The table, for a workshop feat that runs as one with a counter.
  campaignId?: string,
  // The race and the option its player picked: the counters of the spells
  // they cast without a slot (issue #833), sized by the race's own rows; and
  // the class, subclass and background, whose workshop features' uses are
  // this sheet's own (workshop-uses.ts workshopUseOf).
  species?: { race: string; variant?: string | null } & Omit<EffectHolder, "race" | "campaignId" | "features" | "feats">,
  // The character's proficiency bonus with worn magic in it (an Ioun Stone
  // of Mastery, src/lib/srd/proficiency.ts proficiencyBonusOf), for the
  // counters sized by it; absent, the total level's.
  proficiency?: number,
): ResourceMap {
  const out: ResourceMap = {};
  // A workshop entry's own uses (src/lib/srd/workshop-uses.ts) on a feature
  // or feat this sheet holds win over a published counter of that name: a
  // workshop species' "Breath Weapon" with three uses has three, not the
  // dragonborn's one; a feat run as a published one is weighed under both.
  const holder = { ...species, classes: species?.classes ?? classes, campaignId, feats };
  const held_all: Array<{ name: string; classId?: string; source?: string; own: string; asFeat: boolean }> = [
    ...features.map((feature) => ({ ...feature, own: feature.name, asFeat: false })),
    ...(feats ?? []).map((name) => ({ name: tableFeat(name, campaignId)?.runsAs ?? name, own: name, asFeat: true })),
  ];
  const ownCounters: ResourceMap = {};
  const ownNames = new Set<string>();
  for (const feature of held_all) {
    const own = workshopUseOf(holder, feature.own, feature.asFeat);
    const id = own ? workshopUseId(own.name, own.use) : null;
    if (own && id) {
      ownNames.add(textKey(feature.name)).add(textKey(feature.own));
      ownCounters[id] ??= { max: own.use.count, used: Math.min(existing?.[id]?.used ?? 0, own.use.count) };
    }
  }
  for (const def of RESOURCE_DEFS) {
    // An at-will feature counts nothing, so it has no counter to show.
    if (def.atWill) {
      continue;
    }
    const held = held_all.filter((feature) => !ownNames.has(textKey(feature.name)) && featureHolds(def, feature));
    const matched = held[0];
    if (!matched) {
      continue;
    }
    const scaled = resourceLevelFor(def, matched.classId, level, classes);
    if (def.minLevel && level < def.minLevel) {
      // A use the character has not reached yet (a tiefling's hellish
      // rebuke before 3rd level) is no counter at all.
      continue;
    }
    let max = def.maxFor(scaled.level, abilityMods, scaled.classId, level, proficiency);
    // A feature that upgrades this one raises the ceiling: by the row the
    // catalog wrote for it, or by the count its own name states.
    for (const feature of held) {
      const row = def.upgrades?.find((upgrade) => textKey(upgrade.match) === textKey(feature.name));
      const stated = def.upgrades ? usesNamed(feature.name) : null;
      max = Math.max(max, row?.uses ?? 0, stated ?? 0);
    }
    const key = def.into ?? def.id;
    if (def.into && out[key]) {
      max += out[key].max;
    }
    const used = Math.min(existing?.[key]?.used ?? 0, max);
    out[key] = { max, used };
  }
  Object.assign(out, ownCounters);
  // A spell a feat lets the character cast once without a slot ("Free
  // cast: Misty Step (Fey Touched)", src/lib/srd/feat-spells.ts): one use,
  // back after a long rest, spent by the cast guard in place of a slot.
  // A short rest's comes back on one (Fey Teleportation); one cast at will
  // (Drow High Magic's detect magic) has no counter, as One with Shadows.
  for (const feature of features) {
    const free = freeCastOf(feature.name);
    if (free && free.rest !== "at will") {
      const id = freeCastResourceId(free.spell, free.rest);
      out[id] = { max: 1, used: Math.min(existing?.[id]?.used ?? 0, 1) };
    }
  }
  // A Smuggler's Legerdemain spell, cast once a long rest without a slot
  // (src/lib/srd/mt-fb-casts.ts), on the free cast's own counter.
  for (const spell of legerdemainSpellsHeld(features)) {
    const id = legerdemainCounterId(spell);
    out[id] = { max: 1, used: Math.min(existing?.[id]?.used ?? 0, 1) };
  }
  // An invocation that casts its spell once a long rest (granted-casts.ts).
  for (const counter of invocationCounters(features)) {
    out[counter.id] = { max: 1, used: Math.min(existing?.[counter.id]?.used ?? 0, 1) };
  }
  // A spell the race casts without a slot, from the level it arrives at:
  // its uses, back on the rest its row names (src/lib/srd/racial-grants.ts).
  if (species?.race && speciesSpellsReadable(species.race)) {
    Object.assign(out, innateSpellCounters(species.race, level, existing, undefined, { variant: species.variant, features }));
  } else if (species?.race) {
    for (const [id, state] of Object.entries(existing ?? {})) {
      if (id.startsWith(RACIAL_COUNTER_PREFIX)) {
        out[id] = state;
      }
    }
  }
  // Inspiration belongs to no feature: the DM awarded it, and it stays until
  // it is spent.
  if (existing?.inspiration) {
    out.inspiration = existing.inspiration;
  }
  return out;
}

// Relentless Endurance is never spent by choice: the server burns it the
// moment a hit would drop the character to 0, leaving them at 1 instead.
// Returns the resources map with the use spent, or null when the feature is
// absent or already used.
export function spendRelentlessEndurance(resources: ResourceMap | undefined): ResourceMap | null {
  const state = resources?.relentless_endurance;
  if (!state || state.used >= state.max) {
    return null;
  }
  return { ...resources, relentless_endurance: { max: state.max, used: state.used + 1 } };
}

// Undying Sentinel (Oath of the Ancients 15), the same hold at 1 hit point.
export function spendUndyingSentinel(resources: ResourceMap | undefined): ResourceMap | null {
  const state = resources?.sub_undying_sentinel;
  if (!state || state.used >= state.max) {
    return null;
  }
  return { ...resources, sub_undying_sentinel: { max: state.max, used: state.used + 1 } };
}
