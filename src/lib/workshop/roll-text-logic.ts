import { isValidExpression } from "../dice.ts";

// The rolls a printed line holds, for prep: "+4 to hit" rolls a d20 with
// the bonus, "9 (2d6 + 2)" and a bare "6d6" roll their dice. The words are
// split into plain runs and rollable ones, in order, so the screen can make
// each roll a button in place and leave the rest as it was printed. Only
// expressions the dice engine reads become rolls. Pure.

export type RollPart =
  | { text: string }
  | { text: string; roll: { expression: string; kind: "attack" | "damage" } };

// One pattern, read left to right: an attack bonus, a printed average with
// its dice, or dice on their own.
const ROLLS = /([+−-]\d{1,2}) to hit|(\d{1,4}) \((\d{1,3}d\d{1,3}(?:\s*[+−-]\s*\d{1,3})?)\)|\b(\d{1,3}d\d{1,3}(?:\s*[+−-]\s*\d{1,3})?)\b/g;

const compact = (dice: string) => dice.replace(/\s+/g, "").replace(/−/g, "-");

export function rollParts(text: string): RollPart[] {
  const parts: RollPart[] = [];
  let at = 0;
  ROLLS.lastIndex = 0;
  for (let match = ROLLS.exec(text); match; match = ROLLS.exec(text)) {
    const [whole, bonus, , printedDice, bareDice] = match;
    const expression = bonus ? `1d20${compact(bonus).startsWith("-") ? "" : "+"}${compact(bonus).replace(/^\+/, "")}` : compact(printedDice ?? bareDice ?? "");
    if (!isValidExpression(expression)) continue;
    if (match.index > at) parts.push({ text: text.slice(at, match.index) });
    parts.push({ text: whole, roll: { expression, kind: bonus ? "attack" : "damage" } });
    at = match.index + whole.length;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}

export function hasRolls(text: string): boolean {
  return rollParts(text).some((part) => "roll" in part);
}
