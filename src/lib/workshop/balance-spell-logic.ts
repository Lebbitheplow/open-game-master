import { averageOf } from "@/lib/srd/odds";
import { normalizeSpellMech } from "@/lib/homebrew/gear";
import { mechSpellDamage } from "@/lib/srd/spell-dice";
import { areaOf, durationRounds } from "@/lib/srd/spell-mechanics";
import { baseHealingDice, conditionAppliedFor, saveAbilityFor, attackKindFor, halfOnSaveFor } from "@/lib/srd/spell-scaling";
import { rangeFrom } from "@/lib/srd/spell-facts";
import type { SpellMech } from "@/lib/srd/spell-mech-types";
import { translate } from "@/lib/messages-logic";
import {
  barFor,
  fitLinear,
  predict,
  shareOf,
  shown,
  spreadOf,
  verdictOf,
  type BalanceAdvice,
  type BalanceFactor,
  type LinearFit,
  type Spread,
} from "@/lib/workshop/balance-stats-logic";

// The balance advisor for a workshop spell: what it does, part by part,
// against the SRD 5.1 spells of its level, in the same "every part shown"
// way the bestiary works out a creature's challenge rating
// (src/lib/bestiary/derive-cr.ts). Advice only: nothing here refuses a
// spell or holds up a save, and an author is free to disagree.
//
// The parts are the ones the table resolves (src/lib/workshop/spell-preview.ts
// reads the same block): damage on one target, how many creatures one
// casting reaches, range, how long it lasts, concentration, a save or an
// attack roll, and the conditions it lays. Each is compared with the SRD
// spells of its level, and a line through the SRD's damage and healing
// spells (balance-stats-logic.ts fitLinear) says what level the parts
// together read as, and how far each part pushed that read.
//
// The comparison sets come from src/lib/workshop/balance-baselines.json,
// built from the content pack's SRD 5.1 rows by
// scripts/build-balance-baselines.mjs, so the editor never asks the
// server and works the same without the pack. Pure.

type Data = Record<string, unknown>;
type T = (key: string, vars?: Record<string, string | number>) => string;
const enT: T = (key, vars) => translate("en", key, vars);

export type SpellKind = "damage" | "control" | "heal" | "other";

// What the advisor reads off a spell.
export type SpellRead = {
  level: number;
  kind: SpellKind;
  // Average damage on one creature that fails its save or is hit, at the
  // spell's own level (a cantrip at a 1st-level caster's).
  damage: number | null;
  // Average healing on one creature.
  heal: number | null;
  // How many creatures one casting is expected to reach.
  targets: number;
  rangeFeet: number | null;
  // Rounds it lasts; 0 for instantaneous.
  rounds: number;
  concentration: boolean;
  resolve: "save" | "attack" | "auto" | "none";
  conditions: string[];
  // A concentration spell whose effect comes back each turn at no slot
  // (Moonbeam, Call Lightning).
  repeats: boolean;
  // The share of creatures it lands on (a save failed, an attack hit).
  lands: number;
  // What its conditions are worth on one creature, in damage spared.
  conditionWorth: number;
  // Only some kinds of creature can be its target (Hold Person: humanoids).
  restricted: boolean;
};

// How many creatures an area catches, by its shape and size: a cone of 10
// feet a step, a cube or a sphere's radius of 5, a line of 30. These are
// the usual counts a table assumes for an area (numbers only), capped at
// the most a fight fields.
const AREA_CAP = 8;
export function areaTargets(shape: string | null, feet: number): number {
  if (feet <= 0) return 1;
  const raw = shape === "cone" ? feet / 10 : shape === "line" ? feet / 30 : shape === "cube" ? feet / 5 : feet / 5;
  return Math.max(1, Math.min(AREA_CAP, Math.ceil(raw)));
}

const SHAPE_WORD = /\b(cone|cube|sphere|line|cylinder|square|radius|emanation)\b/i;

// What a condition is worth on one creature, in damage the party is spared
// (a creature that cannot act for a round does no harm in it). Priced so
// that Hold Person reads as a 2nd-level spell and Command as a 1st.
const CONDITION_WORTH: Record<string, number> = {
  paralyzed: 26, stunned: 26, petrified: 30, unconscious: 22, incapacitated: 18,
  restrained: 12, blinded: 11, frightened: 10, charmed: 10, grappled: 5,
  poisoned: 5, prone: 4, deafened: 2, exhaustion: 8,
};

// The share of creatures a casting lands on: a save is failed a little over
// half the time by the creatures a spell of its level meets, an attack hits
// two times in three, and a spell with neither always lands.
function landShare(resolve: SpellRead["resolve"], half: boolean): number {
  if (resolve === "save") return half ? 0.78 : 0.55;
  if (resolve === "attack") return 0.65;
  return 1;
}

function rangeFeetOf(text: unknown): number | null {
  const range = rangeFrom(text);
  switch (range.kind) {
    case "feet":
      return range.feet;
    case "self":
      return 0;
    case "touch":
      return 5;
    case "sight":
      return 300;
    case "unlimited":
      return 5280;
    default:
      return null;
  }
}

// The caster level a spell is weighed at: the first one that casts it.
const casterLevelFor = (level: number) => (level <= 0 ? 1 : level * 2 - 1);

export function readSpell(data: Data): SpellRead {
  const level = typeof data.level === "number" ? Math.max(0, Math.min(9, Math.round(data.level))) : 1;
  const desc = String(data.desc ?? "");
  const mech: SpellMech | null = normalizeSpellMech(data.mech, level);
  const rolled = mechSpellDamage({
    spell: String(data.runsAs ?? ""),
    mech,
    spellLevel: level,
    casterLevel: casterLevelFor(level),
    desc,
    higherLevel: String(data.higher_level ?? ""),
  });
  const noDamage = Boolean(mech?.noDamage || mech?.resolution === "utility" || mech?.resolution === "summon" || mech?.resolution === "buff" || mech?.resolution === "heal");
  const attacks = Math.max(1, mech?.attacks?.count ?? 1);
  const repeats = Boolean(mech?.repeat);
  let damage = !noDamage && rolled?.dice ? averageOf(rolled.dice) * (mech?.attacks ? attacks : 1) : null;
  // A pool of hit points (Sleep, Color Spray) takes that many creatures'
  // worth of hit points out of the fight with no save.
  const pool = mech?.hitPointPool ? averageOf(mech.hitPointPool.dice) : null;
  if (damage !== null && damage <= 0) damage = null;
  const healDice = mech?.healing ? String(mech.healing.flat) : (mech?.resolution === "heal" || (!mech && !damage)) ? baseHealingDice(desc) : null;
  const heal = mech?.resolution === "heal" || mech?.healing || mech?.healPool ? (mech?.healPool ?? (healDice ? averageOf(healDice) : null)) : !mech && !damage && healDice ? averageOf(healDice) : null;

  const save = mech?.save ?? saveAbilityFor(desc);
  const resolve: SpellRead["resolve"] =
    mech?.resolution === "attack" || (!mech && attackKindFor(desc))
      ? "attack"
      : mech?.resolution === "save" || (save && (mech?.resolution ?? "save") === "save")
        ? "save"
        : mech?.resolution === "auto" || mech?.darts
          ? "auto"
          : damage !== null || pool !== null
            ? "auto"
            : "none";
  const half = mech ? Boolean(mech.halfOnSave) : halfOnSaveFor(desc);

  const conditions = [
    ...new Set(
      [mech?.condition?.name, ...(mech?.condition?.also ?? []), mech?.hitPointPool?.condition, !mech ? conditionAppliedFor(desc) : null]
        .filter((name): name is string => typeof name === "string" && name.length > 0)
        .map((name) => name.toLowerCase())
        .filter((name) => name in CONDITION_WORTH),
    ),
  ];

  const areaFeet = mech?.areaFeet ?? (mech?.area || !mech ? areaOf(desc) : null) ?? (rangeFrom(data.range).kind === "self" ? ((rangeFrom(data.range) as { areaFeet?: number }).areaFeet ?? null) : null);
  const shape = mech?.areaShape ?? SHAPE_WORD.exec(desc)?.[1]?.toLowerCase() ?? null;
  const targets = areaFeet ? areaTargets(shape, areaFeet) : Math.max(1, Math.min(AREA_CAP, mech?.targets?.count ?? 1));
  const rounds = durationRounds(String(data.duration ?? "")) ?? 0;
  const concentration = data.concentration === true || /concentration/i.test(String(data.duration ?? ""));

  const share = landShare(resolve, half);
  const kind: SpellKind = damage !== null ? "damage" : heal !== null ? "heal" : conditions.length || pool !== null ? "control" : "other";
  // A condition that the creature shakes off at the end of each of its
  // turns is worth less than one that holds.
  const holds = mech?.condition?.saveEnds ? 0.6 : 1;
  const conditionWorth = conditions.reduce((sum, name) => sum + CONDITION_WORTH[name], 0) * holds;
  return {
    level,
    kind,
    damage,
    heal,
    targets,
    rangeFeet: rangeFeetOf(data.range),
    rounds,
    concentration,
    resolve,
    conditions,
    repeats,
    lands: share,
    conditionWorth: Math.round(conditionWorth * 100) / 100,
    restricted: Boolean(mech?.targetTypes?.length),
  };
}

// The parts a level is read from, in the order the fit holds them: each
// pushes the read up or down against an ordinary spell of the set, and the
// readout says by how much (adviseSpell).
export const SPELL_PARTS = ["damage", "targets", "resolve", "heal", "conditions", "duration", "concentration", "repeats", "heals"] as const;

// Only a spell that deals damage or heals has its level read: the SRD's
// control spells (Hold Person, Web, Dominate Monster) set their level by
// what their words allow more than by any number the table rolls, and a
// line through them reads no better than a guess. Their parts are still
// compared with their level's.
export const READ_KINDS: readonly SpellKind[] = ["damage", "heal"];

export function spellParts(read: SpellRead): number[] {
  return [
    Math.log1p(read.damage ?? 0),
    Math.log(Math.max(1, read.targets)),
    read.lands,
    Math.log1p(read.heal ?? 0),
    Math.log1p(read.conditionWorth),
    Math.log1p(read.rounds),
    read.concentration ? 1 : 0,
    read.repeats ? 1 : 0,
    read.kind === "heal" ? 1 : 0,
  ];
}

// ---- the comparison sets ----

export type SpellLevelBaseline = {
  n: number;
  damage: Spread;
  heal: Spread;
  targets: Spread;
  range: Spread;
  rounds: Spread;
  concentration: number;
  save: number;
  attack: number;
  condition: number;
};

export type SpellBaselines = {
  source: string;
  levels: Record<string, SpellLevelBaseline>;
  // The line through the published spells' parts and their levels.
  fit: LinearFit;
};

export function buildSpellBaselines(rows: Data[], source: string): SpellBaselines {
  const reads = rows.map(readSpell);
  const levels: Record<string, SpellLevelBaseline> = {};
  for (let level = 0; level <= 9; level += 1) {
    const at = reads.filter((read) => read.level === level);
    levels[String(level)] = {
      n: at.length,
      damage: spreadOf(at.flatMap((read) => (read.damage !== null ? [read.damage] : []))),
      heal: spreadOf(at.flatMap((read) => (read.heal !== null ? [read.heal] : []))),
      targets: spreadOf(at.filter((read) => read.kind !== "other").map((read) => read.targets)),
      range: spreadOf(at.flatMap((read) => (read.rangeFeet !== null ? [read.rangeFeet] : []))),
      rounds: spreadOf(at.map((read) => read.rounds)),
      concentration: shareOf(at.map((read) => read.concentration)),
      save: shareOf(at.map((read) => read.resolve === "save")),
      attack: shareOf(at.map((read) => read.resolve === "attack")),
      condition: shareOf(at.map((read) => read.conditions.length > 0)),
    };
  }
  const weighed = reads.filter((read) => READ_KINDS.includes(read.kind));
  const fit = fitLinear(weighed.map(spellParts), weighed.map((read) => read.level));
  return { source, levels, fit };
}

// The level a spell reads as (unrounded) and what each part pushed it by,
// or null for one with nothing to weigh.
export function spellReading(read: SpellRead, baselines: SpellBaselines): { level: number; pushes: number[] } | null {
  if (!READ_KINDS.includes(read.kind)) return null;
  const { value, pushes } = predict(baselines.fit, spellParts(read));
  return { level: Math.max(0, Math.min(9, value)), pushes };
}

export function spellReadLevel(read: SpellRead, baselines: SpellBaselines): number | null {
  const reading = spellReading(read, baselines);
  return reading ? Math.round(reading.level) : null;
}

// ---- the readout ----

const LEVEL_NOUN = (t: T, level: number) =>
  [
    t("cantrip"), t("1st-level spell"), t("2nd-level spell"), t("3rd-level spell"), t("4th-level spell"),
    t("5th-level spell"), t("6th-level spell"), t("7th-level spell"), t("8th-level spell"), t("9th-level spell"),
  ][level] ?? t("spell");

const LEVEL_WITH_ARTICLE = (t: T, level: number) =>
  [
    t("a cantrip"), t("a 1st-level spell"), t("a 2nd-level spell"), t("a 3rd-level spell"), t("a 4th-level spell"),
    t("a 5th-level spell"), t("a 6th-level spell"), t("a 7th-level spell"), t("an 8th-level spell"), t("a 9th-level spell"),
  ][level] ?? t("a spell");

const percent = (share: number) => `${Math.round(share * 100)}%`;

function numberFactor(id: string, label: string, value: number | null, spread: Spread, unit: (value: number) => string): BalanceFactor {
  const verdict = verdictOf(value, spread);
  return {
    id,
    label,
    value: value === null ? "-" : unit(value),
    median: spread.n ? unit(spread.median) : "",
    range: spread.n >= 3 ? `${unit(spread.low)} - ${unit(spread.high)}` : "",
    verdict,
    ...(value !== null && spread.n >= 3 ? { bar: barFor(value, spread) } : {}),
  };
}

function shareFactor(id: string, label: string, has: boolean, share: number, t: T): BalanceFactor {
  return {
    id,
    label,
    value: has ? t("yes") : t("no"),
    median: t("{share} of them", { share: percent(share) }),
    range: "",
    // An uncommon choice is worth a look, not a warning.
    verdict: (has && share < 0.15) || (!has && share > 0.85) ? "high" : "typical",
  };
}

// What each part of the fit is called among the readout's factors.
const PART_FACTOR: Record<(typeof SPELL_PARTS)[number], string | null> = {
  damage: "damage", targets: "targets", resolve: "resolve", heal: "heal", conditions: "conditions",
  duration: "duration", concentration: "concentration", repeats: "repeats", heals: null,
};

export function adviseSpell(data: Data, baselines: SpellBaselines, t: T = enT): BalanceAdvice {
  const read = readSpell(data);
  const base = baselines.levels[String(read.level)];
  const noun = LEVEL_NOUN(t, read.level);
  const feet = (value: number) => t("{feet} ft", { feet: shown(value) });
  const roundsWord = (value: number) => (value === 0 ? t("instant") : t("{rounds} rounds", { rounds: shown(value) }));
  const factors: BalanceFactor[] = [];
  if (read.damage !== null) factors.push(numberFactor("damage", t("Damage on one target"), read.damage, base.damage, shown));
  if (read.heal !== null) factors.push(numberFactor("heal", t("Healing on one creature"), read.heal, base.heal, shown));
  if (read.kind !== "other") factors.push(numberFactor("targets", t("Creatures one casting reaches"), read.targets, base.targets, shown));
  factors.push(numberFactor("range", t("Range"), read.rangeFeet, base.range, feet));
  factors.push(numberFactor("duration", t("How long it lasts"), read.rounds, base.rounds, roundsWord));
  factors.push(shareFactor("concentration", t("Needs concentration"), read.concentration, base.concentration, t));
  factors.push({
    id: "resolve",
    label: t("How it lands"),
    value: read.resolve === "save" ? t("a saving throw") : read.resolve === "attack" ? t("an attack roll") : read.resolve === "auto" ? t("always lands") : t("nothing to land"),
    median: t("{save} save, {attack} attack", { save: percent(base.save), attack: percent(base.attack) }),
    range: "",
    verdict: read.resolve === "auto" && read.damage !== null && read.level > 1 ? "high" : "typical",
  });
  if (read.repeats) {
    factors.push({ id: "repeats", label: t("Comes again each turn"), value: t("yes"), median: "", range: "", verdict: "typical" });
  }
  if (read.conditions.length) {
    factors.push({
      id: "conditions",
      label: t("Conditions it lays"),
      value: read.conditions.join(", "),
      median: t("{share} of them lay one", { share: percent(base.condition) }),
      range: "",
      verdict: read.conditions.some((name) => ["paralyzed", "stunned", "petrified", "unconscious"].includes(name)) && read.level < 2 ? "high" : "typical",
    });
  }

  const basis = t("The {count} SRD 5.1 spells of the same level in {source}.", { count: base.n, source: baselines.source });
  const reading = spellReading(read, baselines);
  // What each part pushed the read by, in levels, against an ordinary
  // damage or healing spell of the set.
  if (reading) {
    SPELL_PARTS.forEach((part, index) => {
      const factor = factors.find((entry) => entry.id === PART_FACTOR[part]);
      if (factor) factor.push = Math.round(((factor.push ?? 0) + reading.pushes[index]) * 10) / 10;
    });
  }
  const level = reading ? Math.round(reading.level) : null;
  const suggestions: string[] = [];
  const byId = (id: string) => factors.find((factor) => factor.id === id);
  if (byId("damage")?.verdict === "high") {
    suggestions.push(t("Its damage on one target is past what most spells of its level deal: bring it toward {median}, or raise the level.", { median: shown(base.damage.median) }));
  }
  if (byId("heal")?.verdict === "high") {
    suggestions.push(t("It heals more than most spells of its level: bring it toward {median}, or raise the level.", { median: shown(base.heal.median) }));
  }
  if (byId("targets")?.verdict === "high") {
    suggestions.push(t("It reaches more creatures than most spells of its level: shrink the area, or cap the targets near {median}.", { median: shown(base.targets.median) }));
  }
  if (byId("range")?.verdict === "high") {
    suggestions.push(t("The range is longer than most spells of its level: about {feet} feet is usual.", { feet: shown(base.range.median) }));
  }
  if (byId("duration")?.verdict === "high" && !read.concentration) {
    suggestions.push(t("It lasts long for a spell of its level and needs no concentration: ask for concentration, or shorten it."));
  }
  if (byId("resolve")?.verdict === "high") {
    suggestions.push(t("It always lands. Most damage spells of its level ask a save or an attack roll: add one, or deal less."));
  }
  if (byId("conditions")?.verdict === "high") {
    suggestions.push(t("A condition that takes a creature out of the fight is rare this low: let the target repeat the save at the end of each of its turns, or raise the level."));
  }

  if (level === null || !reading) {
    return {
      read:
        read.kind === "other"
          ? t("It deals no damage, heals nobody and lays no condition the table weighs, so there is no level to read from numbers. Its parts are still compared with its level's.")
          : t("A spell that only lays conditions is levelled by what its words allow more than by numbers, so no level is read. Its parts are still compared with its level's."),
      tone: "unread",
      basis,
      factors,
      suggestions,
    };
  }
  if (level < read.level && read.level > 0) {
    suggestions.push(t("It does less than most spells of its level: add a die or a target, or lower the level to {level}.", { level: level === 0 ? t("a cantrip") : String(level) }));
  }
  if (level > read.level && !suggestions.length) {
    suggestions.push(t("Raise its level to {level}, or trim its damage, area or conditions.", { level }));
  }
  if (level === read.level) {
    const strong = reading.level > read.level + 0.3;
    const modest = reading.level < read.level - 0.3;
    return {
      read: strong ? t("Reads as a strong {spell}.", { spell: noun }) : modest ? t("Reads as a modest {spell}.", { spell: noun }) : t("Reads as a typical {spell}.", { spell: noun }),
      tone: strong ? "strong" : modest ? "under" : "typical",
      basis,
      factors,
      suggestions,
    };
  }
  return {
    read: t("Reads as {read}, though it is {own}.", { read: LEVEL_WITH_ARTICLE(t, level), own: LEVEL_WITH_ARTICLE(t, read.level) }),
    tone: level > read.level ? "over" : "under",
    basis,
    factors,
    suggestions,
  };
}
