// What a worn magic item does to an ability check. magic-items.ts carries the
// AC, save, score and resistance riders; the SRD items whose numbers ride
// checks are listed here, authored from their SRD 5.1 text, and every other
// item's come from its own text in the content pack (magic-items.json
// `checks`, scripts/lib/magic-item-checks.mjs). Read by the roll resolver
// (src/lib/dm/rolls.ts) and the passive scores.
//
// The same rules as the other riders: the item is worn (or, where its text
// says so, carried), attuned if it asks for attunement, and a second copy
// adds nothing.

import { countsAsWorn } from "@/lib/srd/wear-slots";
import { textKey } from "@/lib/language/text-logic";
import { isWorkshopRow, rowName, type RowItem } from "@/lib/srd/item-row";
import { keyFits, type RollKey } from "@/lib/srd/roll-keys";
import { gearDefFor, gearDefNamed, type ItemCheckRider } from "@/lib/srd/magic-gear";
import { SRD_SKILLS } from "@/lib/srd/skill-labels";

type Skill = string;

type CheckRiderRow = {
  names: string[];
  requiresAttunement: boolean;
  // Works from the pack ("while this polished agate is on your person").
  carried?: boolean;
  // Added to every ability check (Stone of Good Luck).
  bonus?: number;
  // Added to checks of these skills (Gloves of Thievery: Sleight of Hand).
  skillBonus?: Record<Skill, number>;
  // Added to a Dexterity check made to pick a lock (the check's about
  // 'locks', src/lib/dm/roll-about.ts), with thieves' tools or without.
  lockBonus?: number;
  // Advantage on checks of these skills. The SRD's narrower wording ("that
  // rely on sight", "to move silently") is the ordinary use of the skill,
  // which is how the table reads it.
  advantage?: Skill[];
  // The pack's riders, each keyed to the check it rides (ItemCheckRider),
  // and the item's name for the notes of the ones a check takes.
  riders?: ItemCheckRider[];
  label?: string;
  effect: string;
};

const ROWS: CheckRiderRow[] = [
  {
    names: ["stone of good luck", "luckstone", "stone of good luck (luckstone)"],
    requiresAttunement: true,
    carried: true,
    bonus: 1,
    effect: "Stone of Good Luck: +1 to ability checks",
  },
  {
    names: ["cloak of elvenkind"],
    requiresAttunement: true,
    advantage: ["stealth"],
    effect: "Cloak of Elvenkind: advantage on Stealth checks",
  },
  {
    names: ["boots of elvenkind"],
    requiresAttunement: false,
    advantage: ["stealth"],
    effect: "Boots of Elvenkind: advantage on Stealth checks to move silently",
  },
  {
    names: ["eyes of the eagle"],
    requiresAttunement: true,
    advantage: ["perception"],
    effect: "Eyes of the Eagle: advantage on Perception checks that rely on sight",
  },
  {
    names: ["robe of eyes"],
    requiresAttunement: true,
    advantage: ["perception"],
    effect: "Robe of Eyes: advantage on Perception checks that rely on sight",
  },
  {
    names: ["eyes of minute seeing"],
    requiresAttunement: false,
    advantage: ["investigation"],
    effect: "Eyes of Minute Seeing: advantage on Investigation checks that rely on sight",
  },
  {
    names: ["gloves of thievery"],
    requiresAttunement: false,
    skillBonus: { sleight_of_hand: 5 },
    lockBonus: 5,
    effect: "Gloves of Thievery: +5 to Sleight of Hand checks and Dexterity checks to pick locks",
  },
];

const keyOf = (name: string) => textKey(name.trim().replace(/^\+\d\s+/, ""));

type NamedRiders = {
  bonus?: number;
  skillBonus?: Record<string, number>;
  lockBonus?: number;
  advantage?: string[];
  // The riders the fields above cannot hold (a key, a disadvantage, an
  // ability's checks, initiative).
  riders?: ItemCheckRider[];
  requiresAttunement: boolean;
  carried: boolean;
};

// What a carried item adds to checks, by its row (src/lib/srd/item-row.ts).
// A workshop entry's are its own block's (homebrewRow), never the published
// row's: a Gloves of Thievery copy whose author cleared its checks adds none.
export function checkRidersOf(item: RowItem): NamedRiders | null {
  return isWorkshopRow(item) ? null : checkRidersNamed(rowName(item));
}

// What a published item adds to checks, in the workshop's words, for a copy
// to start from (src/lib/workshop/catalog-mechanics.ts): the hand table's
// row, else the pack's riders, the ones the workshop's fields hold in those
// fields (a bonus to every check, a bonus to or advantage on a skill's) and
// the rest as riders, so the copy works as the published item does.
export function checkRidersNamed(name: string): NamedRiders | null {
  const pack = rowFor(name) ? null : packRow(name, gearDefNamed(name));
  if (pack) {
    return packNamed(pack);
  }
  const row = rowFor(name);
  if (!row) {
    return null;
  }
  return {
    requiresAttunement: row.requiresAttunement,
    carried: row.carried === true,
    ...(row.bonus ? { bonus: row.bonus } : {}),
    ...(row.skillBonus ? { skillBonus: row.skillBonus } : {}),
    // The gloves' lock: a copy kept their Sleight of Hand +5 alone.
    ...(row.lockBonus ? { lockBonus: row.lockBonus } : {}),
    ...(row.advantage?.length ? { advantage: row.advantage } : {}),
  };
}

function rowFor(name: string): CheckRiderRow | null {
  const key = keyOf(name);
  const bare = keyOf(name.replace(/\s*\([^()]*\)\s*$/, ""));
  return ROWS.find((row) => row.names.some((entry) => textKey(entry) === key || textKey(entry) === bare)) ?? null;
}

// A pack item's riders as a row of this table: every rider in `riders`,
// which is what a check reads.
function packRow(name: string, def: ReturnType<typeof gearDefNamed>): CheckRiderRow | null {
  const riders = def?.checks;
  if (!def || !riders?.length) {
    return null;
  }
  return {
    names: [keyOf(def.name)],
    requiresAttunement: def.requiresAttunement,
    ...(def.carried ? { carried: true } : {}),
    riders,
    label: name,
    effect: `${name}: ${riders.map(riderWords).join("; ")}`,
  };
}

// A pack row in the workshop's words: a plain rider (a bonus or an
// advantage on a skill, or a bonus to every check, with no key) in the
// fields the item form edits, and the rest as riders.
function packNamed(row: CheckRiderRow): NamedRiders {
  const riders = row.riders ?? [];
  const isPlain = (rider: ItemCheckRider) =>
    !rider.about && !rider.creatures && !rider.terrains && !rider.initiative && !rider.abilities && !rider.disadvantage && (rider.skills ? Boolean(rider.advantage) !== Boolean(rider.bonus) : Boolean(rider.bonus) && !rider.advantage);
  const plain = riders.filter(isPlain);
  const rest = riders.filter((rider) => !isPlain(rider));
  const bonus = plain.find((rider) => !rider.skills)?.bonus;
  const skillBonus = Object.fromEntries(plain.flatMap((rider) => (rider.bonus && rider.skills ? rider.skills.map((skill) => [skill, rider.bonus as number]) : [])));
  const advantage = [...new Set(plain.flatMap((rider) => (rider.advantage ? (rider.skills ?? []) : [])))];
  return {
    requiresAttunement: row.requiresAttunement,
    carried: row.carried === true,
    ...(bonus ? { bonus } : {}),
    ...(Object.keys(skillBonus).length ? { skillBonus } : {}),
    ...(advantage.length ? { advantage } : {}),
    ...(rest.length ? { riders: rest } : {}),
  };
}

const ABILITY_WORDS: Record<string, string> = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };
const skillWords = (skill: string) => SRD_SKILLS.find((entry) => entry.id === skill)?.name ?? skill;

// One rider in the words the roll's notes use: "advantage on Persuasion
// checks with humanoid or fey".
function riderWords(rider: ItemCheckRider): string {
  const gives = rider.advantage ? "advantage on" : rider.disadvantage ? "disadvantage on" : `${(rider.bonus ?? 0) >= 0 ? "+" : ""}${rider.bonus} to`;
  if (rider.initiative) {
    return `${gives} initiative`;
  }
  const what = rider.skills?.length
    ? `${rider.skills.map(skillWords).join(", ")} checks`
    : rider.abilities?.length
      ? `${rider.abilities.map((ability) => ABILITY_WORDS[ability] ?? ability).join(", ")} checks`
      : "ability checks";
  const keys = [
    rider.about ? `about ${rider.about.replace(/_/g, " ")}` : "",
    rider.creatures?.length ? `with ${rider.creatures.join(" or ")}` : "",
    rider.terrains?.length ? `in ${rider.terrains.join(" or ")} terrain` : "",
  ].filter(Boolean);
  return [gives, what, ...keys].join(" ");
}

// A rider as the roll key it rides (src/lib/srd/roll-keys.ts).
function riderKey(rider: ItemCheckRider): RollKey {
  return {
    roll: "check",
    ...(rider.skills ? { skills: rider.skills } : {}),
    ...(rider.abilities ? { abilities: rider.abilities } : {}),
    ...(rider.about ? { about: rider.about } : {}),
    ...(rider.creatures ? { creatures: rider.creatures } : {}),
    ...(rider.terrains ? { terrains: rider.terrains } : {}),
  };
}

type CarriedItem = { name: string; srdName?: string; equipped?: boolean; attuned?: boolean; gear?: unknown };

type RowGear = {
  checks?: { bonus?: number; skillBonus?: Record<string, number>; lockBonus?: number; advantage?: string[]; riders?: ItemCheckRider[] };
  magic?: { requiresAttunement?: boolean; carried?: boolean };
};

// A workshop item's own check riders, as a row of this table: what it adds
// to checks rides on its line (src/lib/homebrew/item-data.ts).
function homebrewRow(item: CarriedItem): CheckRiderRow | null {
  const gear = item.gear as RowGear | undefined;
  const checks = gear?.checks;
  if (!checks) {
    return null;
  }
  const bits = [
    checks.bonus ? `${checks.bonus >= 0 ? "+" : ""}${checks.bonus} to ability checks` : "",
    ...Object.entries(checks.skillBonus ?? {}).map(([skill, bonus]) => `${bonus >= 0 ? "+" : ""}${bonus} to ${skill.replace(/_/g, " ")} checks`),
    checks.lockBonus ? `${checks.lockBonus >= 0 ? "+" : ""}${checks.lockBonus} to Dexterity checks to pick locks` : "",
    checks.advantage?.length ? `advantage on ${checks.advantage.map((skill) => skill.replace(/_/g, " ")).join(", ")} checks` : "",
  ].filter(Boolean);
  return {
    names: [keyOf(item.name)],
    requiresAttunement: gear?.magic?.requiresAttunement === true,
    ...(gear?.magic?.carried ? { carried: true } : {}),
    ...(checks.bonus ? { bonus: checks.bonus } : {}),
    ...(checks.skillBonus ? { skillBonus: checks.skillBonus } : {}),
    ...(checks.lockBonus ? { lockBonus: checks.lockBonus } : {}),
    ...(checks.advantage?.length ? { advantage: checks.advantage } : {}),
    ...(checks.riders?.length ? { riders: checks.riders, label: item.name } : {}),
    effect: `${item.name}: ${bits.join("; ")}`,
  };
}

export type ItemCheckRiders = {
  bonus: number;
  advantage: boolean;
  disadvantage: boolean;
  notes: string[];
};

// What a check is, as the riders read it: its ability, and the fixed choices
// it names (src/lib/dm/roll-about.ts). `initiative`: a roll for initiative,
// which is a Dexterity check.
export type ItemCheck = { ability?: string; about?: string; creature?: string; terrain?: string; initiative?: boolean };

// The rows of the items that count on this character, each once: worn, and
// in a place that lets it count (a second cloak's advantage is not a first
// cloak's, src/lib/srd/wear-slots.ts), attuned where it asks for it.
function countingRows(equipment: CarriedItem[] | undefined): CheckRiderRow[] {
  const rows: CheckRiderRow[] = [];
  for (const item of equipment ?? []) {
    const row = homebrewRow(item) ?? (isWorkshopRow(item) ? null : (rowFor(rowName(item)) ?? packRow(item.name, gearDefFor(item))));
    // A pack row is one item whatever the line calls it ("Glazed Blade
    // (spare)").
    if (!row || rows.includes(row) || rows.some((seen) => seen.names[0] === row.names[0] && (seen.effect === row.effect || Boolean(seen.riders && row.riders)))) {
      continue;
    }
    if (!row.carried && !countsAsWorn(item, equipment ?? [])) {
      continue;
    }
    if (row.requiresAttunement && !item.attuned) {
      continue;
    }
    rows.push(row);
  }
  return rows;
}

// What a worn item reads from a check's call, as a roll key: the gloves'
// lock bonus rides a raw Dexterity check (a thieves' tools check) about
// 'locks', so an AI GM's call that leaves `about` unnamed is asked for it
// (src/lib/dm/roll-feature-riders.ts unnamedTraitFields) and GAME STATE
// names it. `rawCheck`: a skill check is never asked (Sleight of Hand takes
// the +5 already).
// A pack item's keyed rider reads the same fields: a Glazed Blade's
// Persuasion asks which creature the check is with.
export function itemCheckKeys(equipment: CarriedItem[] | undefined): Array<RollKey & { rawCheck?: true }> {
  const rows = countingRows(equipment);
  return [
    ...(rows.some((row) => row.lockBonus) ? [{ roll: "check" as const, abilities: ["dex"], about: "locks" as const, rawCheck: true as const }] : []),
    ...rows.flatMap((row) => (row.riders ?? []).filter((rider) => !rider.initiative && (rider.about || rider.creatures || rider.terrains)).map(riderKey)),
  ];
}

// The riders the character's items put on one check. `skill` is the skill
// id for a skill check, absent for a raw ability check (which still takes the
// flat bonus of a Stone of Good Luck). `check`: the check's ability and what
// it is about, for a rider keyed to them (the gloves on a lock).
export function itemCheckRiders(
  equipment: CarriedItem[] | undefined,
  skill?: string,
  check: ItemCheck = {},
): ItemCheckRiders {
  const out: ItemCheckRiders = { bonus: 0, advantage: false, disadvantage: false, notes: [] };
  const picksLock = check.ability === "dex" && check.about === "locks";
  const keyed = { roll: "check" as const, skill, ability: check.initiative ? "dex" : check.ability, about: check.about, creature: check.creature, terrain: check.terrain };
  for (const row of countingRows(equipment)) {
    if (row.riders) {
      // A pack item's: each rider that fits, and of its bonuses the largest
      // (one item's "+5 to climb or swim" is one bonus on a climb).
      const fits = row.riders.filter((rider) => (check.initiative ? rider.initiative || (!rider.skills && keyFits(riderKey(rider), keyed)) : !rider.initiative && keyFits(riderKey(rider), keyed)));
      if (fits.length) {
        out.bonus += Math.max(0, ...fits.map((rider) => rider.bonus ?? 0)) + Math.min(0, ...fits.map((rider) => rider.bonus ?? 0));
        out.advantage ||= fits.some((rider) => rider.advantage);
        out.disadvantage ||= fits.some((rider) => rider.disadvantage);
        out.notes.push(`${row.label}: ${fits.map(riderWords).join("; ")}`);
      }
    }
    // A workshop item's own fields, beside any riders its copy kept.
    let applies = false;
    if (row.bonus) {
      out.bonus += row.bonus;
      applies = true;
    }
    // "+5 bonus to Dexterity (Sleight of Hand) checks and Dexterity checks
    // made to pick locks" (SRD 5.1, Gloves of Thievery): one bonus, so a
    // Sleight of Hand check that picks a lock takes it once.
    const skillPart = skill ? row.skillBonus?.[skill] ?? 0 : 0;
    const lockPart = picksLock ? row.lockBonus ?? 0 : 0;
    if (skillPart || lockPart) {
      out.bonus += Math.max(skillPart, lockPart);
      applies = true;
    }
    if (skill && row.advantage?.includes(skill)) {
      out.advantage = true;
      applies = true;
    }
    if (applies) {
      out.notes.push(row.effect);
    }
  }
  return out;
}
