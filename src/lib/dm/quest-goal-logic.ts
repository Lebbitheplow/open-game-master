import { stems } from "../language/language.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";

// Whether two quests ask the party for the same thing.
//
// Each planner names its quests afresh: eleven were opened in three acts, two
// of them one locked door under two names, and a third song quest joined while
// the first still stood open (arc run 2027-01-01). Names tell nothing there,
// so what the two say is compared, by the words that carry it. Measured over
// every pair of that run's fifteen quests: its doubles share 36 of a hundred
// or more of the shorter one's words, and at least four; no other pair comes
// near both. Kept out of arc-logic.ts, which the browser loads. Pure.

type Quest = { name: string; goal: string };

const SHARED = 4;
const SHARE = 0.35;
// A stem this short carries no goal where words are spelled in letters; a
// Chinese or Japanese word is often a single sign.
const SHORT = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]{1,2}$/u;

const bag = (quest: Quest, language: TableLanguage) => new Set(stems(`${quest.name} ${quest.goal}`, language).filter((stem) => !SHORT.test(stem)));

export function sameGoal(a: Quest, b: Quest, language: TableLanguage): boolean {
  const [one, other] = [bag(a, language), bag(b, language)];
  const shared = [...one].filter((stem) => other.has(stem)).length;
  return shared >= SHARED && shared / Math.min(one.size, other.size) >= SHARE;
}
