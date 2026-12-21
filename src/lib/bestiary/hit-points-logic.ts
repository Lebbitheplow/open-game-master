import type { EnemyStats } from "@/lib/bestiary/statblock";
import { textKey } from "@/lib/language/text-logic";

// Rolled hit points (issue 1500): "A monster's hit points are presented both
// as a die expression and as an average number" (SRD 5.1, Monsters, Hit
// Points), and a GM may roll the expression for each creature. Every copy
// of a creature used to start at the average, so four bandits were four
// clones; each now rolls its own.
//
// Pure: which dice a block rolls and what a roll of them comes to.

type HitPointBlock = Pick<EnemyStats, "maxHp" | "hitDice" | "size" | "abilities">;

export type HitDice = { count: number; sides: number; bonus: number };

// "A monster's size determines the die used to calculate its hit points"
// (SRD 5.1, Monsters, Hit Dice by Size).
const DIE_BY_SIZE: Record<string, number> = { tiny: 4, small: 6, medium: 8, large: 10, huge: 12, gargantuan: 20 };

// The dice a pack row prints ("2d6", "17d10+55", "6d8 + 12"), or null for
// anything else: text that is no one run of dice is never rolled.
export function readHitDice(text: unknown): HitDice | null {
  const match = typeof text === "string" ? /^(\d{1,3})d(\d{1,3})([+-]\d{1,4})?$/i.exec(text.replace(/\s+/g, "")) : null;
  if (!match) {
    return null;
  }
  const dice = { count: Number(match[1]), sides: Number(match[2]), bonus: Number(match[3] ?? 0) };
  return dice.count >= 1 && dice.sides >= 2 ? dice : null;
}

export function hitDiceText(dice: HitDice): string {
  const bonus = dice.bonus > 0 ? `+${dice.bonus}` : dice.bonus < 0 ? String(dice.bonus) : "";
  return `${dice.count}d${dice.sides}${bonus}`;
}

const averageOf = (dice: HitDice) => (dice.count * (dice.sides + 1)) / 2 + dice.bonus;

// The dice a block rolls: the ones its book prints, else the ones the rules
// build it from, its size's die with its Constitution modifier on each ("A
// monster's Constitution modifier also affects the number of hit points it
// has. Its Constitution modifier is multiplied by the number of Hit Dice it
// possesses"), as many as come nearest its hit points. The bundled SRD
// table and a monster made by hand keep hit points and no dice; a block
// with no size is Medium, as everywhere else, and one with no scores has a
// modifier of 0.
export function hitDiceOf(block: HitPointBlock): HitDice {
  const printed = readHitDice(block.hitDice);
  if (printed) {
    return printed;
  }
  const sides = DIE_BY_SIZE[textKey(block.size ?? "")] ?? DIE_BY_SIZE.medium;
  const con = Math.floor(((block.abilities?.con ?? 10) - 10) / 2);
  // A die and its modifier are worth at least 1 hit point (a frail creature
  // of many dice), so the count is never divided by nothing.
  const each = Math.max(1, (sides + 1) / 2 + con);
  const count = Math.max(1, Math.min(999, Math.round(block.maxHp / each)));
  return { count, sides, bonus: count * con };
}

// What one creature's dice came to, from the total they showed. The block's
// own hit points stay the average: where they are the dice's average, the
// total is the creature's hit points; where they are not (a variant made
// tougher, a block whose book corrected its number, dice worked out from a
// size), the total is scaled to them, so a group still averages what the
// block says. Never under 1: "a monster has at least 1 hit point".
export function hitPointsFromRoll(block: HitPointBlock, total: number): number {
  const average = averageOf(hitDiceOf(block));
  const scaled = Math.floor(average) === block.maxHp || average <= 0 ? total : (total * block.maxHp) / average;
  return Math.max(1, Math.round(scaled));
}
