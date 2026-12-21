// The arithmetic the balance advisor shares across spells, items and feats
// (balance-spell-logic.ts, balance-item-logic.ts, balance-feat-logic.ts):
// a comparison set's middle and its usual range, and the shape of one
// readout. Pure, with no "@/" imports, so the baseline builder
// (scripts/build-balance-baselines.mjs) and the editor share it.

// A comparison set summed up: the middle value, the 10th and 90th
// percentiles (the range most of the set falls in), and how many it holds.
export type Spread = { median: number; low: number; high: number; n: number };

const round = (value: number, places = 2) => {
  const scale = 10 ** places;
  return Math.round(value * scale) / scale;
};

function percentile(sorted: number[], at: number): number {
  if (!sorted.length) return 0;
  const index = (sorted.length - 1) * at;
  const below = Math.floor(index);
  const above = Math.ceil(index);
  return sorted[below] + (sorted[above] - sorted[below]) * (index - below);
}

export function spreadOf(values: number[]): Spread {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  return {
    median: round(percentile(sorted, 0.5)),
    low: round(percentile(sorted, 0.1)),
    high: round(percentile(sorted, 0.9)),
    n: sorted.length,
  };
}

// The share of a set with a property, 0 to 1.
export function shareOf(flags: boolean[]): number {
  return flags.length ? round(flags.filter(Boolean).length / flags.length) : 0;
}

// Where a value sits against a spread: below its usual range, in it, or
// above it. A set too small to have a range says nothing.
export type Verdict = "low" | "typical" | "high" | "none";

export function verdictOf(value: number | null, spread: Spread | undefined): Verdict {
  if (value === null || !spread || spread.n < 3) return "none";
  if (value > spread.high) return "high";
  if (value < spread.low) return "low";
  return "typical";
}

// A straight line through log(power) by level (or rarity step), least
// squares: what a level's power usually is, read both ways. Levels with no
// examples are bridged by the line instead of left empty.
export type LogFit = { a: number; b: number; n: number };

export function fitLog(points: Array<{ x: number; power: number }>): LogFit {
  const usable = points.filter((point) => point.power > 0);
  const n = usable.length;
  if (n < 2) return { a: 0, b: 1, n };
  const xs = usable.map((point) => point.x);
  const ys = usable.map((point) => Math.log(point.power));
  const mx = xs.reduce((sum, x) => sum + x, 0) / n;
  const my = ys.reduce((sum, y) => sum + y, 0) / n;
  let top = 0;
  let bottom = 0;
  for (let index = 0; index < n; index += 1) {
    top += (xs[index] - mx) * (ys[index] - my);
    bottom += (xs[index] - mx) ** 2;
  }
  const b = bottom ? top / bottom : 1;
  return { a: round(my - b * mx, 4), b: round(b, 4), n };
}

// The level (or step) a power reads as on a fit, unrounded.
export function readOnFit(fit: LogFit, power: number): number {
  if (power <= 0 || !fit.b) return 0;
  return (Math.log(power) - fit.a) / fit.b;
}

// The power a level usually has on a fit.
export function powerAt(fit: LogFit, x: number): number {
  return Math.exp(fit.a + fit.b * x);
}

// One part of the working, as the readout prints it: what this entry has,
// what the comparison set usually has, and where this one sits.
export type BalanceFactor = {
  id: string;
  label: string;
  // This entry's value, in words ("about 28", "60 feet", "yes").
  value: string;
  // The set's middle and usual range, in words; empty when the set says
  // nothing on this.
  median: string;
  range: string;
  verdict: Verdict;
  // How far this part moved the overall read, in levels or rarity steps,
  // against an ordinary entry of the set; absent for a part the read does
  // not weigh.
  push?: number;
  // The bar's geometry, 0 to 100: where the usual range starts and ends,
  // where the middle is and where this entry is. Absent for a yes or no.
  bar?: { low: number; high: number; median: number; value: number };
};

export type BalanceTone = "under" | "typical" | "strong" | "over" | "unread";

export type BalanceAdvice = {
  // The overall read, one sentence ("Reads as a strong 3rd-level spell.").
  read: string;
  tone: BalanceTone;
  // What it is compared with, in words ("the 32 SRD 5.1 spells of 3rd level").
  basis: string;
  factors: BalanceFactor[];
  // One concrete change for each part far out of line.
  suggestions: string[];
};

// A bar for a factor: the usual range and the entry on one scale that
// holds them both, with a little room each side.
export function barFor(value: number, spread: Spread): BalanceFactor["bar"] {
  const top = Math.max(value, spread.high, spread.median, 1) * 1.1;
  const at = (point: number) => Math.max(0, Math.min(100, Math.round((point / top) * 100)));
  return { low: at(spread.low), high: at(spread.high), median: at(spread.median), value: at(value) };
}

// A number for the readout: whole numbers past ten, one place below.
export function shown(value: number): string {
  return value >= 10 || Number.isInteger(value) ? String(Math.round(value)) : value.toFixed(1);
}

// A straight line through several parts at once (least squares, with a
// light pull of every weight toward nothing so a part the comparison set
// rarely shows cannot swing the read): what each part of a spell or an
// item adds to its level or rarity, learned from the published ones.
// `means` are the set's average of each part, so a part's push on one entry
// reads against an ordinary one.
export type LinearFit = { intercept: number; weights: number[]; means: number[]; n: number };

function solve(matrix: number[][], vector: number[]): number[] {
  const size = vector.length;
  const rows = matrix.map((row, index) => [...row, vector[index]]);
  for (let col = 0; col < size; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < size; row += 1) if (Math.abs(rows[row][col]) > Math.abs(rows[pivot][col])) pivot = row;
    [rows[col], rows[pivot]] = [rows[pivot], rows[col]];
    const lead = rows[col][col] || 1e-9;
    for (let row = 0; row < size; row += 1) {
      if (row === col) continue;
      const factor = rows[row][col] / lead;
      for (let k = col; k <= size; k += 1) rows[row][k] -= factor * rows[col][k];
    }
  }
  return rows.map((row, index) => row[size] / (row[index] || 1e-9));
}

// `origin`: an entry with none of the parts reads as nothing (an item with
// no bonus, die or effect is a common trinket), so the line runs through
// zero and each part's push is all of its worth.
export function fitLinear(xs: number[][], ys: number[], ridge = 0.5, origin = false): LinearFit {
  const n = xs.length;
  const width = xs[0]?.length ?? 0;
  if (!n) return { intercept: 0, weights: Array(width).fill(0), means: Array(width).fill(0), n };
  const means = origin ? Array(width).fill(0) : Array.from({ length: width }, (_, col) => xs.reduce((sum, row) => sum + row[col], 0) / n);
  const meanY = origin ? 0 : ys.reduce((sum, y) => sum + y, 0) / n;
  const centered = xs.map((row) => row.map((value, col) => value - means[col]));
  const gram = Array.from({ length: width }, (_, i) => Array.from({ length: width }, (_, j) => centered.reduce((sum, row) => sum + row[i] * row[j], 0) + (i === j ? ridge : 0)));
  const target = Array.from({ length: width }, (_, i) => centered.reduce((sum, row, index) => sum + row[i] * (ys[index] - meanY), 0));
  const weights = solve(gram, target).map((weight) => round(weight, 4));
  return { intercept: round(meanY, 4), weights, means: means.map((mean) => round(mean, 4)), n };
}

// What a fit reads, and what each part pushed it by against an ordinary
// entry of the set.
export function predict(fit: LinearFit, x: number[]): { value: number; pushes: number[] } {
  const pushes = fit.weights.map((weight, col) => weight * ((x[col] ?? 0) - (fit.means[col] ?? 0)));
  return { value: fit.intercept + pushes.reduce((sum, push) => sum + push, 0), pushes };
}
