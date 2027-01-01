import { containsPhrase } from "../language/text-logic.ts";
import type { Waypoint } from "./arc-logic.ts";
import { calledBy, type StoryPerson } from "./arc-story-logic.ts";
import { placeTerms } from "./main-quest-logic.ts";

// What a new act stands on: who the party brought out of the last one, and
// where the people it uses live.
//
// A fourth act was planned out of its sketch alone (arc run 2027-01-01): the
// chart-keeper at the party's side and the man they held were in none of its
// beats, and an apothecary the table had met on her own terrace kept shop in
// a town two days off. Asked about once, never mended: only the planner knows
// what brought somebody there. Pure.

type Beat = { text: string; waypoints?: ReadonlyArray<Pick<Waypoint, "kind" | "text">> };

const said = (beat: Beat) => [beat.text, ...(beat.waypoints ?? []).map((waypoint) => waypoint.text)].join("\n");

// The phrases each problem is known by (arc-plan-check.ts ASKED_ONLY).
export const GROWTH_RULE = "at least one beat turns on one of them";
export const HOME_RULE = "People stay where the story left them";
export const DOUBLE_RULE = "which is a quest the party has open already";

// Who goes with the party, as friend or as prisoner.
const broughtAlong = (people: readonly StoryPerson[]) => people.filter((person) => !person.dead && person.withParty);

export function growthProblems(beats: readonly Beat[], people: readonly StoryPerson[]): string[] {
  const brought = broughtAlong(people);
  const text = beats.map(said).join("\n");
  if (!brought.length || brought.some((person) => calledBy(person).some((name) => containsPhrase(text, name)))) {
    return [];
  }
  return [`The party comes into this act with ${brought.slice(0, 5).map((person) => `${person.name}${person.captive ? " (their prisoner)" : ""}`).join(", ")}, and no beat has anything for them. The act grows out of what was played: ${GROWTH_RULE}.`];
}

// Somebody the act stages away from home. An enemy goes where they like.
export function movedPeopleProblems(beats: readonly Beat[], people: readonly StoryPerson[], actPlace: string): string[] {
  if (!actPlace.trim()) {
    return [];
  }
  const problems: string[] = [];
  for (const person of people) {
    const home = person.location.trim();
    const terms = placeTerms(home);
    if (person.dead || person.withParty || person.attitude === "hostile" || !terms.length || terms.some((term) => containsPhrase(actPlace, term))) {
      continue;
    }
    const at = beats.findIndex((beat) => beat.waypoints?.some((waypoint) => waypoint.kind === "npc" && calledBy(person).some((name) => containsPhrase(waypoint.text, name))));
    if (at >= 0 && !terms.some((term) => containsPhrase(said(beats[at]), term))) {
      problems.push(`Beat ${at + 1} meets ${person.name}, who is at ${home}, and this act is set in ${actPlace.trim()}. ${HOME_RULE}: give the step to somebody of this act's place, take the party to where ${person.name} is, or have the beat say what brought them here.`);
    }
  }
  return problems.slice(0, 3);
}

// A side quest that is one of the open ones over again.
type Quest = { name: string; goal: string };
export function doubleQuestProblems(side: Quest | undefined, open: ReadonlyArray<Quest & { status: string }>, same: (a: Quest, b: Quest) => boolean): string[] {
  const double = side && open.find((quest) => (quest.status === "active" || quest.status === "pending") && same(quest, side));
  return double ? [`The side quest "${side.name}" asks for what "${double.name}" asks, ${DOUBLE_RULE}. Write one about something else they met or left unfinished, or null.`] : [];
}
