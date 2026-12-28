import { languagesNamedIn } from "@/lib/homebrew/language-data";
import { followsLanguage, type Listener } from "@/lib/language/understands-logic";
import { blockText, type BlockParts } from "@/lib/dm/block-parts-logic";

// What the GM is told of a language made in the workshop (issue #1609), and
// when: only on a turn it bears on, because the newest lines name it or a
// creature standing here speaks it. A table with no such language, and every
// other turn of a table with one, sends nothing. It stands with the parts of
// the prompt that change each turn, so the rules a local model keeps cached
// are the same with it and without it. Pure.

// Two at a time, the ones just named before the ones merely spoken here.
export const LANGUAGES_IN_PLAY_MAX = 2;
const NAMES_MAX = 4;

export type InPlayLanguage = { name: string; speakers: string; sound: string };

function listed(names: string[]): string {
  if (names.length <= NAMES_MAX) return names.join(", ");
  return `${names.slice(0, NAMES_MAX).join(", ")} and ${names.length - NAMES_MAX} more`;
}

export function languagesInPlay(input: {
  languages: InPlayLanguage[];
  // The newest lines of play and the scene.
  text: string;
  // Who is here with a stat block, by the languages line it prints.
  here: Array<{ name: string; line: string }>;
}): Array<InPlayLanguage & { spokenBy: string[] }> {
  const names = input.languages.map((language) => language.name);
  const said = new Set(languagesNamedIn(input.text, names));
  const found = input.languages.map((language) => ({
    ...language,
    said: said.has(language.name),
    spokenBy: [...new Set(input.here.filter((creature) => languagesNamedIn(creature.line, [language.name]).length).map((creature) => creature.name))],
  }));
  return found
    .filter((language) => language.said || language.spokenBy.length)
    .sort((a, b) => Number(b.said) - Number(a.said))
    .slice(0, LANGUAGES_IN_PLAY_MAX)
    .map(({ name, speakers, sound, spokenBy }) => ({ name, speakers, sound, spokenBy }));
}

// Said only where it can matter: somebody here speaks it, and not all of the
// party follows. The server keeps the words from the rest
// (src/lib/language/spoken-logic.ts), so the narrator has no rule about who
// may know them to hold in mind, and no tool to call.
// The second of two is told in fewer words.
const spokenHere = (language: string, first: boolean) =>
  first
    ? ` Write every line spoken in it as [${language}: what it says in plain words], brackets and all, and never tell its meaning outside them; only those who understand it are shown the words.`
    : ` Its lines the same way, as [${language}: ...].`;

export function languagesBlock(inPlay: ReturnType<typeof languagesInPlay>, heroes: Array<Listener & { name: string }>): string {
  const parts = languagesParts(inPlay, heroes);
  return parts ? blockText(parts) : "";
}

// The same block as its heading and one entry a language.
export function languagesParts(inPlay: ReturnType<typeof languagesInPlay>, heroes: Array<Listener & { name: string }>): BlockParts | null {
  let first = true;
  const lines = inPlay.map((language) => {
    const knows = heroes.filter((hero) => followsLanguage(hero, language.name)).map((hero) => hero.name);
    const understood = !knows.length ? "no hero understands it" : knows.length === heroes.length ? "every hero understands it" : `only ${listed(knows)} understand${knows.length === 1 ? "s" : ""} it`;
    const sealed = language.spokenBy.length > 0 && knows.length < heroes.length;
    const note = sealed ? spokenHere(language.name, first) : "";
    first = first && !sealed;
    return `- ${language.name}${language.speakers ? ` (${language.speakers})` : ""}${language.sound ? `, sounds like: ${language.sound}` : ""}${language.spokenBy.length ? `. Spoken here by ${listed(language.spokenBy)}` : ""}. Of the party, ${understood}.${note}`;
  });
  return lines.length ? { sections: [{ heading: "Languages in play:", entries: lines }] } : null;
}
