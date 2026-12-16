import type { EnemyAttack } from "@/lib/bestiary/statblock";

// Dice made stronger or weaker by a ratio, for the bestiary's Adjust panel
// (adjust-logic.ts). The die stays the die the book printed, so a scaled
// claw still rolls d8s: the count moves, the flat part moves less, and only
// a blow too small for one die steps down to a smaller one. Pure.

type Term = { count: number; sides: number };

// The dice and the flat part of a plain expression ("2d10+2d6+8"), or null
// for one this does not rewrite (a kept die, a subtracted die).
function readDice(expression: string): { dice: Term[]; flat: number } | null {
  const compact = expression.replace(/\s+/g, "").toLowerCase();
  const terms = compact.match(/[+-]?[^+-]+/g);
  if (!terms || terms.join("") !== compact) {
    return null;
  }
  const dice: Term[] = [];
  let flat = 0;
  for (const term of terms) {
    const negative = term.startsWith("-");
    const body = term.replace(/^[+-]/, "");
    const die = /^(\d+)d(\d+)$/.exec(body);
    if (die && !negative) {
      dice.push({ count: Number(die[1]), sides: Number(die[2]) });
    } else if (/^\d+$/.test(body)) {
      flat += negative ? -Number(body) : Number(body);
    } else {
      return null;
    }
  }
  return { dice, flat };
}

const meanOf = (dice: Term[]) => dice.reduce((sum, term) => sum + (term.count * (term.sides + 1)) / 2, 0);

function writeDice(dice: Term[], flat: number): string {
  const parts = dice.filter((term) => term.count > 0).map((term) => `${term.count}d${term.sides}`);
  if (!parts.length) {
    return String(Math.max(1, flat));
  }
  return `${parts.join("+")}${flat > 0 ? `+${flat}` : flat < 0 ? String(flat) : ""}`;
}

// The mean a stat block prints beside its dice, rounded down as the SRD does.
export function printedMean(expression: string): number {
  const read = readDice(expression);
  return read ? Math.max(1, Math.floor(meanOf(read.dice) + read.flat)) : 1;
}

const SMALLER = [12, 10, 8, 6, 4];
const MAX_COUNT = 60;

export function scaleDice(expression: string, ratio: number): string {
  const read = readDice(expression);
  if (!read || !(ratio > 0) || Math.abs(ratio - 1) < 0.02) {
    return expression;
  }
  const target = (meanOf(read.dice) + read.flat) * ratio;
  if (!read.dice.length || target < 2) {
    return String(Math.max(1, Math.round(target)));
  }
  // A bonus comes from an ability score, which climbs slower than damage.
  let flat = read.flat > 0 ? Math.round(read.flat * Math.sqrt(ratio)) : read.flat;
  if (target - flat < 2.5) {
    flat = 0;
  }
  const share = (target - flat) / meanOf(read.dice);
  let dice = read.dice.map((term) => ({ ...term, count: Math.min(MAX_COUNT, Math.round(term.count * share)) }));
  if (!dice.some((term) => term.count > 0)) {
    const wanted = target - flat;
    const largest = Math.max(...read.dice.map((term) => term.sides));
    const sides = SMALLER.filter((size) => size <= largest).reduce((best, size) => (Math.abs((size + 1) / 2 - wanted) < Math.abs((best + 1) / 2 - wanted) ? size : best), 4);
    dice = [{ count: 1, sides }];
  }
  // Dice the book printed bare stay bare: a breath of 18d6 scales to 14d6,
  // never to 14d6+1.
  if (read.flat === 0) {
    return writeDice(dice, 0);
  }
  // What rounding the dice left over goes to the flat part.
  const left = Math.round(target - meanOf(dice) - flat);
  return writeDice(dice, Math.max(Math.min(0, read.flat), flat + left));
}

// An attack's whole blow holds its riders' dice ("2d10+2d6+8" with 2d6 fire
// riding it), and the fight takes them back out by type. Each part is scaled
// by itself and put together again, so the two still agree.
export function scaleAttackDamage<T extends Pick<EnemyAttack, "damage"> & Partial<Pick<EnemyAttack, "riders">>>(attack: T, ratio: number): T {
  const riders = attack.riders ?? [];
  let terms: string[] = attack.damage.replace(/\s+/g, "").match(/[+-]?[^+-]+/g) ?? [];
  let whole = true;
  for (const rider of riders) {
    const wanted = rider.dice.replace(/\s+/g, "").match(/[+-]?[^+-]+/g) ?? [];
    for (const piece of wanted) {
      const at = terms.map((term) => term.replace(/^\+/, "")).lastIndexOf(piece.replace(/^\+/, ""));
      if (at < 0) {
        whole = false;
      } else {
        terms = terms.filter((_, index) => index !== at);
      }
    }
  }
  const scaledRiders = riders.map((rider) => ({ ...rider, dice: scaleDice(rider.dice, ratio) }));
  if (!riders.length || !whole || !terms.length) {
    return { ...attack, damage: scaleDice(attack.damage, ratio), ...(riders.length && !whole ? { riders: scaledRiders } : {}) };
  }
  const base = scaleDice(terms.join("").replace(/^\+/, ""), ratio);
  return { ...attack, damage: [base, ...scaledRiders.map((rider) => rider.dice)].join("+"), riders: scaledRiders };
}

// The same changes to a printed line, so what the GM reads is what the
// engine rolls: "taking 63 (18d6) fire damage", "DC 21 Dexterity", "+14 to
// hit". A line cut short ("fire dam...") is read as far as it goes. A DC
// that is a rule's own ("DC 10 or half the damage") names no ability and
// stays.
export function scaleLine(line: string, ratio: number, bonus: number): string {
  const dealt = /\b\d+ \((\d+d\d+(?:\s*[+-]\s*\d+)?)\)(?=\s+(?:[a-z]+\s+){0,3}(?:dam|hit poi)|[^.]{0,24}\.\.\.$)/gi;
  const scaled = line.replace(dealt, (_, dice: string) => {
    const next = scaleDice(dice, ratio);
    return `${printedMean(next)} (${next.replace(/([+-])/g, " $1 ")})`;
  });
  if (!bonus) {
    return scaled;
  }
  return scaled
    .replace(/\bDC (\d+)(?= (?:Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\b|\))/g, (_, dc: string) => `DC ${shiftDc(Number(dc), bonus)}`)
    .replace(/([+-]\d+) to hit\b/g, (_, hit: string) => `${signedBonus(shiftHit(Number(hit), bonus))} to hit`);
}

const signedBonus = (value: number) => (value >= 0 ? `+${value}` : String(value));
export const shiftDc = (dc: number, bonus: number) => Math.min(30, Math.max(5, dc + bonus));
export const shiftHit = (hit: number, bonus: number) => Math.min(20, Math.max(-5, hit + bonus));
