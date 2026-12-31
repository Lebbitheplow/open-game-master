// What a new story is made from before a model plans it: ingredients drawn
// by the server, and names that are not the model's usual ones. Pure, so
// scripts/test-story-seeds.mjs can hold it; the tables are
// story-seed-tables.ts and the call that uses it is story-pitch.ts.

import { MOTIVES, NAME_POOLS, PRICES, STAGES, TROUBLES, TURNS, WORN_NAMES, WRINKLES, type NamePool } from "./story-seed-tables.ts";

export type StorySeed = {
  trouble: string;
  motive: string;
  turn: string;
  stages: [string, string];
  price: string;
};

export type Rng = () => number;

function pick<T>(list: readonly T[], rng: Rng): T {
  return list[Math.min(list.length - 1, Math.floor(rng() * list.length))];
}

export function drawSeed(rng: Rng): StorySeed {
  const first = Math.min(STAGES.length - 1, Math.floor(rng() * STAGES.length));
  const step = 1 + Math.min(STAGES.length - 2, Math.floor(rng() * (STAGES.length - 1)));
  return {
    trouble: pick(TROUBLES, rng),
    motive: pick(MOTIVES, rng),
    turn: pick(TURNS, rng),
    stages: [STAGES[first], STAGES[(first + step) % STAGES.length]],
    price: pick(PRICES, rng),
  };
}

// The table's own words come first: an ingredient is there for what the
// premise leaves open.
export function seedLines(seed: StorySeed): string {
  return [
    "Ingredients drawn by lot for this story. Reword them to fit this world, and drop any that fights what the table wrote:",
    `- The trouble: ${seed.trouble}.`,
    `- The one behind it wants ${seed.motive}.`,
    `- What turns it over: ${seed.turn}.`,
    `- Two places it passes through: ${seed.stages[0]}; ${seed.stages[1]}.`,
    `- What winning costs: ${seed.price}.`,
  ].join("\n");
}

// One line for an act written once play is under way, so that act four is not
// act two again in another valley.
export function wrinkleLine(rng: Rng): string {
  return `Drawn by lot for this act; work it in where it fits what has happened, and leave it out if it cannot: ${pick(WRINKLES, rng)}.`;
}

// ---- names ----

// Which names fit this world, or null where the server has none to offer: a
// table that plays in another language, a genre the table wrote itself, and a
// world pack, which brings its own.
export function namePoolFor(setting: { genre: string; worldPack?: string; language: string }): NamePool | null {
  if (setting.language !== "english" || setting.worldPack) {
    return null;
  }
  switch (setting.genre) {
    case "high_fantasy":
    case "dark_fantasy":
      return NAME_POOLS.old;
    case "mystery":
    case "horror":
    case "steampunk":
      return NAME_POOLS.town;
    case "cyberpunk":
    case "post_apocalyptic":
      return NAME_POOLS.late;
    default:
      return null;
  }
}

const KINDS = ["f", "m", "n", "family", "place"] as const;

// FNV-1a: the same short hash the map generator seeds itself with.
function hash(text: string): number {
  let value = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    value ^= text.charCodeAt(i);
    value = Math.imul(value, 0x01000193);
  }
  return value >>> 0;
}

// A pool in this campaign's own order. The worn names take the first of it,
// one each, and the names offered to a planner come from the rest, so that
// neither can hand out a name the other has given somebody.
function campaignOrder(pool: readonly string[], campaignId: string): string[] {
  return [...pool].sort((a, b) => hash(`${campaignId}:${a}`) - hash(`${campaignId}:${b}`));
}

export function offeredNames(pool: NamePool, campaignId: string, rng: Rng): { people: string[]; places: string[] } {
  const rest = Object.fromEntries(
    KINDS.map((kind) => [kind, campaignOrder(pool[kind], campaignId).slice(WORN_NAMES[kind].length)]),
  ) as Record<(typeof KINDS)[number], string[]>;
  const draw = (kind: (typeof KINDS)[number]) => {
    const list = rest[kind];
    return list.length ? list.splice(Math.min(list.length - 1, Math.floor(rng() * list.length)), 1)[0] : "";
  };
  const person = (kind: "f" | "m" | "n", family: boolean) => [draw(kind), family ? draw("family") : ""].filter(Boolean).join(" ");
  return {
    people: [person("f", true), person("m", true), person("f", false), person("m", false), person("f", true), person("m", true), person("n", true)],
    places: [draw("place"), draw("place"), draw("place"), draw("place")],
  };
}

export function namesLine(names: { people: string[]; places: string[] }): string {
  return `Names nobody in this world has used yet, for the people and places you invent (take the ones that suit, in any order, and leave the rest): ${names.people.join(", ")}; places: ${names.places.join(", ")}.`;
}

// Capitals only and a whole word, so "vane" on a roof stays one. The names
// are this file's own English ones, never a player's text.
const isWordChar = (char: string | undefined) => char !== undefined && /\p{L}|\p{N}/u.test(char);

function replaceWhole(text: string, from: string, to: string): string {
  let out = "";
  let at = 0;
  for (;;) {
    const found = text.indexOf(from, at);
    if (found < 0) {
      return out + text.slice(at);
    }
    const whole = !isWordChar(text[found - 1]) && !isWordChar(text[found + from.length]);
    out += text.slice(at, found) + (whole ? to : from);
    at = found + from.length;
  }
}

function holdsWhole(text: string, name: string): boolean {
  return replaceWhole(text, name, "") !== text;
}

// The names every plan reaches for, given a name of this campaign's own. One
// that is in `given` (what the planner was told: the premise, the sheets, the
// plan so far, the play) is somebody's already and stays. The same worn name
// becomes the same new one in every call of a campaign, so the plan's Maren
// and act 1's Maren are still one person.
export function withFreshNames(text: string, given: string, pool: NamePool | null, campaignId: string): string {
  if (!pool) {
    return text;
  }
  let out = text;
  for (const kind of KINDS) {
    const order = campaignOrder(pool[kind], campaignId);
    // The longest first: "Vaelthorne" is not "Vael" with a tail, and "the
    // Whispering Woods" is one place.
    const span = WORN_NAMES[kind].length;
    const worn = WORN_NAMES[kind].map((name, index) => ({ name, index })).sort((a, b) => b.name.length - a.name.length);
    for (const { name, index } of worn) {
      if (!out.includes(name) || holdsWhole(given, name)) {
        continue;
      }
      // One already somebody else's here (a hero, or the Maren of an earlier
      // call) passes the turn to the next in line.
      const line = order.filter((_, at) => at % span === index);
      const fresh = line.find((candidate) => !holdsWhole(given, candidate)) ?? line[0];
      if (fresh) {
        out = replaceWhole(out, name, fresh);
      }
    }
  }
  return out;
}

// ---- the pitch's reply ----

export const PITCH_MARK = "===";
const MIN_PITCH = 300;
const MAX_PITCH = 3_000;

// The story it settled on: what follows the last mark. A reply without one,
// or with next to nothing after it, is no pitch, and planning goes on
// without.
export function parsePitch(reply: string): string | null {
  const at = reply.lastIndexOf(PITCH_MARK);
  if (at < 0) {
    return null;
  }
  const story = reply.slice(at + PITCH_MARK.length).replace(/^[=\s]+/, "").trim();
  return story.length >= MIN_PITCH ? story.slice(0, MAX_PITCH) : null;
}

// Asked in prose, before any form is filled in: a model that has to invent a
// story and write it as JSON in the same breath writes the first story it
// knows. The marks of that first story are named here because they were 78 of
// 88 of this game's captured plans.
export const PITCH_SYSTEM = `You are the story editor of a tabletop campaign that an AI Game Master will run. Your job is to find the story worth telling, before anybody plans it. Write plain prose: no JSON, no headings, no lists.

What the table wrote is fixed. Its premise, its places, its people and its first job stand exactly as written, and the story grows out of them. The genre says how the world looks and feels; it is not the plot.

First pitch three different stories for this table, two or three sentences each. Make them different in kind: in who is doing wrong and why, not only in where it happens.

Then choose the one a player would least expect and would most want to tell a friend about. Write a line with only ${PITCH_MARK} and tell that story in 250 to 350 words, as the whole truth, for the Game Master alone:
- who is behind it: one person or group, what they want, why they are sure they are right, and what they do to stop the heroes who come near it;
- what everybody believes at the start, what is really going on, and how the heroes could find out;
- the different places it goes through, and the moment that turns it over;
- a hard choice with no clean answer, and what winning costs;
- how it touches at least one of the heroes by name.
Give every person a name, a trade, and one particular thing they do, carry or say that nobody else would. Give every place one thing in it that a visitor would talk about.

Most campaigns are the same one: something ancient that was sealed or buried is waking, a cult serves it, a relic or a ritual holds it. Tell that one only if the table's own premise asks for it. People with reasons make better trouble than evils with none.`;
