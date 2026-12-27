import { CREATURE_TYPES } from "../bestiary/creature-type.ts";
import { EVENT_KINDS, WAYPOINT_KINDS } from "./arc-logic.ts";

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
const castMember = object({ name: text, role: text, agenda: text });
const subArc = object({ name: text, goal: text, hook: text, beats: texts });

const sagaFields: Record<string, Schema> = {
  title: text,
  premise: text,
  stakes: text,
  antagonist: text,
  actPlan: list(sketch),
  finale: text,
  finaleBoss: orNull(boss),
  cast: list(castMember),
  subArcs: list(subArc),
};

export type PlanSchema = { name: string; schema: Schema };

export const PLAN_SCHEMAS = {
  saga: { name: "saga_plan", schema: object(sagaFields) },
  sequel: { name: "sequel_saga_plan", schema: object({ previousResolution: text, ...sagaFields }) },
  openingAct: { name: "opening_act", schema: object({ beats: list(beat), events: list(event) }) },
  actDetail: {
    name: "act_detail",
    schema: object({ beats: list(beat), title: text, milestone: text, finale: text, bossEvent: orNull(event), newEvents: list(event), newCast: list(castMember) }),
  },
  extension: { name: "next_act", schema: object({ beats: list(beat), finale: text, antagonist: text, newEvents: list(event) }) },
  replot: {
    name: "saga_replot",
    schema: object({ stakes: text, antagonist: text, actPlan: list(sketch), finale: text, finaleBoss: orNull(boss), keepEvents: texts, newCast: list(castMember) }),
  },
  upgrade: { name: "saga_upgrade", schema: object({ title: text, plannedActs: whole, sketches: list(sketch), finaleBoss: orNull(boss) }) },
  waypointFill: { name: "beat_waypoints", schema: object({ beats: list(object({ beat: whole, waypoints: list(waypoint) })) }) },
} as const satisfies Record<string, PlanSchema>;
