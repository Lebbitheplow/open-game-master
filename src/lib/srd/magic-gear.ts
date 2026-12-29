// Magic weapons and armor as the attack and armor engines read them: the
// mundane item each is built on and the numbers its text adds, from the rows
// scripts/generate-magic-items.mjs writes into magic-items.json (the base
// from the pack row's category, the riders from the authored table in
// scripts/lib/magic-item-riders.mjs).
//
// Kept apart from magic-items.ts, and importing nothing but the tables, so
// the armor engine (armor.ts, which magic-items.ts itself imports) can read it
// without a cycle. Pure: the builder runs it in the browser.

import magicItemsJson from "@/lib/classes/magic-items.json";
import type { Ability } from "@/lib/schemas/abilities";
import { textKey } from "@/lib/language/text-logic";
import { isWorkshopRow, rowName, type RowItem } from "@/lib/srd/item-row";
import { armorSpellings, SRD_ARMOR } from "@/lib/srd/armor-table";
import { SRD_WEAPONS } from "@/lib/srd/weapons";
import { infusionGearDef, replicaOf } from "@/lib/srd/infusions";
import type { CheckAbout } from "@/lib/dm/roll-about";

// Extra dice a magic weapon adds to a hit. `type` "weapon" is the weapon's
// own damage type; `vs` limits it to those creature types, `notVs` keeps it
// from them, `ranged` to a ranged attack.
export type GearDice = {
  dice: string;
  type: string;
  vs?: string[];
  notVs?: string[];
  ranged?: boolean;
};

export type WeaponRiders = {
  bonus?: number;
  bonusVs?: { types: string[]; bonus: number };
  damageType?: string;
  properties?: string[];
  rangeFt?: number;
  longRangeFt?: number;
  // Properties the magic takes away (Repeating Shot "ignores the loading
  // property", src/lib/srd/infusions.ts).
  dropProperties?: string[];
  extra?: GearDice[];
  critExtra?: GearDice[];
  // A save the creature hit makes or falls to a condition (Giant Slayer: a
  // giant's DC 15 Strength save or prone), against these creature types.
  onHit?: GearOnHit[];
  // Sword of Wounding: a hit wounds the creature once per turn
  // (src/lib/dm/sword-wounding.ts).
  wounds?: boolean;
  // Oathbow: its sworn enemy (src/lib/dm/oathbow.ts).
  oath?: boolean;
  // Flame Tongue: `extra` rides only while the blade is lit, a bonus action
  // and its command word (src/lib/dm/kindle-item.ts).
  kindles?: boolean;
  // A creature of these types a hit leaves at this many hit points or fewer
  // is destroyed (src/lib/dm/gear-finish.ts).
  finish?: GearFinish;
};

// SRD 5.1's two maces: on a natural 20 only (Smiting), or on a failed save,
// a success leaving the creature frightened (Disruption).
export type GearFinish = { vs: string[]; hpAtMost: number; onNatural20?: boolean; save?: { ability: Ability; dc: number }; frightens?: boolean };

export type GearOnHit = { vs?: string[]; save: Ability; dc: number; condition: string };

export type ArmorRiders = {
  bonus?: number;
  noStrength?: boolean;
  noStealthPenalty?: boolean;
  proficientAnyway?: boolean;
  critProof?: boolean;
  // Demon Armor: once on, it stays on (src/lib/srd/cursed-items.ts).
  cannotDoff?: boolean;
  // Arrow-Catching Shield: "+2 bonus to AC against ranged attacks" (armor.ts
  // rangedAcBonus).
  rangedAc?: number;
  // How much of the Dexterity modifier a suit of that category lets through
  // while its magic holds (Agile Armor: 3 through medium, 1 through heavy).
  dexCap?: { medium?: number; heavy?: number };
  // Worn as light armor: its training, and the whole Dexterity modifier (the
  // Armored Corset, a breastplate).
  asLight?: boolean;
};

export type ChargeRule = {
  // A number, or dice rolled the first time the item is used (Luck Blade).
  max: number | string;
  // Dice regained at dawn, "all", or absent for an item that never refills.
  regain?: string;
  // Spending the last charge rolls a d20; on a 1 the item is destroyed.
  lastChargeD20?: boolean;
  // The last charge's d20 where a 1 leaves a lesser item in its place, by
  // the name that item goes by (SRD 5.1, Staff of Striking: "On a 1, the
  // staff becomes a nonmagical quarterstaff"; Staff of Power keeps its +2).
  lastChargeBecomes?: string;
  // The last charge's d20 where a 20 brings charges back (SRD 5.1, Staff of
  // Power: "On a 20, the staff regains 1d8+2 charges").
  lastChargeRegain?: string;
  // What comes back returns at dusk, not dawn (SRD 5.1, Robe of Stars:
  // "Daily at dusk, 1d6 removed stars reappear on the robe").
  regainAtDusk?: boolean;
  // The item is gone (or no longer magic) once the last charge is spent.
  spentAway?: boolean;
  // Emptied, the item waits this many days and then holds all its charges
  // again (SRD 5.1, Horn of Valhalla: "Once you use the horn, it can't be
  // used again until 7 days have passed"). The row keeps the minute it
  // emptied (EquipmentItem.emptiedAt).
  regainDays?: number;
  // Spent, it is whole again this many hours later, dawn or not (SRD 5.1,
  // Frost Brand: "This property can be used no more than once per hour";
  // Ring of Djinni Summoning: "it can't be summoned again for 24 hours").
  // The row keeps the minute it emptied (EquipmentItem.emptiedAt; a
  // property's, powersEmptiedAt).
  regainHours?: number;
  // What comes back returns when the owner finishes a long rest, not at dawn
  // (SRD 5.1, Boots of Speed: "the magic ceases to function until you finish
  // a long rest").
  regainOn?: "long_rest";
  // What one count is, in the words the GM is told: a minute of the Boots of
  // Speed's ten, a use of a property's one. A charge otherwise.
  unit?: "minute" | "use" | "card";
  // Using it takes no action ("free": a property that rides a hit, a Luck
  // Blade's luck) or the bonus action (Boots of Speed); an action otherwise.
  activation?: "bonus" | "free";
  // A once-a-day power tracked as one charge: what it does.
  daily?: string;
  // The item may still be used with no charge left, at this percent chance
  // of tearing and not working (SRD 5.1, Wind Fan: "Each time it is used
  // again before then, it has a cumulative 20 percent chance of not working
  // and tearing into useless, nonmagical tatters").
  overuseRisk?: number;
  // The item may still be used with no use left, at a saving throw its user
  // rolls or a level of exhaustion (SRD 5.1, Ring of X-ray Vision: "Whenever
  // you use the ring again before taking a long rest, you must succeed on a
  // DC 15 Constitution saving throw or gain one level of exhaustion").
  overuseSave?: { ability: "str" | "dex" | "con" | "int" | "wis" | "cha"; dc: number };
};

// What an item's own text gives an ability check (scripts/lib/
// magic-item-checks.mjs reads it, src/lib/srd/item-check-riders.ts applies
// it): advantage, disadvantage or a bonus, on checks of these skills or
// abilities (neither: every check), only where the check is about what the
// key names (src/lib/srd/roll-keys.ts). `initiative`: a roll for initiative.
export type ItemCheckRider = {
  skills?: string[];
  abilities?: string[];
  advantage?: true;
  disadvantage?: true;
  bonus?: number;
  initiative?: true;
  about?: CheckAbout;
  creatures?: string[];
  terrains?: string[];
};

export type GearDef = {
  name: string;
  match: string;
  slugs?: string[];
  aliases?: string[];
  requiresAttunement: boolean;
  // Works from the pack ("While it is on your person").
  carried?: boolean;
  checks?: ItemCheckRider[];
  // `any`: the family the SRD's entry names ("any sword", "medium or
  // heavy"), when the item may be built on more than one base; `name` is
  // the one it is built on when nothing says which. `of`: the same as a list,
  // for a content-pack item whose text names no family.
  base?: { kind: "weapon" | "armor"; name: string; any?: string; of?: string[] };
  weapon?: WeaponRiders;
  armor?: ArmorRiders;
  charges?: ChargeRule;
  // Properties that each keep a count of their own, by the name the SRD
  // heads them with (Staff of Thunder and Lightning's Thunderclap, once a
  // dawn). The row holds what is left of each (EquipmentItem.powerCharges).
  powers?: Record<string, ChargeRule>;
  // A book whose study raises a score and its maximum (SRD 5.1, Manual of
  // Bodily Health: "your Constitution score increases by 2, as does your
  // maximum for that score"); src/lib/srd/studied-books.ts.
  reading?: { ability: Ability; amount: number };
  // Attuning curses the wearer: the attunement holds until remove curse.
  cursed?: boolean;
  // It works by a command word spoken aloud (src/lib/dm/command-word.ts).
  spoken?: boolean;
};

const ROWS = (magicItemsJson as { items: GearDef[] }).items;

const byKey = new Map<string, GearDef>();
const bySlug = new Map<string, GearDef>();
for (const row of ROWS) {
  for (const name of [row.name, ...(row.aliases ?? [])]) {
    const key = textKey(name);
    if (!byKey.has(key)) {
      byKey.set(key, row);
    }
  }
  for (const slug of row.slugs ?? []) {
    bySlug.set(slug, row);
  }
}

function exact(name: string): GearDef | null {
  const bare = name.trim().replace(/^\+\d\s+/, "");
  return byKey.get(textKey(bare)) ?? byKey.get(textKey(bare.replace(/\s*\([^()]*\)\s*$/, ""))) ?? null;
}

// The bases each family of the SRD's entries allows (SRD 5.1, Magic Items:
// "Weapon (any sword)", "Armor (medium or heavy, but not hide)"). Swords are
// the weapons a sword's name says, the rapier and the scimitar; the setting
// weapons and armor are no SRD base. The pack prints two families short of
// the SRD's text: Adamantine and Mithral Armor drop "but not hide", and
// Armor of Resistance is "light, medium, or heavy", not "light".
const SWORDS = ["Greatsword", "Longsword", "Rapier", "Scimitar", "Shortsword"];
const AXES = ["Battleaxe", "Greataxe", "Handaxe"];
const SRD_WEAPON_NAMES = () => SRD_WEAPONS.filter((weapon) => weapon.category === "simple" || weapon.category === "martial").map((weapon) => weapon.name);
const SUITS = (keep: (armor: (typeof SRD_ARMOR)[number]) => boolean) =>
  SRD_ARMOR.filter((armor) => !armor.genres && armor.category !== "shield" && keep(armor)).map((armor) => armor.name);
const FAMILY_BASES: Record<string, () => string[]> = {
  any: SRD_WEAPON_NAMES,
  "any sword": () => SWORDS,
  "any sword that deals slashing damage": () => ["Greatsword", "Longsword", "Scimitar"],
  "any axe": () => AXES,
  "any axe or sword": () => [...AXES, ...SWORDS],
  "shortbow or longbow": () => ["Shortbow", "Longbow"],
  "medium or heavy": () => SUITS((armor) => armor.category !== "light" && armor.name !== "Hide"),
  light: () => SUITS(() => true),
};

// A magic weapon or armor named with the mundane item it is built on, in the
// SRD's own composite forms: the row's family word at either end replaced by
// the base ("Vicious Rapier", "Mithral Half Plate", "Chain Mail of Fire
// Resistance", "Vorpal Scimitar"), the base after the row ("Flame Tongue
// Scimitar") or in brackets ("Frost Brand (Greatsword)"); a suit in the ways
// the armor table writes it ("Plate Armor of Fire Resistance"). Each is an exact pair of
// listed names, keyed by textKey to the row built on that base, for the rows
// whose entry lets the base vary and only the bases its family allows: a
// Dagger of Venom is a dagger and nothing else. A table in another language
// names it by this English composite in srdName. Built on first use, since
// the weapon table's module reads this one.
type CompositeGear = { name: string; def: GearDef };

const FAMILY_WORDS = new Set(["weapon", "armor", "sword", "axe"]);
// The same in the content pack's names: "Buzzing Blade" is a "Buzzing
// Longsword", "Bow of Accuracy" a "Longbow of Accuracy".
const PACK_FAMILY_WORDS = new Set([...FAMILY_WORDS, "blade", "hammer", "bow", "crossbow", "suit", "hide"]);
let byComposite: Map<string, CompositeGear> | null = null;

function composites(): Map<string, CompositeGear> {
  if (byComposite) {
    return byComposite;
  }
  byComposite = new Map();
  for (const row of ROWS) {
    // The "Weapon, +1, +2, or +3" family is no one item to build on a base.
    const bases = row.base?.of ?? (row.base?.any ? FAMILY_BASES[row.base.any]?.() : undefined);
    if (!row.base || !bases || /\+\d/.test(row.name)) {
      continue;
    }
    const swaps = row.base.of ? PACK_FAMILY_WORDS : FAMILY_WORDS;
    const kind = row.base.kind;
    for (const name of [row.name, ...(row.aliases ?? [])]) {
      const words = name.split(" ");
      for (const base of bases) {
        const def = { ...row, base: { kind, name: base } };
        for (const spelled of kind === "armor" ? armorSpellings(base) : [base]) {
          const swapped = [0, words.length - 1]
            .filter((at) => swaps.has(textKey(words[at])))
            .map((at) => words.map((word, index) => (index === at ? spelled : word)).join(" "));
          for (const composite of [...swapped, `${name} ${spelled}`, `${name} (${spelled})`]) {
            const key = textKey(composite);
            if (!byKey.has(key) && !byComposite.has(key)) {
              byComposite.set(key, { name: composite, def });
            }
          }
        }
      }
    }
  }
  return byComposite;
}

// The composite a name is, whole: "Flame Tongue Scimitar" is the Flame Tongue
// built on a scimitar.
export function compositeGearNamed(name: string): CompositeGear | null {
  return composites().get(textKey(name)) ?? null;
}

// Whether an item that may be several weapons or suits leaves unsaid which it
// is: the engines then run it as the one its row names first, and the GM is
// told so (src/lib/dm/item-summary.ts).
export function baseUnsaid(item: RowItem, def: GearDef): boolean {
  return Boolean(def.base?.any || def.base?.of) && !isWorkshopRow(item) && !item.infusion && compositeGearNamed(rowName(item)) === null;
}

// The magic item a sheet row is, by its row (src/lib/srd/item-row.ts): a
// row of the table by its slug or its whole name, else a composite, whose
// entry comes back built on the base it names. A name that holds a row's
// among other words is none: a "Longsword of Warning" the table does not
// know stays a longsword.
export function gearDefFor(item: RowItem): GearDef | null {
  // An artificer's infusion makes the row what it says, whatever the row is
  // named (src/lib/srd/infusions.ts): a replica is the replicated item's row.
  const replica = replicaOf(item);
  if (replica) {
    return lookUp(replica, null);
  }
  const infused = infusionGearDef(item);
  if (infused) {
    return infused;
  }
  // A workshop entry's line runs as its own block (gearDefOfRow), never as a
  // table row it shares a name with (isWorkshopRow).
  return isWorkshopRow(item) ? null : lookUp(rowName(item), item.slug);
}

// The same for a name nobody carries: an attack's weapon, a catalog entry.
export function gearDefNamed(name: string): GearDef | null {
  return lookUp(name, null);
}

// The slug first, then the composite, whose base in brackets is no note
// ("Frost Brand (Greatsword)"), then the row by its whole name. A slug names
// the entry and a composite the entry on its base, so a row with both ("Agile
// Half Plate" from agile-armor) is the suit its name says.
function lookUp(name: string, slug: string | null | undefined): GearDef | null {
  const known = slug ? bySlug.get(slug.trim().toLowerCase()) : undefined;
  const built = compositeGearNamed(name)?.def;
  if (known) {
    return built && built.name === known.name ? built : known;
  }
  return built ?? exact(name);
}

// Whether the riders of this row count for the one holding it: an item that
// asks for attunement gives its magic only to someone attuned. The base item
// is a weapon or a suit either way.
export function gearRidersActive(def: GearDef, item: { attuned?: boolean }): boolean {
  return !def.requiresAttunement || item.attuned === true;
}

// The riders of a blade that may be unlit: a Flame Tongue's fire only while it
// burns (src/lib/dm/kindle-item.ts).
export function burningRiders(riders: WeaponRiders, ablaze: boolean | undefined): WeaponRiders {
  return riders.kindles && !ablaze ? { ...riders, extra: undefined } : riders;
}

export function withoutFlames<T extends { ablaze?: true }>(row: T): T {
  const { ablaze: _ablaze, ...rest } = row;
  void _ablaze;
  return rest as T;
}

// The row a carried equipment line runs as: its own workshop block when it
// carries one (src/lib/homebrew/item-data.ts snapshots it onto the line),
// else the table's row for its name. Every engine that asks what a carried
// item's magic is asks here, so a homebrew Flame Tongue burns like the SRD's.
type RowGear = { def?: Omit<GearDef, "name" | "match"> };

export function gearDefOfRow(item: RowItem & { gear?: unknown; enhanced?: unknown }): GearDef | null {
  const def = ownGearDef(item);
  // The weapon magic an enhancement laid on it adds to whatever it was
  // (src/lib/homebrew/enhancement-data.ts); a plain weapon is given its
  // def where its base is known (src/lib/dm/gear-attack.ts).
  const added = (item.enhanced as { weaponRiders?: WeaponRiders } | undefined)?.weaponRiders;
  return def && added && def.base?.kind !== "armor" ? { ...def, weapon: mergeWeaponRiders(def.weapon, added) } : def;
}

function ownGearDef(item: RowItem & { gear?: unknown }): GearDef | null {
  const own = (item.gear as RowGear | undefined)?.def;
  if (item.infusion) {
    return gearDefFor(item);
  }
  if (own && typeof own === "object") {
    return { ...own, name: item.name, match: `homebrew ${textKey(item.name)}` };
  }
  return gearDefFor(item);
}

// Two weapon rider blocks as one: the greater bonus holds (a +1 blade grown
// into a +2 is +2, and a +1 rune on a +2 sword leaves it +2, as magic
// bonuses of one kind do not stack), dice and saves on a hit add up. A growing item's
// stages and an item's enhancements fold their riders in with it
// (src/lib/homebrew/item-growth.ts, enhancement-data.ts).
export function mergeWeaponRiders(base: WeaponRiders | undefined, added: WeaponRiders): WeaponRiders {
  const out: WeaponRiders = { ...(base ?? {}), ...added };
  if (base?.bonus && added.bonus) out.bonus = Math.max(base.bonus, added.bonus);
  for (const key of ["extra", "critExtra", "onHit"] as const) {
    const joined = [...(base?.[key] ?? []), ...(added[key] ?? [])];
    if (joined.length) (out as Record<string, unknown>)[key] = joined.slice(0, 8);
  }
  if (base?.properties || added.properties) out.properties = [...new Set([...(base?.properties ?? []), ...(added.properties ?? [])])];
  return out;
}
