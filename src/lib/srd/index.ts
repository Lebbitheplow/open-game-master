import { soulOfArtificeBonus } from "@/lib/srd/mt-srd-artificer";
import { subclassSpellsFor } from "@/lib/srd/features";
import { FEAT_ONLY_SPEED, auraGranted, combatRiders, defenseRiders, halfProficiencyBonus } from "@/lib/srd/feature-effects";
import { formSees } from "@/lib/srd/form-sees";
import { hasMediumArmorMaster } from "@/lib/srd/feat-combat";
import { dualWielderAcBonus } from "@/lib/srd/feat-ac";
import backgroundsJson from "@/lib/srd/backgrounds.json";
import classesJson from "@/lib/srd/classes.json";
import racesJson from "@/lib/srd/races.json";
import { SRD_SKILLS } from "@/lib/srd/skill-labels";
import spellSlotsJson from "@/lib/srd/spell-slots.json";
import { CUSTOM_CLASSES, findCustomClass } from "@/lib/classes";
import { computeArmorClass, unarmoredFormulasFor, type AcBreakdown, type UnarmoredFormula } from "@/lib/srd/armor";
import { conditionAcRiders } from "@/lib/srd/condition-effects";
import { featureSaveProficiencies, featureSkillProficiencies } from "@/lib/srd/trait-rules";
import { borrowedProficiencies } from "@/lib/srd/borrowed-proficiency";
import { authoredAcBonus, authoredCheckSwap, authoredSaveModifier, authoredSpeeds, authoredExpertise, authoredConditionalTraining } from "@/lib/srd/authored-effects";
import { effectiveAbilities, itemSpeeds, magicItemRiders, type Wearer, type WornMagicItem } from "@/lib/srd/magic-items";
import { itemProficiencyBonus, levelProficiencyBonus } from "@/lib/srd/proficiency";
import { encumbranceFor } from "@/lib/srd/encumbrance";
import { authoredCarryFactor } from "@/lib/srd/carry-jump-effects";
import { purseCoins } from "@/lib/srd/currency";
import { allSpellNames } from "@/lib/srd/spell-lists";
import { hpBonusPerLevel, speciesRulesFor, type SpeciesRules } from "@/lib/srd/race-id";
import { naturalArmorOf } from "@/lib/srd/mt-species-traits";
import { racialSpellAbility } from "@/lib/srd/racial-grants";
import { kiCastAbility } from "@/lib/srd/mt-mr-casts";
import { featSpellAbility, type FeatSpellSheet } from "@/lib/srd/feat-spells";
import { isThirdCaster, thirdCasterSlots } from "@/lib/srd/third-caster";
import type {
  Ability,
  AbilityScores,
  CharacterSheet,
  Proficiencies,
} from "@/lib/schemas/sheet";
import { itemCastNumbers, runningItemSpell } from "@/lib/srd/item-cast-credit";
import { heldActionNamed, type ActionHolder } from "@/lib/srd/workshop-actions";
import { actionNumbers, type ActionNumbers } from "@/lib/srd/feature-actions";

import type { SrdBackground, SrdClass, SrdRace } from "@/lib/srd/srd-types";
import type { CreatureSize } from "@/lib/srd/srd-creatures";
import { blockSize, type BlockWearer } from "@/lib/srd/block-traits";
import { textKey } from "@/lib/language/text-logic";
import { infusionWorn } from "@/lib/srd/infusions";

export type { SrdBackground, SrdClass, SrdRace, SrdSkill } from "@/lib/srd/srd-types";

export { SRD_SKILLS, skillLabel } from "@/lib/srd/skill-labels";
export const SRD_CLASSES = classesJson.classes as SrdClass[];
export const SRD_RACES = racesJson.races as SrdRace[];
export const SRD_BACKGROUNDS = backgroundsJson.backgrounds as SrdBackground[];

const SLOT_TABLES = spellSlotsJson as unknown as {
  artificer: Record<string, number[]>;
  full: Record<string, number[]>;
  half: Record<string, number[]>;
  pact: Record<string, { slots: number; slotLevel: number }>;
};

// SRD classes first, then the setting-specific custom catalog.
export const ALL_CLASSES: SrdClass[] = [...SRD_CLASSES, ...CUSTOM_CLASSES];

// A workshop class is registered at run time (src/lib/classes/index.ts).
export function findClass(id: string): SrdClass | null {
  return ALL_CLASSES.find((entry) => entry.id === id) ?? findCustomClass(id);
}

export function findRace(id: string) {
  return SRD_RACES.find((entry) => entry.id === id) ?? null;
}

export function findBackground(id: string) {
  return SRD_BACKGROUNDS.find((entry) => entry.id === id) ?? null;
}

// A character's creature size, derived from their race on demand rather
// than stored: Small vs Medium is what the rules care about (heavy weapons,
// grapple limits). A species the bundled list does not carry is read from
// its own row (speciesRulesFor), so a pack Kobold or a workshop copy of the
// Halfling is Small; a species that says nothing is Medium.
export function sizeForRace(raceId: string, rules?: SpeciesRules | null): "Small" | "Medium" {
  const race = findRace(raceId.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_"));
  if (race) {
    return race.size === "Small" ? "Small" : "Medium";
  }
  return /^(small|tiny)$/i.test(speciesRulesFor(raceId, rules)?.size ?? "") ? "Small" : "Medium";
}

// A character's size: the one their lineage lets them pick (an owlin or a
// harengon is Small or Medium, the pick's record a race feature "Size
// (Small)", src/lib/content/species-variants.ts), else their race's.
export function lineageSize(sheet: { race?: string; features?: ReadonlyArray<{ name: string }> }, rules?: SpeciesRules | null): "Small" | "Medium" {
  const race = sheet.race ?? "";
  if (findRace(race.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_"))?.variants?.label === "Size") {
    const picked = (sheet.features ?? []).map((feature) => /^size \((small|medium)\)$/i.exec(feature.name.trim())).find(Boolean);
    if (picked) {
      return picked[1].toLowerCase() === "small" ? "Small" : "Medium";
    }
  }
  return sizeForRace(race, rules);
}

// The size they stand at now: the form they wear or the creature a spell made
// of the sheet (block-traits.ts), else their own. A druid as a brown bear is
// Large to whoever would grapple it, carry it or walk through its space.
const BLOCK_SIZES: readonly CreatureSize[] = ["Tiny", "Small", "Medium", "Large", "Huge", "Gargantuan"];
export function sheetSize(sheet: BlockWearer & { race?: string; features?: ReadonlyArray<{ name: string }> }, rules?: SpeciesRules | null): CreatureSize {
  const block = blockSize(sheet)?.toLowerCase();
  return BLOCK_SIZES.find((size) => size.toLowerCase() === block) ?? lineageSize(sheet, rules);
}

// A character's creature type by their lineage: humanoid unless the row
// says otherwise (a satyr, centaur or fairy is fey).
export function creatureTypeForRace(raceId: string): string {
  return findRace(raceId.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_"))?.type ?? "humanoid";
}

export function findSkill(id: string) {
  return SRD_SKILLS.find((entry) => entry.id === id) ?? null;
}

export function abilityMod(score: number) {
  return Math.floor((score - 10) / 2);
}

// The level's proficiency bonus alone. A character's own number, with an
// Ioun Stone of Mastery's +1, is proficiencyBonusOf (src/lib/srd/proficiency.ts).
export function proficiencyBonus(level: number) {
  return levelProficiencyBonus(level);
}

export function formatModifier(value: number) {
  return value >= 0 ? `+${value}` : `${value}`;
}

// Spell slots {level: max} for a class at a character level, per SRD tables.
// The subclass matters for a fighter or a rogue only: the Eldritch Knight and
// the Arcane Trickster cast at a third of the pace (src/lib/srd/third-caster.ts).
export function spellSlotsFor(
  classId: string,
  level: number,
  subclass?: string | null,
  progression?: string | null,
): Record<string, number> {
  const klass = findClass(classId);
  if (klass?.casterType === "none" && isThirdCaster(classId, subclass, progression)) {
    return thirdCasterSlots(level);
  }
  if (!klass || klass.casterType === "none") {
    return {};
  }
  const key = String(Math.max(1, Math.min(20, level)));
  if (klass.casterType === "pact") {
    const pact = SLOT_TABLES.pact[key];
    return pact ? { [String(pact.slotLevel)]: pact.slots } : {};
  }
  const row = SLOT_TABLES[klass.casterType][key] ?? [];
  return Object.fromEntries(row.map((max, index) => [String(index + 1), max]));
}

// Everything the armor engine needs off a sheet, loose enough that the
// character builder can pass a half-built character before one exists.
export type AcSource = {
  class: string;
  abilities: AbilityScores;
  proficiencies: Pick<Proficiencies, "armor">;
  equipment: Array<{ name: string; equipped?: boolean; attuned?: boolean }>;
  features: Array<{ name: string; classId?: string }>;
  level?: number;
  // Multiclass class list (acquisition order); resolves which Unarmored
  // Defense applies and scales level-driven riders per class.
  classes?: Array<{ id: string; level: number }>;
  // Active conditions, so effect conditions (Shield of Faith, Mage Armor,
  // Barkskin) land in the stored AC for as long as they hold.
  conditions?: string[];
  // Feats, for the ones that move the armor class (Medium Armor Master).
  feats?: string[];
  // The spell being concentrated on (Durable Magic's +2 AC holds while one is).
  concentratingOn?: string | null;
  // Hit points, for a bonus that holds below half of them (Skin Like Scripture).
  currentHp?: number;
  maxHp?: number;
  // Extra flat adds on top of whatever the feature table already grants.
  bonus?: number;
  // Who wears the gear: a magic item that names who may attune to it gives
  // nothing to anyone else, and a dwarf is not slowed by heavy armor.
  race?: string;
  alignment?: string;
  spellcasting?: unknown;
  // The table, for its workshop feats (feat-effects.ts tableFeat).
  campaignId?: string | null;
  // The subclass and background held, whose workshop features' standing
  // effects count only for their own holders (workshop-effects.ts).
  subclass?: string;
  background?: string;
};

// The character's armor class and how it was arrived at. The single place
// AC is computed: db/sheets.ts writes it on every patch, the builder shows
// it live, and the sheet dialog renders `parts` as the breakdown.
export function acBreakdownFor(source: AcSource): AcBreakdown {
  const riders = combatRiders({
    class: source.class,
    level: source.level ?? 1,
    features: source.features,
    classes: source.classes,
    campaignId: source.campaignId,
  });
  // Ability-setting magic items (a Belt of Giant Strength) change the DEX
  // and CON that feed the AC, so the effective scores are used throughout.
  const abilities = effectiveAbilities(source.abilities, source.equipment, source);
  const magic = magicItemRiders(source.equipment, source);
  const bare = {
    equipment: source.equipment,
    race: source.race,
    armorProfs: source.proficiencies.armor,
    mediumArmorMaster: hasMediumArmorMaster({ feats: source.feats, features: source.features }),
    dexMod: abilityMod(abilities.dex),
    abilityMods: {
      con: abilityMod(abilities.con),
      wis: abilityMod(abilities.wis),
    },
    strength: abilities.str,
  };
  // The better of the unarmored formulas held (armor.ts unarmoredFormulasFor).
  const formulas = unarmoredFormulasFor(
    source.classes?.length
      ? source.classes.map((entry) => entry.id)
      : source.class,
    source.features,
  );
  const input = {
    ...bare,
    unarmored: formulas.reduce<UnarmoredFormula | null>(
      (best, formula) => (!best || computeArmorClass({ ...bare, unarmored: formula }).ac > computeArmorClass({ ...bare, unarmored: best }).ac ? formula : best),
      null,
    ),
  };
  // The Defense fighting style only counts while actually wearing armor, so
  // whether it applies is only knowable after the armor is resolved.
  const conditionAc = conditionAcRiders(source.conditions ?? [], {
    str: abilityMod(abilities.str),
    dex: abilityMod(abilities.dex),
    con: abilityMod(abilities.con),
    int: abilityMod(abilities.int),
    wis: abilityMod(abilities.wis),
    cha: abilityMod(abilities.cha),
  });
  let chosenInput = input;
  let resolved = computeArmorClass(input);
  // An alternative unarmored base from a condition (Mage Armor 13 + DEX) or a
  // worn item (Robe of the Archmagi 15 + DEX) wins only when it actually beats
  // what the sheet already computes. Each is a base, so none adds to another.
  const bases = resolved.armorName !== null
    ? []
    : [...(conditionAc.base && conditionAc.baseSource ? [{ base: conditionAc.base, source: conditionAc.baseSource }] : []), ...magic.acBases];
  for (const other of bases) {
    const altInput = {
      ...input,
      unarmored: {
        source: other.source,
        base: other.base,
        ability: null,
        allowsShield: true,
      },
    };
    const alt = computeArmorClass(altInput);
    if (alt.ac > resolved.ac) {
      chosenInput = altInput;
      resolved = alt;
    }
  }
  // A lineage's natural armor (src/lib/srd/mt-species-traits.ts): the base
  // the body gives, in place of the armor worn or the unarmored formula when
  // it is the better of the two; a shield adds to it either way.
  const natural = naturalArmorOf(source);
  if (natural) {
    const worn = resolved.armorName;
    const altInput = {
      ...input,
      equipment: worn ? input.equipment.filter((item) => item.name !== worn) : input.equipment,
      dexMod: natural.dex ? input.dexMod : 0,
      unarmored: { source: "Natural Armor", base: natural.base, ability: null, allowsShield: true },
    };
    const alt = computeArmorClass(altInput);
    if (alt.armorName === null && alt.ac > resolved.ac) {
      chosenInput = altInput;
      resolved = alt;
    }
  }
  const armored = resolved.armorName !== null;
  // Only the bonuses that need armor wait for it: a warforged fighter with
  // the Defense style lost Integrated Protection's +1 out of armor, since one
  // armored bonus held the whole sum back.
  const featureBonus = riders.acBonus - riders.acBonusArmored + (armored ? riders.acBonusArmored : 0);
  // Bracers of Defense: only while wearing no armor and no shield.
  const unarmoredBonus =
    !armored && !resolved.shieldName ? magic.acUnarmoredBonus : 0;
  // The authored subclass features' own (Soul of the Forge, Durable Magic).
  const authored = authoredAcBonus(source);
  // Dual Wielder's +1 with a melee weapon in each hand (feat-ac.ts).
  const featAc = dualWielderAcBonus(source);
  const bonus =
    featureBonus + magic.acBonus + unarmoredBonus + conditionAc.bonus + authored.bonus + featAc + (source.bonus ?? 0);
  let final = bonus ? computeArmorClass({ ...chosenInput, bonus }) : resolved;
  // Barkskin: the AC never sits below the floor while the condition holds.
  if (conditionAc.floor && final.ac < conditionAc.floor) {
    final = {
      ...final,
      ac: conditionAc.floor,
      parts: [...final.parts, `floor ${conditionAc.floor}`],
    };
  }
  return final;
}

export function deriveAc(source: AcSource): number {
  return acBreakdownFor(source).ac;
}

// The armor class attacks against this character actually face: the beast
// form's AC while transformed, the derived sheet AC otherwise.
//
// A pinned armor class (acOverride) is a number the armor engine leaves
// alone, but a spell still moves it: Shield, Shield of Faith, Haste and
// Barkskin's floor are added on read, the same riders deriveAc folds into an
// unpinned sheet's stored number.
export function effectiveAcFor(
  sheet: Pick<CharacterSheet, "ac"> & {
    wildShape?: CharacterSheet["wildShape"];
    acOverride?: boolean;
    conditions?: string[];
    abilities?: AbilityScores;
  },
): number {
  // A form's own AC is the base the ongoing effects ride (Shield of Faith,
  // Haste, Slow, Barkskin's floor); the stored AC already carries them.
  const formAc = sheet.wildShape?.beastAc ?? null;
  if (formAc === null && (!sheet.acOverride || !sheet.conditions?.length)) {
    return sheet.ac;
  }
  const scores = sheet.abilities ? { ...sheet.abilities, ...(sheet.wildShape?.abilities ?? {}) } : undefined;
  const mods = scores
    ? Object.fromEntries(
        Object.entries(scores).map(([ability, score]) => [ability, abilityMod(score)]),
      )
    : undefined;
  const riders = conditionAcRiders(sheet.conditions ?? [], mods);
  const raised = (formAc ?? sheet.ac) + riders.bonus;
  return riders.floor ? Math.max(raised, riders.floor) : raised;
}

// The character's real walking speed. Worn armor gates the class speed
// bonuses (Fast Movement stops in heavy armor, Unarmored Movement in any
// armor or shield) and heavy armor below its Strength requirement costs
// 10 feet. Conditions and exhaustion apply downstream (condition-logic.ts).
// An active transformation replaces it with the form's own speed.
//
// `encumbrance` is the table's variant rule, which this module cannot read
// itself; callers with campaign access pass it and an overloaded pack costs
// a further 10 or 20 feet.
export function speedFor(
  source: AcSource & {
    speed: number;
    wildShape?: CharacterSheet["wildShape"];
    gold?: number;
    copper?: number;
    race?: string;
    feats?: string[];
  },
  options: { encumbrance?: boolean } = {},
): number {
  if (source.wildShape?.speed !== undefined) {
    return source.wildShape.speed;
  }
  // Test doubles and half-built sheets may lack these lists. A feat that
  // moves speed (Mobile) is read from sheet.feats as a feature by its name.
  const featNames = (source.feats ?? []).filter(
    (feat) => !(source.features ?? []).some((feature) => textKey(feature.name) === textKey(feat)),
  );
  const features = [...(source.features ?? []), ...featNames.map((name) => ({ name }))];
  const equipment = source.equipment ?? [];
  const riders = combatRiders({
    class: source.class,
    level: source.level ?? 1,
    features,
    classes: source.classes,
    campaignId: source.campaignId,
  });
  const breakdown = acBreakdownFor({ ...source, features, equipment });
  const worn = breakdown.armor;
  // One feature's tiers replace each other; different features add up.
  const bySource = new Map<object | undefined, number>();
  for (const entry of riders.speedBonuses) {
    if (entry.gate === "heavy_armor" && worn?.category === "heavy") {
      continue;
    }
    if (entry.gate === "armor_or_shield" && (worn || breakdown.shieldName)) {
      continue;
    }
    // Raging, and not in heavy armor (Totem Spirit: Elk).
    if (entry.gate === "raging" && (!(source.conditions ?? []).some((name) => name.trim().toLowerCase() === "raging") || worn?.category === "heavy")) {
      continue;
    }
    bySource.set(entry.source, Math.max(bySource.get(entry.source) ?? 0, entry.amount));
  }
  // A feat whose name a class feature shares is read from sheet.feats alone
  // (feature-effects.ts FEAT_ONLY_SPEED: Level Up's Skirmisher).
  const featOnly = (source.feats ?? []).reduce((sum, feat) => sum + (FEAT_ONLY_SPEED[textKey(feat)] ?? 0), 0);
  // An artificer's Arcane Propulsion Armor, worn and attuned: 5 feet more
  // (src/lib/srd/infusions.ts).
  const propelled = infusionWorn(equipment as Parameters<typeof infusionWorn>[0], "Arcane Propulsion Armor") ? 5 : 0;
  const bonus = [...bySource.values()].reduce((sum, amount) => sum + amount, 0) + featOnly + propelled;
  const carried = source.abilities
    ? encumbranceFor({
        strength: source.abilities.str,
        equipment,
        coins: purseCoins({ gold: source.gold ?? 0, copper: source.copper ?? 0 }),
        size: source.race ? sheetSize(source) : undefined,
        wearer: source,
        // Peerless Athlete's doubled capacity, the one load-rules.ts refuses by.
        carryFactor: authoredCarryFactor(source),
      })
    : null;
  const load = options.encumbrance ? (carried?.speedPenalty ?? 0) : 0;
  // The weight tiers replace the armor's Strength requirement: SRD 5.1
  // Using Ability Scores, Variant: Encumbrance, "When you use this variant,
  // ignore the Strength column of the Armor table."
  const armorPenalty = options.encumbrance ? 0 : breakdown.speedPenalty;
  const speed = Math.max(0, source.speed + bonus - armorPenalty - load);
  // Past the carrying capacity (Strength x 15, SRD 5.1 Lifting and
  // Carrying) the load can only be dragged: speed 5 feet, whatever the
  // table's encumbrance rule (src/lib/dm/load-rules.ts).
  return carried?.overCapacity ? Math.min(speed, 5) : speed;
}

// One named contribution to a derived number. The pattern is AC's: the sheet
// has always been able to say "16 = 14 leather + 2 DEX", and every other
// number computed the same way and then threw the reasoning away. A human DM
// will not trust an engine they cannot audit, so now they all keep it.
export type DerivedPart = { label: string; value: number };

// The parts' words are the dictionaries' (math.parts.*); the labels the math
// builds stay the English words above, because rules code matches on them
// (roll-feature-riders.ts) and the DM's prompt quotes them. The explain
// builder the sheets use translates each label through here; an unknown
// label (a pack's own) reads as it was built.
const MATH_PART_KEYS: Record<string, string> = {
  base: "base",
  proficiency: "proficiency",
  features: "features",
  "subclass features": "subclass features",
  "magic items": "magic items",
  expertise: "expertise",
  "half proficiency": "half proficiency",
  untrained: "untrained",
  Perception: "Perception",
  Investigation: "Investigation",
};

// The shape of a translator, as the pure sentence builders take it.
type T = (key: string, vars?: Record<string, string | number>) => string;

export function mathPartLabel(t: T, label: string): string {
  const modifier = /^([A-Z]{3}) modifier$/.exec(label);
  if (modifier) {
    const ability = modifier[1].toLowerCase();
    if (["str", "dex", "con", "int", "wis", "cha"].includes(ability)) {
      // English keeps the sheet's own "DEX modifier"; a translation names
      // the ability in full ("modificateur de Dextérité").
      const full = ({ str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" } as Record<string, string>)[ability];
      const line = t("{ability} modifier", { ability: t(full) });
      return line === `${full} modifier` ? label : line;
    }
  }
  const key = MATH_PART_KEYS[label];
  return key ? t(key) : label;
}

// Every derived number's working. Sums are guaranteed to match the totals
// beside them because the totals are computed BY summing these.
export type DerivedParts = {
  saves: Record<Ability, DerivedPart[]>;
  skills: Record<string, DerivedPart[]>;
  initiative: DerivedPart[];
  passivePerception: DerivedPart[];
  spellSaveDc: DerivedPart[];
  spellAttack: DerivedPart[];
};

export type SheetDerived = {
  proficiencyBonus: number;
  abilityMods: Record<Ability, number>;
  saves: Record<Ability, number>;
  skills: Record<string, number>;
  saveProficiencies: string[];
  skillProficiencies: string[];
  // Skills a feature trains only while a condition holds, and whether it does.
  conditionalTraining: Array<{ skill: string; by: string; while: string; active: boolean }>;
  initiative: number;
  passivePerception: number;
  passiveInvestigation: number;
  spellSaveDc: number | null;
  spellAttack: number | null;
  // Flying, swimming and climbing speeds the authored subclass features
  // (Stormborn, Wind Soul, Gift of the Sea) and worn items (Winged Boots)
  // grant, in feet; absent when none do.
  speeds?: { fly?: number; swim?: number; climb?: number };
  parts: DerivedParts;
};

// Drops the zero rows, which are noise, but always keeps the first one so a
// +0 modifier still shows where the number started.
function keepMeaningful(parts: DerivedPart[]): DerivedPart[] {
  return parts.filter((part, index) => index === 0 || part.value !== 0);
}

function sumParts(parts: DerivedPart[]): number {
  return parts.reduce((total, part) => total + part.value, 0);
}

// Flying, swimming and climbing speeds from the authored features and the
// worn items (Winged Boots, Ring of Swimming, Slippers of Spider Climbing),
// the best of each, as a spread for the derived numbers; nothing when there
// are none.
function otherSpeeds(
  sheet: Parameters<typeof authoredSpeeds>[0] & Wearer & Pick<AcSource, "abilities" | "proficiencies"> & { speed?: number; equipment?: WornMagicItem[]; wildShape?: CharacterSheet["wildShape"] },
): { speeds?: { fly?: number; swim?: number; climb?: number } } {
  // "Equal to your walking speed" is the speed the character really walks at
  // (speedFor: Fast Movement, Unarmored Movement, Mobile, armor), not the
  // species' number on the sheet: a barbarian with Fast Movement climbs at 40.
  const walking = speedFor({ ...sheet, class: sheet.class ?? "", equipment: sheet.equipment ?? [], features: sheet.features ?? [], speed: sheet.speed ?? 30 });
  const speeds: { fly?: number; swim?: number; climb?: number } = { ...authoredSpeeds(sheet, walking) };
  for (const [mode, feet] of Object.entries(itemSpeeds(sheet.equipment ?? [], sheet, walking)) as Array<["fly" | "swim" | "climb", number]>) {
    speeds[mode] = Math.max(speeds[mode] ?? 0, feet);
  }
  return Object.keys(speeds).length ? { speeds } : {};
}

// The label the derived parts give what worn magic items add, which the
// per-class numbers below read back.
const MAGIC_ITEMS_PART = "magic items";
const itemPart = (parts: DerivedPart[]) => parts.find((part) => part.label === MAGIC_ITEMS_PART)?.value ?? 0;

// All derived numbers come from the sheet + SRD data; the model never
// invents a modifier.
export function computeSheetDerived(
  sheet: Pick<
    CharacterSheet,
    "abilities" | "level" | "proficiencies" | "spellcasting"
  > & {
    class?: string;
    features?: Array<{ name: string }>;
    feats?: string[];
    equipment?: Array<{ name: string; equipped?: boolean; attuned?: boolean }>;
    wildShape?: CharacterSheet["wildShape"];
    // The table, for its workshop feats.
    campaignId?: string;
    // Whether the character is awake, for Aura of Protection (auraGranted).
    currentHp?: number;
    conditions?: string[];
  },
): SheetDerived {
  // A Polymorph's beast is its own creature: none of the character's
  // proficiencies, features, feats or gear (form-sees.ts).
  sheet = formSees(sheet);
  // A creature Polymorph, Animal Shapes or True Polymorph made has the
  // proficiency bonus its challenge rating carries, not the character's.
  const shape = sheet.wildShape;
  // The character's own adds an attuned Ioun Stone of Mastery's +1
  // (src/lib/srd/proficiency.ts).
  const pb = shape?.kind === "polymorph" && !shape.keepsTraining && shape.cr !== undefined ? proficiencyBonus(Math.max(1, shape.cr)) : proficiencyBonus(sheet.level) + itemProficiencyBonus(sheet.equipment, sheet);
  // Ability-setting magic items raise the scores every other number reads.
  const withItems = sheet.equipment
    ? effectiveAbilities(sheet.abilities, sheet.equipment, sheet)
    : sheet.abilities;
  // An active transformation overrides the scores its form carries: Wild
  // Shape stores STR/DEX/CON (mind stays the druid's), Polymorph all six.
  // Proficiencies and everything derived from the kept scores stay, per 5e.
  const abilities = sheet.wildShape?.abilities
    ? { ...withItems, ...sheet.wildShape.abilities }
    : withItems;
  // A workshop feature's save bonus needs no gear (workshop-effects.ts).
  const magic = magicItemRiders(sheet.equipment ?? [], sheet);
  // An artificer's Soul of Artifice: +1 for each attuned item (mt-srd-artificer.ts).
  const magicSaveBonus = magic.saveBonus + soulOfArtificeBonus(sheet);
  const abilityMods = Object.fromEntries(
    (Object.keys(abilities) as Ability[]).map((ability) => [ability, abilityMod(abilities[ability])]),
  ) as Record<Ability, number>;

  // Feature- and feat-driven riders (Aura of Protection, Alert, Observant).
  // The full sheet carries class, features, and feats; the lighter callers
  // (the builder's preview) do not, and simply see none of them.
  const riderFeatures = [
    ...(sheet.features ?? []),
    ...((sheet.feats ?? []).map((name) => ({ name }))),
  ];
  const defense =
    sheet.class && (sheet.features || sheet.feats)
      ? defenseRiders({ class: sheet.class, level: sheet.level, features: riderFeatures, campaignId: sheet.campaignId, proficiencyBonus: pb }, abilityMods)
      : { saveBonus: 0, initiativeBonus: 0, passiveBonus: 0, halfProficiency: null, halfScopes: [] };

  // Saves a feature trains on top of the class table's (Diamond Soul,
  // Slippery Mind): derived here, so no stored sheet has to change.
  const featureSaves = featureSaveProficiencies({
    features: riderFeatures,
  });
  const formSaves: string[] = shape?.kind === "wildshape" ? (shape.saves ?? []) : [];
  const formSkills: Record<string, number> = shape?.kind === "wildshape" ? (shape.skills ?? {}) : {};
  // Include proficiencies lent by a feature or a form in the sheet diamonds.
  const saveProficiencies = [...new Set([...sheet.proficiencies.saves, ...featureSaves, ...formSaves])];
  const saveParts = Object.fromEntries(
    (Object.keys(abilities) as Ability[]).map((ability) => [
      ability,
      keepMeaningful([
        { label: `${ability.toUpperCase()} modifier`, value: abilityMods[ability] },
        {
          label: "proficiency",
          // Wild Shape: "You also retain all of your skill and saving throw
          // proficiencies, in addition to gaining those of the creature."
          value: saveProficiencies.includes(ability) ? pb : 0,
        },
        // Aura of Protection, the one feature save bonus: an unconscious
        // paladin grants it to nobody, themselves included.
        { label: "features", value: auraGranted(sheet) ? defense.saveBonus : 0 },
        // Durable Magic's +2, Elegant Courtier's Charisma (authored-effects.ts).
        { label: "subclass features", value: authoredSaveModifier(sheet, ability, abilityMods) },
        { label: "magic items", value: magicSaveBonus },
      ]),
    ]),
  ) as Record<Ability, DerivedPart[]>;
  const saves = Object.fromEntries(
    (Object.keys(abilities) as Ability[]).map((ability) => [
      ability,
      sumParts(saveParts[ability]),
    ]),
  ) as Record<Ability, number>;

  // Jack of All Trades / Remarkable Athlete: half the proficiency bonus on
  // any covered check that does not already use it. The bard's rounds down;
  // the Champion's, which covers the physical abilities only, rounds up; a
  // sheet with both takes the better on each check.
  const halfOf = (ability: string) => halfProficiencyBonus(defense.halfScopes ?? [], ability, pb);
  // A genre feature's doubled skill (authored-effects.ts authoredExpertise)
  // doubles a proficiency the sheet has, as Expertise does.
  const expertise = [
    ...(sheet.proficiencies.expertise ?? []),
    ...authoredExpertise(sheet).filter((skill) => sheet.proficiencies.skills.includes(skill)),
  ];
  // Skills a feature trains (Beguiling Influence), as featureSaves above.
  // and a skill lent for a while (Knowledge of the Ages, borrowed-proficiency.ts).
  // A feature's training that holds only while its condition does (Black
  // Flag's Juggernaut: Athletics in the Mystic Metal armor), listed whether
  // or not it holds now.
  const conditionalTraining = authoredConditionalTraining(sheet);
  const featureSkills = [
    ...featureSkillProficiencies({ features: riderFeatures }),
    ...borrowedProficiencies(sheet.conditions).skills,
    ...conditionalTraining.filter((entry) => entry.active).map((entry) => entry.skill),
  ];
  const skillProficiencies = [...new Set([
    ...sheet.proficiencies.skills, ...expertise, ...featureSkills, ...Object.keys(formSkills),
  ])];
  const skillParts = Object.fromEntries(
    SRD_SKILLS.map((skill) => {
      const trained = expertise.includes(skill.id)
        ? { label: "expertise", value: pb * 2 }
        : skillProficiencies.includes(skill.id)
          ? { label: "proficiency", value: pb }
          : halfOf(skill.ability) > 0
            ? { label: "half proficiency", value: halfOf(skill.ability) }
            : { label: "untrained", value: 0 };
      const own = keepMeaningful([
        { label: `${skill.ability.toUpperCase()} modifier`, value: abilityMods[skill.ability] },
        // Arms of the Astral Self: Wisdom for Strength checks (authored-effects.ts).
        { label: "subclass features", value: authoredCheckSwap(sheet, skill.ability as Ability, abilityMods) },
        trained,
      ]);
      // "If the creature has the same proficiency as you and the bonus in its
      // stat block is higher than yours, use the creature's bonus instead of
      // yours."
      const printed = formSkills[skill.id];
      return [skill.id, printed !== undefined && printed > sumParts(own) ? [{ label: `${shape?.form ?? "form"} stat block`, value: printed }] : own];
    }),
  ) as Record<string, DerivedPart[]>;
  const skills = Object.fromEntries(
    SRD_SKILLS.map((skill) => [skill.id, sumParts(skillParts[skill.id])]),
  );

  const spellAbility = sheet.spellcasting?.ability ?? null;
  // Initiative is a Dexterity check nobody is proficient in, so both
  // half-proficiency scopes cover it.
  const initiativeParts = keepMeaningful([
    { label: "DEX modifier", value: abilityMods.dex },
    { label: "features", value: defense.initiativeBonus },
    // Sharpened Logic's Intelligence and Wisdom half does not reach it.
    { label: "half proficiency", value: halfOf("dex") },
  ]);
  const passiveParts = keepMeaningful([
    { label: "base", value: 10 },
    { label: "Perception", value: skills.perception },
    { label: "features", value: defense.passiveBonus },
  ]);
  // Observant's +5 covers passive Investigation too.
  const passiveInvestigationParts = keepMeaningful([
    { label: "base", value: 10 },
    { label: "Investigation", value: skills.investigation },
    { label: "features", value: defense.passiveBonus },
  ]);
  // A worn item's bonus to spell attacks and the spell save DC (SRD 5.1,
  // Robe of the Archmagi: "Your spell save DC and spell attack bonus each
  // increase by 2"; Staff of Power, Wand of the War Mage).
  const itemSpellParts = (value: number) => (value ? [{ label: MAGIC_ITEMS_PART, value }] : []);
  const spellSaveParts = spellAbility
    ? [
        { label: "base", value: 8 },
        { label: "proficiency", value: pb },
        { label: `${spellAbility.toUpperCase()} modifier`, value: abilityMods[spellAbility] },
        ...itemSpellParts(magic.spellDcBonus),
      ]
    : [];
  const spellAttackParts = spellAbility
    ? [
        { label: "proficiency", value: pb },
        { label: `${spellAbility.toUpperCase()} modifier`, value: abilityMods[spellAbility] },
        ...itemSpellParts(magic.spellAttackBonus),
      ]
    : [];
  return {
    proficiencyBonus: pb,
    abilityMods,
    saves,
    skills,
    saveProficiencies,
    skillProficiencies,
    conditionalTraining,
    initiative: sumParts(initiativeParts),
    passivePerception: sumParts(passiveParts),
    passiveInvestigation: sumParts(passiveInvestigationParts),
    spellSaveDc: spellAbility ? sumParts(spellSaveParts) : null,
    spellAttack: spellAbility ? sumParts(spellAttackParts) : null,
    ...otherSpeeds(sheet),
    parts: {
      saves: saveParts,
      skills: skillParts,
      initiative: initiativeParts,
      passivePerception: passiveParts,
      spellSaveDc: spellSaveParts,
      spellAttack: spellAttackParts,
    },
  };
}

// The caster entry that owns a spell on a multiclass sheet: the one whose
// known/prepared list carries it. Null when the sheet has no per-class
// casters or none of them lists the spell (legacy fields then apply).
function casterEntryForSpell(
  spellcasting: NonNullable<CharacterSheet["spellcasting"]>,
  spellName: string,
  // The sheet's classes, for a subclass's always-prepared spells (a
  // domain's, an oath's, a circle's), which no list on the sheet names.
  classes: Array<{ id: string; subclass?: string; level: number }> = [],
): NonNullable<NonNullable<CharacterSheet["spellcasting"]>["casters"]>[number] | null {
  const wanted = textKey(spellName);
  if (!wanted || !spellcasting.casters?.length) {
    return null;
  }
  const listed = spellcasting.casters.find((caster) =>
    allSpellNames(caster).some(
      (entry) => textKey(entry) === wanted,
    ),
  );
  if (listed) {
    return listed;
  }
  const granter = classes.find(
    (entry) => entry.subclass && subclassSpellsFor(entry.id, entry.subclass, entry.level).some((name) => textKey(name) === wanted),
  );
  if (granter) {
    return spellcasting.casters.find((caster) => caster.classId.toLowerCase() === granter.id.toLowerCase()) ?? null;
  }
  // A ritual read from a wizard's book, prepared or not, is the wizard's.
  return spellcasting.casters.find((caster) => (caster.spellbook ?? []).some((entry) => textKey(entry) === wanted)) ?? null;
}

type DerivedSheet = Parameters<typeof computeSheetDerived>[0];
// The fields a race's spell reads, which a full sheet carries.
type RacialSheet = Parameters<typeof racialSpellAbility>[0];

// Whether the class's levelled lists hold the spell (a race's cantrips sit
// on the cantrip list, and are the race's).
function classListsHold(casting: DerivedSheet["spellcasting"], spell: string): boolean {
  const wanted = textKey(spell);
  return [casting, ...(casting?.casters ?? [])].some((entry) =>
    [...(entry?.known ?? []), ...(entry?.prepared ?? [])].some((name) => textKey(name) === wanted),
  );
}
// The ability a spell is cast with when something other than a class gave
// it (issue #833): the feat's that taught it, else the race's (a tiefling's
// Charisma, a workshop option's own), or null for the class's.
function grantedSpellAbility(sheet: DerivedSheet, spell: string): Ability | null {
  return (
    featSpellAbility(sheet as FeatSpellSheet, spell) ??
    racialSpellAbility(sheet as RacialSheet, spell, classListsHold(sheet.spellcasting, spell)) ??
    // A monk's ki cast, whose DC is the ki save DC (mt-mr-casts.ts), unless a class of theirs holds the spell.
    (classListsHold(sheet.spellcasting, spell) ? null : kiCastAbility((sheet as { features?: Array<{ name: string }> }).features, spell))
  );
}

export type CastingSheet<T extends DerivedSheet = DerivedSheet> = T & { spellcasting: NonNullable<T["spellcasting"]> };

// A sheet with spellcasting, which always has a save DC (its ability is
// required by the sheet schema).
export function castsSpells<T extends DerivedSheet>(sheet: T): sheet is CastingSheet<T> {
  return Boolean(sheet.spellcasting);
}

// A workshop feature's action this character holds (src/lib/srd/
// feature-actions.ts): its own numbers, read off the holder's scores and
// proficiency, never a spellcasting class's. Null for any other name.
export function heldActionNumbers(sheet: DerivedSheet, name: string): ActionNumbers | null {
  const held = heldActionNamed(sheet as ActionHolder, name);
  if (!held) {
    return null;
  }
  const derived = computeSheetDerived(sheet);
  return actionNumbers(held.action, {
    abilityMods: derived.abilityMods,
    proficiencyBonus: derived.proficiencyBonus,
    spellSaveDc: sheet.spellcasting ? derived.spellSaveDc : null,
    spellAttack: sheet.spellcasting ? derived.spellAttack : null,
  });
}

// The save DC a named spell is cast at: the owning caster class's ability
// on a multiclass sheet, the sheet's single DC otherwise. Falls back to the
// primary DC for spells no caster entry lists (scrolls, story grants).
export function spellSaveDcFor(sheet: CastingSheet, spellName: string): number;
export function spellSaveDcFor(sheet: DerivedSheet, spellName: string): number | null;
export function spellSaveDcFor(
  sheet: DerivedSheet,
  spellName: string,
): number | null {
  // A spell cast from a scroll or a wand carries the item's DC
  // (src/lib/srd/item-cast-credit.ts).
  const fromItem = itemCastNumbers((sheet as { id?: string }).id, spellName)?.saveDc ?? runningItemSpell(sheet as Parameters<typeof runningItemSpell>[0], spellName)?.saveDc;
  if (fromItem) {
    return fromItem;
  }
  const action = heldActionNumbers(sheet, spellName);
  if (action) {
    return action.saveDc ?? null;
  }
  const derived = computeSheetDerived(sheet);
  // A race's or a feat's spell is cast with the ability it names, caster
  // or not (SRD 5.1, Infernal Legacy; High Elf, Cantrip; Fey Touched).
  const racial = grantedSpellAbility(sheet, spellName);
  if (racial) {
    // A worn item's bonus is to the spell save DC, every spell's (Robe of the
    // Archmagi): a tiefling's Hellish Rebuke left it off.
    return 8 + derived.proficiencyBonus + derived.abilityMods[racial] + itemPart(derived.parts.spellSaveDc);
  }
  if (!sheet.spellcasting) {
    return derived.spellSaveDc;
  }
  const owner = casterEntryForSpell(sheet.spellcasting, spellName, (sheet as { classes?: Array<{ id: string; subclass?: string; level: number }> }).classes ?? []);
  if (!owner || owner.ability === sheet.spellcasting.ability) {
    return derived.spellSaveDc;
  }
  return 8 + derived.proficiencyBonus + derived.abilityMods[owner.ability] + itemPart(derived.parts.spellSaveDc);
}

// The spell-attack bonus for a named spell, same ownership rule as the DC.
export function spellAttackFor(sheet: CastingSheet, spellName: string): number;
export function spellAttackFor(sheet: DerivedSheet, spellName: string): number | null;
export function spellAttackFor(
  sheet: DerivedSheet,
  spellName: string,
): number | null {
  const fromItem = itemCastNumbers((sheet as { id?: string }).id, spellName)?.attackBonus ?? runningItemSpell(sheet as Parameters<typeof runningItemSpell>[0], spellName)?.attackBonus;
  if (fromItem) {
    return fromItem;
  }
  const action = heldActionNumbers(sheet, spellName);
  if (action) {
    return action.attackBonus ?? null;
  }
  const derived = computeSheetDerived(sheet);
  const racial = grantedSpellAbility(sheet, spellName);
  if (racial) {
    return derived.proficiencyBonus + derived.abilityMods[racial] + itemPart(derived.parts.spellAttack);
  }
  if (!sheet.spellcasting) {
    return derived.spellAttack;
  }
  const owner = casterEntryForSpell(sheet.spellcasting, spellName, (sheet as { classes?: Array<{ id: string; subclass?: string; level: number }> }).classes ?? []);
  if (!owner || owner.ability === sheet.spellcasting.ability) {
    return derived.spellAttack;
  }
  return derived.proficiencyBonus + derived.abilityMods[owner.ability] + itemPart(derived.parts.spellAttack);
}

// The spellcasting ability a named spell is cast with: the owning caster
// class's on a multiclass sheet, the sheet's own otherwise. A cleric and
// wizard's Spiritual Weapon adds Wisdom to its damage, not Intelligence
// (issue 659). Null with no spellcasting.
export function spellAbilityFor(sheet: DerivedSheet, spellName: string): "str" | "dex" | "con" | "int" | "wis" | "cha" | null {
  // A workshop action heals with the ability its healing names, or none.
  const action = heldActionNamed(sheet as ActionHolder, spellName);
  if (action) {
    const heal = action.action.steps.find((step) => step.kind === "heal");
    const ability = heal && "addAbility" in heal ? heal.addAbility : undefined;
    return ability && ability !== "spell" ? ability : ability === "spell" && sheet.spellcasting ? sheet.spellcasting.ability : null;
  }
  const granted = grantedSpellAbility(sheet, spellName);
  if (granted) {
    return granted;
  }
  if (!sheet.spellcasting) {
    return null;
  }
  const owner = casterEntryForSpell(sheet.spellcasting, spellName, (sheet as { classes?: Array<{ id: string; subclass?: string; level: number }> }).classes ?? []);
  return owner?.ability ?? sheet.spellcasting.ability;
}

// Total XP needed to reach each level (index = level - 1), per the 5e table.
export const XP_THRESHOLDS = [
  0, 300, 900, 2_700, 6_500, 14_000, 23_000, 34_000, 48_000, 64_000,
  85_000, 100_000, 120_000, 140_000, 165_000, 195_000, 225_000, 265_000,
  305_000, 355_000,
];

export function levelForXp(xp: number): number {
  let level = 1;
  for (let index = 0; index < XP_THRESHOLDS.length; index += 1) {
    if (xp >= XP_THRESHOLDS[index]) {
      level = index + 1;
    }
  }
  return level;
}

// Suggested starting HP: max hit die + CON mod (+1/level for hill dwarves).
export function suggestedStartingHp(classId: string, raceId: string, con: number, level: number) {
  const klass = findClass(classId);
  if (!klass) {
    return 8;
  }
  const conMod = abilityMod(con);
  const perLevelBonus = hpBonusPerLevel(raceId);
  // Every level adds at least 1, however poor the Constitution (SRD 5.1,
  // Beyond 1st Level), so the floor sits on each level and not on the total.
  const firstLevel = Math.max(1, klass.hitDie + conMod + perLevelBonus);
  const laterLevels =
    Math.max(0, level - 1) *
    Math.max(1, Math.floor(klass.hitDie / 2) + 1 + conMod + perLevelBonus);
  return firstLevel + laterLevels;
}
