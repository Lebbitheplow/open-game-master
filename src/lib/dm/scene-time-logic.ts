// Time that passes by itself, and clock times as people say them.
//
// The clock used to move only when a tool moved it: a rest, a ritual, travel,
// pass_time. A storyteller that never called pass_time left it standing: 19:00
// through a ritual, a row across a lake and back, a cellar search and a walk
// through town, and 09:40 through a whole act (arc run 2026-12-26, #27). The
// sky, the torches and every timed effect stood with it.
//
// So a move between places takes its travel time, and a scene out of a fight
// takes a few minutes, by these rules; the storyteller still sets the time
// whenever the story says how long (take_rest, pass_time, travel), and then
// nothing is added.
//
// Pure: no database.
import { breakDown, MINUTES_PER_DAY, type CalendarDefinition, type Instant } from "@/lib/dm/calendar";
import type { PlaceDistance } from "@/lib/overworld/places";
import type { PlaceKind } from "@/lib/dm/notice-logic";
import { textKey } from "@/lib/language/text-logic";

// The minutes a walk to a place takes when the call says how far it lies. A
// journey of days is the travel tool's (its camps, its forced marches, its
// weather), so it passes nothing here.
export const DISTANCE_MINUTES: Record<PlaceDistance, number> = {
  nearby: 10,
  "a few hours": 3 * 60,
  "half a day": 4 * 60,
  "a day": 8 * 60,
  "several days": 0,
};

// Rooms of one building or one dungeon; places of one town; anywhere else.
export const ROOM_TO_ROOM_MINUTES = 2;
export const ACROSS_THE_PLACE_MINUTES = 10;
export const ELSEWHERE_MINUTES = 15;

export type MoveRead = {
  // What the move_party call said of the distance, if anything.
  distance: PlaceDistance | null;
  // The bigger place each is part of, "" for a place of its own.
  from: { name: string; partOf: string; kind: PlaceKind | null };
  to: { name: string; partOf: string; kind: PlaceKind | null };
};

// Place names as the engine keys them everywhere.
const key = (name: string) => textKey(name);

// The minutes a move between two places takes.
export function moveMinutes(move: MoveRead): number {
  if (move.distance) {
    return DISTANCE_MINUTES[move.distance];
  }
  const from = key(move.from.name);
  const to = key(move.to.name);
  const related =
    (key(move.from.partOf) !== "" && key(move.from.partOf) === key(move.to.partOf)) || key(move.from.partOf) === to || key(move.to.partOf) === from;
  if (!related) {
    return ELSEWHERE_MINUTES;
  }
  const roofed = (kind: PlaceKind | null) => kind === "indoors" || kind === "underground";
  return roofed(move.from.kind) && roofed(move.to.kind) ? ROOM_TO_ROOM_MINUTES : ACROSS_THE_PLACE_MINUTES;
}

// What a story turn out of a fight did, as its tool calls say it.
export type SceneRead = {
  // The names of the tools the turn ran, refused calls left out.
  calls: readonly string[];
  // The skills its checks rolled, by id ("investigation"), and whether any
  // used a tool kit (thieves' tools on a lock).
  skills: readonly string[];
  usedTools: boolean;
};

export const TALK_MINUTES = 2;
export const ATTEMPT_MINUTES = 5;
export const SEARCH_MINUTES = 10;

// Tools that set the time themselves: after one of them the turn adds none.
export const CLOCK_SETTING_TOOLS: ReadonlySet<string> = new Set(["take_rest", "pass_time", "travel", "downtime"]);
// Checks and attempts: something was tried, beyond talk.
const ATTEMPT_TOOLS: ReadonlySet<string> = new Set(["request_roll", "group_check", "check_notice", "social_check", "scene_check", "damage_object", "lift", "npc_reaction", "haggle"]);
// The skills that are a search or a study rather than a moment's try.
const SEARCH_SKILLS: ReadonlySet<string> = new Set(["investigation", "survival", "medicine"]);

// The minutes a scene took: talk, an attempt, a search. Null when the
// storyteller set the time in the turn.
export function sceneMinutes(scene: SceneRead): number | null {
  if (scene.calls.some((name) => CLOCK_SETTING_TOOLS.has(name))) {
    return null;
  }
  if (scene.usedTools || scene.skills.some((skill) => SEARCH_SKILLS.has(skill))) {
    return SEARCH_MINUTES;
  }
  return scene.calls.some((name) => ATTEMPT_TOOLS.has(name)) ? ATTEMPT_MINUTES : TALK_MINUTES;
}

// A clock time as it is said: "23:00", "23.00", "23h", "11pm", "11 pm",
// "11:30 p.m.", "midnight", "noon". The minute of the day, or null.
export function clockTimeOf(text: string): number | null {
  const said = text.trim().toLowerCase().replace(/\b([ap])\.m\.?/g, "$1m").replace(/(\d)\.(\d)/g, "$1:$2");
  if (said === "midnight") {
    return 0;
  }
  if (said === "noon" || said === "midday") {
    return 12 * 60;
  }
  const match = /^(\d{1,2})(?:[:h](\d{2})?)?\s*(am|pm)?$/.exec(said);
  if (!match) {
    return null;
  }
  let hour = Number(match[1]);
  const minute = match[2] ? Number(match[2]) : 0;
  if (match[3]) {
    if (hour < 1 || hour > 12) {
      return null;
    }
    hour = (hour % 12) + (match[3] === "pm" ? 12 : 0);
  }
  return hour > 23 || minute > 59 ? null : hour * 60 + minute;
}

// The minutes from `now` to the next time the clock reads `minuteOfDay`: a
// whole day when it reads that already.
export function minutesUntil(now: Instant, minuteOfDay: number): number {
  const ahead = (minuteOfDay - (now % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return ahead === 0 ? MINUTES_PER_DAY : ahead;
}

const two = (value: number) => String(value).padStart(2, "0");

// An instant as a clock time for the table, told against `now`: "19:10",
// "03:10 tomorrow", or with its date when it is further off. `bare`: the
// clock time alone, as pass_time's `until` takes it.
export function clockTimeFrom(calendar: CalendarDefinition, now: Instant, at: Instant, bare = false): string {
  const date = breakDown(calendar, at);
  const time = `${two(date.hour)}:${two(date.minute)}`;
  const days = Math.floor(at / MINUTES_PER_DAY) - Math.floor(now / MINUTES_PER_DAY);
  if (bare || days === 0) {
    return time;
  }
  return days === 1 ? `${time} tomorrow` : `${time} on ${date.weekday ? `${date.weekday}, ` : ""}${date.monthName} ${date.day}`;
}
