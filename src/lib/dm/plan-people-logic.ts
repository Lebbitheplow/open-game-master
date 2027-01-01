import { textKey } from "../language/text-logic.ts";
import type { ActSketch, ArcEvent, PlannedBoss } from "./arc-logic.ts";
import type { MainQuest, Villain } from "./main-quest-logic.ts";
import { callsPerson, head, samePerson } from "./person-name-logic.ts";

// Who a plan may put on stage in an act (arc run 2027-01-01).
//
// An outline made one woman the last part's boss, and the act planner, told
// nothing of it, sat her on the ferry in the first scene: a step to speak
// with her, an event under her name and a place in the cast. The GM then read
// two orders every turn, to play the step and to keep her for part 4. Whoever
// a later act or part ends on is somebody the party hears of until then.
// Pure: arc.ts reads the campaign.

// `act`: the act of this saga they are kept for, null for a later part of the
// main quest. `until`: the same in words, for a planner and the GM.
export type KeptPerson = { name: string; act: number | null; until: string };

type Planned = {
  sketches: ReadonlyArray<Pick<ActSketch, "act" | "boss">>;
  finaleBoss: PlannedBoss | null;
  villain?: Villain | null;
  mainQuest?: MainQuest | null;
};

// Everybody a plan is keeping while `act` is played. `met`: people the table
// has met already, who are kept from nobody.
export function keptPeople(plan: Planned, act: number, met: readonly string[] = []): KeptPerson[] {
  const last = Math.max(act, ...plan.sketches.map((sketch) => sketch.act));
  const ahead = plan.mainQuest?.parts.filter((part) => part.status === "ahead") ?? [];
  const now = plan.sketches.find((sketch) => sketch.act === act)?.boss?.name ?? "";
  const kept: KeptPerson[] = [];
  const keep = (name: string | undefined, until: number | { part: number }) => {
    if (!name || !textKey(name) || (now && samePerson(now, name)) || met.some((one) => samePerson(one, name)) || kept.some((one) => textKey(one.name) === textKey(name))) {
      return;
    }
    kept.push(typeof until === "number" ? { name, act: until, until: `act ${until}` } : { name, act: null, until: `part ${until.part} of the main quest` });
  };
  for (const sketch of plan.sketches) {
    if (sketch.act > act) {
      keep(sketch.boss?.name, sketch.act);
    }
  }
  if (last > act) {
    keep(plan.finaleBoss?.name, last);
  }
  for (const part of ahead) {
    keep(part.boss?.name, { part: part.part });
  }
  // Of a group only whoever leads it: its servants are met in every act.
  const villain = plan.villain && !plan.villain.fallen ? plan.villain : null;
  const person = villain ? (villain.face ?? (villain.kind === "person" ? villain.name : "")) : "";
  if (ahead.length) {
    keep(person, { part: ahead[ahead.length - 1].part });
  } else if (last > act) {
    keep(person, last);
  }
  return kept;
}

export const keptPerson = (text: string, kept: readonly KeptPerson[] | undefined): KeptPerson | undefined => kept?.find((one) => callsPerson(head(text), one.name));

// A planned moment that is a meeting: of its kinds, the two that bring
// somebody on stage. Found by its name, or by whom its account opens on.
const MEETINGS: ReadonlySet<string> = new Set(["npc_encounter", "ally"]);
export type PlannedMoment = Partial<Pick<ArcEvent, "kind" | "name" | "detail" | "actHint">>;
export function keptOnStage(event: PlannedMoment, kept: readonly KeptPerson[] | undefined, act: number): KeptPerson | undefined {
  if (!kept?.length || !MEETINGS.has(String(event.kind))) {
    return undefined;
  }
  const opening = String(event.detail ?? "").split(/\s+/).slice(0, 4).join(" ");
  const one = keptPerson(String(event.name ?? ""), kept) ?? keptPerson(opening, kept);
  return one && (one.act === null || (event.actHint ?? act) < one.act) ? one : undefined;
}
