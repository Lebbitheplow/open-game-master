// A spell whose die follows its target (issue 1539): Toll the Dead rolls
// d8s at a creature at full hit points and d12s at one that has lost any.
// The dice a spell rolls were read from its row and its text with no target
// in hand, so every cast path rolled the smaller die at a wounded creature.
// The rule is read from the spell's own words, so a table's homebrew spell
// worded the same way follows it too. Pure, no database.

// The die the spell's text names, and the one it rolls at a wounded target.
export type WoundedDie = { from: number; to: number };

// Who the dice are rolled at. Temporary hit points are not part of either
// number, so a creature at its maximum behind a ward is not wounded.
export type DiceTarget = { currentHp: number; maxHp: number };

const WOUNDED =
  /\b(?:missing (?:any (?:of its )?)?(?:of its )?hit points|lost any (?:of its )?hit points|below its hit point maximum|is (?:already )?(?:wounded|injured))\b/i;
const SWAPS = /\b(?:instead|rather than)\b/i;
const DICE = /(\d+)d(\d+)/g;

// Whether the creature has lost any of its hit points.
export function missingHitPoints(target: DiceTarget | null | undefined): boolean {
  return Boolean(target) && target!.currentHp < target!.maxHp;
}

// The die swap a spell's text states for a target missing hit points, or
// null. Only a swap of the same number of dice counts ("1d8 ..., or 1d12
// instead if it has already lost any hit points"): extra dice against a
// wounded creature are another rule, and this reads none into them.
export function woundedDieOf(desc: string): WoundedDie | null {
  const first = new RegExp(DICE.source).exec(desc);
  if (!first) {
    return null;
  }
  const from = Number(first[2]);
  for (const sentence of desc.split(/(?<=[.!?])\s+/)) {
    if (!WOUNDED.test(sentence) || !SWAPS.test(sentence)) {
      continue;
    }
    for (const term of sentence.matchAll(DICE)) {
      const to = Number(term[2]);
      if (term[1] === first[1] && to !== from) {
        return { from, to };
      }
    }
  }
  return null;
}

// The dice with the swap made: every die of the spell's own size, at every
// cantrip tier or slot level the dice have grown to.
export function woundedDice(dice: string, swap: WoundedDie): string {
  return dice.replace(new RegExp(`(\\d+)d${swap.from}\\b`, "g"), `$1d${swap.to}`);
}
