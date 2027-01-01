// Notes the Game Master makes before a scene is played: one odd thing about
// a place, how a person talks and what they want just now.
//
// Asked for a scene cold, a small model describes any tavern and voices any
// innkeeper: it writes the reply, keeps the rules and picks the tools in one
// go, and what is particular is the first thing to go. A person who runs
// games well has a line on each of these before anyone sits down. So the
// same model is asked for that line on its own, between turns, while the
// table reads (scene-notes.ts), and the turn is handed the finished note.
//
// Dependency-free so scripts/test-scene-notes.mjs can drive it.

import { clipText, containsPhrase, textKey } from "../language/text-logic.ts";
import { replyJsonObject } from "../reply-json-logic.ts";

// A note left blank was asked for and not given: it is told to nobody, and
// keeps a model that cannot answer from being asked after every turn.
export type PlaceNote = { name: string; detail: string };
// `beat`: the beat of the story their want was written for.
export type PersonNote = { name: string; manner: string; wants: string; beat: string };
export type SceneNotes = { places: PlaceNote[]; people: PersonNote[] };

export const NO_SCENE_NOTES: SceneNotes = { places: [], people: [] };

// Kept a campaign: the oldest go first, and are written again if the party
// comes back.
const PLACES_KEPT = 24;
const PEOPLE_KEPT = 40;
// Asked for in one call, so it stays a short one.
const PLACES_ASKED = 2;
const PEOPLE_ASKED = 4;
// Told to the narrator in one turn.
const PEOPLE_TOLD = 3;
// Replies told at a place before its odd detail is old news.
export const PLACE_DETAIL_REPLIES = 3;
const NAME_CHARS = 120;
const NOTE_CHARS = 220;

const line = (value: unknown, max = NOTE_CHARS) => (typeof value === "string" ? clipText(value.replace(/\s+/g, " ").trim(), max) : "");
const rows = (value: unknown) => (Array.isArray(value) ? value.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object") : []);

export function normalizeSceneNotes(raw: unknown): SceneNotes {
  const record = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    places: rows(record.places)
      .map((row) => ({ name: line(row.name, NAME_CHARS), detail: line(row.detail) }))
      .filter((note) => note.name)
      .slice(-PLACES_KEPT),
    people: rows(record.people)
      .map((row) => ({ name: line(row.name, NAME_CHARS), manner: line(row.manner), wants: line(row.wants), beat: line(row.beat, 400) }))
      .filter((note) => note.name)
      .slice(-PEOPLE_KEPT),
  };
}

export type ScenePerson = { name: string; about: string; manner?: string };
export type SceneAsk = { places: string[]; people: ScenePerson[] };

// What the scene at hand and the next step of the story still lack, or null.
// Someone's want is written again when the story has moved to another beat;
// how they talk is theirs for good, and goes back with the ask.
export function sceneNotesOwed(notes: SceneNotes, scene: { places: readonly string[]; people: readonly ScenePerson[]; beat: string }): SceneAsk | null {
  const placed = new Set(notes.places.map((note) => textKey(note.name)));
  const known = new Map(notes.people.map((note) => [textKey(note.name), note]));
  const seen = new Set<string>();
  const once = (name: string) => {
    const key = textKey(name);
    return Boolean(key) && !seen.has(key) && Boolean(seen.add(key));
  };
  const places = scene.places.filter((name) => once(name) && !placed.has(textKey(name))).slice(0, PLACES_ASKED);
  seen.clear();
  const beat = line(scene.beat, 400);
  const people = scene.people
    .filter((person) => once(person.name) && known.get(textKey(person.name))?.beat !== beat)
    .slice(0, PEOPLE_ASKED)
    .map((person) => {
      const manner = known.get(textKey(person.name))?.manner;
      return manner ? { ...person, manner } : person;
    });
  return places.length || people.length ? { places, people } : null;
}

export const SCENE_NOTES_PROMPT_START = "You prepare a tabletop RPG game master's private notes for the next scene";

export const SCENE_NOTES_SYSTEM = `${SCENE_NOTES_PROMPT_START}. The players never see them. Answer with exactly one JSON object and nothing else:
{"places":[{"name":"","detail":""}],"people":[{"name":"","manner":"","wants":""}]}
One entry for each place and person listed, under the name as given.
detail: one odd, concrete thing the characters could notice there with their senses and ask about, that belongs to this place and this story and would not fit any other. Not the weather, the light, the smell of the room or how quiet it is.
manner: how this person talks and what they do while talking, so the players know them with no name said: the kind of words they use, what they keep coming back to, what they will not say. Not their looks, and not one word for their mood. Give each person a manner unlike the others'. Where a manner is given, copy it.
wants: what they are after in this very scene, small and practical, that they could get or be refused in the next few minutes, and why it matters to them today. It may cut across what the party wants. It must agree with what is known of them.
One sentence each, under 30 words. Contradict nothing that has happened. Invent no new people and no deaths. The players know only what stands under "What the players were told" and what was told at the table. A detail is what their eye or hand would find: it does not name or show what the plan keeps secret, explain the trouble in this story, point to who is behind it, or put anything uncanny where the story has none.`;

export type SceneBackground = { story: string; known: string; beat: string; recent: string };

export function sceneNotesRequest(ask: SceneAsk, background: SceneBackground): string {
  return [
    background.story ? `The story as planned (secret):\n${background.story}` : "",
    background.known ? `What the players were told:\n${background.known}` : "",
    background.beat ? `Where the story stands:\n${background.beat}` : "",
    background.recent ? `The last things told at the table:\n${background.recent}` : "",
    ask.places.length ? `Places to note:\n${ask.places.map((name) => `- ${name}`).join("\n")}` : "",
    ask.people.length ? `People to note:\n${ask.people.map((person) => `- ${person.name}${person.about ? `: ${person.about}` : ""}${person.manner ? ` [manner: ${person.manner}]` : ""}`).join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

// A note for each place and person asked about, under the names they were
// asked by, blank where the reply holds none. An entry about anyone else is
// left out: the narrator would take it for someone who is here.
export function readSceneNotes(reply: string, ask: SceneAsk, beat: string): SceneNotes {
  const read = normalizeSceneNotes(replyJsonObject(reply));
  return {
    places: ask.places.map((name) => ({ name, detail: read.places.find((note) => textKey(note.name) === textKey(name))?.detail ?? "" })),
    people: ask.people.map((person) => {
      const note = read.people.find((entry) => textKey(entry.name) === textKey(person.name));
      return { name: person.name, manner: person.manner ?? note?.manner ?? "", wants: note?.wants ?? "", beat };
    }),
  };
}

export function withSceneNotes(notes: SceneNotes, read: SceneNotes): SceneNotes {
  const merged = <T extends { name: string }>(kept: readonly T[], fresh: readonly T[]) => {
    const renewed = new Set(fresh.map((note) => textKey(note.name)));
    return [...kept.filter((note) => !renewed.has(textKey(note.name))), ...fresh];
  };
  return normalizeSceneNotes({ places: merged(notes.places, read.places), people: merged(notes.people, read.people) });
}

export type CastMember = { name: string; location: string; aliases?: readonly string[]; inView?: boolean };

// Who of the cast is in the scene: those the newest lines name, and the rest
// of those at the party's place or travelling with it.
export function castInScene<T extends CastMember>(cast: readonly T[], place: string, text: string): { named: T[]; present: T[] } {
  const here = textKey(place);
  const isNamed = (person: T) => [person.name, ...(person.aliases ?? [])].some((name) => name && containsPhrase(text, name));
  return {
    named: cast.filter(isNamed),
    present: cast.filter((person) => !isNamed(person) && (person.inView || (here && textKey(person.location) === here))),
  };
}

// The narrator's block for the scene at hand, or "".
export function sceneNotesBlock(notes: SceneNotes, scene: { place: string; people: readonly string[]; repliesHere: number }): string {
  const place = scene.repliesHere < PLACE_DETAIL_REPLIES ? notes.places.find((note) => note.detail && textKey(note.name) === textKey(scene.place)) : undefined;
  const people = scene.people
    .flatMap((name) => notes.people.filter((note) => (note.manner || note.wants) && textKey(note.name) === textKey(name)))
    .slice(0, PEOPLE_TOLD);
  if (!place && !people.length) {
    return "";
  }
  return [
    "Your notes for this scene (yours alone: play them, never state or quote them, and what has happened at the table outranks them):",
    ...(place ? [`- Here: ${place.detail}`] : []),
    ...people.map((note) => `- ${note.name}${note.manner ? ` talks like this: ${note.manner}` : ""}${note.wants ? ` Wants now: ${note.wants}` : ""}`),
  ].join("\n");
}
