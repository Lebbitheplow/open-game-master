import { z } from "zod";
import { isValidExpression } from "@/lib/dice";
import type { ArmorRiders, ChargeRule, GearDice, ItemCheckRider, WeaponRiders } from "@/lib/srd/magic-gear";
import { CHECK_ABOUT, NATURAL_TERRAINS } from "@/lib/dm/roll-about";
import type { ItemSpell } from "@/lib/srd/item-spells";
import type { AttunementRule } from "@/lib/srd/magic-items";
import { HOMEBREW_NAME_MAX } from "@/lib/schemas/homebrew";

// The magic of a workshop item in the same words the SRD's magic items are
// run by (src/lib/srd/magic-gear.ts, item-check-riders.ts, item-spells.ts,
// magic-items.ts): a weapon's bonus and the dice that ride its hits, an
// armour's bonus and what it forgives, charges and how they come back, the
// spells charges cast, what a carried item adds to checks, who may attune,
// and a curse. A homebrew item used to carry five effect kinds and nothing
// else, so a workshop +1 sword hit like a plain one unless "+1" was in its
// name, a Flame Tongue copy burned nobody and a homebrew wand had charges
// nothing ever counted.

export const SKILL_IDS = [
  "acrobatics", "animal_handling", "arcana", "athletics", "deception", "history",
  "insight", "intimidation", "investigation", "medicine", "nature", "perception",
  "performance", "persuasion", "religion", "sleight_of_hand", "stealth", "survival",
] as const;

export const CLASS_WORDS = [
  "barbarian", "bard", "cleric", "druid", "fighter", "monk",
  "paladin", "ranger", "rogue", "sorcerer", "warlock", "wizard",
] as const;

const PROPERTIES = ["ammunition", "finesse", "heavy", "light", "loading", "reach", "thrown", "two-handed", "versatile"] as const;

const int = (min: number, max: number) =>
  z.preprocess(
    (value) => (typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : value),
    z.number().int().min(min).max(max),
  );
const word = (max = 40) => z.string().trim().min(1).max(max).transform((value) => value.toLowerCase());
const words = (count = 14) => z.array(word()).max(count);
const dice = z
  .string()
  .trim()
  .max(40)
  .transform((value) => value.replace(/\s+/g, ""))
  .refine((value) => isValidExpression(value), "is not dice the table can roll");
const flag = z.boolean().optional();

const gearDice = z.object({
  dice,
  // "weapon": the weapon's own damage type.
  type: word(),
  vs: words().optional(),
  notVs: words().optional(),
  ranged: flag,
});

// The conditions a weapon's hit can leave on a failed save (SRD 5.1,
// Appendix A), as Giant Slayer's knocks a giant prone.
export const ON_HIT_CONDITIONS = [
  "blinded", "charmed", "deafened", "frightened", "grappled", "incapacitated",
  "paralyzed", "petrified", "poisoned", "prone", "restrained", "stunned", "unconscious",
] as const;

const abilityEnum = z.enum(["str", "dex", "con", "int", "wis", "cha"]);

// A save the creature hit makes or falls to a condition (src/lib/dm/
// gear-attack.ts runs it), against these creature types or any.
const gearOnHit = z.object({
  vs: words().optional(),
  save: abilityEnum,
  dc: int(1, 30),
  condition: z.enum(ON_HIT_CONDITIONS),
});

// The content pack's legends go to +4 (Excalibur, the Coat of Padarn), and a
// copy of one keeps it; the workshop's review still says what is past the
// SRD's +3.
const magicBonus = int(-3, 4);

export const weaponRidersSchema = z.object({
  bonus: magicBonus.optional(),
  bonusVs: z.object({ types: words(), bonus: int(1, 3) }).optional(),
  damageType: word().optional(),
  properties: z.array(z.enum(PROPERTIES)).max(PROPERTIES.length).optional(),
  rangeFt: int(5, 600).optional(),
  longRangeFt: int(5, 1_200).optional(),
  extra: z.array(gearDice).max(4).optional(),
  critExtra: z.array(gearDice).max(4).optional(),
  onHit: z.array(gearOnHit).max(4).optional(),
  // A Sword of Wounding's wound, an Oathbow's sworn enemy and what the maces
  // of Disruption and Smiting destroy, which only a copy of the published item
  // carries; the form has no control for them.
  wounds: flag,
  kindles: flag,
  oath: flag,
  finish: z.object({
    vs: words(),
    hpAtMost: int(1, 200),
    onNatural20: flag,
    save: z.object({ ability: abilityEnum, dc: int(1, 30) }).optional(),
    frightens: flag,
  }).optional(),
});

export const armorRidersSchema = z.object({
  bonus: magicBonus.optional(),
  noStrength: flag,
  noStealthPenalty: flag,
  proficientAnyway: flag,
  critProof: flag,
  cannotDoff: flag,
  rangedAc: int(1, 3).optional(),
  // How much Dexterity a suit's magic lets through (Agile Armor), and a suit
  // worn as light armor (the Armored Corset): only a copy of a published item
  // carries them; the form has no control for them.
  dexCap: z.object({ medium: int(0, 10).optional(), heavy: int(0, 10).optional() }).optional(),
  asLight: flag,
});

export const chargeRuleSchema = z.object({
  max: z.union([int(0, 50), dice]),
  regain: z.union([z.literal("all"), dice]).optional(),
  lastChargeD20: flag,
  // The last charge's d20: what a 1 leaves (a nonmagical quarterstaff) and
  // what a 20 brings back (src/lib/srd/magic-gear.ts ChargeRule).
  lastChargeBecomes: z.string().trim().min(1).max(HOMEBREW_NAME_MAX).optional(),
  lastChargeRegain: dice.optional(),
  regainAtDusk: flag,
  spentAway: flag,
  // Emptied, all back this many days on (SRD 5.1, Horn of Valhalla's 7):
  // carried so a copied SRD item keeps its wait (ChargeRule.regainDays).
  regainDays: int(1, 36500).optional(),
  // Spent, back this many hours on (SRD 5.1, Frost Brand's one an hour).
  regainHours: int(1, 720).optional(),
  regainOn: z.literal("long_rest").optional(),
  unit: z.enum(["minute", "use", "card"]).optional(),
  activation: z.enum(["bonus", "free"]).optional(),
  daily: z.string().trim().min(1).max(200).optional(),
  // A use past the last charge risks the item (SRD 5.1, Wind Fan).
  overuseRisk: int(1, 100).optional(),
  // A use past the last asks its user a saving throw or a level of
  // exhaustion (SRD 5.1, Ring of X-ray Vision): carried so a copy keeps it.
  overuseSave: z.object({ ability: z.enum(["str", "dex", "con", "int", "wis", "cha"]), dc: int(1, 30) }).optional(),
});

export const checkRidersSchema = z.object({
  bonus: int(-5, 5).optional(),
  skillBonus: z.partialRecord(z.enum(SKILL_IDS), int(-10, 10)).optional(),
  // A Dexterity check to pick a lock, with thieves' tools or without (SRD
  // 5.1, Gloves of Thievery): src/lib/srd/item-check-riders.ts lockBonus.
  lockBonus: int(-10, 10).optional(),
  advantage: z.array(z.enum(SKILL_IDS)).max(SKILL_IDS.length).optional(),
  // A published item's riders keyed to what a check is about, who it is
  // with or where (src/lib/srd/magic-gear.ts ItemCheckRider): a copy of a
  // Glazed Blade keeps its advantage on Persuasion with humanoids and fey,
  // which the fields above cannot say.
  riders: z
    .array(
      z.object({
        skills: z.array(z.enum(SKILL_IDS)).min(1).max(SKILL_IDS.length).optional(),
        abilities: z.array(z.enum(["str", "dex", "con", "int", "wis", "cha"])).min(1).max(6).optional(),
        advantage: z.literal(true).optional(),
        disadvantage: z.literal(true).optional(),
        bonus: int(-10, 10).optional(),
        initiative: z.literal(true).optional(),
        about: z.enum(CHECK_ABOUT).optional(),
        creatures: words(8).min(1).optional(),
        terrains: z.array(z.enum(NATURAL_TERRAINS)).min(1).max(NATURAL_TERRAINS.length).optional(),
      }),
    )
    .max(12)
    .optional(),
});

// A Save DC below 1 is no DC of the item's own, so the wielder's answers
// (src/lib/srd/item-spells.ts itemSpellCast). The clamp would have kept a 0
// as DC 1, a save next to nothing fails.
const withoutEmptyDc = (row: unknown): unknown => {
  if (!row || typeof row !== "object") return row;
  const { dc, ...rest } = row as Record<string, unknown>;
  return typeof dc === "number" && dc < 1 ? rest : row;
};

export const itemSpellSchema = z.preprocess(withoutEmptyDc, z.object({
  spell: z.string().trim().min(1).max(HOMEBREW_NAME_MAX),
  charges: int(0, 50),
  level: int(0, 9),
  perCharge: flag,
  maxLevel: int(1, 9).optional(),
  dc: int(1, 30).optional(),
  // The rest of a published item's cast (src/lib/srd/item-spells.ts): its
  // own attack bonus, a bonus action, an action whatever the spell's casting
  // time, the cast that uses the item up, the item that casts on its wearer
  // alone (Boots of Levitation), and the check it waits on, kept by a copy.
  attackBonus: int(-5, 20).optional(),
  bonusAction: flag,
  asAction: flag,
  usesUp: flag,
  selfOnly: flag,
  check: z.object({ ability: z.enum(["str", "dex", "con", "int", "wis", "cha"]), dc: int(1, 30) }).optional(),
}));

// The words "who may attune" reads in: a class list, a spellcaster, a race
// and an alignment, each a word or two. 120 letters could not hold the form's
// own sentence for every class ticked, and the item would not save.
export const ATTUNED_BY_TEXT_MAX = 240;

export const attunedBySchema = z.object({
  text: z.string().trim().min(1).max(ATTUNED_BY_TEXT_MAX),
  classes: z.array(z.enum(CLASS_WORDS)).max(12).optional(),
  spellcaster: flag,
  alignment: word().optional(),
  race: word().optional(),
});

// The sentence the form writes for who may attune: "a bard, cleric or
// wizard, or a spellcaster", each class once and the whole within the cap,
// or null for no limit. Every class ticked is still a short sentence.
export function attunedByText(rule: { classes?: readonly string[]; spellcaster?: boolean; race?: string; alignment?: string }): string | null {
  const classes = [...new Set(rule.classes ?? [])];
  const listed = classes.length > 1 ? `${classes.slice(0, -1).join(", ")} or ${classes[classes.length - 1]}` : (classes[0] ?? "");
  const who = [
    listed ? `a ${listed}` : "",
    rule.spellcaster ? "a spellcaster" : "",
    rule.race ? `a ${rule.race}` : "",
    rule.alignment ? `a creature of ${rule.alignment} alignment` : "",
  ].filter(Boolean);
  return who.length ? who.join(", or ").slice(0, ATTUNED_BY_TEXT_MAX) : null;
}

// The blocks an item may carry beside its weapon, armour and effects.
export const itemMagicSchema = z.object({
  weaponRiders: weaponRidersSchema.optional(),
  armorRiders: armorRidersSchema.optional(),
  charges: chargeRuleSchema.optional(),
  // Properties with a count of their own (ChargeRule per property name),
  // carried so a copied Staff of Thunder and Lightning keeps them.
  powers: z.record(z.string().trim().min(1).max(40), chargeRuleSchema).refine((powers) => Object.keys(powers).length <= 8, "at most 8 properties").optional(),
  // A book whose study raises a score and its maximum (a Manual of Bodily
  // Health), carried so a copy keeps it (src/lib/srd/studied-books.ts).
  reading: z.object({ ability: z.enum(["str", "dex", "con", "int", "wis", "cha"]), amount: int(1, 4) }).optional(),
  checks: checkRidersSchema.optional(),
  spells: z.array(itemSpellSchema).max(24).optional(),
  attunedBy: attunedBySchema.optional(),
  cursed: flag,
  carried: flag,
});

export type ItemMagic = {
  weaponRiders?: WeaponRiders;
  armorRiders?: ArmorRiders;
  charges?: ChargeRule;
  powers?: Record<string, ChargeRule>;
  reading?: { ability: "str" | "dex" | "con" | "int" | "wis" | "cha"; amount: number };
  checks?: { bonus?: number; skillBonus?: Partial<Record<(typeof SKILL_IDS)[number], number>>; lockBonus?: number; advantage?: string[]; riders?: ItemCheckRider[] };
  spells?: ItemSpell[];
  attunedBy?: AttunementRule;
  cursed?: boolean;
  carried?: boolean;
};

// Compile-time guard: the checked blocks are the engine's shapes.
const drift: ItemMagic = {} as z.infer<typeof itemMagicSchema>;
const diceDrift: GearDice = {} as z.infer<typeof gearDice>;
void drift;
void diceDrift;

// The item's magic blocks out of a raw data blob, or why not. A legacy
// `charges` of { max, recharge: "dawn" } reads as charges that all come back
// at dawn, which is what the old form meant by it.
export function checkItemMagic(raw: Record<string, unknown>): { magic: ItemMagic } | { error: string } {
  const source = { ...raw };
  const charges = source.charges as Record<string, unknown> | undefined;
  if (charges && typeof charges === "object" && charges.recharge !== undefined && charges.regain === undefined) {
    const { recharge, ...rest } = charges;
    source.charges = /dawn|day|long rest/i.test(String(recharge ?? "")) ? { ...rest, regain: "all" } : rest;
  }
  const picked = Object.fromEntries(
    ["weaponRiders", "armorRiders", "charges", "powers", "reading", "checks", "spells", "attunedBy", "cursed", "carried"]
      .filter((key) => source[key] !== undefined && source[key] !== null)
      .map((key) => [key, source[key]]),
  );
  const parsed = itemMagicSchema.safeParse(picked);
  if (parsed.success) {
    return { magic: parsed.data as ItemMagic };
  }
  const issue = parsed.error.issues[0];
  const where = issue?.path.length ? issue.path.join(".") : "magic";
  return { error: `The item's ${where} ${issue?.message ?? "is not valid"}.` };
}
