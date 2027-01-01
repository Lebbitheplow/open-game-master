// A WorldForge's links and timeline events, for a GM's own AI client
// (src/lib/agents/authoring-tools.ts): what the read answers, what a call
// is refused for before the world's route runs, and what a save answers.
//
// Links and events are rows of the world's document, saved by row
// operations (src/lib/worldforge/ops.ts) through the route the editor uses.
// That route reads each row through its floor (model.ts readSlice), which
// drops what it cannot read without a word: a link whose end is no entry,
// a row past the world's cap. The editor never sends one, because it picks
// ends from the world's own entries. An agent has no picker, so each such
// call is refused here with the field to fix. Pure: the world comes in as
// arguments.

import { rowHash } from "@/lib/worldforge/ops";
import { LIMITS, LINK_MIRRORS, VERACITIES, type Calendar, type WorldEvent, type WorldLink } from "@/lib/worldforge/model";
import { formatYear } from "@/lib/worldforge/time";

type Args = Record<string, unknown>;

// What the checks and the reads need of a world: its links, events and
// calendars, and each entry's name by its ref.
export type WorldRows = { links: WorldLink[]; events: WorldEvent[]; calendars: Calendar[]; names: Map<string, string> };

const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const fix = (error: string, field: string) => JSON.stringify({ error, field, retry: true, saved: null });
const limit = (error: string) => JSON.stringify({ error, refused: "limit", saved: null });

function parse(text: string): Record<string, unknown> {
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

// The world a route answered (GET or PATCH /world), as the rows above.
export function worldRows(text: string): WorldRows & { conflicts: string[] } {
  const body = parse(text);
  const doc = (body.doc ?? {}) as Partial<Record<"links" | "events" | "calendars", unknown>>;
  const rows = <T,>(value: unknown) => (Array.isArray(value) ? (value as T[]) : []);
  const names = new Map<string, string>();
  for (const entity of rows<{ ref?: unknown; name?: unknown }>(body.entities)) {
    if (typeof entity.ref === "string") names.set(entity.ref, typeof entity.name === "string" ? entity.name : "");
  }
  return {
    links: rows<WorldLink>(doc.links),
    events: rows<WorldEvent>(doc.events),
    calendars: rows<Calendar>(doc.calendars),
    names,
    conflicts: rows<unknown>(body.conflicts).filter((line): line is string => typeof line === "string"),
  };
}

const named = (world: WorldRows, ref: string) => world.names.get(ref) || ref;

// A link as a sentence: "Mira member of The Saltcoats".
const linkLine = (world: WorldRows, link: WorldLink) => `${named(world, link.from)} ${link.label} ${named(world, link.to)}`;

// ---- the reads ----

// A link as the read lists it: the row odm_draft_world_link sends, each
// end's name beside its ref, and `base`, which an update sends back.
function linkRead(world: WorldRows, link: WorldLink) {
  return {
    id: link.id,
    from: link.from,
    fromName: named(world, link.from),
    label: link.label,
    to: link.to,
    toName: named(world, link.to),
    veracity: link.veracity,
    oneway: link.oneway,
    ...(link.rank ? { rank: link.rank } : {}),
    // Which of several comes first, and the years and note of a tie that has
    // ended: what an update would otherwise be blind to.
    ...(link.first ? { first: true } : {}),
    ...(link.past ? { past: link.past } : {}),
    base: rowHash(link),
  };
}

function eventRead(world: WorldRows, event: WorldEvent) {
  const date = formatYear(event.when, world.calendars).primary;
  return {
    id: event.id,
    title: event.title,
    body: event.body,
    era: event.era,
    when: event.when,
    ...(date ? { date } : {}),
    refs: event.refs,
    refNames: event.refs.map((ref) => named(world, ref)),
    canon: event.canon,
    base: rowHash(event),
  };
}

// The world's links, or those that touch one entry (`about`, its ref).
export function linksRead(text: string, about: unknown): string {
  const world = worldRows(text);
  const ref = str(about);
  const links = ref ? world.links.filter((link) => link.from === ref || link.to === ref) : world.links;
  return JSON.stringify({ links: links.map((link) => linkRead(world, link)), total: world.links.length, ...(ref ? { about: ref } : {}) });
}

// The world's timeline, or the events that name one entry, with the
// calendars an event's `when` may count in.
export function eventsRead(text: string, about: unknown): string {
  const world = worldRows(text);
  const ref = str(about);
  const events = ref ? world.events.filter((event) => event.refs.includes(ref)) : world.events;
  return JSON.stringify({
    events: events.map((event) => eventRead(world, event)),
    calendars: world.calendars.map((calendar) => ({ id: calendar.id, name: calendar.name, abbrev: calendar.abbrev })),
    total: world.events.length,
    ...(ref ? { about: ref } : {}),
  });
}

// ---- what is refused before the route runs ----

// An update names a row the world holds, and in a shared workshop the
// `base` the read gave for it; a base that is no longer the row's means
// another author changed it since.
function updateProblem(row: { id: string } | undefined, args: Args, shared: boolean, what: "link" | "event"): string | null {
  const read = `odm_workshop_drafts (what: ${what}s)`;
  if (!row) return fix(`This world has no ${what} with that id. Read them with ${read}.`, "id");
  const base = typeof args.base === "string" ? args.base : "";
  if (shared && !base) {
    return JSON.stringify({ error: `This workshop is shared. Read the ${what} with ${read} and send its base, so another author's newer change is not written over.`, retry: true, saved: null });
  }
  if (base && base !== rowHash(row)) {
    return JSON.stringify({ error: `That ${what} was changed since you read it. Read it again with ${read}, keep their change, and send the new base.`, retry: true, saved: null });
  }
  return null;
}

function endProblem(world: WorldRows, value: unknown, field: string): string | null {
  const ref = str(value);
  if (!ref) return fix(`${field} is an entry's ref (from odm_workshop_drafts what: world), like "npc:<id>".`, field);
  return world.names.has(ref) ? null : fix(`"${ref}" is not an entry of this world. A link joins two entries it holds: read their refs with odm_workshop_drafts (what: world).`, field);
}

// Words past what the world keeps are cut by its floor without a word, and a
// row cut in its title or label then reads as one the world did not keep.
function lengthProblem(args: Args, most: Record<string, number>): string | null {
  for (const [field, max] of Object.entries(most)) {
    if (str(args[field]).length > max) return fix(`${field} holds ${max.toLocaleString("en-US")} characters at most.`, field);
  }
  return null;
}

// The link a call would save: its own fields over the stored row's.
export function linkRow(stored: WorldLink | undefined, args: Args): Record<string, unknown> {
  const row: Record<string, unknown> = { ...(stored ?? {}) };
  for (const key of ["from", "to", "label", "veracity", "oneway", "rank"]) {
    if (args[key] !== undefined) row[key] = args[key];
  }
  return row;
}

export function linkProblem(args: Args, world: WorldRows, shared: boolean): string | null {
  const stored = typeof args.id === "string" ? world.links.find((link) => link.id === args.id) : undefined;
  if (args.id !== undefined) {
    const refused = updateProblem(stored, args, shared, "link");
    if (refused) return refused;
  } else if (world.links.length >= LIMITS.links) {
    return limit(`This world holds ${LIMITS.links} links, the most it keeps.`);
  }
  const long = lengthProblem(args, { label: 60, rank: 60 });
  if (long) return long;
  const row = linkRow(stored, args);
  const refused = endProblem(world, row.from, "from") ?? endProblem(world, row.to, "to");
  if (refused) return refused;
  if (row.from === row.to) return fix("A link joins two different entries.", "to");
  if (args.veracity !== undefined && !(VERACITIES as readonly string[]).includes(String(args.veracity))) {
    return fix(`veracity is one of ${VERACITIES.join(", ")}.`, "veracity");
  }
  const label = str(row.label);
  if (!label) return fix("label says how the first entry stands to the second, like \"member of\" or \"enemy of\".", "label");
  // The same tie twice, said from either end, reads as two facts on both
  // entries' pages.
  const mirror = row.oneway === true ? undefined : LINK_MIRRORS[label];
  const twin = world.links.find(
    (link) =>
      link.id !== stored?.id &&
      ((link.from === row.from && link.to === row.to && link.label === label) || (mirror !== undefined && !link.oneway && link.from === row.to && link.to === row.from && link.label === mirror)),
  );
  return twin ? fix(`This world already holds that link ("${linkLine(world, twin)}", id ${twin.id}). Update it by its id instead.`, "label") : null;
}

// The event a call would save: its own fields over the stored row's, and
// always as a draft.
export function eventRow(stored: WorldEvent | undefined, args: Args): Record<string, unknown> {
  const row: Record<string, unknown> = { ...(stored ?? {}) };
  for (const key of ["title", "body", "era", "when", "refs"]) {
    if (args[key] !== undefined) row[key] = args[key];
  }
  return { ...row, canon: "draft" };
}

export function eventProblem(args: Args, world: WorldRows, shared: boolean): string | null {
  const stored = typeof args.id === "string" ? world.events.find((event) => event.id === args.id) : undefined;
  if (args.id !== undefined) {
    const refused = updateProblem(stored, args, shared, "event");
    if (refused) return refused;
  } else if (world.events.length >= LIMITS.events) {
    return limit(`This world's timeline holds ${LIMITS.events} events, the most it keeps.`);
  }
  const long = lengthProblem(args, { title: LIMITS.name, era: 60, body: LIMITS.note });
  if (long) return long;
  if (!str(eventRow(stored, args).title)) return fix("An event has a title.", "title");
  if (args.refs !== undefined) {
    if (!Array.isArray(args.refs)) return fix("refs lists the refs of the entries the event names.", "refs");
    if (args.refs.length > LIMITS.refs) return fix(`An event names ${LIMITS.refs} entries at most.`, "refs");
    const stray = args.refs.find((ref) => typeof ref !== "string" || !world.names.has(ref));
    if (stray !== undefined) return fix(`"${String(stray)}" is not an entry of this world. Read their refs with odm_workshop_drafts (what: world).`, "refs");
  }
  if (args.when !== undefined) {
    const when = args.when && typeof args.when === "object" && !Array.isArray(args.when) ? (args.when as Args) : null;
    if (!when) return fix("when is { calendarId, yearNum } for a counted year, or { year } for one said in words.", "when");
    const calendarId = str(when.calendarId);
    if (calendarId && !world.calendars.some((calendar) => calendar.id === calendarId)) {
      const have = world.calendars.map((calendar) => `${calendar.id} (${calendar.name})`).join(", ");
      return fix(`"${calendarId}" is not one of this world's calendars.${have ? ` Use one of ${have}, or` : " It has none yet:"} leave calendarId out and say the year in year.`, "when");
    }
    if (when.yearNum !== undefined && when.yearNum !== null && (typeof when.yearNum !== "number" || !Number.isFinite(when.yearNum))) {
      return fix("when.yearNum is the year as a number. A year said in words goes in when.year.", "when");
    }
  }
  return null;
}

// ---- what a save answers ----

const refusedSave = (error: string) => JSON.stringify({ error, retry: true, saved: null });

// The row a save left in the world the route answered with: the one the
// call named, or for a new row the newest that reads as the call sent it.
function savedRow<T extends { id: string }>(rows: T[], id: unknown, same: (row: T) => boolean): T | undefined {
  return typeof id === "string" ? rows.find((row) => row.id === id) : rows.findLast(same);
}

// A row somebody changed between the check and the save comes back named
// in `conflicts`, untouched.
export function linkSavedText(text: string, args: Args): string {
  const world = worldRows(text);
  if (world.conflicts.length) return refusedSave(`${world.conflicts[0]} Read the links again with odm_workshop_drafts (what: links).`);
  const label = str(args.label);
  const link = savedRow(world.links, args.id, (row) => row.from === args.from && row.to === args.to && row.label === label);
  if (!link) return refusedSave("The world did not keep that link. Read its links with odm_workshop_drafts (what: links) and send it again.");
  return JSON.stringify({
    saved: { kind: "link", id: link.id, name: linkLine(world, link), base: rowHash(link) },
    updated: args.id !== undefined,
    published: false,
    note: "Saved in your workshop's WorldForge, where both entries now show it. A link has no draft state of its own; the GM can change or delete it there. Nothing is published or shared.",
  });
}

export function eventSavedText(text: string, args: Args): string {
  const world = worldRows(text);
  if (world.conflicts.length) return refusedSave(`${world.conflicts[0]} Read the timeline again with odm_workshop_drafts (what: events).`);
  const title = str(args.title);
  const event = savedRow(world.events, args.id, (row) => row.title === title);
  if (!event) return refusedSave("The world did not keep that event. Read its timeline with odm_workshop_drafts (what: events) and send it again.");
  return JSON.stringify({
    saved: { kind: "event", id: event.id, name: event.title, base: rowHash(event) },
    updated: args.id !== undefined,
    aiDrafted: true,
    published: false,
    note: "Saved on your workshop's Timeline as a draft, so the storyteller does not treat it as established until the GM makes it canon. Nothing is published or shared.",
  });
}
