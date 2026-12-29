// What a magic item on a character's sheet actually does.
//
// Batch 1 tracked attunement (a 3-slot cap) but nothing read it, because no
// item had mechanics. This is that table: the SRD magic items whose effect
// is mechanical and parseable, generated from the content pack by
// scripts/generate-magic-items.mjs into magic-items.json and loaded here.
//
// Pure and data-driven like armor.ts, so the AC engine works the same on the
// server and in the character builder.
//
// The rules an item's effect has to pass, all from SRD 5.1, "Magic Items":
//   - the row IS that item: its name or its pack slug, never a fragment of
//     one ("Pouch" is not a Pouch of Runestones);
//   - it is worn or held, unless its own text says it works from the pack
//     ("while the sword is on your person"), and its place on the body lets
//     it count: one cloak, one pair of boots, one pair of bracers at a time
//     (src/lib/srd/wear-slots.ts, issue 412);
//   - if it asks for attunement, the wearer is attuned to it, and is someone
//     its text lets attune (a Staff of Power: a sorcerer, warlock or wizard);
//   - a second copy of the same item adds nothing.

import { drainedScores } from "@/lib/srd/ability-drain-logic";
import { ignoresItemRequirements } from "@/lib/srd/mt-srd-artificer";
import { genreWornRiders } from "@/lib/srd/genre-b-combat";
import magicItemsJson from "@/lib/classes/magic-items.json";
import { ATTUNEMENT_SLOTS, attunementSlotsFor } from "@/lib/srd/armor";
import { countsAsWorn } from "@/lib/srd/wear-slots";
import { checkRidersOf } from "@/lib/srd/item-check-riders";
import type { Ability } from "@/lib/schemas/sheet";
import type { ItemTag } from "@/lib/schemas/item-tags";
import { textKey } from "@/lib/language/text-logic";
import { isWorkshopRow, magicItemBonus, rowName, type RowItem } from "@/lib/srd/item-row";
import { compositeGearNamed } from "@/lib/srd/magic-gear";
import { isNamed, nameChoice } from "@/lib/srd/feature-names";
import { alignmentIs } from "@/lib/srd/alignment";
import { bareReplica, infusionMagicDef, replicaOf } from "@/lib/srd/infusions";
import { heldFeatureEffects } from "@/lib/srd/workshop-effects";

// The minimal item shape the magic-item engine reads: a name and its worn
// state. The full EquipmentItem satisfies this. `gear.magic` is a homebrew
// item's snapshotted effects (src/lib/homebrew/gear.ts), written in the
// same vocabulary as magic-items.json so nothing below has to know which
// kind it is reading.
export type WornMagicItem = {
  name: string;
  slug?: string;
  srdName?: string;
  equipped?: boolean;
  attuned?: boolean;
  // Waiting on the short rest attuning takes; holds one of the three places.
  attuning?: boolean;
  gear?: { magic?: { requiresAttunement: boolean; effects: MagicItemEffect[] }; tags?: readonly ItemTag[] };
  // What the enhancements laid on it add (src/lib/homebrew/enhancement-data.ts).
  enhanced?: { effects?: MagicItemEffect[] };
};

export type MagicItemEffect =
  // Flat armor class from a non-armor item (Cloak/Ring of Protection).
  | { kind: "ac_bonus"; amount: number }
  // AC only while wearing no armor and no shield (Bracers of Defense).
  | { kind: "ac_unarmored"; amount: number }
  // An armor class to use in place of the wearer's own while no armor is worn
  // (Robe of the Archmagi: "your base Armor Class is 15 + your Dexterity
  // modifier"). A base, never a bonus: the best one held counts.
  | { kind: "ac_base"; base: number }
  // Flat bonus to every saving throw (Cloak/Ring of Protection).
  | { kind: "save_bonus"; amount: number }
  // Sets an ability score to `score` if it is not already higher
  // (Gauntlets of Ogre Power, Amulet of Health, Headband of Intellect).
  | { kind: "set_ability"; ability: Ability; score: number }
  // Damage resistance keywords (Ring/Armor of Resistance).
  | { kind: "resistance"; types: string[] }
  // Raises a score by `amount`, never past `max` (Belt of Dwarvenkind, the
  // Ioun Stones of Agility to Strength: "increases by 2, to a maximum of 20").
  | { kind: "increase_ability"; ability: Ability; amount: number; max: number }
  // A bonus to spell attack rolls (Staff of Power, Wand of the War Mage) and
  // to the spell save DC (Robe of the Archmagi). "named": the +N the sheet
  // row's own name carries ("+2 Wand of the War Mage"). `classes`: only for
  // these classes (a Talisman of Pure Good's good cleric or paladin).
  | { kind: "spell_attack_bonus"; amount: number | "named"; classes?: string[] }
  | { kind: "spell_dc_bonus"; amount: number }
  // Advantage on saving throws against spells (Mantle of Spell Resistance).
  | { kind: "spell_save_advantage" }
  // Damage and condition immunities (Periapt of Proof against Poison).
  | { kind: "immunity"; types: string[] }
  | { kind: "condition_immunity"; conditions: string[] }
  // A flying, swimming or climbing speed in feet, or "walk" for one equal to
  // the walking speed (Winged Boots, Ring of Swimming).
  | { kind: "speed"; mode: "fly" | "swim" | "climb"; feet: number | "walk" }
  // Weapon training and damage the item adds to attacks with these weapons,
  // on a ranged attack only when `ranged` (Bracers of Archery).
  | { kind: "weapon_rider"; weapons: string[]; ranged?: boolean; attack?: number; damage?: number; proficient?: boolean; unarmed?: UnarmedForm }
  // A bonus only when something holds, asked of whoever rolls as the roll
  // happens (src/lib/srd/situational-bonus.ts): never part of a standing sum.
  | { kind: "situational"; applies: "attack" | "damage" | "save" | "check" | "ac"; amount: string; when: string };

// A worn item's rider on attacks with some weapons, with the item it is from.
// What an item makes of the unarmed strike itself (SRD 5.1, Demon Armor: "a
// damage die of 1d8" that deals "slashing damage").
// `thrown`: the strike may be thrown and comes back (an artificer's Arcane
// Propulsion Armor's gauntlets, src/lib/srd/infusions.ts).
export type UnarmedForm = { die: string; damageType: string; thrown?: { rangeFt: number; longRangeFt: number } };

// `magical`: the weapon's blows are magical with no bonus of their own
// (Junkyard Strikes: "count as magical").
export type WornWeaponRider = { weapons: string[]; ranged?: boolean; attack?: number; damage?: number; proficient?: boolean; unarmed?: UnarmedForm; magical?: boolean; source: string };

// Who an item lets attune, read from the pack's "requires attunement by ..."
// line. `text` is that line's own wording, for the refusal.
export type AttunementRule = {
  text: string;
  classes?: string[];
  spellcaster?: boolean;
  alignment?: string;
  race?: string;
};

export type MagicItemDef = {
  name: string;
  match: string;
  slugs?: string[];
  aliases?: string[];
  requiresAttunement: boolean;
  attunedBy?: AttunementRule;
  // Works from the pack: the item's text asks only that it be on the person.
  carried?: boolean;
  // Nothing reads whether it is worn and its own text never puts it on (a
  // Crystal Ball, a Cube of Force): the sheet offers no wear toggle and the
  // GM's line never says "worn", unless the item has a place on the body or
  // is tagged a focus (isWornGear).
  noWear?: boolean;
  effects: MagicItemEffect[];
};

// What the engine needs to know about whoever carries the item. Every field
// is optional: a caller with no sheet to hand (the builder's preview of a
// bare equipment list) passes nothing and no restriction is judged.
export type Wearer = {
  // A Potion of Giant Strength's "giant strength (21)" lasts on the sheet as
  // a timed condition (src/lib/dm/consumables.ts).
  conditions?: string[];
  class?: string;
  level?: number;
  classes?: Array<{ id: string; level?: number; subclass?: string }>;
  race?: string;
  alignment?: string;
  spellcasting?: unknown;
  // Use Magic Device (Thief 13) ignores class, race and level requirements;
  // the genre features that make a weapon magic (genre-b-combat.ts genreWornRiders).
  features?: Array<{ name: string }>;
  // The table and what the character holds there, for the standing effects
  // of its workshop features and feats (src/lib/srd/workshop-effects.ts).
  campaignId?: string | null;
  feats?: string[];
  subclass?: string;
  background?: string;
};

const MAGIC_ITEMS = (magicItemsJson as { items: MagicItemDef[] }).items;

// "Ring of Resistance (Fire)", "ring  of resistance fire" and the pack's
// curly apostrophes all land on one key.
const byKey = new Map<string, MagicItemDef>();
const bySlug = new Map<string, MagicItemDef>();
for (const item of MAGIC_ITEMS) {
  for (const name of [item.name, ...(item.aliases ?? [])]) {
    const key = textKey(name);
    if (!byKey.has(key)) {
      byKey.set(key, item);
    }
  }
  for (const slug of item.slugs ?? []) {
    bySlug.set(slug, item);
  }
}

// The magic item a sheet entry is, if any: by its pack slug, or by its row's
// name (src/lib/srd/item-row.ts). A workshop entry's line is none of the
// table's (isWorkshopRow): its magic is its own `gear.magic`.
export function matchMagicItem(item: RowItem): MagicItemDef | null {
  // An artificer's infusion makes the row a magic item (src/lib/srd/
  // infusions.ts): a replica the item it replicates.
  const replica = replicaOf(item);
  if (replica) {
    return magicItemNamed(replica) ?? bareReplica(replica);
  }
  const infused = infusionMagicDef(item);
  if (infused) {
    return infused;
  }
  if (isWorkshopRow(item)) {
    return null;
  }
  if (item.slug) {
    const known = bySlug.get(item.slug.trim().toLowerCase());
    if (known) {
      return known;
    }
  }
  return magicItemNamed(rowName(item));
}

// Whether a carried line is a magic item: its table row's, or a workshop
// entry's own magic block (src/lib/homebrew/item-data.ts), which no table
// row names. What senses magic or shows found loot asks this, so a homebrew
// ring is magic there too.
export function isMagicItem(item: RowItem & { gear?: unknown }): boolean {
  return Boolean((item.gear as { magic?: unknown } | undefined)?.magic) || matchMagicItem(item) !== null;
}

// The magic item a name names, if any: its whole name, case and spacing
// aside, or a composite the magic gear table knows ("Chain Mail of Fire
// Resistance" is Armor of Fire Resistance, src/lib/srd/magic-gear.ts). A "+1"
// in front and a note in brackets behind ("Ring of Protection (spare)") are
// the owner's words about the item and not part of its name. Nothing matches
// on a fragment.
export function magicItemNamed(name: string): MagicItemDef | null {
  const bare = name.trim().replace(/^\+\d\s+/, "");
  const whole = byKey.get(textKey(bare)) ?? byKey.get(textKey(compositeGearNamed(bare)?.def.name ?? ""));
  if (whole) {
    return whole;
  }
  const withoutNote = bare.replace(/\s*\([^()]*\)\s*$/, "");
  return withoutNote !== bare ? (byKey.get(textKey(withoutNote)) ?? null) : null;
}

export type MagicItemRiders = {
  acBonus: number;
  acUnarmoredBonus: number;
  // The armor classes worn items give in place of the wearer's own, each
  // before Dexterity (acBreakdownFor takes the best).
  acBases: Array<{ base: number; source: string }>;
  saveBonus: number;
  // Ability -> the highest score any worn item sets it to.
  abilitySet: Partial<Record<Ability, number>>;
  // Each raise a worn item gives a score, in the order worn.
  abilityIncreases: Array<{ ability: Ability; amount: number; max: number }>;
  resistances: string[];
  immunities: string[];
  conditionImmunities: Array<{ condition: string; because: string }>;
  spellAttackBonus: number;
  spellDcBonus: number;
  // The items giving advantage on saves against spells.
  spellSaveAdvantage: string[];
  speeds: Array<{ mode: "fly" | "swim" | "climb"; feet: number | "walk" }>;
  weaponRiders: WornWeaponRider[];
  // Names of the items actually contributing, for the sheet breakdown.
  sources: string[];
  // And of the workshop features and feats whose standing effects are in
  // the sums (src/lib/srd/workshop-effects.ts).
  featureSources: string[];
};

function isSpellcaster(wearer: Wearer): boolean {
  return Boolean(wearer.spellcasting);
}

// Whether this character is someone the item's text lets attune.
export function mayAttune(def: Pick<MagicItemDef, "attunedBy">, wearer: Wearer): boolean {
  const rule = def.attunedBy;
  if (!rule) {
    return true;
  }
  // Use Magic Device, and an artificer's Magic Item Savant (mt-srd-artificer.ts).
  const device = (wearer.features ?? []).some((f) => isNamed(f.name, "Use Magic Device")) || ignoresItemRequirements(wearer);
  if (rule.classes?.length && !device) {
    const held = [textKey(wearer.class ?? ""), ...(wearer.classes ?? []).map((entry) => textKey(entry.id))];
    if (!rule.classes.some((name) => held.includes(name))) {
      return false;
    }
  }
  if (rule.spellcaster && !device && !isSpellcaster(wearer)) {
    return false;
  }
  if (rule.alignment && !alignmentIs(wearer.alignment, rule.alignment)) {
    return false;
  }
  if (rule.race && !device && !textKey(wearer.race ?? "").includes(rule.race)) {
    return false;
  }
  return true;
}

function defOf(item: WornMagicItem): MagicItemDef | null {
  return item.gear?.magic
    ? { name: item.name, match: `homebrew ${textKey(item.name)}`, ...item.gear.magic }
    : matchMagicItem(item);
}

// An item's effect counts when the item is worn (or, for the few whose text
// says so, carried) and, if it requires attunement, only while attuned by
// someone who may. This is where the 3-slot attunement cap (enforced in
// db/sheets.ts) finally earns its keep: an item past the cap is never
// attuned, so its bonus never applies.
function itemActive(
  item: WornMagicItem,
  def: MagicItemDef,
  equipment: WornMagicItem[],
  wearer: Wearer | undefined,
): boolean {
  if (!def.carried && !countsAsWorn(item, equipment)) {
    return false;
  }
  if (!def.requiresAttunement) {
    return true;
  }
  return Boolean(item.attuned) && (!wearer || mayAttune(def, wearer));
}

// One effect added to the sums; whether it counted. `name` is the item's or
// the feature's, for the lines that say where a bonus came from.
function addEffect(riders: MagicItemRiders, effect: MagicItemEffect, name: string, wearer: Wearer | undefined): boolean {
  switch (effect.kind) {
    case "ac_bonus":
      riders.acBonus += effect.amount;
      return true;
    case "ac_unarmored":
      riders.acUnarmoredBonus = Math.max(riders.acUnarmoredBonus, effect.amount);
      return true;
    case "ac_base":
      riders.acBases.push({ base: effect.base, source: name });
      return true;
    case "save_bonus":
      riders.saveBonus += effect.amount;
      return true;
    case "set_ability":
      riders.abilitySet[effect.ability] = Math.max(riders.abilitySet[effect.ability] ?? 0, effect.score);
      return true;
    case "resistance":
      riders.resistances.push(...effect.types);
      return true;
    case "increase_ability":
      riders.abilityIncreases.push({ ability: effect.ability, amount: effect.amount, max: effect.max });
      return true;
    case "spell_attack_bonus": {
      const held = [textKey(wearer?.class ?? ""), ...(wearer?.classes ?? []).map((entry) => textKey(entry.id))];
      if (effect.classes && wearer && !effect.classes.some((klass) => held.includes(klass))) {
        return false;
      }
      // A Wand of the War Mage named with no +N gives no number to add.
      riders.spellAttackBonus += effect.amount === "named" ? magicItemBonus(name) : effect.amount;
      return true;
    }
    case "spell_dc_bonus":
      riders.spellDcBonus += effect.amount;
      return true;
    case "spell_save_advantage":
      riders.spellSaveAdvantage.push(name);
      return true;
    case "immunity":
      riders.immunities.push(...effect.types);
      return true;
    case "condition_immunity":
      riders.conditionImmunities.push(...effect.conditions.map((condition) => ({ condition, because: name })));
      return true;
    case "speed":
      riders.speeds.push({ mode: effect.mode, feet: effect.feet });
      return true;
    case "weapon_rider":
      riders.weaponRiders.push({ weapons: effect.weapons, ranged: effect.ranged, attack: effect.attack, damage: effect.damage, proficient: effect.proficient, unarmed: effect.unarmed, source: name });
      return true;
    default:
      return false;
  }
}

// Everything the sheet's magic items grant, aggregated. `wearer` is the
// sheet itself wherever one is to hand.
export function magicItemRiders(equipment: WornMagicItem[], wearer?: Wearer): MagicItemRiders {
  const riders: MagicItemRiders = {
    acBonus: 0,
    acUnarmoredBonus: 0,
    acBases: [],
    saveBonus: 0,
    abilitySet: {},
    abilityIncreases: [],
    resistances: [],
    immunities: [],
    conditionImmunities: [],
    spellAttackBonus: 0,
    spellDcBonus: 0,
    spellSaveAdvantage: [],
    speeds: [],
    weaponRiders: [],
    sources: [],
    featureSources: [],
  };
  // One copy of an item is all a creature can be attuned to, and wearing two
  // of the same ring is wearing one ring's magic.
  const counted = new Set<string>();
  for (const item of equipment) {
    const def = defOf(item);
    if (!def || counted.has(def.match) || !itemActive(item, def, equipment, wearer)) {
      continue;
    }
    counted.add(def.match);
    let contributed = false;
    for (const effect of def.effects) {
      contributed = addEffect(riders, effect, item.name, wearer) || contributed;
    }
    if (contributed) {
      riders.sources.push(item.name);
    }
  }
  // What an item's enhancements add (src/lib/homebrew/enhancement-data.ts):
  // they work while the item does, worn or wielded, and attuned when the
  // item asks for that. A plain sword with a rune on it works in hand.
  for (const item of equipment) {
    const added = item.enhanced?.effects ?? [];
    if (!added.length) {
      continue;
    }
    const def = defOf(item);
    if (!(def ? itemActive(item, def, equipment, wearer) : countsAsWorn(item, equipment) || item.equipped === true)) {
      continue;
    }
    let contributed = false;
    for (const effect of added) {
      contributed = addEffect(riders, effect, item.name, wearer) || contributed;
    }
    if (contributed && !riders.sources.includes(item.name)) {
      riders.sources.push(item.name);
    }
  }
  // A workshop feature's or feat's standing effects: no attunement and
  // nothing worn, only the feature held, so they count past the item cap
  // and with no equipment at all.
  for (const held of heldFeatureEffects(wearer ?? {})) {
    let contributed = false;
    for (const effect of held.effects) {
      contributed = addEffect(riders, effect, held.name, wearer) || contributed;
    }
    if (contributed) {
      riders.featureSources.push(held.name);
    }
  }
  riders.resistances = [...new Set(riders.resistances)];
  riders.immunities = [...new Set(riders.immunities)];
  // Weapons a genre feature makes magic, read where every door reads worn
  // riders (pc_attack, the Hand, an opportunity strike, a companion's block).
  if (wearer?.features && wearer.class) {
    riders.weaponRiders.push(...genreWornRiders({ ...wearer, class: wearer.class, features: wearer.features }));
  }
  return riders;
}

// The pendant whose magic the hit dice and the death save read by name
// (src/lib/dm/hit-dice.ts, death.ts).
export const WOUND_CLOSURE = "Periapt of Wound Closure";

// Whether the sheet wears this magic item where its magic works (worn, and
// attuned by someone who may when it asks for that), for an item whose
// effect one engine reads by name.
export function wearsWorkingItem(equipment: WornMagicItem[], wearer: Wearer | undefined, name: string): boolean {
  const wanted = magicItemNamed(name);
  if (!wanted) {
    return false;
  }
  return equipment.some((item) => {
    const def = defOf(item);
    return def !== null && def.match === wanted.match && itemActive(item, def, equipment, wearer);
  });
}

// The flying, swimming and climbing speeds worn items give, in feet, the
// best of each; `walking` is the wearer's walking speed, for the items whose
// speed equals it (SRD 5.1, Winged Boots: "a flying speed equal to your
// walking speed").
export function itemSpeeds(
  equipment: WornMagicItem[],
  wearer: Wearer | undefined,
  walking: number,
): { fly?: number; swim?: number; climb?: number } {
  const out: { fly?: number; swim?: number; climb?: number } = {};
  for (const speed of magicItemRiders(equipment, wearer).speeds) {
    out[speed.mode] = Math.max(out[speed.mode] ?? 0, speed.feet === "walk" ? walking : speed.feet);
  }
  return out;
}

// A character's ability scores after any worn ability-setting item raises
// them (a score already higher is untouched, per the SRD). This is the one
// magic-item effect that ripples through every derived number, so it is
// applied once here and read by computeSheetDerived.
export function effectiveAbilities(
  abilities: Record<Ability, number>,
  equipment: WornMagicItem[],
  wearer?: Wearer,
): Record<Ability, number> {
  const riders = magicItemRiders(equipment, wearer);
  const set = { ...riders.abilitySet };
  // "Your Constitution score increases by 2, to a maximum of 20" (SRD 5.1,
  // Belt of Dwarvenkind): a score at the maximum already gains nothing. The
  // raises count from the sheet's own score, and an item that sets the score
  // (an Amulet of Health's 19) wins only where it is higher still.
  // A score a creature's touch drained (a shadow's Strength Drain) is lower
  // first, as the sheet's own score is (ability-drain-logic.ts).
  let raised = drainedScores(abilities, wearer?.conditions);
  for (const increase of riders.abilityIncreases) {
    const score = raised[increase.ability];
    if (score < increase.max) {
      raised = { ...raised, [increase.ability]: Math.min(increase.max, score + increase.amount) };
    }
  }
  // A Potion of Giant Strength sets Strength for an hour, like the belt.
  const potion = potionStrength(wearer);
  if (potion) {
    set.str = Math.max(set.str ?? 0, potion);
  }
  if (!Object.keys(set).length) {
    return raised;
  }
  const out = { ...raised };
  for (const [ability, score] of Object.entries(set) as Array<[Ability, number]>) {
    out[ability] = Math.max(out[ability], score);
  }
  return out;
}

// One score after the worn items alone, for the engines that read a single
// score off the stored sheet: carrying capacity's Strength, the hit point
// maximum's Constitution.
export function itemAbilityScore(
  ability: Ability,
  score: number,
  equipment: WornMagicItem[],
  wearer?: Wearer,
): number {
  const riders = magicItemRiders(equipment, wearer);
  let out = drainedScores({ [ability]: score }, wearer?.conditions)[ability] ?? score;
  for (const increase of riders.abilityIncreases) {
    if (increase.ability === ability && out < increase.max) {
      out = Math.min(increase.max, out + increase.amount);
    }
  }
  // The potion's Strength counts here as in effectiveAbilities: carrying
  // capacity and the lift limit read this score (SRD 5.1, Lifting and
  // Carrying: Strength x 15, x 30 to push, drag or lift), and a drinker
  // with Strength 10 under a Potion of Hill Giant Strength lifted only 300
  // pounds where Strength 21 lifts 630.
  return Math.max(out, riders.abilitySet[ability] ?? 0, ability === "str" ? potionStrength(wearer) : 0);
}

// The Strength a Potion of Giant Strength sets while it lasts: "giant
// strength (21)" on the sheet (src/lib/dm/consumables.ts), or 0 with none.
function potionStrength(wearer: Wearer | undefined): number {
  let best = 0;
  for (const condition of wearer?.conditions ?? []) {
    const potion = /^giant strength \((\d+)\)$/i.exec(condition.trim());
    if (potion) {
      best = Math.max(best, Math.min(30, Number(potion[1])));
    }
  }
  return best;
}

// ---- attunement ----

// Why this character cannot attune to this row, as one sentence a player can
// act on, or null when they can. `equipment` is the pack as it stands before
// the change; the three-slot cap is judged here too so every door gives the
// same answer. With no wearer to judge by (null), who may attune is not asked.
export function attunementProblem(
  item: WornMagicItem,
  equipment: WornMagicItem[],
  wearer: (Wearer & { name?: string }) | null,
): string | null {
  const who = wearer?.name ?? "This character";
  const def = defOf(item);
  const cap = attunementSlotsFor(wearer);
  // An item whose magic rides checks alone (Gloves of Thievery, Boots of
  // Elvenkind, Eyes of Minute Seeing: item-check-riders.ts) is no row of this
  // table, and was attuned as an unknown item is, taking one of the three
  // places though SRD 5.1 asks no attunement of it.
  const checks = def ? null : checkRidersOf(item);
  if ((def && !def.requiresAttunement) || (checks && !checks.requiresAttunement)) {
    return `${item.name} needs no attunement: it works for whoever wears it, and takes none of the ${cap} attunements.`;
  }
  if (def && wearer && !mayAttune(def, wearer)) {
    return `${item.name} can be attuned only by ${def.attunedBy?.text ?? "someone else"}, and ${who} is not one.`;
  }
  // An attunement still waiting on its short rest holds its place too.
  const others = equipment.filter((entry) => entry !== item && (entry.attuned || entry.attuning));
  if (def && others.some((entry) => defOf(entry)?.match === def.match)) {
    return `${who} is already attuned to a ${def.name}, and a creature attunes to one copy of an item at most.`;
  }
  if (others.length >= cap) {
    return `${who} is attuned to ${cap} items already, which is the most ${cap > ATTUNEMENT_SLOTS ? "they" : "a creature"} can hold; end one attunement first.`;
  }
  return null;
}

// The pack with every attunement the rules deny taken off: an item that needs
// none, one its text keeps from this character, a second copy, and anything
// past the third. Earlier rows keep their attunement, as the cap always did.
export function settleAttunement<T extends WornMagicItem>(
  equipment: T[],
  wearer: Wearer | null = null,
): T[] {
  const kept: T[] = [];
  return equipment.map((item) => {
    if (!item.attuned) {
      return item;
    }
    if (attunementProblem(item, kept, wearer) !== null) {
      return { ...item, attuned: false };
    }
    kept.push(item);
    return item;
  });
}

// Demon Armor's curse (SRD 5.1): "While wearing the armor, you have
// disadvantage on attack rolls against demons and on saving throws against
// their spells and special abilities". Wearing it is enough, attuned or not,
// and only a demon draws it ("fiend (demon)"; a devil does not). `creatureType`
// is the demon's full type, the one attacked or the one forcing the save.
// Returns the line that says why, or null.
export function cursedAgainst(equipment: WornMagicItem[], creatureType: string | undefined): string | null {
  // The subtype in the type's parentheses, as Favored Enemy reads it
  // (src/lib/dm/attack-features.ts isFavoredEnemy).
  const subtypes = (nameChoice(creatureType ?? "") ?? "").split(",").map(textKey);
  if (!subtypes.includes("demon")) {
    return null;
  }
  const armor = equipment.find((item) => matchMagicItem(item)?.match === "demon armor" && countsAsWorn(item, equipment));
  return armor ? `${armor.name}'s curse: disadvantage against a demon` : null;
}
