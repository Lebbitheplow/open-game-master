import { fnv1a, mulberry32 } from "@/lib/battlemap/generate";
import { freshPlaySheet } from "@/lib/characters/hero-tips";
import { draftOffered } from "@/lib/characters/pregen-drafts";
import { admitLibraryCharacter, getCharacterForUser } from "@/lib/db/characters";
import type { Campaign } from "@/lib/db/campaigns";
import { getEncounterTemplate } from "@/lib/db/encounter-templates";
import { seatedSheetParts } from "@/lib/db/sheets";
import { packClassIds } from "@/lib/dm/companion-tools";
import { fightLine, type TemplateEnemy } from "@/lib/dm/encounter-template-logic";
import { resolveEnemyRequests } from "@/lib/dm/encounter-spawn";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { storedRace } from "@/lib/npc-race";
import type { CharacterSheet, CreateSheetInput } from "@/lib/schemas/sheet";
import { encounterCeiling, evaluateEncounter, type EncounterVerdict } from "@/lib/srd/encounter-math";
import { withStartingState, type FightCondition } from "@/lib/workshop/fight-condition-logic";
import { heroKit, foeKit, type HeroKit, type FoeKit } from "@/lib/workshop/fight-sim-kit-logic";
import { simulateFights, type SimSummary } from "@/lib/workshop/fight-sim-logic";
import { normalizeTargetParty, TARGET_PARTY_LIMITS } from "@/lib/workshop/kind";
import { buildStandIns } from "@/lib/workshop/stand-ins";
import { TEST_ALLY_LIMIT } from "@/lib/workshop/test-seats-logic";
import type { TestParty } from "@/lib/workshop/test-fight";
import { encounterWarnings, type EncounterWarning, type WarnFoe, type WarnHero } from "@/lib/workshop/encounter-warnings-logic";
import { rulebookPageIdFor } from "@/lib/rulebook/catalog-rows";

// The fight simulator's rim (the pure half is fight-sim-logic.ts): the
// heroes a test table would seat, as the sheets it would seat them with,
// and the foes its deploy would field, read from the workshop and played
// out a few hundred times.
//
// The stand-ins are drawn from the same seed the test table draws them
// from (test-fight.ts heroSeats), so the party the numbers are about is the
// party "Start the test" sits down; and the stand-in party is also played
// one hero smaller and one larger, since the usual question at a real
// table is "what if only three turn up".

// Fights played for each party size: enough that a 5% chance shows as
// about ten fights, few enough that the sheet answers in well under a second.
export const SIM_RUNS = 200;

// A creature tested on its own (the bestiary's Test fight): how many of it.
export const CREATURE_COUNT_MAX = 12;

export type SimFight = { templateId: string } | { creature: { monster: string; count: number } };

export type SimRow = {
  size: number;
  // The party the workshop is built for, or the characters picked.
  picked: boolean;
  // What the XP budget calls the fight for this party, beside what playing
  // it showed.
  budget: EncounterVerdict;
  // Past the ceiling the workshop's difficulty allows: a test table (or a
  // table this prep is brought into) refuses to start it for this party, as
  // start_encounter does. The fights are still played, so the author sees
  // how far past it is.
  refused: boolean;
  summary: SimSummary;
};

export type FightSimResult = {
  runs: number;
  condition: FightCondition;
  party: "stand-ins" | "characters";
  level: number;
  rows: SimRow[];
  foes: Array<{ name: string; count: number }>;
  // What makes the fight dangerous for the party the numbers are about, in
  // plain words, each pinned to the creature or party member it is about
  // (encounter-warnings-logic.ts). Absent from an older host's answer.
  warnings?: EncounterWarning[];
};

export type FightSimOutcome = { ok: true; result: FightSimResult } | { ok: false; status: number; error: string };

type Seat = { id: string; name: string; className: string; level: number; sheet: CreateSheetInput; ally: boolean };

// The sheet a seat sits down with: its class features, counters, gear in
// hand and armor class, as createSheet would store them, then the moment
// the fight starts at.
function playSheet(workshop: Campaign, userId: string, seat: Seat, condition: FightCondition): CharacterSheet {
  const parts = seatedSheetParts(workshop.id, userId, seat.level, seat.sheet, { companion: seat.ally });
  const fresh = freshPlaySheet({ id: seat.id, name: seat.name, level: seat.level, sheet: seat.sheet });
  return withStartingState(
    { ...fresh, features: parts.features, resources: parts.resources, equipment: parts.equipment, ac: parts.ac, acOverride: parts.acOverride },
    condition,
  );
}

function librarySeats(workshop: Campaign, userId: string, ids: string[], ally: boolean): { ok: true; seats: Seat[] } | { ok: false; error: string } {
  const seats: Seat[] = [];
  for (const id of [...new Set(ids)]) {
    const character = getCharacterForUser(userId, id);
    if (!character) {
      return { ok: false, error: ally ? "One of those allies is not in your library." : "One of those characters is not in your library." };
    }
    if ((character.role === "companion") !== ally) {
      return {
        ok: false,
        error: ally
          ? `${character.name} is a hero, not an ally: pick them among the characters who fight.`
          : `${character.name} is an ally the GM plays, not a hero: pick them among the allies.`,
      };
    }
    const admitted = admitLibraryCharacter(character, workshop, userId, character.level);
    if (!admitted.ok) {
      return { ok: false, error: admitted.error };
    }
    seats.push({ id: character.id, name: character.name, className: character.class, level: character.level, sheet: admitted.sheet, ally });
  }
  return { ok: true, seats };
}

function rosterOf(workshop: Campaign, fight: SimFight): { ok: true; key: string; enemies: TemplateEnemy[] } | { ok: false; status: number; error: string } {
  if ("creature" in fight) {
    const count = Math.max(1, Math.min(CREATURE_COUNT_MAX, Math.round(fight.creature.count)));
    return { ok: true, key: `creature:${fight.creature.monster}`, enemies: [{ monster: fight.creature.monster, count }] };
  }
  const template = getEncounterTemplate(fight.templateId);
  if (!template || template.campaignId !== workshop.id) {
    return { ok: false, status: 404, error: "No such prepared encounter." };
  }
  if (!template.enemies.length) {
    return { ok: false, status: 409, error: "That fight has nobody in it yet. Give it a roster, then test it." };
  }
  return { ok: true, key: template.id, enemies: template.enemies };
}

// The foes as the deploy would field them, one kit each.
function foesOf(workshop: Campaign, enemies: TemplateEnemy[]): { ok: true; foes: FoeKit[]; names: FightSimResult["foes"]; warn: WarnFoe[] } | { ok: false; status: number; error: string } {
  const requests = enemies.map((row) => fightLine(row, (words) => Boolean(storedRace(words))));
  const outcome = resolveEnemyRequests(workshop.gameSettings, requests, spellAuthorsFor(workshop), workshop.id);
  if (!("resolved" in outcome)) {
    const name = "unknownMonster" in outcome ? outcome.unknownMonster : "unknownReturning" in outcome ? outcome.unknownReturning : outcome.badMount;
    return { ok: false, status: 422, error: `No creature called "${name}" could be found to fight.` };
  }
  const foes = outcome.resolved.map((entry, index) => foeKit(`foe-${index}`, entry.name, entry.stats));
  const counts = new Map<string, number>();
  for (const foe of foes) counts.set(foe.name, (counts.get(foe.name) ?? 0) + 1);
  // One line per creature for the warnings, by the reference a link opens:
  // a hand-built one in the bestiary, a book one at its rulebook page.
  const warn: WarnFoe[] = outcome.resolved.map((entry) => {
    const page = entry.slug.startsWith("homebrew:") ? null : rulebookPageIdFor("monster", entry.name);
    return { ref: entry.slug, name: entry.name, count: 1, stats: entry.stats, ...(page ? { href: `/rulebook?page=${encodeURIComponent(page)}` } : {}) };
  });
  return { ok: true, foes, names: [...counts].map(([name, count]) => ({ name, count })), warn };
}

// A seat as the warnings read it: its hit points and what it deals, as the
// simulator plays it (fight-sim-kit-logic.ts), and its library page when it
// has one (a stand-in has none).
function warnHero(kit: HeroKit, seat: { level: number; library: boolean }): WarnHero {
  return {
    id: kit.id,
    name: kit.name,
    level: seat.level,
    maxHp: kit.maxHp,
    ally: kit.ally,
    ...(seat.library ? { href: `/characters/${encodeURIComponent(kit.id)}` } : {}),
    deals: [
      ...kit.attacks.map((attack) => ({ type: attack.type, magical: attack.magical })),
      ...[...kit.cantrips, ...kit.spells].map((spell) => ({ type: spell.type, magical: true })),
    ],
  };
}

export function simulateWorkshopFight(input: {
  workshop: Campaign;
  userId: string;
  fight: SimFight;
  party: TestParty;
  condition: FightCondition;
  // The reader's translator for the warnings' words; English without one.
  t?: (key: string, vars?: Record<string, string | number>) => string;
}): FightSimOutcome {
  const { workshop, userId, condition } = input;
  const roster = rosterOf(workshop, input.fight);
  if (!roster.ok) return roster;
  const foes = foesOf(workshop, roster.enemies);
  if (!foes.ok) return foes;
  if ((input.party.allyIds?.length ?? 0) > TEST_ALLY_LIMIT) {
    return { ok: false, status: 422, error: `A test seats at most ${TEST_ALLY_LIMIT} allies.` };
  }
  const allies = librarySeats(workshop, userId, input.party.allyIds ?? [], true);
  if (!allies.ok) return { ok: false, status: 422, error: allies.error };
  const kits = (seats: Seat[]): HeroKit[] =>
    seats.map((seat) => heroKit(playSheet(workshop, userId, seat, condition), { className: seat.className, ally: seat.ally }));
  const allyKits = kits(allies.seats);
  const allyLevels = allies.seats.map((seat) => seat.level);
  const crs = foes.foes.map((foe) => foe.stats.cr);
  const row = (size: number, picked: boolean, heroes: HeroKit[], levels: number[]): SimRow => {
    // The allies count on the party's side of the budget, as they do when
    // the test table (or any table) starts the fight: start_encounter
    // measures it against every character fighting beside the party
    // (party-budget.ts fightingParty). Left out, a fight written around an
    // ally read deadlier here, and "a table would refuse" fired for a fight
    // the test table then started.
    const budget = evaluateEncounter([...levels, ...allyLevels], crs);
    return {
    size,
    picked,
    budget: budget.verdict,
    refused: budget.adjustedXp > encounterCeiling(workshop.difficulty, budget.thresholds.deadly),
    summary: simulateFights({
      heroes: [...heroes, ...allyKits],
      foes: foes.foes,
      runs: SIM_RUNS,
      // The same fight, party and moment play the same dice every time, so
      // the numbers do not shift each time the sheet is opened.
      rng: mulberry32(fnv1a(`${roster.key}|${size}|${condition}|${heroes.map((hero) => hero.id).join(",")}|${allyKits.length}`)),
    }),
    };
  };

  if (input.party.kind === "characters") {
    const ids = [...new Set(input.party.characterIds)];
    if (!ids.length || ids.length > TARGET_PARTY_LIMITS.size.max) {
      return { ok: false, status: 422, error: `Pick between 1 and ${TARGET_PARTY_LIMITS.size.max} characters to fight it.` };
    }
    const heroes = librarySeats(workshop, userId, ids, false);
    if (!heroes.ok) return { ok: false, status: 422, error: heroes.error };
    const levels = heroes.seats.map((seat) => seat.level);
    const heroKits = kits(heroes.seats);
    const only = row(ids.length, true, heroKits, levels);
    const seated = [...heroes.seats, ...allies.seats];
    return {
      ok: true,
      result: {
        runs: SIM_RUNS,
        condition,
        party: "characters",
        level: Math.max(...levels),
        rows: [only],
        foes: foes.names,
        warnings: encounterWarnings({
          foes: foes.warn,
          heroes: [...heroKits, ...allyKits].map((kit, index) => warnHero(kit, { level: seated[index].level, library: true })),
          sim: only.summary,
        }, input.t),
      },
    };
  }

  // The stand-ins, built once at the largest size and cut down: the lineup
  // and the seed's draws come in the same order, so the first four of a
  // party of five are the party of four the test table seats.
  const target = normalizeTargetParty(workshop.gameSettings.targetParty);
  const sizes = [target.size - 1, target.size, target.size + 1].filter((size) => size >= TARGET_PARTY_LIMITS.size.min && size <= TARGET_PARTY_LIMITS.size.max);
  const offered = draftOffered(workshop.gameSettings.genre, packClassIds(workshop.gameSettings));
  const seedKey = "templateId" in input.fight ? input.fight.templateId : roster.key;
  const built = buildStandIns({ size: Math.max(...sizes), level: target.level }, offered, userId, mulberry32(fnv1a(seedKey)));
  if (!built.ok) return { ok: false, status: 422, error: built.error };
  const standIns = kits(
    built.heroes.map((hero, index) => ({ id: `stand-in-${index}`, name: hero.name, className: hero.className, level: hero.level, sheet: hero.sheet, ally: false })),
  );
  const rows = sizes.map((size) => row(size, size === target.size, standIns.slice(0, size), Array.from({ length: size }, () => target.level)));
  const picked = rows.find((entry) => entry.picked) ?? rows[0];
  return {
    ok: true,
    result: {
      runs: SIM_RUNS,
      condition,
      party: "stand-ins",
      level: target.level,
      rows,
      foes: foes.names,
      warnings: encounterWarnings({
        foes: foes.warn,
        heroes: [
          ...standIns.slice(0, picked.size).map((kit) => warnHero(kit, { level: target.level, library: false })),
          ...allyKits.map((kit, index) => warnHero(kit, { level: allies.seats[index].level, library: true })),
        ],
        sim: picked.summary,
      }, input.t),
    },
  };
}
