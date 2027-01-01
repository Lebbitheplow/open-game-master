// What the table is read before the first scene: the world they are about to
// walk into, who stands beside them, and what brings them there.
//
// The opening narration was asked for all of that and a first decision in one
// reply, and told "where you are, what do you do": a player who had just made
// a hero knew neither the place nor the others at the table. So the telling
// is a call of its own (prologue.ts), made before the secret story is
// planned. It is given only what the players may know, so it has nothing to
// give away, and they read it while the rest is prepared.
//
// Dependency-free so scripts/test-prologue.mjs can drive it.

import { clipText } from "../language/text-logic.ts";
import { closingQuestion } from "./narration-tidy-logic.ts";

export type PrologueHero = {
  // Name and pronouns (arc-story-logic.ts heroLine).
  who: string;
  // "level 3 halfling rogue, background criminal".
  calling: string;
  companion: boolean;
  appearance: string;
  manner: string;
  backstory: string;
  // What they did in the campaigns before this one.
  deeds: readonly string[];
};

export type PrologueFacts = {
  // The setting in a line or two, and the table's own words for it.
  world: readonly string[];
  // What everybody knows at the start: the premise as the players read it.
  premise: string;
  // Where the first scene opens, and when.
  scene: string;
  place: string;
  when: string;
  heroes: readonly PrologueHero[];
  // Why they are together, when the table said.
  together: string;
};

const LOOKS_CHARS = 260;
const BACKSTORY_CHARS = 420;
const DEED_CHARS = 200;
const PREMISE_CHARS = 2_400;
const WORLD_CHARS = 1_200;
const TOGETHER_CHARS = 800;

// A paragraph for the world, one for what brings them here, and a few
// sentences a hero. Past six heroes each gets less.
export function prologueWords(heroes: number): number {
  return Math.min(420, 150 + 45 * Math.max(1, heroes));
}

export const PROLOGUE_PROMPT_START = "You write the prologue a table hears before the first scene of its tabletop RPG campaign.";

// `players`: the heroes the players play, without companions. One player is
// spoken to, several are told of by name, as the scenes after it do.
export function prologueSystem(heroes: number, players: number): string {
  const drawn = "drawn from what their player wrote and true to it. Of a backstory tell only what others could have heard: where they come from, what they did for a living, how they are spoken of. What they did wrong, fled or hide is for their player to tell, and you do not say that there is something untold. Say what can be seen and heard, never what a hero thinks, feels, wants or decides.";
  const party =
    players === 1
      ? `Then the hero of the one player who is listening, told to them as "you" from the first word to the last, with the hero's name said once: what people notice about you first and one thing they say of you or have seen you do, ${drawn}${heroes > 1 ? " Whoever travels with them is told of by name, after them." : " This hero has come alone: nobody else is hired, sent or travelling with them."}`
      : `Then the heroes, by name and in the third person, each in about as many words as the others: what the others noticed first and one thing people say of them or have seen them do, ${drawn}`;
  return `${PROLOGUE_PROMPT_START} The players have only just made their heroes and know nothing of this world. When it ends they know what kind of place this is, who stands beside them and why they are here, and they want to begin.

Write it as ${prologueWords(heroes)} words of plain, spoken prose in short paragraphs, in this order:
First the world, as somebody who lives there would tell it: how people here live and earn, one custom or fear they all share, and what has lately gone wrong. Two or three concrete things, no history lesson.
${party}
Last, what ${heroes > 1 ? "brings them together and what they have" : "brings them here and what they have"} been asked or have come to do. Then set the place where the first scene opens in front of them in two or three sentences, what can be seen, heard and smelled on getting there, and stop.

Tell only what everybody knows: what stands below, and ordinary life around it. Nothing is told that happens out of the heroes' sight. The trouble is exactly the one you are told of: no second one, no dead, no victims and no powers it was not given, and no hint at who or what is behind it. Where you are not told something, leave it out. Somebody who has no name below is called by their trade or standing: the reeve, a clerk. Say nothing as your own opinion, ask the players nothing and settle nothing for them. No title, no headings, no lists, no long dashes. Answer with the prologue alone.`;
}

const oneLine = (text: string, max: number) => clipText(text.replace(/\s+/g, " ").trim(), max);

function heroLines(hero: PrologueHero): string {
  const parts = [
    `${hero.who}: ${hero.calling}${hero.companion ? ", travels with them as a companion" : ""}`,
    hero.appearance ? `looks: ${oneLine(hero.appearance, LOOKS_CHARS)}` : "",
    hero.manner ? `manner: ${oneLine(hero.manner, LOOKS_CHARS)}` : "",
    hero.backstory ? `backstory: ${oneLine(hero.backstory, BACKSTORY_CHARS)}` : "",
    hero.deeds.length ? `known for: ${hero.deeds.map((deed) => oneLine(deed, DEED_CHARS)).join(" | ")}` : "",
  ];
  return `- ${parts.filter(Boolean).join("; ")}`;
}

export function prologueRequest(facts: PrologueFacts): string {
  const block = (title: string, text: string) => (text.trim() ? `${title}:\n${text.trim()}` : "");
  return [
    block("The world", clipText(facts.world.filter(Boolean).join("\n"), WORLD_CHARS)),
    block("What everybody knows at the start", clipText(facts.premise, PREMISE_CHARS)),
    block("Where the first scene opens", [facts.scene, facts.place ? `The place: ${facts.place}` : "", facts.when ? `The time: ${facts.when}` : ""].filter(Boolean).join("\n")),
    block("Why they are together, as the table wrote it", clipText(facts.together, TOGETHER_CHARS)),
    block("The heroes", facts.heroes.map(heroLines).join("\n")),
  ]
    .filter(Boolean)
    .join("\n\n");
}

// Less than this is no prologue: a refusal, a title, a call that broke off.
// Counted in characters, since Chinese has no spaces to count words by.
const LEAST_CHARS = 300;
const LEAST_CHARS_HAN = 100;
const ENDS_WHOLE = /[.!?…。！？]["'”’“»)\]」』]*$/u;
const TITLE_LINE = /^\s*(?:#{1,6}\s.*|\*\*[^*\n]+\*\*|__[^_\n]+__|[-*_]{3,})\s*$/u;
const LABEL_LINE = /^[^\s.!?。！？][^\n.!?。！？]{0,60}:?$/u;

// The reply as the table reads it, or "" when it is none: a title or a rule
// around it goes, so does a question at its end (the first scene asks), and a
// sentence the reply's cap cut in two.
export function readPrologue(reply: string): string {
  const paragraphs = reply
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .map((paragraph) =>
      paragraph
        .split("\n")
        .filter((line) => !TITLE_LINE.test(line))
        .join("\n")
        .trim(),
    )
    .filter(Boolean);
  if (paragraphs.length > 1 && LABEL_LINE.test(paragraphs[0])) {
    paragraphs.shift();
  }
  let text = paragraphs.join("\n\n");
  if (!ENDS_WHOLE.test(text)) {
    const stops = [...text.matchAll(/[.!?…。！？]["'”’“»)\]」』]*(?=\s|$)|[。！？]/gu)];
    const last = stops.at(-1);
    text = last ? text.slice(0, last.index + last[0].length) : "";
  }
  for (let asked = closingQuestion(text); asked; asked = closingQuestion(text)) {
    text = text.slice(0, text.lastIndexOf(asked)).trim();
  }
  return text.length >= (/\p{Script=Han}/u.test(text) ? LEAST_CHARS_HAN : LEAST_CHARS) ? text : "";
}
