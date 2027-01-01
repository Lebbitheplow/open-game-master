// Pure waypoint mechanics (issue #31): which of a beat's steps a tool call
// satisfies, how a tick is recorded, and how the judge's reply is read.
// Database-free and model-free so scripts/test-waypoints.mjs can exercise
// every branch; waypoint-tick.ts wraps this with the campaign and the
// model.

import { completeBeat, currentAct, nextSketchAct, type ArcBeat, type StoryArc, type Waypoint, type WaypointKind } from "./arc-logic.ts";
import { unnumbered } from "./encounter-logic.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";
import { stems } from "../language/language.ts";

export type WaypointSignal = { kind: WaypointKind; names: string[] };

export function openWaypoints(beat: ArcBeat | null | undefined): Waypoint[] {
  return (beat?.waypoints ?? []).filter((waypoint) => !waypoint.done);
}

// A beat with any open waypoint cannot complete; one with none, or with
// none written, gates nothing.
export function beatGated(beat: ArcBeat | null | undefined): boolean {
  return openWaypoints(beat).length > 0;
}

export function activeBeat(arc: StoryArc): { beat: ArcBeat; number: number } | null {
  const index = arc.beats.findIndex((beat) => beat.status === "active");
  return index < 0 ? null : { beat: arc.beats[index], number: index + 1 };
}

// ---- the arc credits what happened, whenever it happened ----
//
// A table found the journal, read the letter and destroyed the guardian two
// beats before the plan reached them (arc run of 2026-12-26). Only the
// [NOW] beat's steps could tick, so the beats ahead stayed open, the GM was
// told for hours that the journal was still to find, and it invented a
// second one. The steps of every beat of the act in play still to settle
// tick when the thing happens, and a beat whose steps are all ticked is
// done, [NOW] or ahead.

// The beats of the act in play that are not settled yet, in order: [NOW]
// and the ones ahead of it. A later act's beats are not among them: its
// plan is still a sketch, or prep nobody has reached.
export function openActBeats(arc: StoryArc): Array<{ beat: ArcBeat; number: number }> {
  const act = currentAct(arc);
  return arc.beats.flatMap((beat, index) =>
    beat.act === act && (beat.status === "active" || beat.status === "pending") ? [{ beat, number: index + 1 }] : [],
  );
}

// A beat written with steps, every one of them ticked. A beat written with
// none is settled the old way, by complete_beat or the yes/no judge.
export function tickedOut(beat: ArcBeat | null | undefined): boolean {
  return Boolean(beat?.waypoints?.length) && beat!.waypoints!.every((waypoint) => waypoint.done);
}

// The beat that ends the saga: the only one still open, with no act left to
// write after it. Null while anything else is still to play. It asks for the
// party's own word: a finale's last choice was put to the table, the fight
// around it ended in the same reply, and the saga was closed on that line
// with the four players' decision still to come (full campaign of
// 2026-12-28).
export function lastBeat(arc: StoryArc): number | null {
  if (!arc.saga || nextSketchAct(arc)) {
    return null;
  }
  const open = arc.beats.flatMap((beat, index) => (beat.status === "active" || beat.status === "pending" ? [index + 1] : []));
  return open.length === 1 ? open[0] : null;
}

// The skips a chapter's refresh may make. It reads a summary and says which
// beats play "made moot", with nothing shown for it, and every beat of an act
// skipped is an act over: a table could lose the back half of one to a
// misreading. Its skips stand while something of the act is left to play, and
// they may end the act only where the table has played it: half its beats
// done, or this many chapters of it told. Otherwise the act's last open beat,
// its climax, stays, and so it does while it has steps nobody has taken: an
// act was ended by the skip of the beat that held its goal, in the answer that
// had just written that beat anew (full campaign of 2027-01-01). The saga's
// last beat is never skipped here.
const CHAPTERS_OF_AN_ACT = 3;
export function skipsAllowed(arc: StoryArc, skips: readonly number[], chaptersOfAct: number): number[] {
  const open = new Set(arc.beats.flatMap((beat, index) => (beat.status === "active" || beat.status === "pending" ? [index + 1] : [])));
  const asked = [...new Set(skips)].filter((number) => open.has(number));
  const act = currentAct(arc);
  const ofAct = arc.beats.filter((beat) => beat.act === act);
  const played = ofAct.filter((beat) => beat.status === "done").length * 2 >= ofAct.length || chaptersOfAct >= CHAPTERS_OF_AN_ACT;
  const left = [...open].filter((number) => !asked.includes(number));
  const finale = Boolean(arc.saga) && !nextSketchAct(arc);
  const keep = new Set<number>();
  const last = Math.max(0, ...asked.filter((number) => arc.beats[number - 1].act === act));
  if (last && !left.some((number) => arc.beats[number - 1].act === act) && (!played || beatGated(arc.beats[last - 1]))) {
    keep.add(last);
  }
  if (finale && !left.length) {
    keep.add(Math.max(...asked));
  }
  return asked.filter((number) => !keep.has(number));
}

// The steps an act was ended without: those of its beats that were let go
// with something still to do in them. The next act's first beat takes them up.
const LEADS = 3;
export function openLeads(arc: StoryArc, act: number): string[] {
  return arc.beats
    .filter((beat) => beat.act === act && beat.status === "skipped")
    .flatMap((beat) => openWaypoints(beat).map((waypoint) => waypoint.text))
    .slice(-LEADS);
}

// Marks the line by which everything in a beat had been told.
export function markReady(arc: StoryArc, beatNumber: number, seq: number): StoryArc {
  const beat = arc.beats[beatNumber - 1];
  if (!beat || beat.readyAt !== undefined) {
    return arc;
  }
  return { ...arc, beats: arc.beats.map((entry, index) => (index === beatNumber - 1 ? { ...entry, readyAt: seq } : entry)), updatedAt: new Date().toISOString() };
}

// Closes every beat of the act in play whose steps are all ticked, in order,
// several at once when play ran ahead of the plan. Returns the arc and the
// numbers closed (none, and the same arc, when nothing was ready). The
// saga's last beat closes only when `lastToo`; without it the arc comes back
// with that beat open.
export function closeTickedBeats(arc: StoryArc, options: { lastToo?: boolean } = {}): { arc: StoryArc; closed: number[] } {
  let next = arc;
  const closed: number[] = [];
  for (const { beat, number } of openActBeats(arc)) {
    if (!tickedOut(beat) || (!options.lastToo && lastBeat(next) === number)) {
      continue;
    }
    const advanced = completeBeat(next, number);
    if (advanced) {
      next = advanced.arc;
      closed.push(number);
    }
  }
  return { arc: next, closed };
}

// A piece of the act's play: one paragraph of one message, with who wrote it.
export type RecordPassage = { seq: number; who: string; text: string };

// A message cut into passages a judge can be handed: its paragraphs, and a
// long paragraph in runs of whole sentences. `chars` bounds each.
export function passagesOf(message: { seq: number; who: string; content: string }, chars = 420): RecordPassage[] {
  const out: RecordPassage[] = [];
  for (const paragraph of message.content.split(/\n+/)) {
    const trimmed = paragraph.trim();
    if (!trimmed) {
      continue;
    }
    if (trimmed.length <= chars) {
      out.push({ seq: message.seq, who: message.who, text: trimmed });
      continue;
    }
    let run = "";
    for (const sentence of trimmed.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) ?? [trimmed]) {
      if (run && run.length + sentence.length > chars) {
        out.push({ seq: message.seq, who: message.who, text: run.trim() });
        run = "";
      }
      run += sentence;
    }
    if (run.trim()) {
      out.push({ seq: message.seq, who: message.who, text: run.trim().slice(0, chars * 2) });
    }
  }
  return out;
}

// For each step, the passages of the act's record that share most of its
// words, best first: how a judge reads a whole act without being handed all
// of it. Words are compared as stems in the table's language with its
// function words dropped (src/lib/language), and a rare word counts for more
// than one the whole act is full of, so "Maerin's last letter hidden inside
// her own spellbook" finds the scene with the letter and the spellbook, not
// every line that names Ilvane. A passage has to share two of the step's
// words (one, for a step of a single word) to be offered at all.
export function passagesForSteps(
  steps: readonly string[],
  record: readonly RecordPassage[],
  language: TableLanguage,
  perStep = 2,
): RecordPassage[][] {
  if (!steps.length || !record.length) {
    return steps.map(() => []);
  }
  const stemmed = record.map((passage) => new Set(stems(passage.text, language)));
  const seenIn = new Map<string, number>();
  for (const set of stemmed) {
    for (const stem of set) {
      seenIn.set(stem, (seenIn.get(stem) ?? 0) + 1);
    }
  }
  const weight = (stem: string) => Math.log(1 + record.length / (seenIn.get(stem) ?? 1));
  return steps.map((step) => {
    const wanted = [...new Set(stems(step, language))];
    const needed = Math.min(2, wanted.length);
    if (!needed) {
      return [];
    }
    const scored: Array<{ at: number; score: number }> = [];
    stemmed.forEach((set, at) => {
      const shared = wanted.filter((stem) => set.has(stem));
      if (shared.length >= needed) {
        scored.push({ at, score: shared.reduce((sum, stem) => sum + weight(stem), 0) });
      }
    });
    scored.sort((a, b) => b.score - a.score || record[a.at].seq - record[b.at].seq);
    const picked: RecordPassage[] = [];
    for (const { at } of scored) {
      // One passage a message: two paragraphs of one scene say one thing.
      if (picked.some((passage) => passage.seq === record[at].seq)) {
        continue;
      }
      picked.push(record[at]);
      if (picked.length >= perStep) {
        break;
      }
    }
    return picked;
  });
}

// What a tool call says the party just did, in waypoint terms. Names are
// what the DM passed in, so a place waypoint matches the location the DM
// moved the party to, not a guess from narration. Objective and fight
// signals need a lookup the caller does (the quest's text, the foes'
// names) and arrive through `extra`.
export function signalFromToolCall(
  name: string,
  rawArguments: string,
  extra: { objectiveText?: string; enemyNames?: string[] } = {},
): WaypointSignal | null {
  let args: Record<string, unknown> = {};
  try {
    args = JSON.parse(rawArguments || "{}") as Record<string, unknown>;
  } catch {
    args = {};
  }
  const text = (key: string) => (typeof args[key] === "string" ? (args[key] as string).trim() : "");
  // grant_item and purchase name every item in items, one entry each.
  const itemNames = () =>
    [args, ...(Array.isArray(args.items) ? args.items : [])]
      .map((entry) => (typeof entry === "object" && entry !== null && typeof (entry as Record<string, unknown>).item === "string" ? String((entry as Record<string, unknown>).item).trim() : ""))
      .filter(Boolean);
  switch (name) {
    case "move_party":
    case "update_location":
      return text("name") ? { kind: "place", names: [text("name")] } : null;
    case "set_npc":
    case "npc_reaction":
      return text("name") ? { kind: "npc", names: [text("name")] } : null;
    case "social_check":
      return text("npc") ? { kind: "npc", names: [text("npc")] } : null;
    case "grant_item":
      return itemNames().length ? { kind: "item", names: itemNames() } : null;
    // A purchase is an item gained only when it buys (issue #471: buy_item,
    // a purchase at a shop, is still sent by older callers).
    case "purchase":
      return args.action === "buy" && itemNames().length ? { kind: "item", names: itemNames() } : null;
    case "buy_item":
      return text("item") ? { kind: "item", names: [text("item")] } : null;
    case "tick_objective":
      return extra.objectiveText ? { kind: "objective", names: [extra.objectiveText] } : null;
    case "end_encounter":
      return extra.enemyNames?.length ? { kind: "fight", names: extra.enemyNames } : null;
    default:
      return null;
  }
}

// Whether a name the DM used (a location, a person, an item) is the thing
// a waypoint names. The two are compared as Snowball stems in the table's
// language, its function words dropped (src/lib/language). Every stem of
// the name has to appear in the waypoint, or the two have to share most of
// their stems: "the drowned cathedral" matches "Reach the Drowned Cathedral
// of Vael", and "Brisca" matches "speak with Brisca Hale", while "the ferry"
// does not match "reach the drowned cathedral", nor "Porta della Gilda"
// "Casa della Gilda".
export function lexicalMatch(waypointText: string, name: string, language: TableLanguage): boolean {
  const target = new Set(stems(waypointText, language));
  // A foe's own number is no part of its name: "Converted Garrison Soldier
  // 3" never ticked the step about the converted garrison soldiers. Nor is
  // the weapon it shows ("Ash Raider 3, spear").
  const given = stems(unnumbered(name).base, language);
  if (!target.size || !given.length) {
    return false;
  }
  const hits = given.filter((stem) => target.has(stem)).length;
  if (hits === given.length) {
    return true;
  }
  const union = new Set([...target, ...given]).size;
  return hits / union >= 0.5;
}

// Open waypoints of the beat that a signal satisfies by name. Narrative
// waypoints never match here: only the judge can settle those.
export function matchSignal(beat: ArcBeat, signal: WaypointSignal, language: TableLanguage): number[] {
  const matched: number[] = [];
  (beat.waypoints ?? []).forEach((waypoint, index) => {
    if (waypoint.done || waypoint.kind !== signal.kind || waypoint.kind === "narrative") {
      return;
    }
    if (signal.names.some((name) => lexicalMatch(waypoint.text, name, language))) {
      matched.push(index);
    }
  });
  return matched;
}

// The kind of step each ticking tool can satisfy, for the `waypoint` tag
// below. tick_objective names its quest and objective and takes no tag.
const TOOL_WAYPOINT_KIND: Record<string, WaypointKind> = {
  move_party: "place",
  update_location: "place",
  set_npc: "npc",
  npc_reaction: "npc",
  social_check: "npc",
  grant_item: "item",
  purchase: "item",
  buy_item: "item",
  end_encounter: "fight",
};

// The optional argument those tools take: the DM names the [NOW] step its
// call accomplishes, so a place or person it calls by another name than the
// step's still ticks it.
export const waypointProperty = {
  waypoint: {
    type: "integer",
    minimum: 1,
    description: "The [NOW] checklist step this call completes, if any.",
  },
};

// The 0-based index of the step a call's `waypoint` tag names, when that step
// is open on the active beat and of the kind the tool can satisfy; null
// otherwise. A malformed tag counts as no tag: the call itself still stands.
export function taggedWaypoint(beat: ArcBeat, toolName: string, rawArguments: string): number | null {
  const kind = TOOL_WAYPOINT_KIND[toolName];
  if (!kind) {
    return null;
  }
  let tag: unknown;
  try {
    tag = (JSON.parse(rawArguments || "{}") as Record<string, unknown>).waypoint;
  } catch {
    return null;
  }
  if (typeof tag !== "number" || !Number.isInteger(tag) || tag < 1) {
    return null;
  }
  const waypoint = beat.waypoints?.[tag - 1];
  return waypoint && !waypoint.done && waypoint.kind === kind ? tag - 1 : null;
}

// Whether a place is the one a step means, by more than the kind of step a
// tag named: a move to the mooring basin, tagged as the step for the Salted
// Keel tavern, ticked the tavern (full campaign of 2027-01-01). One of the
// place's own names shares a word with the step, or the step is the bigger
// place it lies in, or what was written of it holds most of the rest. The
// bigger place's name alone settles nothing: both lie in the same town.
export function placeFitsStep(step: string, place: { names: readonly string[]; within: readonly string[]; told: string }, language: TableLanguage): boolean {
  const wanted = new Set(stems(step, language));
  const parents = new Set(place.within.flatMap((name) => stems(name, language)));
  const own = place.names.flatMap((name) => stems(name, language));
  if (own.some((stem) => wanted.has(stem) && !parents.has(stem)) || place.names.some((name) => lexicalMatch(step, name, language))) {
    return true;
  }
  const rest = [...wanted].filter((stem) => !parents.has(stem));
  // "Reach Oakhollow": one word more than the bigger place's own name.
  if (rest.length <= 1 && place.within.some((name) => lexicalMatch(step, name, language))) {
    return true;
  }
  const told = new Set(stems(place.told, language));
  return rest.length > 0 && rest.filter((stem) => told.has(stem)).length * 2 > rest.length;
}

// Records ticks on one beat. Out-of-range or already-done indexes are
// ignored, so a stale tick can never throw a turn.
export function tickWaypoints(arc: StoryArc, beatNumber: number, indexes: number[], fight = ""): StoryArc {
  const beat = arc.beats[beatNumber - 1];
  if (!beat?.waypoints || !indexes.length) {
    return arc;
  }
  const waypoints = beat.waypoints.map((waypoint, index) =>
    indexes.includes(index) && !waypoint.done ? { ...waypoint, done: true, ...(fight && waypoint.kind === "fight" ? { fight } : {}) } : waypoint,
  );
  if (waypoints.every((waypoint, index) => waypoint === beat.waypoints![index])) {
    return arc;
  }
  return {
    ...arc,
    beats: arc.beats.map((entry, index) => (index === beatNumber - 1 ? { ...entry, waypoints } : entry)),
    updatedAt: new Date().toISOString(),
  };
}

export function setWaypointDone(arc: StoryArc, beatNumber: number, index: number, done: boolean): StoryArc {
  const beat = arc.beats[beatNumber - 1];
  if (!beat?.waypoints?.[index] || beat.waypoints[index].done === done) {
    return arc;
  }
  const waypoints = beat.waypoints.map((waypoint, at) => (at === index ? { kind: waypoint.kind, text: waypoint.text, done } : waypoint));
  return {
    ...arc,
    beats: arc.beats.map((entry, at) => (at === beatNumber - 1 ? { ...entry, waypoints, ...(done ? {} : { readyAt: undefined }) } : entry)),
    updatedAt: new Date().toISOString(),
  };
}

// The checklist as the lead and the log read it.
export function describeWaypoints(beat: ArcBeat): string {
  return (beat.waypoints ?? [])
    .map((waypoint) => `${waypoint.done ? "[x]" : "[ ]"} ${waypoint.text}`)
    .join("; ");
}
