// Things the story holds and no sheet does (arc run 2026-12-28, #65). The
// read of an exchange for hand-offs (item-read-logic.ts) sees one passage and
// the packs. Two kinds of thing slipped through it for whole acts: a thing the
// plan means the party to find, lying in the story since an earlier turn ("Ode
// takes the journal with her"), and a thing a hero's own story says they carry
// ("one living seed in a clay jar"), held in every scene and on no sheet.
//
// This says which of those the exchange speaks of, so the read is told of them
// beside the packs. Asked only then: an exchange that names neither is read
// with the request it always had. The reader still decides, from the
// narration, whether a hero has the thing.
//
// Pure, so scripts/test-enforce-story-things.mjs loads it directly.

import { stems } from "../language/language.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";

export type StoryThing = {
  // Whose own story says it, for a thing a hero came with; absent for one the
  // plan means the party to find.
  owner?: string;
  // The words that name it: the plan's step, or the sentence of the hero's
  // own story.
  text: string;
};

// How many of a text's own words an exchange must share before it speaks of
// it: one alone ("glass" in a land of glass) says nothing.
const SHARED = 2;
const LISTED = 3;

const sentences = (text: string) => (text.match(/[^.!?\n]+[.!?]*/g) ?? []).map((part) => part.trim()).filter(Boolean);

// Of what the plan wants found and what each hero's own story says, the parts
// this exchange speaks of and no sheet answers for.
export function thingsSpokenOf(
  input: {
    // The open steps of the act that are a thing to find.
    toFind: readonly string[];
    heroes: ReadonlyArray<{ name: string; story: string; carried: readonly string[]; said: string }>;
    narration: string;
  },
  language: TableLanguage,
): StoryThing[] {
  const told = new Set(stems(input.narration, language));
  const names = new Set(input.heroes.flatMap((hero) => stems(hero.name, language)));
  const everyone = new Set([...told, ...input.heroes.flatMap((hero) => stems(hero.said, language))]);
  // A name of what is carried whose every word the text holds is that thing,
  // found and on a sheet already.
  const held = (text: string, carried: readonly string[]) => {
    const within = new Set(stems(text, language));
    return carried.some((name) => {
      const own = stems(name, language);
      return own.length > 0 && own.every((stem) => within.has(stem));
    });
  };
  const shares = (text: string, spoken: ReadonlySet<string>) => new Set(stems(text, language).filter((stem) => spoken.has(stem) && !names.has(stem)));
  const things: StoryThing[] = [];
  const carried = input.heroes.flatMap((hero) => hero.carried);
  for (const text of input.toFind) {
    if (shares(text, everyone).size >= SHARED && !held(text, carried)) {
      things.push({ text });
    }
  }
  for (const hero of input.heroes) {
    const said = new Set(stems(hero.said, language));
    for (const text of sentences(hero.story)) {
      const shared = shares(text, said);
      if (shared.size >= SHARED && [...shared].some((stem) => told.has(stem)) && !held(text, hero.carried)) {
        things.push({ owner: hero.name, text });
      }
    }
  }
  return things.slice(0, LISTED);
}

// The lines the read is given for them, after the packs. Empty with none.
export function storyThingsText(things: readonly StoryThing[]): string {
  if (!things.length) {
    return "";
  }
  const lines = things.map((thing) => (thing.owner ? `- from ${thing.owner}'s own story: "${thing.text}"` : `- for the party to find: "${thing.text}"`));
  return `\nOn no sheet yet:\n${lines.join("\n")}\nWhen the narration has a party character take one of these things along, carry it, or hold and use it as theirs, that is their "gains" now, even if it was found or owned before this turn; name the thing itself in a few words ("the surveyor's journal"). A thing listed here that the narration does not put in their keeping is no item.\n`;
}
