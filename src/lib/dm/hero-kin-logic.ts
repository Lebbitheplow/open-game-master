import { kinAgrees, kinWord, type Kin } from "../language/kin-words.ts";
import { textKey } from "../language/text-logic.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";

// Whose kin a hero's people are (arc run 2027-01-01).
//
// A player hoped their hero would find his sisters Pim and Dorrit. The story
// written for the campaign made Dorrit another woman's dying daughter, hung
// the whole quest on it, and the GM told both. A name that stands beside a kin
// word in what a player wrote is that hero's, and a plan that calls them
// another's is written again. Pure.

export type HeroKin = { name: string; kin: Kin; hero: string };

const NAME = /^\p{Lu}[\p{L}\p{M}'\u2019-]*$/u;
const OWNER = /['\u2019]s?$/u;

type Token = { word: string; gap: string };
function tokens(text: string): Token[] {
  const out: Token[] = [];
  let end = 0;
  for (const match of text.matchAll(/[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}'\u2019-]*/gu)) {
    out.push({ word: match[0], gap: text.slice(end, match.index) });
    end = match.index + match[0].length;
  }
  return out;
}

const spaced = (gap: string) => /^\s+$/u.test(gap);
const isName = (token: Token | undefined) => Boolean(token) && NAME.test(token!.word) && !OWNER.test(token!.word);

// Every name a text sets beside a kin word: after it ("her sisters Pim and
// Dorrit"), or before it ("Dorrit, his sister"; "Dorrit is Fen's sister").
function kinIn(text: string, language: TableLanguage): Array<{ name: string; kin: Kin }> {
  const all = tokens(text);
  const found: Array<{ name: string; kin: Kin }> = [];
  all.forEach((token, at) => {
    const kin = kinWord(token.word.replace(OWNER, ""), language);
    if (!kin || OWNER.test(token.word)) {
      return;
    }
    let next = at + 1;
    let name = "";
    const close = () => {
      if (name) {
        found.push({ name, kin });
      }
      name = "";
    };
    if (isName(all[next]) && spaced(all[next].gap)) {
      while (isName(all[next]) && !kinWord(all[next].word, language)) {
        const joined = name && spaced(all[next].gap);
        if (!joined) {
          close();
        }
        name = joined ? `${name} ${all[next].word}` : all[next].word;
        next += 1;
        // "Pim and Dorrit": one short word between two names.
        if (!isName(all[next]) && /^\p{Ll}{1,4}$/u.test(all[next]?.word ?? "") && spaced(all[next].gap) && isName(all[next + 1]) && spaced(all[next + 1].gap)) {
          close();
          next += 1;
        } else if (!/^\s*,?\s*$/u.test(all[next]?.gap ?? ".")) {
          break;
        }
      }
      close();
      return;
    }
    // Back over whose kin they are, to a name set off from it or joined to it
    // by one short word.
    let back = at - 1;
    while (back >= 0 && at - back <= 3 && spaced(all[back + 1].gap) && (OWNER.test(all[back].word) || /^\p{Ll}{1,5}$/u.test(all[back].word))) {
      back -= 1;
    }
    if (back >= 0 && back < at - 1 && isName(all[back]) && (spaced(all[back + 1].gap) ? /^\p{Ll}/u.test(all[back + 1].word) : /^\s*[,(\u2013\u2014-]\s*$/u.test(all[back + 1].gap))) {
      found.push({ name: all[back].word, kin });
    }
  });
  return found;
}

// Whom each hero's player says is theirs: read from the backstory and what
// they hope the story holds.
export function heroKin(heroes: ReadonlyArray<{ name: string; told: string }>, language: TableLanguage): HeroKin[] {
  const own = new Set(heroes.flatMap((hero) => [textKey(hero.name), ...hero.name.split(/\s+/).map(textKey)]));
  const all: HeroKin[] = [];
  for (const hero of heroes) {
    for (const { name, kin } of kinIn(hero.told, language)) {
      if (!own.has(textKey(name)) && !all.some((entry) => textKey(entry.name) === textKey(name))) {
        all.push({ name, kin, hero: hero.name });
      }
    }
  }
  return all;
}

// The same, as a planner is told it.
export function kinLine(kin: readonly HeroKin[]): string {
  return kin.length ? `Kin of the heroes, and nobody else's: ${kin.map((entry) => `${entry.name} (${entry.hero}'s ${entry.kin})`).join(", ")}.` : "";
}

// A plan that makes one of them somebody else's.
export function kinProblems(planText: string, kin: readonly HeroKin[], language: TableLanguage): string[] {
  if (!kin.length) {
    return [];
  }
  const said = kinIn(planText, language);
  return kin.flatMap((entry) => {
    const other = said.find((one) => textKey(one.name) === textKey(entry.name) && !kinAgrees(one.kin, entry.kin));
    return other ? [`${entry.name} is ${entry.hero}'s ${entry.kin}, and is called a ${other.kin} here. A hero's kin is theirs alone: give that part to somebody else, or leave it out.`] : [];
  });
}
