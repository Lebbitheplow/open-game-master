import { asSentence } from "../language/text-logic.ts";

// What the party is told of a piece of news. Pure, so scripts/test-news-told.mjs
// loads it directly.
//
// The world writes its news for the GM, in the GM's own notes: a faction "gained
// ground toward" its whole goal, an NPC "achieved" theirs, a world arc by its
// name. Goals, arcs and whose side a person is on are marked GM-only everywhere
// else, and an imported adventure's goals are its author's notes, so a table
// that walked into a street read three of them in full. Word carries that
// something happened, never the note it was written from.
//
// Applied as a fact or a chronicle line is read, never to what is stored: the GM
// keeps the whole of it, and a table that heard such news before is helped too.

export type ToldNews = {
  text: string;
  // The fact's subject is the GM's as well: a world arc's own name.
  namesArc: boolean;
};

const gained = (name: string) => `${name} is said to have gained influence.`;
const lost = (name: string) => `${name} is said to have lost influence.`;
const won = (name: string) => `${name} is said to have got what they were after.`;
const beat = (winner: string, loser: string) => `${winner} is said to have got the better of ${loser}.`;
const turned = (name: string) => `${name} is said to have changed sides.`;

// Who changed sides (npc-allegiance-logic.ts sideChangeFact): the factions are
// left out, since whose an NPC is was the GM's to know.
const SIDE_CHANGES = [
  /^With .+ broken, (.+?) (?:went over to .+|walked away from it)\.$/u,
  /^(.+?) broke with .+ over a quarrel with .+ and (?:joined .+|serves no faction now)\.$/u,
  /^(.+?) left .+ and joined .+, whose aims are closer to their own\.$/u,
  /^(.+?) joined .+, whose aims are close to their own\.$/u,
];

// Where a GM's note begins inside a piece of news. A world arc's rung is meant
// to be heard: only the arc's name before it is not.
const NOTES =
  /"[^"]+" advanced: | (?:gained ground toward|suffered a setback in|achieved what they were working toward): | grew stronger as "| outmaneuvered (.+?) in their rivalry over "/gu;

function toldNote(note: string, name: string, loser: string | undefined): string {
  if (loser) return beat(name, loser);
  if (note.startsWith(" suffered")) return lost(name);
  if (note.startsWith(" achieved")) return won(name);
  return gained(name);
}

const isRung = (note: string) => note.startsWith('"');

function toldSentence(sentence: string): string {
  for (const change of SIDE_CHANGES) {
    const name = change.exec(sentence)?.[1];
    if (name) return turned(name);
  }
  return sentence;
}

export function sentencesOf(text: string): string[] {
  return text.split(/(?<=[.!?…]["”’)]?)\s+/u).filter(Boolean);
}

export function toldNews(fact: string): ToldNews {
  const said = fact.replace(/^Off-screen,\s*/iu, "");
  const [first] = said.matchAll(NOTES);
  if (!first) return { text: toldSentence(said) === said ? fact : toldSentence(said), namesArc: false };
  if (isRung(first[0])) {
    const rung = said.slice(first.index + first[0].length).trim();
    return { text: asSentence(rung.charAt(0).toUpperCase() + rung.slice(1)), namesArc: true };
  }
  return { text: toldNote(first[0], said.slice(0, first.index).trim(), first[1]), namesArc: false };
}

// A row of world facts as everyone but the record itself reads it: news the
// party has heard is what word told them, and the rest is as written.
export function toldFact(row: { subject: string; fact: string; known_by: string; source: string }): { subject: string; fact: string } {
  if (row.source !== "simulation" || row.known_by !== "party") return { subject: row.subject, fact: row.fact };
  const told = toldNews(row.fact);
  return { subject: told.namesArc ? "" : row.subject, fact: told.text };
}

const NEWS_LINE = /^(Word reaches you(?: in (.+?))?)(?:, \d+ pieces of news)?: ([\s\S]+)$/u;

export function newsLineParts(content: string): { place: string; news: string } | null {
  const line = NEWS_LINE.exec(content);
  return line ? { place: line[2] ?? "", news: line[3] } : null;
}

// A chronicle line written before the party was told less than the GM: its
// pieces run together, so a note is dropped up to the name the next one opens
// with. The count in its head goes too, since what followed a note is dropped
// with it. A line with no note in it is returned as it is.
export function toldNewsLine(content: string): string {
  const line = NEWS_LINE.exec(content);
  if (!line) return content;
  const [, head, , body] = line;
  const told: string[] = [];
  let at = 0;
  let inNote = false;
  const keep = (text: string) => {
    if (!inNote) told.push(...sentencesOf(text.trim()).map(toldSentence));
  };
  for (const note of body.matchAll(NOTES)) {
    const before = body.slice(at, note.index);
    if (isRung(note[0])) {
      keep(before);
      inNote = false;
    } else {
      const name = sentencesOf(before).at(-1) ?? "";
      keep(before.slice(0, before.length - name.length));
      told.push(toldNote(note[0], name, note[1]));
      inNote = true;
    }
    at = note.index + note[0].length;
  }
  keep(body.slice(at));
  const news = told.join(" ");
  return news === body ? content : `${head}: ${news}`;
}
