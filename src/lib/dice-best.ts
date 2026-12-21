// What dice roll at best, and the largest die among them: "2d6+3" is 15 with
// a d6. Read by a weapon's damage, an item's heal and a feature action's
// dice alike. Its own module, free of the item tables, because the feature
// actions' checks (src/lib/srd/feature-actions.ts) ride every campaign page's
// first load and item-uses.ts carries the magic item catalog with it. Pure.
export function bestRoll(dice: string): { best: number; sides: number } {
  let best = 0;
  let sides = 0;
  for (const term of dice.matchAll(/(\d*)d(\d+)/gi)) {
    const die = Number(term[2]);
    best += (term[1] ? Number(term[1]) : 1) * die;
    sides = Math.max(sides, die);
  }
  for (const flat of dice.replace(/\d*d\d+/gi, "").matchAll(/[+-]?\d+/g)) {
    best += Number(flat[0]);
  }
  return { best, sides };
}
