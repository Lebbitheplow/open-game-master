// Words a claims reader files as something they do not say (full arc run
// 2026-12-28, 41 correction rounds). Each of these cost the table a true
// passage: the reply went back over a blow that had been rolled, a figure of
// feet, a knee on the ground, and what came back told less. The reader is a
// small model and stays one, so its claim is held to its own quote here.
//
// Pure, so scripts/test-claim-facts.mjs loads it directly.

import { textKey } from "../language/text-logic.ts";

// Someone on a knee is not down: "drops to one knee, barely standing" was
// filed as a drop at 9 hit points left. A quote that also puts them out
// ("falls to his knees, then unconscious to the floor") stays a drop.
const KNEES = /(?<!\p{L})(?:knees?|knie|knien|genou|genoux|rodillas?|ginocchi[oa]?|joelhos?)(?!\p{L})/iu;
const OUT_COLD =
  /(?<!\p{L})(?:unconscious|senseless|lifeless|collapses?|collapsed|crumples?|crumpled|dead|out cold|goes still|face[- ]down|bewusstlos|bricht zusammen|reglos|tot|inconscient|s['’]effondre|inerte|inconsciente|se desploma|svenut\p{L}|crolla|desmaiad\p{L}|desaba)(?!\p{L})/iu;

export function kneelsOnly(quote: string): boolean {
  return KNEES.test(quote) && !OUT_COLD.test(quote);
}

// A figure of distance or time is no wound: "with 45 feet of movement" was
// filed as 45 damage. Only the unit right after the figure counts, so "takes
// 12, 30 feet away" keeps its 12.
const MEASURE =
  "(?:ft|feet|foot|yards?|miles?|met(?:er|re)s?|seconds?|minutes?|hours?|rounds?|fuß|fuss|metern?|meilen?|sekunden?|minuten?|stunden?|runden?|pieds?|mètres?|secondes?|heures?|pies?|metros?|millas?|segundos?|minutos?|horas?|pied[ei]|metr[oi]|migli[oa]|second[oi]|minut[oi]|or[ae]|pés?|milhas?)(?!\\p{L})";

export function measureFigure(quote: string, value: number): boolean {
  const figures = [...quote.matchAll(new RegExp(`(?<![\\d.,])${value}(?![\\d]|[.,]\\d)`, "gu"))];
  const unit = new RegExp(`^\\s*[-\\u2010\\u2011]?\\s*${MEASURE}`, "iu");
  return figures.length > 0 && figures.every((figure) => unit.test(quote.slice((figure.index ?? 0) + figure[0].length)));
}

// "She finds it within the hour" says how soon, not that an hour went by.
const SOON = /(?<!\p{L})(?:within|inside|in under|in less than|before)\s+(?:the|an|one)\s+hour(?!\p{L})|(?<!\p{L})(?:binnen|innerhalb)\s+(?:einer|der)\s+stunde(?!\p{L})|(?<!\p{L})dans l['’]heure(?!\p{L})|(?<!\p{L})en menos de una hora(?!\p{L})|(?<!\p{L})entro un['’]ora(?!\p{L})/iu;

export function withinTheHour(quote: string): boolean {
  return SOON.test(quote);
}

// What somebody still has this turn hands the turn to nobody: "Wren's action
// is spent; her movement remains." was filed as her turn being over and cut,
// and the table was told nothing of what she had left. English words, as the
// other turn phrasings beside it in claims-logic.ts are.
const OF_A_TURN = "(?:bonus actions?|actions?|movement|(?:feet|ft)(?: of movement)?|attacks?|swings?|strikes?|shots?|speed)";
const STILL_THERE = new RegExp(
  `\\b(?:has|have|had|got|with)\\b[^.!?]*\\b${OF_A_TURN}\\b[^.!?]*\\b(?:left|remaining|unspent|to spend|in (?:him|her|them))\\b|\\b(?:has|have) (?:still |yet )?(?:(?:his|her|their|a|an|one)\\s+)?(?:full |bonus |more |whole )*${OF_A_TURN}\\b[^.!?]*\\b(?:left|still|remaining|unspent)\\b|\\b${OF_A_TURN}\\b\\s+(?:still\\s+)?(?:remains?|(?:is|are) (?:still )?(?:left|unspent|there))\\b|\\bstill (?:has|have)\\b[^.!?]*\\b${OF_A_TURN}\\b`,
  "i",
);
const TURN_ENDS = /\b(?:turn|round)\s+(?:is\s+|are\s+)?(?:now\s+)?(?:over|done|ends?|ended|passes|finished)\b|\bends?\s+(?:his|her|their|the)\s+turn\b|\b(?:now|it is|it['’]s)\s+\p{Lu}[\p{L}'’]*['’]s?\s+turn\b/u;

export function tellsWhatIsLeft(quote: string): boolean {
  return STILL_THERE.test(quote) && !TURN_ENDS.test(quote);
}

// An attacker filed as the one attacked: "Soldier 1's two longsword swings go
// wide" came back as a miss on Soldier 1, whom nobody had swung at, though
// the server had rolled those very swings. The quote is the creature's own
// blow when it names the creature before any other fighter and has nothing
// happen to it. `names`: the fighters, the creature's own first.
const TAKES_IT =
  /\b(?:takes?|taking|took|suffers?|staggers?|reels?|recoils?|dodges?|ducks?|parries|parry|blocks?|deflects?|evades?|sidesteps?|slips? (?:aside|away|back)|leans? away|twists? (?:aside|away)|bleeds?|(?:is|are|gets?) (?:hit|struck|missed|cut|caught|opened))\b/i;

const wordsOf = (name: string) => textKey(name).split(" ").filter((word) => word.length >= 3);

export function ownSwing(quote: string, creature: string, others: readonly string[]): boolean {
  if (TAKES_IT.test(quote)) {
    return false;
  }
  const said = textKey(quote).split(" ");
  const firstOf = (names: readonly string[]) => {
    const at = said.findIndex((word) => names.some((name) => word === name || word === `${name}'s`));
    return at < 0 ? Number.POSITIVE_INFINITY : at;
  };
  const own = wordsOf(creature);
  const at = firstOf(own);
  return Number.isFinite(at) && at <= firstOf(others.flatMap(wordsOf).filter((word) => !own.includes(word)));
}
