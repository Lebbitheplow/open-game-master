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
// How one of the story's big moments is played: what is already happening,
// the words that are said, what it asks of the party. `beat`: the beat it is
// for, "" for the opening.
export const MOMENTS = ["opening", "climax"] as const;
export type MomentKind = (typeof MOMENTS)[number];
export type MomentNote = { kind: MomentKind; beat: string; first: string; line: string; press: string };
export type SceneNotes = { places: PlaceNote[]; people: PersonNote[]; moments: MomentNote[] };

export const NO_SCENE_NOTES: SceneNotes = { places: [], people: [], moments: [] };

// Kept a campaign: the oldest go first, and are written again if the party
// comes back.
const PLACES_KEPT = 24;
const PEOPLE_KEPT = 40;
const MOMENTS_KEPT = 3;
// Asked for in one call, so it stays a short one.
const PLACES_ASKED = 2;
const PEOPLE_ASKED = 4;
// Told to the narrator in one turn.
const PEOPLE_TOLD = 3;
// Replies told at a place before its odd detail is old news.
export const PLACE_DETAIL_REPLIES = 3;
const NAME_CHARS = 120;
const NOTE_CHARS = 220;
const BEAT_CHARS = 400;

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
      .map((row) => ({ name: line(row.name, NAME_CHARS), manner: line(row.manner), wants: line(row.wants), beat: line(row.beat, BEAT_CHARS) }))
      .filter((note) => note.name)
      .slice(-PEOPLE_KEPT),
    moments: rows(record.moments)
      .flatMap((row) => MOMENTS.filter((kind) => kind === row.kind).map((kind) => ({ kind, beat: line(row.beat, BEAT_CHARS), first: line(row.first), line: line(row.line), press: line(row.press) })))
      .slice(-MOMENTS_KEPT),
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
  const beat = line(scene.beat, BEAT_CHARS);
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
    moments: [],
  };
}

export function withSceneNotes(notes: SceneNotes, read: SceneNotes): SceneNotes {
  const merged = <T extends { name: string }>(kept: readonly T[], fresh: readonly T[]) => {
    const renewed = new Set(fresh.map((note) => textKey(note.name)));
    return [...kept.filter((note) => !renewed.has(textKey(note.name))), ...fresh];
  };
  return normalizeSceneNotes({ places: merged(notes.places, read.places), people: merged(notes.people, read.people), moments: [...notes.moments, ...read.moments] });
}

// The big moment the party is coming to, or null: the opening before anything
// is told, and the last beat of an act while it is the one being played.
export function momentAhead(beats: ReadonlyArray<{ text: string; status: string; act: number }>, told: boolean): { kind: MomentKind; beat: string } | null {
  if (!told) {
    return { kind: "opening", beat: "" };
  }
  const active = beats.find((beat) => beat.status === "active");
  const more = active && beats.some((beat) => beat.act === active.act && beat.status === "pending");
  return active && !more ? { kind: "climax", beat: line(active.text, BEAT_CHARS) } : null;
}

export const momentNote = (notes: SceneNotes, moment: { kind: MomentKind; beat: string }): MomentNote | undefined =>
  notes.moments.find((note) => note.kind === moment.kind && note.beat === moment.beat);

// A reply written cold opens on the weather and lands an act's end like any
// other turn. Rewriting it once it was told would cost the table the wait and
// could change what the dice had settled, so the moment is worked out before
// it comes and the turn is told once.
const MOMENT_ASKS: Record<MomentKind, string> = {
  opening: `the opening of the adventure. Answer with exactly one JSON object and nothing else: {"first":"","line":"","press":""}
first: what is already happening, in motion, the moment the characters look up: one odd, concrete event at this exact place that no other story opens on. Not weather, light, silence, or someone collapsing or arriving with a message.
line: the first words someone says to the characters, as they would say them, in the middle of what they are doing, and who says them.
press: what makes the characters act in the next minute: something that will be lost or decided if they only watch.
The players know only what stands under "What the players were told". What else the plan keeps secret is neither shown nor said here, not even in part.`,
  climax: `the end of an act, when what the party has worked toward comes to a head. Answer with exactly one JSON object and nothing else: {"first":"","line":"","press":""}
first: the one concrete thing that happens as it comes to a head, at the place it happens, that cannot be taken back. Something seen or heard, drawn from what this story has already shown.
line: what the person who stands against them says then, in their own words, as someone who believes they are right, and who says it.
press: what the characters have to choose or do at once, and what each way costs.`,
};

export const momentSystem = (kind: MomentKind) =>
  `${SCENE_NOTES_PROMPT_START}, one of the story's big moments: ${MOMENT_ASKS[kind]}
The players never see it. One sentence each, under 35 words. Keep to the story and to what has happened. Settle nothing: the players and the dice decide how it goes. Invent no deaths, and give away none of the story's secrets before its time: nobody says where to find who or what the characters are after, or who is behind the trouble. Put in nothing uncanny the story does not hold.`;

// The reply as this moment's note, blank when it holds none, so it is asked
// for once.
export function readMomentNote(reply: string, moment: { kind: MomentKind; beat: string }): SceneNotes {
  const read = replyJsonObject(reply);
  return normalizeSceneNotes({ moments: [{ ...(read && typeof read === "object" ? read : {}), ...moment }] });
}

const MOMENT_HEADINGS: Record<MomentKind, string> = {
  opening: "How you open (yours alone: play it, in your own words, all of it in this reply):",
  climax: "How this act comes to a head (yours alone: hold it until play gets there, then play it in your own words; what has happened at the table outranks it):",
};

export function momentBlock(note: MomentNote | undefined): string {
  const lines = note ? [["What happens", note.first], ["What is said", note.line], ["What it asks of them", note.press]].filter(([, text]) => text) : [];
  return note && lines.length ? [MOMENT_HEADINGS[note.kind], ...lines.map(([label, text]) => `- ${label}: ${text}`)].join("\n") : "";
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
