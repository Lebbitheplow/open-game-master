import { containsPhrase } from "../language/text-logic.ts";
import { currentAct, nameTerms, type StoryArc } from "./arc-logic.ts";
import { keptForPart } from "./main-quest-logic.ts";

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

// What the GM is told as they register someone the plan keeps for later.
export function keptForNote(arc: StoryArc | null, person: string): string {
  const act = arc ? keptForAct(arc, person) : null;
  const part = arc && !act ? keptForPart(arc, person) : null;
  const when = act ? `act ${act}` : part ? `part ${part} of the main quest` : "";
  return when ? ` The plan keeps them for ${when}: until then the party hears of them, or sees them from afar, and no more.` : "";
}
