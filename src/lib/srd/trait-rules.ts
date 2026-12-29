// Class features and racial traits that change a saving throw, a check, a
// condition or a number the sheet derives, as rules the engines read.
//
// feature-effects.ts holds the attack and damage riders; this module holds
// the defensive and derived ones that the audit found only narrated: the
// racial save advantages, the condition immunities features grant, the save
// proficiencies Diamond Soul and Slippery Mind give, the hit points Draconic
// Resilience adds, Primal Champion's scores, and Evasion's damage rule shared
// by every save-for-half path. Pure and database-free, like the rest of
// src/lib/srd, so the roll resolver, set_condition, the damage path, the
// legality check and the level-up all read the same answer.

import { defenseRiders, hasBrave } from "@/lib/srd/feature-effects";
import {
  authoredConditionImmunities,
  authoredDamageImmunities,
  authoredInitiativeAdvantage,
  authoredSaveTraits,
  authoredSaveProficiencies,
} from "@/lib/srd/authored-effects";
import { blockHasTrait, type BlockWearer } from "@/lib/srd/block-traits";
import { holdsFeature } from "@/lib/srd/feature-names";
import { studiedRaises } from "@/lib/srd/studied-books";
import { listedAgainst, type SaveAgainst } from "@/lib/dm/roll-about";
import { keyFits, type RollKey } from "@/lib/srd/roll-keys";
import { textKey } from "@/lib/language/text-logic";
import { subclassNamed } from "@/lib/srd/subclass-name";
import { isDwarf } from "@/lib/srd/race-id";
import { magicItemRiders } from "@/lib/srd/magic-items";
import { infusionWorn, type InfusionMark } from "@/lib/srd/infusions";

type Ability = "str" | "dex" | "con" | "int" | "wis" | "cha";
type FeatureLike = { name: string; source?: string; classId?: string };

export type TraitSheet = BlockWearer & {
  race?: string;
  class?: string;
  subclass?: string;
  level?: number;
  classes?: Array<{ id: string; level: number; subclass?: string }>;
  features?: FeatureLike[];
  feats?: string[];
  conditions?: string[];
  // Worn magic items, for the ones that ride a save (Mantle of Spell
  // Resistance), with what judges who may attune to them.
  equipment?: Array<{ name: string; slug?: string; equipped?: boolean; attuned?: boolean; infusion?: InfusionMark | null }>;
  alignment?: string;
  spellcasting?: unknown;
};

// Read where the pure engines read it too (src/lib/srd/feature-names.ts).
export { holdsFeature };

// The level a class-scaled feature reads: the class's own level on a
// multiclass sheet, the character level otherwise.
export function classLevelOf(sheet: TraitSheet, classId: string): number {
  const entry = (sheet.classes ?? []).find((item) => textKey(item.id) === classId);
  if (entry) {
    return entry.level;
  }
  return textKey(sheet.class ?? "") === classId ? (sheet.level ?? 1) : 0;
}

function hasCondition(sheet: TraitSheet, ...names: string[]): boolean {
  const held = (sheet.conditions ?? []).map(textKey);
  return names.some((name) => held.includes(name));
}

// ---- saving throws ----

// The save traits the sheet holds that key on what a save resists, each as
// the roll it rides and the values it reads (src/lib/srd/roll-keys.ts) with
// the line that says why: the roll applies the ones its fields fit, and a
// model's call that leaves one of those fields unnamed is asked for it from
// the same list. The authored subclass features' own (Unyielding Spirit,
// Beguiling Twist, Spell Resistance...) come from
// src/lib/srd/authored-effects.ts.
export type SaveTrait = RollKey & { note: string };
export function heldSaveTraits(sheet: TraitSheet): SaveTrait[] {
  const out: SaveTrait[] = [];
  if (hasBrave(sheet)) {
    out.push({ roll: "save", against: ["frightened"], note: "Brave: advantage on saves against being frightened" });
  }
  // Steel Will (a Hunter ranger's Defensive Tactics pick).
  if (holdsFeature(sheet, "steel will", "defensive tactics: steel will", "defensive tactics (steel will)")) {
    out.push({ roll: "save", against: ["frightened"], note: "Steel Will: advantage on saves against being frightened" });
  }
  if (holdsFeature(sheet, "fey ancestry")) {
    out.push({ roll: "save", against: ["charmed"], note: "Fey Ancestry: advantage on saves against being charmed" });
  }
  // Infernal Constitution (a feat): advantage on saves against being poisoned.
  if ((sheet.feats ?? []).some((feat) => feat.trim().toLowerCase() === "infernal constitution")) {
    out.push({ roll: "save", against: ["poisoned"], note: "Infernal Constitution: advantage on saves against being poisoned" });
  }
  if (holdsFeature(sheet, "dwarven resilience", "stout resilience", "duergar resilience") || isDwarf(sheet.race ?? "")) {
    out.push({ roll: "save", against: ["poison", "poisoned"], note: "advantage on saves against poison (resilience)" });
  }
  // Antitoxin (SRD 5.1 Adventuring Gear): "A creature that drinks this vial
  // of liquid gains advantage on saving throws against poison for 1 hour"
  // (src/lib/dm/consumables.ts lays the hour; issue #570, EQP-16).
  if (hasCondition(sheet, "antitoxin")) {
    out.push({ roll: "save", against: ["poison", "poisoned"], note: "Antitoxin: advantage on saves against poison" });
  }
  // Duergar Resilience: advantage on saves against being charmed or
  // paralyzed, and against an illusion spell (the school the engine that
  // knows the spell names: roll-about.ts saveAgainst).
  if (holdsFeature(sheet, "duergar resilience")) {
    out.push({ roll: "save", against: ["charmed", "paralyzed"], note: "Duergar Resilience: advantage on saves against being charmed or paralyzed" });
    out.push({ roll: "save", schools: ["illusion"], note: "Duergar Resilience: advantage on saves against illusions" });
  }
  // Magic Resistance (a serpentfolk, a summoned unicorn): advantage on every
  // save against a spell or other magical effect.
  if (holdsFeature(sheet, "magic resistance") || blockHasTrait(sheet, /^magic resistance\b/i)) {
    out.push({ roll: "save", magical: true, note: "Magic Resistance: advantage on saves against spells and other magical effects" });
  }
  if (holdsFeature(sheet, "gnome cunning")) {
    out.push({ roll: "save", abilities: ["int", "wis", "cha"], magical: true, note: "Gnome Cunning: advantage on INT, WIS and CHA saves against magic" });
  }
  // Countercharm (bard 6): allies hearing the performance have advantage on
  // saves against being frightened or charmed while the condition lasts.
  if (hasCondition(sheet, "countercharm")) {
    out.push({ roll: "save", against: ["charmed", "frightened"], note: "Countercharm: advantage on saves against being charmed or frightened" });
  }
  // Holy Nimbus (Oath of Devotion 20): while it shines, advantage on saves
  // against spells cast by fiends or undead (cast-at-player.ts saveAgainst
  // names the caster's type).
  if (hasCondition(sheet, "holy nimbus")) {
    out.push({ roll: "save", magical: true, casterTypes: ["fiend", "undead"], note: "Holy Nimbus: advantage on saves against spells cast by fiends or undead" });
  }
  // SRD 5.1, Mantle of Spell Resistance: "You have advantage on saving
  // throws against spells while you wear this cloak"; likewise the Robe of
  // the Archmagi, the Scarab of Protection and the Staff of the Magi. Keyed
  // to `magical` as Spell Resistance and Gnome Cunning are, so a save the
  // call leaves unnamed is asked whether it is against magic.
  // And a workshop feature that gives the same, with no gear worn.
  for (const item of magicItemRiders(sheet.equipment ?? [], sheet).spellSaveAdvantage) {
    out.push({ roll: "save", magical: true, note: `${item}: advantage on saves against spells` });
  }
  return [...out, ...lineageSaveLines(sheet), ...authoredSaveTraits(sheet)];
}

// The save advantages a content pack's species states in prose, as
// src/lib/content/species-prose-logic.ts writes them on the sheet: "Saves
// with advantage against charmed, poisoned" (a darakhul's Undead
// Resilience), "Saves with advantage against spells (Constitution)" (a
// derro's Eldritch Resilience). Before, those species held only the trait's
// name, and no save they rolled had advantage.
const SAVE_LINE = /^saves with advantage against (?!spells\b)(.+)$/i;
const SPELL_SAVE_LINE = /^saves with advantage against spells \(([^)]+)\)$/i;
const ABILITY_OF: Record<string, Ability> = {
  strength: "str", dexterity: "dex", constitution: "con", intelligence: "int", wisdom: "wis", charisma: "cha",
};
function lineageSaveLines(sheet: TraitSheet): SaveTrait[] {
  const out: SaveTrait[] = [];
  for (const feature of sheet.features ?? []) {
    const name = feature.name.trim();
    const spells = SPELL_SAVE_LINE.exec(name);
    if (spells) {
      const abilities = spells[1].split(/,\s*/).map((word) => ABILITY_OF[word.trim().toLowerCase()]).filter(Boolean);
      out.push({ roll: "save", abilities, magical: true, note: `${name}: advantage on ${abilities.map((ability) => ability.toUpperCase()).join(", ")} saves against spells` });
      continue;
    }
    const plain = SAVE_LINE.exec(name);
    if (plain) {
      const against = plain[1].split(/,\s*/).flatMap((word) => {
        const value = word.trim().toLowerCase();
        return value === "poison" ? ["poison", "poisoned"] : [value];
      });
      const known = against.map(listedAgainst).filter((value): value is NonNullable<typeof value> => Boolean(value));
      if (known.length) {
        out.push({ roll: "save", against: known, note: `${name}: advantage on these saves` });
      }
    }
  }
  return out;
}

// Advantage a trait gives on one save, with the line that says why, keyed to
// what the save resists as the caller named it (src/lib/dm/roll-about.ts): a
// condition, a damage type, whether it is magic, a spell's caster's type. A
// save with nothing named gets only the traits that cover every save of an
// ability (Danger Sense).
export function traitSaveAdvantages(
  sheet: TraitSheet,
  ability: Ability | undefined,
  versus: SaveAgainst,
): string[] {
  const roll = { roll: "save" as const, ability, ...versus };
  const notes = heldSaveTraits(sheet).filter((trait) => keyFits(trait, roll)).map((trait) => trait.note);
  if (ability === "dex" && dangerSenseWorks(sheet)) {
    notes.push("Danger Sense: advantage on DEX saves");
  }
  return notes;
}

// Danger Sense: the barbarian must be able to see and hear what is coming,
// so it does nothing while they are blinded, deafened or incapacitated.
function dangerSenseWorks(sheet: TraitSheet): boolean {
  if (!sheet.class) {
    return false;
  }
  const riders = defenseRiders({
    class: sheet.class,
    level: sheet.level ?? 1,
    features: sheet.features ?? [],
  });
  if (!riders.saveAdvantage.has("dex")) {
    return false;
  }
  return !hasCondition(
    sheet,
    "blinded",
    "deafened",
    "incapacitated",
    "paralyzed",
    "stunned",
    "unconscious",
    "petrified",
  );
}

// Saves a feature makes the character proficient in, on top of the class
// table's two: Diamond Soul (monk 14) all six, Slippery Mind (rogue 15) WIS.
export function featureSaveProficiencies(sheet: TraitSheet): Ability[] {
  if (holdsFeature(sheet, "diamond soul")) {
    return ["str", "dex", "con", "int", "wis", "cha"];
  }
  if (holdsFeature(sheet, "slippery mind")) {
    return ["wis", ...authoredSaveProficiencies(sheet).filter((ability) => ability !== "wis")];
  }
  return authoredSaveProficiencies(sheet);
}

// Skills a feature makes the character proficient in, on top of the ones the
// sheet records: SRD 5.1, Beguiling Influence (a warlock invocation), "You
// gain proficiency in the Deception and Persuasion skills." Derived, so a
// pick made before this was read needs no change to the stored sheet.
export function featureSkillProficiencies(sheet: TraitSheet): string[] {
  return holdsFeature(sheet, "Invocation: Beguiling Influence") ? ["deception", "persuasion"] : [];
}

// Initiative rolled with advantage: Feral Instinct (barbarian 7), an
// artificer's Helm of Awareness worn and attuned (src/lib/srd/infusions.ts).
export function initiativeAdvantage(sheet: TraitSheet): string | null {
  if (holdsFeature(sheet, "feral instinct")) {
    return "Feral Instinct: advantage on initiative";
  }
  const helm = infusionWorn(sheet.equipment ?? [], "Helm of Awareness");
  return helm ? `${helm.name} (Helm of Awareness): advantage on initiative` : authoredInitiativeAdvantage(sheet);
}

// Indomitable Might (barbarian 18): a Strength check whose total is less than
// the Strength score uses the score. Returned as the lowest d20 face that
// reaches it, for the dice grammar's floor suffix.
export function strengthCheckFloor(
  sheet: TraitSheet,
  strengthScore: number,
  modifier: number,
): number | null {
  if (!holdsFeature(sheet, "indomitable might")) {
    return null;
  }
  const face = strengthScore - modifier;
  return face > 1 ? Math.min(20, face) : null;
}

// ---- conditions ----

// The conditions a character's own features keep off them. Rage-gated ones
// (Mindless Rage) count only while raging. `sleep` is Fey Ancestry's
// immunity to being put to sleep by magic, which set_condition reads off the
// reason an unconscious condition is given.
export function featureConditionImmunities(sheet: TraitSheet): {
  conditions: Array<{ condition: string; because: string }>;
  magicalSleep: string | null;
} {
  const out: Array<{ condition: string; because: string }> = [];
  const add = (condition: string, because: string) => out.push({ condition, because });
  if (holdsFeature(sheet, "aura of courage")) {
    add("frightened", "Aura of Courage");
  }
  if (holdsFeature(sheet, "aura of devotion")) {
    add("charmed", "Aura of Devotion");
  }
  if (holdsFeature(sheet, "mindless rage") && hasCondition(sheet, "raging")) {
    add("charmed", "Mindless Rage");
    add("frightened", "Mindless Rage");
  }
  if (holdsFeature(sheet, "purity of body")) {
    add("poisoned", "Purity of Body");
    add("diseased", "Purity of Body");
  }
  if (holdsFeature(sheet, "nature's ward")) {
    add("poisoned", "Nature's Ward");
    add("diseased", "Nature's Ward");
  }
  if (holdsFeature(sheet, "divine health")) {
    add("diseased", "Divine Health");
  }
  if (holdsFeature(sheet, "constructed resilience")) {
    add("poisoned", "Constructed Resilience");
    add("diseased", "Constructed Resilience");
  }
  // Poison Immunity (a serpentfolk): never poisoned.
  if (holdsFeature(sheet, "poison immunity")) {
    add("poisoned", "Poison Immunity");
  }
  // A content pack species' "you are immune to disease" (Undead Resilience,
  // Fungoid Form), as src/lib/content/species-prose-logic.ts writes it.
  if (holdsFeature(sheet, "disease immunity")) {
    add("diseased", "Disease Immunity");
  }
  const magicalSleep = holdsFeature(sheet, "fey ancestry")
    ? "Fey Ancestry"
    : holdsFeature(sheet, "constructed resilience")
      ? "Constructed Resilience"
      : null;
  out.push(...authoredConditionImmunities(sheet));
  return { conditions: out, magicalSleep };
}

// Immunities that depend on who is causing the condition: Purity of Spirit
// (Devotion 15, always under Protection from Evil and Good) against the
// charm, fear and possession of aberrations, celestials, elementals, fey,
// fiends and undead; Nature's Ward (Land 10) against elementals' and fey's
// charm and fear. `creatureType` is the source's stat block type.
export function sourcedConditionImmunity(
  sheet: TraitSheet,
  condition: string,
  creatureType: string | undefined,
): string | null {
  const type = textKey(creatureType ?? "");
  if (!type || (condition !== "charmed" && condition !== "frightened")) {
    return null;
  }
  if (holdsFeature(sheet, "purity of spirit") && /aberration|celestial|elemental|fey|fiend|undead/.test(type)) {
    return "Purity of Spirit";
  }
  if (holdsFeature(sheet, "nature's ward") && /elemental|fey/.test(type)) {
    return "Nature's Ward";
  }
  return null;
}

// The conditions a paladin's aura keeps off everyone near them (Aura of
// Courage, Aura of Devotion), while the paladin is conscious.
export function auraConditionImmunities(sheet: TraitSheet): Array<{ condition: string; because: string }> {
  const out: Array<{ condition: string; because: string }> = [];
  if (holdsFeature(sheet, "aura of courage")) {
    out.push({ condition: "frightened", because: "Aura of Courage" });
  }
  if (holdsFeature(sheet, "aura of devotion")) {
    out.push({ condition: "charmed", because: "Aura of Devotion" });
  }
  return out;
}

// Damage types a feature makes the character immune to (Purity of Body,
// Nature's Ward: poison).
export function featureDamageImmunities(sheet: TraitSheet): string[] {
  const own = holdsFeature(sheet, "purity of body", "nature's ward", "constructed resilience", "poison immunity") ? ["poison"] : [];
  return [...own, ...authoredDamageImmunities(sheet)];
}

// Fiendish Resilience (warlock 10): resistance to the damage type chosen at
// the last rest, written into the feature's name ("Fiendish Resilience
// (fire)").
export function chosenResistances(sheet: TraitSheet): string[] {
  const out: string[] = [];
  for (const feature of sheet.features ?? []) {
    const match = /^fiendish resilience \(([a-z]+)\)/i.exec(feature.name.trim());
    if (match) {
      out.push(match[1].toLowerCase());
    }
  }
  return out;
}

// ---- Evasion ----

// What a save for half deals to a character, with Evasion (rogue 7, monk 7):
// on a Dexterity save against an effect that halves on a success, a made
// save takes nothing and a failed one takes half. Every save-for-half path
// (aoe_damage, cast_at_player, apply_hazard through it) reads this one rule.
export function saveDamageTaken(input: {
  total: number;
  saved: boolean;
  halfOnSave: boolean;
  ability: string;
  sheet: TraitSheet;
}): { damage: number; evasion: "no damage" | "half damage" | null } {
  const half = Math.floor(input.total / 2);
  const evasion =
    input.ability === "dex" && input.halfOnSave && hasEvasion(input.sheet);
  if (evasion) {
    return { damage: input.saved ? 0 : half, evasion: input.saved ? "no damage" : "half damage" };
  }
  if (input.saved) {
    return { damage: input.halfOnSave ? half : 0, evasion: null };
  }
  return { damage: input.total, evasion: null };
}

export function hasEvasion(sheet: TraitSheet): boolean {
  if (!sheet.class) {
    return false;
  }
  return defenseRiders({
    class: sheet.class,
    level: sheet.level ?? 1,
    features: sheet.features ?? [],
  }).evasion;
}

// ---- derived numbers ----

// Hit points a feature adds per level of its class: Draconic Resilience
// (Draconic Bloodline sorcerer) gives one per sorcerer level. Read off the
// feature, or off the subclass for a sheet whose features are not yet
// granted (the builder, a level-up in progress).
export function featureHitPoints(sheet: TraitSheet): number {
  const sorcerer = (sheet.classes ?? []).find((entry) => textKey(entry.id) === "sorcerer");
  const subclass = sorcerer ? sorcerer.subclass : textKey(sheet.class ?? "") === "sorcerer" ? sheet.subclass : "";
  const draconic = holdsFeature(sheet, "draconic resilience") || subclassNamed(subclass ?? "", "Draconic Bloodline");
  return draconic ? Math.max(0, classLevelOf(sheet, "sorcerer")) : 0;
}

// Points a feature adds to ability scores and the cap it lifts them to:
// Primal Champion (barbarian 20) is +4 Strength and Constitution, to 24; a
// manual or tome read is +2 to its score "as does your maximum for that
// score" (src/lib/srd/studied-books.ts).
export function featureAbilityGrants(sheet: TraitSheet): Partial<Record<Ability, number>> {
  const out: Partial<Record<Ability, number>> = holdsFeature(sheet, "primal champion") || classLevelOf(sheet, "barbarian") >= 20 ? { str: 4, con: 4 } : {};
  for (const [ability, amount] of Object.entries(studiedRaises(sheet.features)) as Array<[Ability, number]>) {
    out[ability] = (out[ability] ?? 0) + amount;
  }
  return out;
}

export const PRIMAL_CHAMPION_CAP = 24;

// Primal Champion's points added to scores that do not hold them yet.
export function withPrimalChampion<T extends Record<Ability, number>>(abilities: T): T {
  return {
    ...abilities,
    str: Math.min(PRIMAL_CHAMPION_CAP, abilities.str + 4),
    con: Math.min(PRIMAL_CHAMPION_CAP, abilities.con + 4),
  };
}

// Primal Champion's points taken back off scores stored with them, so that
// improvements and half-feats are counted beneath them (an edit of a
// barbarian at 20) and the 20 cap does not eat them.
export function withoutPrimalChampion<T extends Record<Ability, number>>(abilities: T): T {
  return {
    ...abilities,
    str: Math.max(1, abilities.str - 4),
    con: Math.max(1, abilities.con - 4),
  };
}

// Whether a sheet at this level has Primal Champion: a barbarian at 20.
export function reachesPrimalChampion(sheet: TraitSheet): boolean {
  return classLevelOf(sheet, "barbarian") >= 20;
}

// Sunlight Sensitivity (drow): disadvantage on attack rolls and on sight
// Perception checks in direct sunlight.
export function hasSunlightSensitivity(sheet: TraitSheet): boolean {
  return holdsFeature(sheet, "sunlight sensitivity");
}
