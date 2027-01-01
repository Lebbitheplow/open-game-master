import { stripReasoningArtifacts } from "../story-prompt.ts";
import { readPlaceStateKind, type PlaceStateKind } from "../world/place-state-logic.ts";
import { containsPhrase, namesPattern, textKey } from "../language/text-logic.ts";

// Pure world-arc logic, kept free of alias imports so node test scripts
// (scripts/test-world-arcs.mjs) can load it directly.
//
// A world arc is a DM-secret off-screen clock: a storyline that advances on
// background dice whether or not the party engages (a cult's summoning, a
// warlord's march, a plague's spread). It is ADDITIVE to the story arc, a
// sibling of subArcs, and never touches beats, acts, or the saga: subArcs
// are quests the party plays; world arcs are what the world does around
// them. Every rung is pre-authored at generation time, so advancing one
// costs zero model calls; the reached rung's text feeds the prompt as
// rumor/news material and the ignored-threat consequences are permanent.

export type WorldArcStance = "unaware" | "ignoring" | "opposing" | "aiding" | "fleeing";
export type WorldArcStatus = "building" | "climax" | "resolved";

export type WorldArc = {
  // Server-allocated ("wa1", "wa2", ...).
  id: string;
  name: string;
  // Who or what pushes it forward.
  driver: string;
  // 5-8 pre-authored escalation stages, written at generation time.
  rungs: string[];
  // Index of the highest rung REACHED (-1 = not yet begun).
  rung: number;
  // How the party currently relates to it, judged at chapter close.
  stance: WorldArcStance;
  // Baseline advance chance in permille per turn; the tick engine ramps it
  // by turns waited (see world-tick-logic.ts).
  cadence: number;
  // Permanent record of what ignoring or fleeing this arc cost the world.
  consequences: string[];
  status: WorldArcStatus;
  // Place effects of its rungs; empty for an arc that touches no place.
  places: RungPlace[];
};

// What reaching a rung does to a place (the living world, Dec 2026): written
// with the arc at generation time, so reaching it costs no model call. A rung
// may change a place's state (the town falls to the warlord), reveal a place
// not yet on the map (the drowned city surfaces), or both. Names, not ids:
// the place may not exist yet, and a faction is found by its name.
export type RungPlace = {
  rung: number;
  place: string;
  state: PlaceStateKind | null;
  faction: string;
  reveal: boolean;
};

export type WorldArcUpdate = {
  id: string;
  stance?: WorldArcStance;
  // A permanent consequence of the party's stance (usually ignoring).
  consequence?: string;
};

const MAX_WORLD_ARCS = 3;
const MAX_RUNGS = 8;
const MIN_RUNGS = 3;
const RUNG_CAP = 240;
const NAME_CAP = 80;
const DRIVER_CAP = 200;
const CONSEQUENCE_CAP = 240;
const MAX_CONSEQUENCES = 8;
const MAX_RUNG_PLACES = 4;
const PLACE_NAME_CAP = 80;
export const DEFAULT_CADENCE = 12;

const STANCES: WorldArcStance[] = ["unaware", "ignoring", "opposing", "aiding", "fleeing"];

function str(value: unknown, cap: number): string {
  return typeof value === "string" ? value.trim().slice(0, cap) : "";
}

function nextId(existing: WorldArc[]): string {
  let index = existing.length + 1;
  while (existing.some((arc) => arc.id === `wa${index}`)) {
    index += 1;
  }
  return `wa${index}`;
}

// A rung's place effect as the generation pass or a stored arc wrote it.
// Dropped when it names no place, a rung the arc does not have, or neither a
// state nor a reveal; a state word outside the six is read as none.
//
// An effect numbered one step off is put where its place is written: when its
// own rung does not name the place and one other rung does, that one is meant.
// A world of the epic run had "Rookmere, abandoned" on the rung that said the
// rot had reached Candlewick's poor quarter, and "Candlewick poor quarter,
// plagued" on the one about Rookmere, and the party was told that "Rookmere is
// now abandoned: The rot reaches Candlewick's poor quarter" (#40).
export function normalizeRungPlaces(raw: unknown, rungs: readonly string[]): RungPlace[] {
  const out: RungPlace[] = [];
  const meant = (place: string, rung: number) => {
    const named = rungs.flatMap((text, index) => (rungNames(text, place) ? [index] : []));
    return named.length === 1 ? named[0] : rung;
  };
  for (const entry of Array.isArray(raw) ? raw : []) {
    const record = entry as Record<string, unknown> | null;
    if (!record || typeof record !== "object") continue;
    const written = Math.floor(Number(record.rung));
    const place = str(record.place, PLACE_NAME_CAP);
    const state = readPlaceStateKind(record.state);
    const reveal = record.reveal === true;
    if (!place || !Number.isFinite(written) || written < 0 || written >= rungs.length || (!state && !reveal)) continue;
    const rung = rungNames(rungs[written], place) ? written : meant(place, written);
    // One effect per place per rung: the first wins.
    if (out.some((existing) => existing.rung === rung && textKey(existing.place) === textKey(place))) continue;
    out.push({ rung, place, state, faction: str(record.faction, NAME_CAP), reveal });
    if (out.length >= MAX_RUNG_PLACES) break;
  }
  return out;
}

// Whether a thread's driver is one of these people: the driver is written as
// a name, with what they are after a comma or in a clause of its own ("Varn
// Holst, the last Warden"). A company that outlives its leader ("the cult of
// Varn Holst") is not the person.
export function drivenBy(arc: Pick<WorldArc, "driver">, names: readonly string[]): boolean {
  const driver = textKey(arc.driver.split(/[,;:(]|\s[\u2013\u2014-]\s/u)[0] ?? "");
  return Boolean(driver) && names.some((name) => textKey(name) === driver);
}

// Whether a rung's words name a place: "Candlewick's poor quarter" is the
// Candlewick poor quarter.
export function rungNames(rung: string, place: string): boolean {
  const said = new Set(textKey(rung).split(" "));
  return containsPhrase(rung, place) || textKey(place).split(" ").every((word) => said.has(word));
}

// What a place's change is said to come from: the rung, unless its words are
// about some other place of the campaign.
export function rungWhy(rung: string, place: string, others: readonly string[]): string {
  return rungNames(rung, place) || !others.some((other) => textKey(other) !== textKey(place) && rungNames(rung, other)) ? rung : "";
}

// The effects of the rung an arc has just reached.
export function rungPlaceEffects(arc: WorldArc): RungPlace[] {
  // An arc built by hand in a test or an older store may carry none.
  return (arc.places ?? []).filter((effect) => effect.rung === arc.rung);
}

function normalizeWorldArc(raw: unknown, id: string): WorldArc | null {
  const record = raw as Record<string, unknown> | null;
  if (!record || typeof record !== "object") {
    return null;
  }
  const name = str(record.name, NAME_CAP);
  const rungs = (Array.isArray(record.rungs) ? record.rungs : [])
    .map((entry) => str(entry, RUNG_CAP))
    .filter(Boolean)
    .slice(0, MAX_RUNGS);
  if (!name || rungs.length < MIN_RUNGS) {
    return null;
  }
  const storedId = str(record.id, 10);
  const rung = Math.floor(Number(record.rung));
  const stance = STANCES.includes(record.stance as WorldArcStance)
    ? (record.stance as WorldArcStance)
    : "unaware";
  const cadence = Math.floor(Number(record.cadence));
  const status = record.status === "climax" || record.status === "resolved"
    ? (record.status as WorldArcStatus)
    : "building";
  return {
    id: /^wa\d+$/.test(storedId) ? storedId : id,
    name,
    driver: str(record.driver, DRIVER_CAP),
    rungs,
    rung: Number.isFinite(rung) ? Math.max(-1, Math.min(rung, rungs.length - 1)) : -1,
    stance,
    cadence:
      Number.isFinite(cadence) && cadence > 0 ? Math.min(cadence, 100) : DEFAULT_CADENCE,
    consequences: (Array.isArray(record.consequences) ? record.consequences : [])
      .map((entry) => str(entry, CONSEQUENCE_CAP))
      .filter(Boolean)
      .slice(0, MAX_CONSEQUENCES),
    status,
    places: normalizeRungPlaces(record.places, rungs),
  };
}

export function normalizeWorldArcs(raw: unknown): WorldArc[] {
  const arcs: WorldArc[] = [];
  for (const entry of Array.isArray(raw) ? raw : []) {
    const arc = normalizeWorldArc(entry, nextId(arcs));
    if (arc && !arcs.some((existing) => existing.id === arc.id)) {
      arcs.push(arc);
    }
    if (arcs.length >= MAX_WORLD_ARCS) {
      break;
    }
  }
  return arcs;
}

// Parses the generation pass's JSON (an array of {name, driver, rungs,
// places?}).
export function parseWorldArcsJson(raw: string): WorldArc[] {
  const cleaned = stripReasoningArtifacts(raw || "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/, "")
    .trim();
  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  if (start < 0 || end <= start) {
    return [];
  }
  try {
    return normalizeWorldArcs(JSON.parse(cleaned.slice(start, end + 1)));
  } catch {
    return [];
  }
}

// One dice-driven step up the ladder. The caller decides WHETHER the arc
// advances this turn (the tick engine's roll); this applies the step.
export function advanceWorldArc(arc: WorldArc): {
  arc: WorldArc;
  reachedRung: string | null;
} {
  if (arc.status === "resolved" || arc.rung >= arc.rungs.length - 1) {
    return { arc, reachedRung: null };
  }
  const rung = arc.rung + 1;
  const status: WorldArcStatus = rung >= arc.rungs.length - 1 ? "climax" : arc.status;
  return {
    arc: { ...arc, rung, status },
    reachedRung: arc.rungs[rung],
  };
}

// The last rung is "what happens if nobody ever stops it". While somebody is
// stopping it, it does not happen by dice: an arc one step from its end holds
// there while the party opposes it, or while it is the story's own antagonist
// the played story has yet to settle (`storysOwn`, judged by the caller). The
// run of 2026-12-26 read "the bell shatters, the Tidefather rises" as news
// while the party rowed out to the finale.
export function standsAtBrink(arc: WorldArc, storysOwn: boolean): boolean {
  return arc.status !== "resolved" && arc.rung === arc.rungs.length - 2 && (arc.stance === "opposing" || storysOwn);
}

// The generation pass is told to keep the party out of every rung; a rung
// that names a player's hero anyway ("Pip hears rumours of a boat crew that
// vanished with his pay") is dropped, since it decides what a hero does or
// learns off screen. A hero is found by full name or first name, as written.
// Place effects move with their rungs, and an arc left with too few rungs to
// climb is dropped.
export function withoutHeroRungs(arcs: WorldArc[], heroNames: readonly string[]): WorldArc[] {
  const names = heroNames.flatMap((name) => [name.trim(), name.trim().split(/\s+/u)[0]]).filter((name) => name.length >= 3);
  if (!names.length) {
    return arcs;
  }
  const named = namesPattern(names, "u");
  return arcs.flatMap((arc) => {
    const kept = arc.rungs.map((rung, index) => ({ rung, index })).filter((entry) => !named.test(entry.rung));
    if (kept.length === arc.rungs.length) {
      return [arc];
    }
    if (kept.length < MIN_RUNGS) {
      return [];
    }
    const moved = new Map(kept.map((entry, index) => [entry.index, index]));
    return [{
      ...arc,
      rungs: kept.map((entry) => entry.rung),
      rung: Math.min(arc.rung, kept.length - 1),
      places: (arc.places ?? []).flatMap((effect) => (moved.has(effect.rung) ? [{ ...effect, rung: moved.get(effect.rung)! }] : [])),
    }];
  });
}

// Chapter-close stance judgments from the arc refresh pass. Ignoring or
// fleeing a named threat leaves a permanent consequence on the record.
export function applyWorldArcUpdates(
  arcs: WorldArc[],
  updates: WorldArcUpdate[],
): WorldArc[] {
  return arcs.map((arc) => {
    const update = updates.find((entry) => entry.id === arc.id);
    if (!update) {
      return arc;
    }
    const next = { ...arc };
    if (update.stance && STANCES.includes(update.stance)) {
      next.stance = update.stance;
    }
    const consequence = str(update.consequence, CONSEQUENCE_CAP);
    if (consequence && !next.consequences.includes(consequence)) {
      next.consequences = [...next.consequences, consequence].slice(-MAX_CONSEQUENCES);
    }
    return next;
  });
}

export function resolveWorldArc(arcs: WorldArc[], id: string): WorldArc[] {
  return arcs.map((arc) => (arc.id === id ? { ...arc, status: "resolved" as const } : arc));
}

// Party opposition and aid tug the clock: an opposed arc rolls at 2/3
// cadence, an aided one at 4/3. Applied inside the tick engine.
export function stanceCadence(arc: WorldArc): number {
  if (arc.stance === "opposing") {
    return Math.max(1, Math.round((arc.cadence * 2) / 3));
  }
  if (arc.stance === "aiding") {
    return Math.round((arc.cadence * 4) / 3);
  }
  return arc.cadence;
}

// The DM-secret render for GAME STATE: current rung, what comes next (so
// foreshadowing lands), stance, and the permanent consequences. Bounded.
export function renderWorldArcsForPrompt(arcs: WorldArc[]): string {
  const active = arcs.filter((arc) => arc.status !== "resolved");
  if (!active.length) {
    return "";
  }
  const lines = active.map((arc) => {
    const parts = [
      `- ${arc.name} (${arc.driver || "unknown driver"}) [party: ${arc.stance}]`,
    ];
    if (arc.rung >= 0) {
      parts.push(`  now: ${arc.rungs[arc.rung]}`);
    } else {
      parts.push(`  not yet begun; first sign would be: ${arc.rungs[0]}`);
    }
    if (arc.rung < arc.rungs.length - 1 && arc.rung >= 0) {
      parts.push(`  brewing next: ${arc.rungs[arc.rung + 1]}`);
    }
    if (arc.status === "climax") {
      parts.push(`  AT ITS CLIMAX: resolve it on screen soon.`);
    }
    for (const consequence of arc.consequences.slice(-2)) {
      parts.push(`  consequence on record: ${consequence}`);
    }
    return parts.join("\n");
  });
  return `Off-screen world arcs (GM-secret clocks advancing on their own; weave reached stages into scenes as rumors, news, and encountered aftermath, never as announcements. The party's stance is judged at each chapter close; ignoring a direct threat has permanent consequences):\n${lines.join("\n")}`;
}
