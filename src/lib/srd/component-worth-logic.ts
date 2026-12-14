// The worth a granted spell component takes from the rulebook when the GM
// gives it none. A costly component counts at cast time only when its line
// records its worth (src/lib/dm/cast-materials.ts), and a small model
// granting a story's gift ("Forked Brass Rod", a temple's rod for Plane
// Shift) leaves the worth out, so the spell the story set up is refused.
// The worth is not invented: it is the SRD price printed for that component,
// and the grant's audit line says which spell's it is.
//
// Only an unambiguous match is priced:
// - the item's last word (its noun) is a word of the component;
// - at least two of the item's words are words of the component, or its one
//   word is (a "Pearl");
// - every component it matches carries the same price. A diamond is priced
//   differently by Revivify, Raise Dead and Resurrection, so a diamond keeps
//   needing the GM to say what it is worth.
// Pure: the database side lists the spells (src/lib/dm/component-worth.ts).

import { textKey, words } from "@/lib/language/text-logic";

export type PricedComponent = { spell: string; what: string; gp: number };

// Words that say nothing of what a component is.
const STOP = new Set([
  "worth", "least", "which", "spell", "consumes", "consumed", "with", "each", "that", "this", "the", "and",
  "from", "your", "must", "have", "into", "such", "made", "total", "value", "together", "for", "one", "per",
  "piece", "pinch", "small", "tiny", "rare", "sprinkling", "powdered", "crushed", "gold", "pieces",
]);

// A component's or an item's words, folded, a plural's s taken off.
export function componentWords(text: string): string[] {
  return [
    ...new Set(
      words(textKey(text))
        .filter((word) => word.length >= 3 && !STOP.has(word) && !/\d/.test(word))
        .map((word) => (word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word)),
    ),
  ];
}

// The rulebook worth of the component an item is, or null when it is none
// or more than one price could be meant.
export function inferredComponentWorth(itemName: string, components: readonly PricedComponent[]): { gp: number; spells: string[] } | null {
  const item = componentWords(itemName);
  const noun = item.at(-1);
  if (!noun) {
    return null;
  }
  const needed = Math.min(2, item.length);
  const matched = components.filter((component) => {
    const theirs = new Set(componentWords(component.what));
    return theirs.has(noun) && item.filter((word) => theirs.has(word)).length >= needed;
  });
  const prices = new Set(matched.map((component) => component.gp));
  if (prices.size !== 1) {
    return null;
  }
  return { gp: [...prices][0], spells: [...new Set(matched.map((component) => component.spell))] };
}
