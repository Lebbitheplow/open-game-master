// Tables that roll on tables, with a count: "roll 1d4 times on Treasure",
// with or without repeats, through any depth up to MAX_NESTED_ROLLS. The
// roll route walks it at the table; the save routes ask nestProblem first,
// so a loop is refused where the author can fix it rather than found at the
// table as a chain that stops.
//
// Pure and dependency-free: the dice come in as two functions, so the
// server hands in its real dice and a test a fixed one.

import { textKey } from "../language/text-logic.ts";
import {
  dieForTable,
  entryForRoll,
  MAX_NESTED_ROLLS,
  remainingResults,
  ROW_TIMES_MAX,
  timesProblem,
  type RollStep,
  type RollTableEntry,
} from "./roll-table-logic.ts";

// Every die one press may throw, all nesting and counts together. A table of
// 20 rows each rolling 20 times on another would otherwise be 400 rolls.
export const MAX_ROLLS_PER_PRESS = 40;

type NestTable = { name: string; entries: RollTableEntry[]; noReplacement?: boolean; drawn?: number[] };

export type NestStep = RollStep & {
  // How deep in the chain: 0 for the table pressed.
  depth: number;
  // A line that is not a roll: how many times a row rolled ("Treasure, 1d4:
  // 3 times"), or why the chain stopped there.
  note?: string;
};

export type NestOutcome = {
  steps: NestStep[];
  // What the press finally landed on: every row reached that is not itself
  // a roll on another table, in the order rolled.
  finals: RollTableEntry[];
  // Results dealt from tables that draw without replacement, by table name,
  // for the route to remember.
  drawn: Record<string, number[]>;
};

type Dice = {
  // One die of that many sides.
  die: (sides: number) => number;
  // A count as written ("3", "1d4"), already checked by timesProblem.
  times: (expression: string) => number;
};

function findTable(tables: NestTable[], name: string): NestTable | null {
  const wanted = textKey(name);
  return tables.find((table) => textKey(table.name) === wanted) ?? null;
}

// Walks every roll a first result leads to. A loop that got past the save
// check (a table renamed into one, an old import) stops at its second visit,
// as a missing table does, with a line that says which.
export function rollNested(first: RollStep, tables: NestTable[], dice: Dice): NestOutcome {
  const steps: NestStep[] = [];
  const finals: RollTableEntry[] = [];
  const drawn: Record<string, number[]> = {};
  let rolls = 1;

  const pool = (table: NestTable): number[] => {
    const dealt = [...(table.drawn ?? []), ...(drawn[table.name] ?? [])];
    return table.noReplacement ? remainingResults(table.entries, dealt) : [];
  };

  const visit = (step: NestStep, path: string[]) => {
    steps.push(step);
    const ref = step.entry?.ref;
    if (!ref || ref.kind !== "table") {
      if (step.entry) finals.push(step.entry);
      return;
    }
    const target = findTable(tables, ref.name);
    if (!target) {
      steps.push({ table: ref.name, die: 0, total: 0, entry: null, depth: step.depth + 1, note: `${ref.name}: no such table to roll on.` });
      return;
    }
    if (path.includes(textKey(target.name))) {
      steps.push({ table: target.name, die: 0, total: 0, entry: null, depth: step.depth + 1, note: `${target.name}: already rolled in this chain, so it stops here.` });
      return;
    }
    if (step.depth + 1 > MAX_NESTED_ROLLS) {
      steps.push({ table: target.name, die: 0, total: 0, entry: null, depth: step.depth + 1, note: `${target.name}: more than ${MAX_NESTED_ROLLS} tables deep, so it stops here.` });
      return;
    }
    const die = dieForTable(target.entries);
    if (die < 1) {
      steps.push({ table: target.name, die: 0, total: 0, entry: null, depth: step.depth + 1, note: `${target.name}: no rows to roll on.` });
      return;
    }
    let count = 1;
    if (ref.times && !timesProblem(ref.times)) {
      count = Math.max(1, Math.min(ROW_TIMES_MAX, dice.times(ref.times)));
      steps.push({
        table: target.name,
        die: 0,
        total: count,
        entry: null,
        depth: step.depth + 1,
        note: `${target.name}, ${ref.times}${ref.unique ? ", no repeats" : ""}: ${count} ${count === 1 ? "time" : "times"}.`,
      });
    }
    // No repeats deals from what this press has not dealt yet, on top of
    // whatever the table itself remembers when it is a deck.
    const dealtHere: number[] = [];
    for (let index = 0; index < count; index += 1) {
      if (rolls >= MAX_ROLLS_PER_PRESS) {
        steps.push({ table: target.name, die: 0, total: 0, entry: null, depth: step.depth + 1, note: `Stopped at ${MAX_ROLLS_PER_PRESS} rolls for one press.` });
        return;
      }
      const deck = target.noReplacement;
      let choices = deck ? pool(target) : null;
      if (ref.unique) {
        const left = (choices ?? remainingResults(target.entries, [])).filter((value) => !dealtHere.includes(value));
        choices = left;
      }
      if (choices && !choices.length) {
        steps.push({ table: target.name, die: 0, total: 0, entry: null, depth: step.depth + 1, note: `${target.name}: nothing left to deal.` });
        return;
      }
      rolls += 1;
      const total = choices ? choices[dice.die(choices.length) - 1] : dice.die(die);
      dealtHere.push(total);
      if (deck) (drawn[target.name] ??= []).push(total);
      visit({ table: target.name, die, total, entry: entryForRoll(target.entries, total), depth: step.depth + 1 }, [...path, textKey(target.name)]);
    }
  };

  visit({ ...first, depth: 0 }, [textKey(first.table)]);
  return { steps, finals, drawn };
}

// One line per step for the GM's readout, indented by depth.
export function describeNested(steps: NestStep[]): string[] {
  return steps.map((step) => {
    const pad = "  ".repeat(step.depth);
    if (step.note) return `${pad}${step.note}`;
    const said = step.entry
      ? step.entry.ref && step.entry.ref.kind !== "table"
        ? `${step.entry.ref.kind}: ${step.entry.ref.name}`
        : step.entry.text
      : "nothing; that result is not on the table.";
    return `${pad}${step.table} (d${step.die}: ${step.total}): ${said}`;
  });
}

// ---- the save check ----

// Why a table as it is about to be saved cannot roll, or null. A row that
// rolls back onto the table it is in, through any number of others, is a
// loop; a chain deeper than MAX_NESTED_ROLLS would stop part-way at the
// table; a count the dice cannot roll is named with its row.
export function nestProblem(name: string, entries: RollTableEntry[], others: NestTable[]): string | null {
  for (const entry of entries) {
    if (entry.ref?.kind === "table" && entry.ref.times) {
      const problem = timesProblem(entry.ref.times);
      if (problem) return `The row "${entry.ref.name} (${entry.ref.times} times)": ${problem}`;
    }
  }
  const self = textKey(name);
  // The tables as they will be once this one is saved.
  const world = [...others.filter((table) => textKey(table.name) !== self), { name, entries }];
  const refsOf = (table: NestTable) =>
    [...new Set(table.entries.flatMap((entry) => (entry.ref?.kind === "table" ? [entry.ref.name] : [])))];

  let deepest: string[] = [];
  const found: { loop: string[] | null } = { loop: null };
  const walk = (table: NestTable, path: string[]) => {
    if (found.loop) return;
    if (path.length > deepest.length) deepest = path;
    for (const next of refsOf(table)) {
      const table = findTable(world, next);
      if (!table) continue;
      const key = textKey(table.name);
      if (key === self) {
        found.loop = [...path, table.name];
        return;
      }
      if (path.some((step) => textKey(step) === key)) continue;
      walk(table, [...path, table.name]);
      if (found.loop) return;
    }
  };
  walk({ name, entries }, [name]);
  if (found.loop) {
    const chain = found.loop;
    return chain.length === 2
      ? `${name} has a row that rolls on ${name} itself. A table cannot roll back onto itself: take that row out or point it at another table.`
      : `${chain.slice(0, -1).map((step, index) => (index === 0 ? step : `which rolls on ${step}`)).join(", ")}, which rolls on ${name} again. A table cannot roll back onto itself: take one of those rows out.`;
  }
  // The table pressed is not a level of nesting; each table it reaches is.
  if (deepest.length - 1 > MAX_NESTED_ROLLS) {
    return `Rolling ${name} goes ${deepest.length - 1} tables deep (${deepest.join(", then ")}). A table can roll on others at most ${MAX_NESTED_ROLLS} deep.`;
  }
  return null;
}
