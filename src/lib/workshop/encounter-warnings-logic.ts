import { crLabel } from "@/lib/bestiary/derive-cr";
import type { EnemyStats } from "@/lib/bestiary/statblock";
import { damageAdjust } from "@/lib/dm/damage-logic";
import { translate } from "@/lib/messages-logic";
import { averageOf } from "@/lib/srd/odds";

// What makes a fight dangerous, said in plain words and pinned to the
// creature or the party member it is about. The XP budget and the
// simulator give a number; an author who reads "deadly" still has to work
// out why, and the cause is usually one of a few things a table learns the
// hard way: one creature that can drop a character before anybody acts, a
// crowd whose dice spike, a defence nobody in the party can get through, a
// creature far above the party, or a lone creature the party out-acts.
//
// Every cause is worked out from OGM's own numbers (a stat block's attacks,
// the engine's damage rules, the simulator's fights), never a published
// encounter table. Pure: no database, and the words go through the caller's
// translator (the pinned English below is what the tests read).

type T = (key: string, vars?: Record<string, string | number>) => string;
const enT: T = (key, vars) => translate("en", key, vars);

// Who a warning is about, so the screen can link to it: a creature by the
// reference its roster line carries ("homebrew:<id>" or a book name), a
// party member by the id the simulator seats them under. `href`: a page
// the server knows for it (a rulebook page, a library character).
// `typical`: no one character but the party the budget assumes (a
// workshop's declared size and level), which the Party tool sets.
export type WarningAbout =
  | { kind: "creature"; ref: string; name: string; href?: string }
  | { kind: "hero"; id: string; name: string; ally: boolean; href?: string; typical?: boolean };

export type WarningCause = "one_turn_drop" | "one_turn_kill" | "crowd" | "no_way_past" | "resists_all" | "far_above" | "lone_foe" | "stalemate";

export type EncounterWarning = {
  cause: WarningCause;
  // "danger": somebody is likely to fall to it; "caution": it shapes the
  // fight more than the numbers show.
  severity: "danger" | "caution";
  text: string;
  about: WarningAbout[];
};

export type WarnFoe = { ref: string; name: string; count: number; stats: EnemyStats; href?: string };

// A party member as the warnings need them. `deals`: the damage they can
// do and whether it is magical; left out (a stand-in party known only by
// level), the warnings that need it say nothing.
export type WarnHero = {
  id: string;
  name: string;
  level: number;
  maxHp: number;
  ally: boolean;
  href?: string;
  // A character of the party the budget assumes, by its baseline hit
  // points, rather than one at the table.
  typical?: boolean;
  deals?: Array<{ type: string; magical: boolean }>;
};

// What the simulator saw, where it ran.
export type WarnSim = { runs: number; stalemates: number };

export type WarnInput = {
  foes: WarnFoe[];
  heroes: WarnHero[];
  sim?: WarnSim;
};

// Creatures to each character past which a fight is a crowd: enough dice
// each round that a run of hits on one character stops being bad luck.
export const CROWD_RATIO = 2.5;

// A share of fights that never ended past which nobody can finish a foe.
const STALEMATE_SHARE = 0.1;

// The most one of it does in its own turn if everything lands: its best
// attack swung as often as its routine allows (the engine's cap of three,
// derive-cr.ts damagePerRound), with what a hit's rider adds, or its
// biggest limited blow (a breath), whichever is more.
export function worstTurn(stats: EnemyStats): { damage: number; what: string } {
  let routine = 0;
  let what = "";
  for (const attack of stats.attacks ?? []) {
    const swings = Math.max(1, Math.min(3, stats.attacksPerTurn ?? 1));
    const each = averageOf(attack.damage) + (attack.onHit?.damage ? averageOf(attack.onHit.damage) : 0);
    if (each * swings > routine) {
      routine = each * swings;
      what = swings > 1 ? `${swings} x ${attack.name}` : attack.name;
    }
  }
  for (const special of stats.specials ?? []) {
    if (!special.damage || special.legendaryCost || special.partOf) continue;
    const blow = averageOf(special.damage);
    if (blow > routine) {
      routine = blow;
      what = special.name;
    }
  }
  return { damage: Math.round(routine), what };
}

const creature = (foe: WarnFoe): WarningAbout => ({ kind: "creature", ref: foe.ref, name: foe.name, ...(foe.href ? { href: foe.href } : {}) });
const hero = (member: WarnHero): WarningAbout => ({ kind: "hero", id: member.id, name: member.name, ally: member.ally, ...(member.href ? { href: member.href } : {}), ...(member.typical ? { typical: true } : {}) });

// One foe line per creature, the largest count of each kept.
function distinct(foes: WarnFoe[]): WarnFoe[] {
  const byRef = new Map<string, WarnFoe>();
  for (const foe of foes) {
    const held = byRef.get(foe.ref);
    byRef.set(foe.ref, held ? { ...held, count: held.count + foe.count } : foe);
  }
  return [...byRef.values()];
}

// The frailest of the party: the one a big blow is measured against.
function frailest(heroes: WarnHero[]): WarnHero | null {
  return [...heroes].sort((a, b) => a.maxHp - b.maxHp)[0] ?? null;
}

function dropWarnings(t: T, foes: WarnFoe[], heroes: WarnHero[]): EncounterWarning[] {
  const weak = frailest(heroes);
  if (!weak || weak.maxHp <= 0) return [];
  const out: EncounterWarning[] = [];
  for (const foe of foes) {
    const turn = worstTurn(foe.stats);
    if (turn.damage < weak.maxHp) continue;
    const vars = { creature: foe.name, hero: weak.name, level: weak.level, what: turn.what, damage: turn.damage, hp: weak.maxHp };
    // SRD 5.1, Instant Death: damage that leaves as much over 0 as the
    // character's maximum kills outright, with no death saves.
    if (turn.damage >= weak.maxHp * 2) {
      out.push({
        cause: "one_turn_kill",
        severity: "danger",
        text: weak.typical
          ? t("{creature} can kill a typical level {level} character outright in one turn: {what} does about {damage} damage when it lands, at least twice their {hp} hit points, so there are no death saves.", vars)
          : t("{creature} can kill {hero} outright in one turn: {what} does about {damage} damage when it lands, at least twice their {hp} hit points, so there are no death saves.", vars),
        about: [creature(foe), hero(weak)],
      });
      continue;
    }
    out.push({
      cause: "one_turn_drop",
      severity: "danger",
      text: weak.typical
        ? t("{creature} can drop a typical level {level} character in one turn: {what} does about {damage} damage when it lands, against their {hp} hit points.", vars)
        : t("{creature} can drop {hero} (level {level}) in one turn: {what} does about {damage} damage when it lands, against their {hp} hit points.", vars),
      about: [creature(foe), hero(weak)],
    });
  }
  return out;
}

function crowdWarning(t: T, foes: WarnFoe[], heroes: WarnHero[]): EncounterWarning[] {
  const count = foes.reduce((sum, foe) => sum + foe.count, 0);
  const size = heroes.length;
  if (!size || count / size < CROWD_RATIO) return [];
  const ratio = Math.round((count / size) * 10) / 10;
  return [
    {
      cause: "crowd",
      severity: "caution",
      text: t("{count} creatures against {size} in the party is {ratio} for each of them. That many attacks a round makes a lucky run of hits on one character likely, even when each creature is weak.", { count, size, ratio }),
      about: foes.map(creature),
    },
  ];
}

// What the party deals against what a foe shrugs off, by the engine's own
// damage rule: nothing gets through (immune to all of it), or all of it is
// halved.
function defenceWarnings(t: T, foes: WarnFoe[], heroes: WarnHero[]): EncounterWarning[] {
  const deals = heroes.flatMap((member) => member.deals ?? []);
  if (!deals.length) return [];
  const out: EncounterWarning[] = [];
  for (const foe of foes) {
    const stats = foe.stats;
    const taken = deals.map((entry) => damageAdjust(100, entry.type, stats.resist ?? "", stats.immune ?? "", stats.vulnerable ?? "", { magical: entry.magical }).amount);
    const best = Math.max(...taken);
    const types = [...new Set(deals.map((entry) => entry.type))].join(", ");
    if (best <= 0) {
      out.push({
        cause: "no_way_past",
        severity: "danger",
        text: t("Nobody in the party can hurt {creature}: it is immune to everything they deal ({types}). Give someone a magic weapon or a spell of another type, or the party cannot win.", { creature: foe.name, types }),
        about: [creature(foe), ...heroes.map(hero)],
      });
    } else if (best < 100) {
      out.push({
        cause: "resists_all",
        severity: "caution",
        text: t("{creature} resists everything the party deals ({types}), so it lasts about twice as long as its hit points say. A magic weapon or a spell of another type gets past it.", { creature: foe.name, types }),
        about: [creature(foe)],
      });
    }
  }
  return out;
}

// A creature whose rating outruns the party: its attack bonus, damage and
// hit points are the ones a party of that level is built to meet together,
// not the ones a party of this level meets. Past the party's level at the
// low tiers, where a character has few hit points to spare, and past half
// as much again above them.
export function farAbove(cr: number, level: number): boolean {
  return level <= 10 ? cr > level : cr > level * 1.5;
}

function farAboveWarnings(t: T, foes: WarnFoe[], heroes: WarnHero[]): EncounterWarning[] {
  const party = heroes.filter((member) => !member.ally);
  if (!party.length) return [];
  const level = Math.round(party.reduce((sum, member) => sum + member.level, 0) / party.length);
  return foes
    .filter((foe) => farAbove(foe.stats.cr, level))
    .map((foe) => ({
      cause: "far_above" as const,
      severity: "danger" as const,
      text: t("{creature} is challenge {cr}, far above a level {level} party: its attacks land more often and hit harder than these characters are built to take, whatever the budget adds up to.", {
        creature: foe.name,
        cr: crLabel(foe.stats.cr),
        level,
      }),
      about: [creature(foe)],
    }));
}

// One creature with no legendary actions against a party gets one turn to
// their several: the fight is often over before it acts twice, so its
// rating overstates it.
function loneFoeWarning(t: T, foes: WarnFoe[], heroes: WarnHero[]): EncounterWarning[] {
  if (foes.length !== 1 || foes[0].count !== 1 || heroes.length < 3) return [];
  const foe = foes[0];
  const legendary = (foe.stats.traits ?? []).some((line) => /legendary action/i.test(line)) || Boolean(foe.stats.legendaryAttacks?.length);
  if (legendary) return [];
  return [
    {
      cause: "lone_foe",
      severity: "caution",
      text: t("{creature} fights alone with no legendary actions: it takes one turn for every {count} the party takes, so it often falls before it acts twice. Make it a boss in Adjust, or give it company.", { creature: foe.name, count: heroes.length }),
      about: [creature(foe)],
    },
  ];
}

function stalemateWarning(t: T, foes: WarnFoe[], sim: WarnSim | undefined): EncounterWarning[] {
  if (!sim || !sim.runs || sim.stalemates / sim.runs < STALEMATE_SHARE) return [];
  // The foes that hold out: the ones that shrug damage off or heal.
  const holding = foes.filter((foe) => foe.stats.immune || foe.stats.resist || foe.stats.regeneration);
  return [
    {
      cause: "stalemate",
      severity: "danger",
      text: t("{share} of the fights never ended: after thirty rounds nobody had won. Something here outlasts what the party can do to it.", { share: `${Math.round((sim.stalemates / sim.runs) * 100)}%` }),
      about: (holding.length ? holding : foes).map(creature),
    },
  ];
}

// The causes, the dangerous first.
export function encounterWarnings(input: WarnInput, t: T = enT): EncounterWarning[] {
  const foes = distinct(input.foes);
  const heroes = input.heroes;
  const all = [
    ...dropWarnings(t, foes, heroes),
    ...defenceWarnings(t, foes, heroes),
    ...stalemateWarning(t, foes, input.sim),
    ...farAboveWarnings(t, foes, heroes),
    ...crowdWarning(t, foes, heroes),
    ...loneFoeWarning(t, foes, heroes),
  ];
  return [...all.filter((entry) => entry.severity === "danger"), ...all.filter((entry) => entry.severity === "caution")];
}
