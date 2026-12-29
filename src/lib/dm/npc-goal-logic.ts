// Goal collisions between NPCs, read with the table language's Snowball
// stemmer and stop list (src/lib/language). Its own module, apart from
// npc-logic.ts, because the browser imports that one and the stemmer is
// server-only. Pure, so scripts/test-npc-agency.mjs loads it directly.

import type { TableLanguage } from "../schemas/game-settings-options.ts";
import { stems } from "../language/language.ts";
import { tableLowerCase, words } from "../language/text-logic.ts";

export type GoalCollision = { a: string; b: string; over: string };

// Each goal's words by stem, function words dropped, keeping the word as
// written for the fact that reports the rivalry.
function goalTerms(text: string, language: TableLanguage): Map<string, string> {
  const terms = new Map<string, string>();
  for (const word of words(text)) {
    const [stem] = stems(word, language);
    if (stem && word.length > 3 && !terms.has(stem)) {
      terms.set(stem, word);
    }
  }
  return terms;
}

// What a goal is after is said in its main clause: "who walked into the
// water two nights ago" after the comma is how it came about. Cut at the
// first clause mark any language writes.
const CLAUSE_END = /[,;:()\u2013\u2014]|\s-\s/u;

function mainClause(text: string): string {
  const cut = text.search(CLAUSE_END);
  return cut > 0 ? text.slice(0, cut) : text;
}

// A word an English goal does rather than wants: "see the raiders stopped",
// "get his brother stopped from joining", "wants to escape the valley". Two
// strangers were rivals "over stopped" (issue 1681). A verb after "to" or
// "will", or one ending in -ed or -ing, unless an article or a possessive
// stands before it with nothing of its own after it: "ruin the wedding" is
// after the wedding, "find the missing heir" after the heir.
const ENGLISH_BEFORE_VERB = new Set(["to", "will", "would", "can", "could", "must", "should", "may", "might", "not", "never"]);
const ENGLISH_BEFORE_NOUN = /^(?:the|an?|his|her|their|its|my|our|your|this|that|these|those|every|any|no|\p{L}+['’]s)$/iu;

function isDeed(clause: readonly string[], index: number, language: TableLanguage): boolean {
  const word = clause[index];
  if (language !== "english" || word !== tableLowerCase(word, language)) {
    return false;
  }
  const before = tableLowerCase(clause[index - 1] ?? "", language);
  if (ENGLISH_BEFORE_VERB.has(before) && !word.endsWith("s")) {
    return true;
  }
  const next = clause[index + 1];
  return /(?:ed|ing)$/.test(word) && stems(word, language)[0] !== word && !(ENGLISH_BEFORE_NOUN.test(before) && !(next && stems(next, language).length));
}

// `deed`: a word of what the person does (isDeed), never what they are after.
type StakeTerm = { word: string; opening: boolean; named: boolean; deed: boolean };

// The main clause's words by stem. `opening` marks the first word that is
// not a function word: in "To learn what took her son" and "Find a carter"
// that is what the person does. `named` marks a word written with a capital
// inside the clause: a name, or a noun where the language capitalises nouns
// ("die Mühlen kaufen"), which is never the doing.
function stakeTerms(text: string, language: TableLanguage): Map<string, StakeTerm> {
  const terms = new Map<string, StakeTerm>();
  let opened = false;
  const clause = words(mainClause(text));
  clause.forEach((word, index) => {
    const [stem] = stems(word, language);
    if (!stem) {
      return;
    }
    const opening = !opened;
    opened = true;
    if (word.length > 3 && !terms.has(stem)) {
      const first = word.charAt(0);
      terms.set(stem, { word, opening, named: index > 0 && first !== tableLowerCase(first, language), deed: isDeed(clause, index, language) });
    }
  });
  return terms;
}

// Every stem a set of texts holds: the places, the people and the story a
// stake is never a word of.
function stemsOf(texts: readonly string[], language: TableLanguage): Set<string> {
  return new Set(texts.flatMap((text) => [...goalTerms(text, language).keys()]));
}

// Two NPCs whose session goals name the same thing in their main clauses
// are after the same prize; the caller resolves each collision with opposed
// dice. A shared word alone is no stake: the run of 2026-12-26 made a
// ferryman and a fisherman's wife rivals over "walked" (both had lost someone
// who walked into the lake), two mourners rivals over "learn", and a widow
// and the alderman rivals over "bell", the story's own subject.
// "Significant" comes from the campaign's own goals, not a word list: a stem
// in more than half of `pool` (every goal its NPCs have) is what all its
// goals say ("wants", "the party"), while one only two goals share always
// counts, so a small campaign still sees its rivalries.
// A place is where the story stands, not what anyone is after: "get the
// cart out of the ford" and "leave the ford with the strongbox" are two
// people at one ford, not rivals for it. So a word of a place the campaign
// knows (`places`: its locations and where its NPCs are found) names no
// prize, and nor does a word of `backdrop`: the people of the cast and the
// story itself (its title, premise, antagonist, world threads), which is
// everybody's business and nobody's prize. The word both goals open with is
// what the two do, not what they want, unless it is a name or a capitalised
// noun. How many goals share a word does not decide it: three NPCs after one
// strongbox are rivals for it, whoever else mentions it.
export function detectGoalCollisions(
  npcs: Array<{ name: string; goalText: string }>,
  language: TableLanguage,
  pool: readonly string[],
  places: readonly string[] = [],
  backdrop: readonly string[] = [],
): GoalCollision[] {
  const frequency = new Map<string, number>();
  for (const goal of pool) {
    for (const stem of goalTerms(goal, language).keys()) {
      frequency.set(stem, (frequency.get(stem) ?? 0) + 1);
    }
  }
  const common = (stem: string) => {
    const count = frequency.get(stem) ?? 0;
    return count > 2 && count > pool.length / 2;
  };
  const placeStems = stemsOf(places, language);
  const backdropStems = stemsOf(backdrop, language);
  const terms = npcs.map((npc) => stakeTerms(npc.goalText, language));
  const collisions: GoalCollision[] = [];
  for (let indexA = 0; indexA < npcs.length; indexA += 1) {
    for (let indexB = indexA + 1; indexB < npcs.length; indexB += 1) {
      // Reported by the rarest word the two goals share.
      const [prize] = [...terms[indexA]]
        .filter(([stem, mine]) => {
          const theirs = terms[indexB].get(stem);
          if (!theirs || common(stem) || placeStems.has(stem) || backdropStems.has(stem)) {
            return false;
          }
          return !mine.deed && !theirs.deed && (!(mine.opening && theirs.opening) || (mine.named && theirs.named));
        })
        .sort(([one], [other]) => (frequency.get(one) ?? 0) - (frequency.get(other) ?? 0));
      if (prize) {
        collisions.push({ a: npcs[indexA].name, b: npcs[indexB].name, over: prize[1].word });
      }
    }
  }
  return collisions;
}

// One outcome per rivalry: the result is written on the two people's
// relations with its stake (`rivalryNote`), and a pair that has one for this
// stake is not rolled again. Every pass (each chapter close, each rest, each
// journey) rolled the same rivalry anew, so the table read "Neris
// outmaneuvered Corl" and "Corl outmaneuvered Neris" in one piece of news. A
// note from before the stake was kept ("rival", "outmaneuvered") settles
// whatever the two were rivals over.
export function rivalryNote(side: "won" | "lost", over: string): string {
  return `${side === "won" ? "rival" : "outmaneuvered"} over ${over}`;
}

export function rivalrySettled(
  relations: ReadonlyArray<{ npcName: string; note?: string }>,
  other: string,
  over: string,
  language: TableLanguage,
): boolean {
  const key = (text: string) => words(text).map((word) => stems(word, language)[0] ?? tableLowerCase(word, language)).join(" ");
  return relations.some((relation) => {
    if (key(relation.npcName) !== key(other) || !relation.note) {
      return false;
    }
    const noted = /^(?:rival|outmaneuvered)(?: over (.+))?$/u.exec(relation.note);
    return Boolean(noted) && (!noted![1] || key(noted![1]) === key(over));
  });
}

// A goal that is the story's own business: it shares a word with what the
// story is called and who it is against (`core`), or two with what the story
// says more widely (`wider`: its premise, its world threads). Such a goal is
// not won off screen while the story is still being played: the run of
// 2026-12-26 read "Alderman Besskara achieved what they were working toward:
// Stop the disappearances quietly" a quarter of an hour after "Twelve
// townsfolk walk into the lake in a single night".
export function goalIsStorys(goalText: string, language: TableLanguage, core: readonly string[], wider: readonly string[]): boolean {
  const goal = [...goalTerms(goalText, language).keys()];
  const coreStems = stemsOf(core, language);
  if (goal.some((stem) => coreStems.has(stem))) {
    return true;
  }
  const widerStems = stemsOf(wider, language);
  return goal.filter((stem) => widerStems.has(stem)).length >= 2;
}

// Whether a goal is one the table has played: a passage the person spoke in
// holds at least half of what the goal names (two words at the least, all of
// a goal with fewer), their own name aside. What came of it there is the
// scene's, so no die says off screen that they "achieved" it: the run read
// that a widower had re-cut a lamp's binding right after he had refused to at
// the table (arc run 2026-12-28, #11).
export function goalOnStage(goalText: string, language: TableLanguage, passages: readonly string[], names: readonly string[]): boolean {
  const own = stemsOf(names, language);
  const goal = [...goalTerms(goalText, language).keys()].filter((stem) => !own.has(stem));
  const enough = Math.min(goal.length, Math.max(2, Math.ceil(goal.length / 2)));
  return enough > 0 && passages.some((passage) => {
    const said = stemsOf([passage], language);
    return goal.filter((stem) => said.has(stem)).length >= enough;
  });
}

// Whether two texts share a word that carries meaning: how a world thread is
// known for the antagonist's own (src/lib/dm/world-tick.ts).
export function sharesWord(text: string, other: string, language: TableLanguage): boolean {
  const mine = goalTerms(text, language);
  return [...goalTerms(other, language).keys()].some((stem) => mine.has(stem));
}
