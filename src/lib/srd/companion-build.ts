// The choices a companion makes for itself.
//
// A player's character levels through a dialog: the player picks where an
// Ability Score Improvement goes and which spells are learned, and the server
// builds the level from those picks (src/lib/srd/level-up.ts). A companion
// has nobody to ask, so the engine picks for it, here, and then hands the
// picks to the very same builder. That is what keeps a companion's sheet
// legal by construction: nothing in this file writes a sheet, it only names
// choices the rules then judge like anybody's.
//
// Pure: no database. The spells to pick from are handed in.
import type { Ability, AbilityScores, AsiChoice } from "@/lib/schemas/sheet";
import skillsJson from "@/lib/srd/skills.json";
import { ABILITY_SCORE_CAP, applyAsiChoices } from "@/lib/srd/asi";
import {
  cantripCapOf,
  dedupeNames,
  grantedSpellsOf,
  heldSpells,
  maxSpellLevelOf,
  preparedCount,
  spellCapOf,
  spellbookAllowance,
  spellbookOf,
  type CasterView,
} from "@/lib/srd/spell-prep";
import { compareNames, textKey } from "@/lib/language/text-logic";
import { classSpellGrants } from "@/lib/srd/class-spell-grants";
import { mysticArcanumLevels } from "@/lib/srd/mystic-arcanum";
import { spellLevelOf } from "@/lib/srd/spell-lists";

// Where a companion's improvements go: two points to the first score of its
// class's priority that has room for both, and when the best it can do is a
// score of 19, one point there and one to the next score with room. Feats
// are a player's taste; a companion takes the numbers.
export function companionImprovements(
  scores: AbilityScores,
  priority: Ability[],
  count: number,
): AsiChoice[] {
  const choices: AsiChoice[] = [];
  let current = { ...scores };
  for (let taken = 0; taken < count; taken += 1) {
    const roomy = priority.find((ability) => current[ability] <= ABILITY_SCORE_CAP - 2);
    const tight = priority.find((ability) => current[ability] === ABILITY_SCORE_CAP - 1);
    const first = priority.find((ability) => current[ability] < ABILITY_SCORE_CAP);
    let choice: AsiChoice | null = null;
    if (first !== undefined && first === tight) {
      const second = priority.find(
        (ability) => ability !== first && current[ability] < ABILITY_SCORE_CAP,
      );
      choice = second ? { mode: "plus1x2", abilities: [first, second] } : null;
    } else if (roomy !== undefined) {
      choice = { mode: "plus2", ability: roomy };
    }
    if (!choice) {
      // Every score stands at 20: there is nothing left to improve.
      break;
    }
    choices.push(choice);
    current = applyAsiChoices(current, [choice]);
  }
  return choices;
}

const ABILITY_ORDER: Ability[] = ["str", "dex", "con", "int", "wis", "cha"];

// The order a companion's scores matter in, by the shape of its class:
// casters lead with their casting stat, classes that save on Strength fight
// in melee, everyone else is a Dexterity skirmisher. Constitution always
// lands second.
export function abilityPriority(klass: {
  spellAbility?: Ability | null;
  saves: readonly string[];
}): Ability[] {
  const casting = klass.spellAbility;
  if (casting) {
    const rest = ABILITY_ORDER.filter(
      (ability) => ability !== casting && ability !== "con" && ability !== "dex",
    );
    return [casting, "con", "dex", ...rest];
  }
  if (klass.saves.includes("str")) {
    return ["str", "con", "dex", "wis", "cha", "int"];
  }
  return ["dex", "con", "wis", "str", "int", "cha"];
}

// Spells an adventuring ally is glad to have, tried before the rest of a
// class's list. Names the checklist does not carry are simply never offered.
const STAPLES = [
  "Fire Bolt", "Sacred Flame", "Eldritch Blast", "Vicious Mockery", "Produce Flame", "Ray of Frost",
  "Light", "Guidance", "Mage Hand", "Shillelagh", "Minor Illusion", "Spare the Dying",
  "Cure Wounds", "Healing Word", "Bless", "Magic Missile", "Shield", "Guiding Bolt", "Sleep",
  "Faerie Fire", "Hunter's Mark", "Mage Armor", "Burning Hands", "Thunderwave", "Entangle",
  "Shield of Faith", "Hellish Rebuke", "Charm Person", "Detect Magic",
  "Hold Person", "Spiritual Weapon", "Lesser Restoration", "Scorching Ray", "Misty Step",
  "Invisibility", "Moonbeam", "Aid", "Pass without Trace", "Shatter",
  "Fireball", "Revivify", "Counterspell", "Dispel Magic", "Spirit Guardians", "Call Lightning",
  "Haste", "Fly", "Mass Healing Word", "Conjure Animals", "Hypnotic Pattern",
  "Banishment", "Polymorph", "Greater Invisibility", "Death Ward", "Wall of Fire", "Ice Storm",
  "Cone of Cold", "Mass Cure Wounds", "Flame Strike", "Greater Restoration", "Hold Monster",
  "Wall of Force", "Raise Dead",
  "Heal", "Chain Lightning", "Disintegrate", "Sunbeam", "Blade Barrier",
  "Finger of Death", "Resurrection", "Fire Storm", "Teleport", "Regenerate",
  "Sunburst", "Earthquake", "Dominate Monster", "Holy Aura",
  "Meteor Swarm", "Mass Heal", "Power Word Kill", "True Resurrection", "Foresight",
].map(textKey);

// Spells best first: the staples above in their order, then the rest by
// name. The builder's quick build ranks a whole list the same way.
export function preferredSpellOrder<T extends { name: string }>(spells: T[]): T[] {
  const rank = (spell: T) => {
    const index = STAPLES.indexOf(textKey(spell.name));
    return index === -1 ? STAPLES.length : index;
  };
  return [...spells].sort((a, b) => rank(a) - rank(b) || compareNames(a.name, b.name));
}

export type CompanionSpellInput = {
  // The caster's lists as held, at the class's level BEFORE this one; empty
  // lists for a caster being made.
  before: CasterView;
  // The class's level after.
  level: number;
  // The scores after this level's improvements.
  abilities: AbilityScores;
  // True for the first level in the class, and for a companion made whole at
  // a level: a wizard then writes its whole starting book.
  firstLevel: boolean;
  // Cantrips the race gave, known on top of the class's own.
  freeCantrips: number;
  // Spells and cantrips the feats already held teach, by name
  // (feat-spells.ts heldFeatSpellNames): on the lists, never counted
  // against the class's own.
  freeSpells?: string[];
  // The class's list as the save reads it (src/lib/content/index.ts
  // classSpellPool: the checklist, the pack and the table's homebrew).
  candidates: Array<{ name: string; level: number }>;
  // Names somebody asked for (the DM, recruiting). Tried first; one that is
  // off the list or out of reach is passed over.
  wanted?: string[];
};

// The new spells a companion takes with a level: as many cantrips and
// spells as the class's tables have room for, and no more.
export function companionSpellPicks(input: CompanionSpellInput): string[] {
  const after: CasterView = { ...input.before, level: input.level };
  const granted = new Set(grantedSpellsOf(after).map(textKey));
  const fromFeats = new Set((input.freeSpells ?? []).map(textKey));
  const held = new Set(
    [
      ...after.cantrips,
      ...after.known,
      ...after.prepared,
      ...after.pending,
      ...after.spellbook,
    ].map(textKey),
  );
  const top = maxSpellLevelOf(after);
  const wanted = (input.wanted ?? []).map(textKey);
  const open = input.candidates.filter(
    (spell) => !held.has(textKey(spell.name)) && !granted.has(textKey(spell.name)),
  );
  // What was asked for leads, in the order it was asked.
  const ordered = [
    ...wanted.flatMap((name) => open.filter((spell) => textKey(spell.name) === name)),
    ...preferredSpellOrder(open.filter((spell) => !wanted.includes(textKey(spell.name)))),
  ];

  // What a class feature holds on top of the class's counts
  // (src/lib/srd/class-spell-grants.ts): the Book of Shadows' cantrips,
  // Additional Magical Secrets' spells; and beside them a warlock's Mystic
  // Arcanum, one spell of each arcanum level (src/lib/srd/mystic-arcanum.ts).
  const grants = classSpellGrants(after);
  const levelOf = (name: string) =>
    input.candidates.find((spell) => textKey(spell.name) === textKey(name))?.level ?? spellLevelOf(name);
  const arcanumLevels = mysticArcanumLevels({ classId: after.classId, level: input.level });
  const arcanumOpen = arcanumLevels.filter((spellLevel) => !heldSpells(after).some((name) => levelOf(name) === spellLevel));
  const cantripCap = cantripCapOf(after);
  const cantripRoom =
    cantripCap === null
      ? 0
      : Math.max(0, cantripCap + grants.extraCantrips + input.freeCantrips - dedupeNames(after.cantrips).filter((name) => !fromFeats.has(textKey(name))).length);
  const cantrips = ordered.filter((spell) => spell.level === 0).slice(0, cantripRoom);

  let room = 0;
  if (top > 0) {
    if (after.style === "spellbook") {
      room = input.firstLevel
        ? Math.max(0, spellbookAllowance(input.level) - spellbookOf(after).length)
        : 2;
    } else {
      const cap = spellCapOf(after, input.abilities);
      const count =
        after.style === "known"
          ? dedupeNames(heldSpells(after)).filter((name) => !granted.has(textKey(name)) && !fromFeats.has(textKey(name)) && !arcanumLevels.includes(levelOf(name) ?? 0)).length
          : preparedCount(after);
      room = cap ? Math.max(0, cap.count + grants.extraSpells - count) : 0;
    }
  }
  const reachable = ordered.filter((spell) => spell.level >= 1 && spell.level <= top);
  // The arcana first, one of each open level, the asked-for one leading.
  const arcana = arcanumOpen.flatMap((spellLevel) => ordered.find((spell) => spell.level === spellLevel) ?? []);
  const asked = reachable.filter((spell) => wanted.includes(textKey(spell.name))).slice(0, room);
  const rest = reachable.filter((spell) => !asked.includes(spell));
  const spells = [...asked];
  if (room - spells.length <= 2) {
    // A level's worth: the strongest magic the new level reaches.
    const strongest = [...rest].sort((a, b) => b.level - a.level);
    spells.push(...strongest.slice(0, Math.max(0, room - spells.length)));
  } else {
    // A whole list at once: a spell of each level in turn, so the list has
    // something for every slot.
    const byLevel = new Map<number, Array<{ name: string; level: number }>>();
    for (const spell of rest) {
      byLevel.set(spell.level, [...(byLevel.get(spell.level) ?? []), spell]);
    }
    let added = true;
    while (spells.length < room && added) {
      added = false;
      for (let level = 1; level <= top && spells.length < room; level += 1) {
        const next = byLevel.get(level)?.shift();
        if (next) {
          spells.push(next);
          added = true;
        }
      }
    }
  }
  return [...cantrips, ...arcana, ...spells].map((spell) => spell.name);
}

const SRD_SKILLS = skillsJson.skills as Array<{ id: string; name: string; ability: string }>;

// Skills a party calls on most, in that order: what breaks a tie between
// two skills a companion's scores favour equally.
const SKILL_STAPLES = [
  "perception", "stealth", "insight", "athletics", "persuasion", "investigation",
  "survival", "arcana", "acrobatics", "medicine", "deception", "religion",
  "nature", "history", "intimidation", "animal_handling", "sleight_of_hand", "performance",
];

const skillAbility = (skill: string): Ability | null =>
  (SRD_SKILLS.find((entry) => entry.id === skill)?.ability as Ability | undefined) ?? null;

// A skill as the sheet stores it ("animal_handling"), from its id or its
// name as somebody wrote it ("Animal Handling"). Null for no skill.
export function skillIdOf(written: string): string | null {
  const key = textKey(written).replace(/[\s-]+/g, "_");
  return SRD_SKILLS.find((entry) => entry.id === key || textKey(entry.name) === textKey(written))?.id ?? null;
}

// Skills best first for a companion with these scores: the one rolled with
// its higher ability first, the staples above breaking ties.
export function companionSkillOrder(skills: readonly string[], abilities: AbilityScores): string[] {
  const modifier = (skill: string) => {
    const ability = skillAbility(skill);
    return ability ? Math.floor((abilities[ability] - 10) / 2) : -5;
  };
  const staple = (skill: string) => {
    const index = SKILL_STAPLES.indexOf(skill);
    return index === -1 ? SKILL_STAPLES.length : index;
  };
  return [...new Set(skills)].sort((a, b) => modifier(b) - modifier(a) || staple(a) - staple(b));
}

export type CompanionSkillInput = {
  // The class's list and how many it picks from it.
  from: readonly string[];
  count: number;
  abilities: AbilityScores;
  // Skills the background and race already give.
  taken: readonly string[];
  // Skills whoever recruited them named. Tried first; one off the class's
  // list is passed over.
  wanted?: readonly string[];
};

// The class skills a companion picks: the ones asked for that its class
// offers, then the best of the rest for its scores.
export function companionSkillPicks(input: CompanionSkillInput): string[] {
  const taken = new Set(input.taken);
  const open = input.from.filter((skill) => !taken.has(skill));
  const asked = (input.wanted ?? []).flatMap((name) => {
    const id = skillIdOf(name);
    return id && open.includes(id) ? [id] : [];
  });
  return [...new Set([...asked, ...companionSkillOrder(open, input.abilities)])].slice(0, input.count);
}

// The skills a companion doubles with expertise: its best skills it has not
// doubled yet, as many as the class has left to give.
export function companionExpertisePicks(
  skills: readonly string[],
  abilities: AbilityScores,
  held: readonly string[],
  count: number,
): string[] {
  const doubled = new Set(held);
  return companionSkillOrder(skills.filter((skill) => !doubled.has(skill)), abilities).slice(0, Math.max(0, count));
}

// The background a companion grew up in, when nobody named one: the one whose
// skills its scores favour most, the staples breaking ties, then the list's
// own order.
export function companionBackground<T extends { id: string; skills: readonly string[] }>(
  backgrounds: readonly T[],
  abilities: AbilityScores,
): T | null {
  const order = companionSkillOrder(SKILL_STAPLES, abilities);
  const worth = (background: T) =>
    background.skills.reduce((sum, skill) => {
      const ability = skillAbility(skill);
      return sum + (ability ? Math.floor((abilities[ability] - 10) / 2) : 0);
    }, 0);
  const rank = (background: T) =>
    background.skills.reduce((sum, skill) => sum + (order.includes(skill) ? order.indexOf(skill) : order.length), 0);
  let best: T | null = null;
  for (const background of backgrounds) {
    if (!best || worth(background) > worth(best) || (worth(background) === worth(best) && rank(background) < rank(best))) {
      best = background;
    }
  }
  return best;
}
