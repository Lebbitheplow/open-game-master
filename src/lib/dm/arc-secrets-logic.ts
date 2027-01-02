import { containsPhrase } from "../language/text-logic.ts";
import { currentAct, nameTerms, type StoryArc } from "./arc-logic.ts";
import { callsPerson, head, samePerson } from "./person-name-logic.ts";
import { keptOnStage, keptPeople, type KeptPerson } from "./plan-people-logic.ts";

// Whom the plan keeps for a later act.
//
// The plan of a full campaign (2026-12-28) had its antagonist waiting in the
// tower of act III. She stood in its cast list with no word of when, so the
// GM walked her into act II, had the party free her, and act III had nobody
// left to confront. The plan does say when: she is first written into act
// III's sketch. Read from there, so an arc planned before this is marked too.
// Pure.

// The name a line opens with: its first run of capitalised words, so that
// "Captain Ibbeth of the Third Lamp" is not found in every line about a lamp.
// "" in a script without capitals, where nobody is marked.
export function openingName(text: string): string {
  return /^\s*(?:\p{Ll}+\s+)?(\p{Lu}[\p{L}'\u2019-]*(?:\s+\p{Lu}[\p{L}'\u2019-]*)*)/u.exec(text)?.[1] ?? "";
}

// The act someone of the plan is kept for, or null: they are in the act in
// play or an earlier one, the plan never places them, or the table has
// already met them. `met`: the people on record as met.
export function keptForAct(arc: StoryArc, person: string, met: readonly string[] = []): number | null {
  const terms = nameTerms(openingName(person));
  if (!terms.length || !arc.saga) {
    return null;
  }
  const names = (text: string | undefined) => Boolean(text) && terms.some((term) => containsPhrase(text!, term));
  const member = arc.cast.find((npc) => names(npc.name));
  if (member?.notes || met.some(names)) {
    return null;
  }
  const acts = [
    ...arc.beats.filter((beat) => names(beat.text) || beat.waypoints?.some((step) => names(step.text))).map((beat) => beat.act),
    ...arc.saga.sketches
      .filter((sketch) => [sketch.milestone, sketch.title, sketch.place, sketch.boss?.name, sketch.boss?.detail, ...sketch.allies, ...sketch.hooks].some(names))
      .map((sketch) => sketch.act),
    ...arc.events.filter((event) => event.actHint && (names(event.name) || (member && event.castId === member.id))).map((event) => event.actHint!),
    ...(names(arc.saga.finaleBoss?.name) ? [arc.saga.plannedActs] : []),
  ];
  const first = Math.min(...acts);
  return Number.isFinite(first) && first > currentAct(arc) ? first : null;
}

// Somebody the plan is keeping, for one reader of the plan. `met`: the table
// has met them all the same, or the act in play has them on stage, so the
// order to keep them is over and what is left to keep is who they are.
//
// The GM of an epic run read both orders at once: a step to speak with a
// woman on the ferry, and "the plan keeps them for part 4, until then the
// party hears of them and no more" (arc run 2027-01-01). One function answers
// for the prompt and for the tool, so they cannot differ.
export function keptMark(arc: StoryArc, person: string, met: readonly string[] = []): { until: string; met: boolean } | null {
  const act = keptForAct(arc, person, met);
  if (act) {
    return { until: `act ${act}`, met: false };
  }
  if (!arc.saga) {
    return null;
  }
  const now = currentAct(arc);
  const one = keptPeople({ sketches: arc.saga.sketches, finaleBoss: arc.saga.finaleBoss, villain: arc.villain, mainQuest: arc.mainQuest }, now).find((entry) => samePerson(head(person), entry.name));
  if (!one) {
    return null;
  }
  return { until: one.until, met: met.some((name) => samePerson(name, one.name)) || onStage(arc, one, now) };
}

// Whether the act in play brings them on: a step to speak with or fight them,
// or a meeting still planned for it.
function onStage(arc: StoryArc, one: KeptPerson, act: number): boolean {
  return (
    arc.beats.some((beat) => beat.act === act && beat.waypoints?.some((step) => (step.kind === "npc" || step.kind === "fight") && callsPerson(head(step.text), one.name))) ||
    arc.events.some((event) => event.status !== "dropped" && Boolean(keptOnStage(event, [one], act)))
  );
}

// What the GM is told as they register someone the plan keeps for later.
export function keptForNote(arc: StoryArc | null, person: string): string {
  const mark = arc ? keptMark(arc, person) : null;
  if (!mark) {
    return "";
  }
  return mark.met
    ? ` The party may meet them now. Who they really are stays hidden until ${mark.until}.`
    : ` The plan keeps them for ${mark.until}: until then the party hears of them, or sees them from afar, and no more.`;
}
