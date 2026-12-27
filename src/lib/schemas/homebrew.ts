import type { GrowthView } from "@/lib/homebrew/item-growth";
import type { EnhancedSnapshot } from "@/lib/homebrew/enhancement-data";
import { z } from "zod";
import { ITEM_TAGS } from "@/lib/schemas/item-tags";
import type { Sentience } from "@/lib/homebrew/sentience";
import type { HomebrewGearDef } from "@/lib/homebrew/item-data";
import type { ItemMagic } from "@/lib/homebrew/item-magic-schema";
import type { ItemSpell } from "@/lib/srd/item-spells";
import type { AttunementRule } from "@/lib/srd/magic-items";
import { WORN_PLACES } from "@/lib/srd/worn-places";
import type { WhenUsed } from "@/lib/homebrew/when-used";
import type { FeatureAction } from "@/lib/srd/feature-actions";

export const HOMEBREW_KINDS = [
  "spell",
  "feat",
  "item",
  "race",
  "background",
  "archetype",
  "monster",
  "hazard",
  "class",
  // A named list of options a class or a subclass teaches a number of
  // (src/lib/srd/workshop-pools.ts).
  "option_pool",
  // Something laid on an item a character owns, or on the character: a
  // rune, an enchantment, a tattoo (src/lib/homebrew/enhancement-data.ts).
  "enhancement",
  // A language of the author's own (src/lib/homebrew/language-data.ts).
  "language",
] as const;

export type HomebrewKind = (typeof HOMEBREW_KINDS)[number];

// The snapshot of a homebrew item's mechanics that rides on a sheet's
// equipment line (src/lib/homebrew/gear.ts). Loose here because the pure
// normalizers own the shape; this only keeps a hand-edited sheet from
// carrying something that is not an object.
const abilityEnum = z.enum(["str", "dex", "con", "int", "wis", "cha"]);

export const magicItemEffectSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("ac_bonus"), amount: z.number() }),
  z.object({ kind: z.literal("ac_unarmored"), amount: z.number() }),
  z.object({ kind: z.literal("ac_base"), base: z.number() }),
  z.object({ kind: z.literal("save_bonus"), amount: z.number() }),
  z.object({ kind: z.literal("set_ability"), ability: abilityEnum, score: z.number() }),
  z.object({ kind: z.literal("resistance"), types: z.array(z.string()) }),
  z.object({ kind: z.literal("increase_ability"), ability: abilityEnum, amount: z.number(), max: z.number() }),
  z.object({ kind: z.literal("spell_attack_bonus"), amount: z.union([z.number(), z.literal("named")]), classes: z.array(z.string()).optional() }),
  z.object({ kind: z.literal("spell_dc_bonus"), amount: z.number() }),
  z.object({ kind: z.literal("spell_save_advantage") }),
  z.object({ kind: z.literal("immunity"), types: z.array(z.string()) }),
  z.object({ kind: z.literal("condition_immunity"), conditions: z.array(z.string()) }),
  z.object({ kind: z.literal("speed"), mode: z.enum(["fly", "swim", "climb"]), feet: z.union([z.number(), z.literal("walk")]) }),
  z.object({
    kind: z.literal("weapon_rider"),
    weapons: z.array(z.string()),
    ranged: z.boolean().optional(),
    attack: z.number().optional(),
    damage: z.number().optional(),
    proficient: z.boolean().optional(),
    unarmed: z.object({ die: z.string(), damageType: z.string() }).optional(),
  }),
  z.object({ kind: z.literal("situational"), applies: z.enum(["attack", "damage", "save", "check", "ac"]), amount: z.string(), when: z.string() }),
]);

// The same shapes as SrdWeapon and SrdArmor (src/lib/srd/weapons.ts,
// armor.ts), so a snapshot type-checks straight into the engines.
export const gearSnapshotShape = z.object({
  weapon: z
    .object({
      name: z.string(),
      category: z.enum(["simple", "martial", "firearm", "exotic"]),
      kind: z.enum(["melee", "ranged"]),
      damage: z.string(),
      properties: z.array(z.string()).optional(),
      rangeFt: z.number().optional(),
      longRangeFt: z.number().optional(),
      // The SRD weapon it is built on (src/lib/srd/weapons.ts weaponBase).
      base: z.string().optional(),
    })
    .optional(),
  armor: z
    .object({
      name: z.string(),
      category: z.enum(["light", "medium", "heavy", "shield"]),
      baseAc: z.number(),
      dexCap: z.number().optional(),
      strengthRequirement: z.number().optional(),
      stealthDisadvantage: z.boolean().optional(),
      weightLb: z.number(),
    })
    .optional(),
  magic: z
    .object({
      requiresAttunement: z.boolean(),
      effects: z.array(magicItemEffectSchema),
      attunedBy: z.custom<AttunementRule>().optional(),
      carried: z.boolean().optional(),
    })
    .optional(),
  // The rest of an SRD magic item's magic, in magic-gear.ts's words
  // (src/lib/homebrew/item-data.ts HomebrewGearDef): riders, charges, curse.
  def: z.custom<HomebrewGearDef>().optional(),
  checks: z.custom<NonNullable<ItemMagic["checks"]>>().optional(),
  spells: z.custom<ItemSpell[]>().optional(),
  weight: z.number().min(0).optional(),
  // A sentient item's mind (src/lib/homebrew/sentience.ts).
  sentience: z.custom<Sentience>().optional(),
  tags: z.array(z.enum(ITEM_TAGS)).optional(),
  // Where its author said it is worn (src/lib/srd/worn-places.ts).
  wornOn: z.enum(WORN_PLACES).optional(),
  // What it heals when it is used up (src/lib/homebrew/item-data.ts).
  heals: z.string().optional(),
  // The spell a workshop scroll holds (src/lib/srd/scrolls.ts).
  scrollSpell: z.string().optional(),
  // The published item it runs as (src/lib/srd/item-row.ts itemRunsAs).
  runsAs: z.string().optional(),
  // What it does when used (src/lib/homebrew/when-used.ts).
  whenUsed: z.custom<WhenUsed>().optional(),
  // Its actions (src/lib/srd/feature-actions.ts).
  actions: z.custom<FeatureAction[]>().optional(),
  // A growing item's counter and stage, its latest form's look, and how
  // many enhancements it holds (src/lib/homebrew/item-growth.ts,
  // enhancement-data.ts).
  growth: z.custom<GrowthView>().optional(),
  looks: z.string().optional(),
  enhanceSlots: z.number().optional(),
});
export type HomebrewGearSnapshot = z.infer<typeof gearSnapshotShape>;

// What an equipment row's `gear` reads as when it arrives from outside: as
// nothing. The snapshot is the server's to write, rebuilt from the stored
// entry every time a sheet is read (src/lib/db/homebrew.ts
// hydrateHomebrewGear), so a block a client sends is never validated, only
// dropped. The type stays the snapshot's, because that is what a sheet read
// from the database carries.
export const homebrewGearSchema = z
  .unknown()
  .transform((): HomebrewGearSnapshot | undefined => undefined);

// Deliberately permissive at the wire: the route normalizes per kind
// through src/lib/homebrew/gear.ts, which is where a weapon's damage
// expression is refused and an armour's class is clamped. name + desc are
// required; kind-specific fields are what the normalizers read.
// The longest description an entry keeps. Start from copies a published
// entry whole, and the longest of those run past 15,000 characters (the
// Figurine of Wondrous Power, the Warlock); at 8,000 their copies could not
// be saved, nor a class or subclass copied without losing its tail.
export const HOMEBREW_DESC_MAX = 20_000;

export const homebrewDataSchema = z
  .object({
    desc: z.string().trim().max(HOMEBREW_DESC_MAX).default(""),
    // spell hints
    level: z.number().int().min(0).max(9).optional(),
    school: z.string().trim().max(40).optional(),
    // Class ids: an SRD class's ("wizard") or a workshop class's
    // ("homebrew-" and its 36-letter entry id, issue #833), which 40 cut.
    classes: z.array(z.string().trim().max(60)).max(20).optional(),
    ritual: z.boolean().optional(),
    concentration: z.boolean().optional(),
    // item hints
    itemKind: z.enum(["weapon", "armor", "gear", "magic_item"]).optional(),
    // What the item is, for the engines that ask (src/lib/srd/item-tags.ts).
    tags: z.array(z.enum(ITEM_TAGS)).max(12).optional(),
    rarity: z.string().trim().max(40).optional(),
    cost: z.string().trim().max(40).optional(),
    // class/archetype hints
    classSlug: z.string().trim().max(60).optional(),
  })
  .loose();

// The longest name an entry keeps. Whatever names a homebrew spell (a
// subclass's list, an item's or a monster's spells) keeps as many letters,
// so a spell is named whole wherever it is cast from.
export const HOMEBREW_NAME_MAX = 80;

export const createHomebrewSchema = z.object({
  kind: z.enum(HOMEBREW_KINDS),
  name: z.string().trim().min(1).max(HOMEBREW_NAME_MAX),
  data: homebrewDataSchema.default({ desc: "" }),
});

export const patchHomebrewSchema = z.object({
  name: z.string().trim().min(1).max(HOMEBREW_NAME_MAX).optional(),
  data: homebrewDataSchema.optional(),
});

export type CreateHomebrewInput = z.infer<typeof createHomebrewSchema>;

// What an equipment row's `enhanced` reads as when it arrives from outside:
// as nothing, as `gear` does. It is rebuilt from the row's enhancements and
// the table's entries on every read (src/lib/db/homebrew.ts).
export const enhancedSnapshotSchema = z.unknown().transform((): EnhancedSnapshot | undefined => undefined);
