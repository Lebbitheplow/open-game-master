import { CREATURE_TYPES } from "../bestiary/creature-type.ts";
import { CAST_STANCES, EVENT_KINDS, WAYPOINT_KINDS } from "./arc-logic.ts";

// The shape of each planner's reply, as a JSON Schema (arc.ts sends it with
// the call: model-client.ts jsonSchema). The planners' prompts describe the
// same shapes in words, and their parsers (arc-logic.ts) still read whatever
// comes back: a backend that takes a schema cannot write a broken reply, and
// one that takes none is asked as it always was.
//
// Kept to what every backend with structured outputs takes: objects that
// list every property as required and allow no others, enums, lists, and
// "this or null". No lengths and no counts, which some refuse; the parsers
// cap those. Pure and alias-free, so its suite loads it directly
// (scripts/test-arc-plan-shape.mjs).

type Schema = Record<string, unknown>;

const text: Schema = { type: "string" };
const texts: Schema = { type: "array", items: text };
const whole: Schema = { type: "integer" };

function object(properties: Record<string, Schema>): Schema {
  return { type: "object", properties, required: Object.keys(properties), additionalProperties: false };
}

const list = (items: Schema): Schema => ({ type: "array", items });
const orNull = (schema: Schema): Schema => ({ anyOf: [schema, { type: "null" }] });

const waypoint = object({ kind: { type: "string", enum: [...WAYPOINT_KINDS] }, text });
const beat = object({ text, waypoints: list(waypoint) });
const event = object({ kind: { type: "string", enum: [...EVENT_KINDS] }, name: text, detail: text, trigger: text, actHint: orNull(whole) });
const boss = object({ name: text, detail: text, kind: { type: "string", enum: [...CREATURE_TYPES] } });
const sketch = object({ title: text, place: text, milestone: text, boss: orNull(boss), allies: texts, hooks: texts });
const stance: Schema = { type: "string", enum: [...CAST_STANCES] };
const castMember = object({ name: text, role: text, agenda: text, stance });
const subArc = object({ name: text, goal: text, hook: text, beats: texts });

const oneOf = (...words: string[]): Schema => ({ type: "string", enum: words });
const castWithNotes = object({ name: text, role: text, agenda: text, stance, notes: text });

// A strict schema makes every field of an entry required, so "leave it as
// planned" has to be something a reply can write. The refresh's parser
// (arc-logic.ts parseArcDeltaJson) already reads a boss that is no object,
// allies that are no list and a status it does not know as "say nothing":
// these are the words for it. Without them a reply that only revised an
// act's milestone had to write boss null, which clears the planned boss.
export const AS_PLANNED = "unchanged";

// Who a story is against (main-quest-logic.ts Villain).
const villain = object({ name: text, kind: oneOf("person", "group"), face: text, goal: text, reason: text, steps: texts, successor: text });

const sagaFields = (against: Record<string, Schema>): Record<string, Schema> => ({
  title: text,
  premise: text,
  stakes: text,
  ...against,
  actPlan: list(sketch),
  finale: text,
  finaleBoss: orNull(boss),
  cast: list(castMember),
  subArcs: list(subArc),
});

const questPart = object({ title: text, place: text, goal: text, boss: orNull(boss) });

export type PlanSchema = { name: string; schema: Schema };

export const PLAN_SCHEMAS = {
  saga: { name: "saga_plan", schema: object(sagaFields({ villain: orNull(villain) })) },
  sequel: { name: "sequel_saga_plan", schema: object({ previousResolution: text, ...sagaFields({ villain: orNull(villain) }) }) },
  // An epic campaign's main quest, and what is left of it once a part has been
  // played (main-quest.ts). One part of it is a saga against its own enemy;
  // the villain is the quest's.
  quest: { name: "quest_outline", schema: object({ title: text, premise: text, stakes: text, villain, parts: list(questPart), finale: text, finaleBoss: orNull(boss) }) },
  questRevision: { name: "quest_revision", schema: object({ villain, stakes: text, parts: list(questPart), finale: text, finaleBoss: orNull(boss) }) },
  part: { name: "quest_part_plan", schema: object({ previousResolution: text, ...sagaFields({ antagonist: text }) }) },
  openingAct: { name: "opening_act", schema: object({ beats: list(beat), treasure: text, events: list(event) }) },
  actDetail: {
    name: "act_detail",
    schema: object({ beats: list(beat), treasure: text, title: text, milestone: text, finale: text, bossEvent: orNull(event), newEvents: list(event), newCast: list(castMember), sideQuest: orNull(subArc) }),
  },
  extension: { name: "next_act", schema: object({ beats: list(beat), finale: text, antagonist: text, newEvents: list(event) }) },
  replot: {
    name: "saga_replot",
    schema: object({ stakes: text, antagonist: text, actPlan: list(sketch), finale: text, finaleBoss: orNull(boss), keepEvents: texts, newCast: list(castMember) }),
  },
  upgrade: { name: "saga_upgrade", schema: object({ title: text, plannedActs: whole, sketches: list(sketch), finaleBoss: orNull(boss) }) },
  waypointFill: { name: "beat_waypoints", schema: object({ beats: list(object({ beat: whole, waypoints: list(waypoint) })) }) },
  // The two reads of a chapter's close (arc.ts REFRESH_SYSTEM, COURSE_SYSTEM),
  // field for field as their prompts shape them.
  refresh: {
    name: "arc_refresh",
    schema: object({
      beatsDone: list(whole),
      beatsSkipped: list(whole),
      beatAnnotations: list(object({ beat: whole, detail: text })),
      beatRewrites: list(object({ beat: whole, text })),
      activeBeat: orNull(whole),
      subArcUpdates: list(object({ id: text, status: oneOf("active", "resolved", "abandoned"), resolution: text })),
      newSubArcs: list(subArc),
      eventsFired: texts,
      eventsDropped: texts,
      newEvents: list(event),
      castUpdates: list(object({ id: text, notes: text, status: oneOf("active", "gone", AS_PLANNED) })),
      newCast: list(castWithNotes),
      sketchUpdates: list(object({ act: whole, milestone: text, boss: { anyOf: [boss, { type: "null" }, oneOf(AS_PLANNED)] }, allies: orNull(texts) })),
      company: list(object({ name: text, with: { type: "boolean" }, where: text })),
      worldArcUpdates: list(object({ id: text, stance: oneOf("unaware", "ignoring", "opposing", "aiding", "fleeing"), consequence: text })),
    }),
  },
  courseCheck: {
    name: "arc_course_check",
    schema: object({
      antagonist: oneOf("at large", "defeated"),
      antagonistQuote: text,
      stakes: oneOf("open", "settled"),
      stakesQuote: text,
      acts: list(object({ act: whole, state: oneOf("ahead", "done", "moot"), quote: text })),
      note: text,
    }),
  },
  // The heroes' backstories as facts (hero-facts.ts).
  heroFacts: { name: "hero_facts", schema: object({ heroes: list(object({ name: text, facts: texts })) }) },
  // What the narrator is told of a scene (scene-notes-logic.ts).
  sceneNotes: { name: "scene_notes", schema: object({ places: list(object({ name: text, detail: text })), people: list(object({ name: text, manner: text, wants: text })) }) },
  moment: { name: "moment_notes", schema: object({ first: text, line: text, press: text }) },
} as const satisfies Record<string, PlanSchema>;
