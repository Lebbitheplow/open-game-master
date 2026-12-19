import { resourceDef } from "@/lib/srd/class-resources";

// How the party walks into a test fight (the workshop's fight simulator and
// its test tables, src/lib/workshop/fight-sim.ts and test-fight.ts).
//
// The DMG budgets an adventuring day of several fights, and the encounter
// math reads every fight as if the party came to it fresh. A fight that is
// fair first thing in the morning can kill the same party as the third
// fight of the day, which is where most prepared fights are actually met.
// So the author picks one of three moments rather than tuning hit points,
// slots and uses hero by hero (one control per idea, AGENTS.md): what each
// moment spends is written here, once, and both the simulator and the test
// table read it.
//
// Pure: no database. Spending goes from the top down, the way a party
// spends its best spells and its once-a-rest features early in a day.

export const FIGHT_CONDITIONS = ["fresh", "rested", "worn"] as const;

export type FightCondition = (typeof FIGHT_CONDITIONS)[number];

// What a moment leaves the party, as fractions of each pool: hit points
// kept, spell slots spent, long-rest uses spent, and whether short-rest
// uses and pact slots came back.
type Moment = { hpKept: number; slotsSpent: number; longSpent: number; shortBack: boolean; hitDiceSpent: number };

const MOMENTS: Record<FightCondition, Moment> = {
  fresh: { hpKept: 1, slotsSpent: 0, longSpent: 0, shortBack: true, hitDiceSpent: 0 },
  // One fight behind them and a short rest taken: hit dice spent to heal
  // most of the way back, the features a short rest restores restored.
  rested: { hpKept: 0.75, slotsSpent: 1 / 3, longSpent: 1 / 2, shortBack: true, hitDiceSpent: 1 / 3 },
  // Two or three fights in with no rest between: half their hit points,
  // most slots and uses gone.
  worn: { hpKept: 0.5, slotsSpent: 2 / 3, longSpent: 2 / 3, shortBack: false, hitDiceSpent: 1 / 2 },
};

// The sentence the test table and the simulator's readout say it in.
export const CONDITION_WORDS: Record<FightCondition, string> = {
  fresh: "fresh: every hit point, slot and use",
  rested: "after a fight and a short rest: three quarters of their hit points, a third of their spell slots spent",
  worn: "worn down, two or three fights in with no rest: half their hit points, two thirds of their slots and uses spent",
};

type Pool = { max: number; used: number };

export type ConditionSheet = {
  maxHp: number;
  hitDice?: { total: number; spent: number } | null;
  spellcasting?: { slots: Record<string, Pool>; pact?: { level: number; max: number; used: number } | null } | null;
  resources?: Record<string, Pool> | null;
};

export type StartingState = {
  currentHp: number;
  slotsUsed: Record<string, number>;
  pactUsed: number | null;
  resourcesUsed: Record<string, number>;
  hitDiceSpent: number;
};

// What a hero has spent at the start of the fight, in the set-up's terms
// (fight-setup-logic.ts setupHeroSchema), so the test table lays it with
// the same patch a saved set-up's hero is laid with.
export function startingState(sheet: ConditionSheet, condition: FightCondition): StartingState {
  const moment = MOMENTS[condition];
  const slots = sheet.spellcasting?.slots ?? {};
  const total = Object.values(slots).reduce((sum, slot) => sum + slot.max, 0);
  let toSpend = Math.round(total * moment.slotsSpent);
  const slotsUsed: Record<string, number> = {};
  for (let level = 9; level >= 1; level -= 1) {
    const slot = slots[String(level)];
    if (!slot) continue;
    const spent = Math.min(slot.max, toSpend);
    if (spent > 0) slotsUsed[String(level)] = spent;
    toSpend -= spent;
  }
  const pact = sheet.spellcasting?.pact ?? null;
  const resourcesUsed: Record<string, number> = {};
  for (const [id, pool] of Object.entries(sheet.resources ?? {})) {
    const short = resourceDef(id)?.recharge === "short";
    const spent = short ? (moment.shortBack ? 0 : pool.max) : Math.ceil(pool.max * moment.longSpent - 1e-9);
    if (spent > 0) resourcesUsed[id] = Math.min(pool.max, spent);
  }
  const dice = sheet.hitDice?.total ?? 0;
  return {
    currentHp: Math.max(1, Math.ceil(sheet.maxHp * moment.hpKept)),
    slotsUsed,
    pactUsed: pact ? (moment.shortBack ? 0 : pact.max) : null,
    resourcesUsed,
    hitDiceSpent: Math.min(dice, Math.ceil(dice * moment.hitDiceSpent)),
  };
}

// The sheet with that state in it, for the simulator, which reads what is
// left the way a table reads a sheet.
export function withStartingState<S extends ConditionSheet & { currentHp: number }>(sheet: S, condition: FightCondition): S {
  if (condition === "fresh") return sheet;
  const state = startingState(sheet, condition);
  const spellcasting = sheet.spellcasting
    ? {
        ...sheet.spellcasting,
        slots: Object.fromEntries(Object.entries(sheet.spellcasting.slots).map(([level, slot]) => [level, { ...slot, used: state.slotsUsed[level] ?? 0 }])),
        ...(sheet.spellcasting.pact ? { pact: { ...sheet.spellcasting.pact, used: state.pactUsed ?? 0 } } : {}),
      }
    : sheet.spellcasting;
  const resources = sheet.resources
    ? Object.fromEntries(Object.entries(sheet.resources).map(([id, pool]) => [id, { ...pool, used: state.resourcesUsed[id] ?? 0 }]))
    : sheet.resources;
  return {
    ...sheet,
    currentHp: state.currentHp,
    spellcasting,
    resources,
    ...(sheet.hitDice ? { hitDice: { ...sheet.hitDice, spent: state.hitDiceSpent } } : {}),
  };
}
