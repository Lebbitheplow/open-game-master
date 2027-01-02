import { stems } from "../language/language.ts";
import { asSentence, textKey } from "../language/text-logic.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";

// What a backstory's facts are held to, and what a plan makes of them. Pure.

const MAX_FACTS = 10;
const FACT_CHARS = 220;
const sentences = (text: string) => text.replace(/\s+/g, " ").split(/(?<=[.!?\u2026]["'\u201d\u2019)]?)\s+(?=\S)/u).map((line) => line.trim()).filter(Boolean);
const names = (text: string) => [...text.matchAll(/(?<=[\p{L}\p{N},;:]\s+["'\u201c\u2018(]?)\p{Lu}[\p{L}\p{M}'\u2019-]*/gu)].map((match) => textKey(match[0].replace(/['\u2019]s?$/u, ""))).filter((key) => key.length > 1);

// The facts a model wrote, kept only where the backstory says the same: every
// name and number in them is in it, and most of their words. A sentence of it
// that names somebody the facts left out joins them, so a rival in the last
// line is never lost to a shorter telling. Null where they would save nothing,
// or the script writes no capitals to tell a name by: the text is read whole.
export function checkedFacts(backstory: string, written: readonly string[], language: TableLanguage): string[] | null {
  const text = backstory.replace(/\s+/g, " ").trim();
  if (!/\p{Lu}/u.test(text)) {
    return null;
  }
  const whole = new Set(textKey(text).split(" "));
  const bag = new Set(stems(text, language));
  const holds = (fact: string) => {
    const said = stems(fact, language);
    return (
      names(fact).every((name) => name.split(" ").every((word) => whole.has(word))) &&
      (fact.match(/\d+/g) ?? []).every((number) => text.includes(number)) &&
      said.length > 0 &&
      said.filter((stem) => bag.has(stem)).length / said.length >= 0.6
    );
  };
  const facts = written.map((fact) => asSentence(fact.replace(/\s+/g, " ").trim())).filter((fact) => fact && fact.length <= FACT_CHARS && holds(fact));
  if (facts.length < 2) {
    return null;
  }
  const order = sentences(text);
  const told = new Set(textKey(facts.join(" ")).split(" "));
  for (const sentence of order) {
    if (names(sentence).some((name) => name.split(" ").some((word) => !told.has(word)))) {
      facts.push(sentence);
      for (const word of textKey(sentence).split(" ")) {
        told.add(word);
      }
    }
  }
  return facts.length <= MAX_FACTS && facts.every((fact) => fact.length <= FACT_CHARS) && facts.join(" ").length <= text.length * 0.8 ? facts : null;
}

// The phrase it is known by (arc-plan-check.ts ASKED_ONLY).
export const HOOK_RULE = "A hook adds nothing to what a hero did, owned or knew";

// A word that only says when puts nothing into it: "the song is still sung by a
// whistler" is the fact as it was told.
const WHEN = new Set(["again", "ever", "now", "once", "still", "today", "yet"]);

// A hook that tells a hero's own past with something put into it. "Vesper sold
// shares in ships that did not exist" was planned as "shipping passes she once
// sold shares against", and the GM told her past that way from then on. Read
// in one clause: three words of one of the hero's facts with a word between them
// that no fact of theirs has. One: a hook with more to say between them is
// telling what comes of a fact, and not the fact.
export function hookProblems(hooks: ReadonlyArray<{ act: number; text: string }>, heroes: ReadonlyArray<{ name: string; told: string }>, language: TableLanguage): string[] {
  const problems: string[] = [];
  for (const hook of hooks) {
    const clauses = hook.text.split(/[.;:!?()\u2013\u2014]|,\s|\s-\s/u);
    const hero = heroes.find((one) => one.name.split(/\s+/).some((word) => word.length > 2 && textKey(hook.text).split(" ").includes(textKey(word))));
    if (!hero?.told.trim()) {
      continue;
    }
    const own = new Set(stems(hero.name, language));
    const facts = sentences(hero.told).map((fact) => new Set(stems(fact, language).filter((stem) => !own.has(stem))));
    const all = new Set(facts.flatMap((fact) => [...fact]));
    const spliced = clauses.some((clause) => {
      const said = stems(clause, language).filter((stem) => !own.has(stem) && !WHEN.has(stem));
      return facts.some((fact) => {
        const shared = said.map((stem, at) => (fact.has(stem) ? at : -1)).filter((at) => at >= 0);
        return new Set(shared.map((at) => said[at])).size >= 3 && said.slice(shared[0], shared.at(-1)).filter((stem) => !all.has(stem)).length === 1;
      });
    });
    if (spliced) {
      problems.push(`Act ${hook.act}'s hook "${hook.text.slice(0, 120)}" tells ${hero.name}'s past otherwise than it is: ${hero.told.length <= 260 ? hero.told.trim() : "see their backstory"} ${HOOK_RULE}: it ties somebody or something of the act to it.`);
    }
  }
  return problems.slice(0, 3);
}
