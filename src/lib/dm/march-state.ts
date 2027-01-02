import { normalizeDirection } from "@/lib/overworld/places";
import { WAYS_MAX, type Way } from "@/lib/dm/ways-logic";

// What the campaign clock keeps for the road and for the pauses between
// scenes: the pace the party marches at, the days each character has gone
// short of food and water, how much water can be found, a short rest whose hit
// dice are still being chosen, and the damage named objects have taken. Split
// from calendar.ts (normalizeClock spreads normalizeMarch in), as
// between-state.ts is. Every field is optional and bounded; a clock written
// before them reads as nobody on the march and nothing struck.

// How long a broken-off rest waits to go on (brokenRest). SRD 5.1, Resting:
// an interruption of under an hour of fighting or walking does not undo a long
// rest, and the same hour is what the table has to come back to it.
export const REST_GOES_ON_MINUTES = 60;
const MINUTES_A_DAY = 24 * 60;

// How far somebody has come: the miles, the minutes of them, the course made
// good (ways-logic.ts) and what they ride aboard.
export type RoadStretch = { miles: number; minutes?: number; course?: { x: number; y: number }; aboard?: string };

export type MarchState = {
  // The pace the party is marching at, set by travel and cleared when they
  // stop (a rest, pass_time). check_notice reads it: a fast pace is -5 to
  // passive Perception (SRD 5.1, Travel Pace). Absent: not on the march.
  travelPace?: "fast" | "normal" | "slow";
  // Days each character has gone short of food and of water, by
  // characterId, for the `supplies` variant rule (src/lib/dm/supplies.ts).
  // Absent on a clock written before it, which reads as fed and watered.
  supplies?: Record<string, { food: number; water: number }>;
  // How much water the party can find each day under the `supplies` variant,
  // when the DM says it is scarce: "half" is a DC 15 CON save a day, "none"
  // a level of exhaustion whatever they carry. Absent: enough (a waterskin
  // is refilled on the way).
  waterRation?: "half" | "none";
  // A meal the story named under the `supplies` variant (issue 793): the next
  // dawn costs no ration and no thirst, and clears this.
  mealAtDawn?: true;
  // The short rest a party has just finished, while its players choose how
  // many hit dice to spend (SRD 5.1: the player decides, one die at a time).
  // `ids` are the characters still choosing, `sung` those whose Song of Rest
  // die is spent, `fed` those whose die from a Chef's meal is. Closed the
  // moment the clock moves again.
  shortRest?: { ids: string[]; sung: string[]; fed?: string[] };
  // A long rest something broke into (world-tick-logic.ts): the instant it
  // was broken off and the minutes it had left. take_rest long within the
  // hour goes on for those (rest-plan.ts). Gone once a rest ends.
  brokenRest?: { at: number; left: number };
  // Where the party's march set out and the miles walked since: the place
  // the map still has them at until move_party names where the road ended
  // (march-place.ts), with the minutes of it and the course made good (ways-
  // logic.ts). Gone once they move.
  // `ids`: only these of those in the scene walked it, and the rest are still
  // there. `loop`: a walk out and home again, which ends where it began.
  setOut?: RoadStretch & { placeId: string; ids?: string[]; loop?: true };
  // The places the map has for those still on the way (on-the-road.ts): the
  // place by its location id, where the way began, and how far along it.
  // `named`: a place the storyteller named aboard what they ride ("The Mail
  // Coach"), which stays on the map when they get down.
  roads?: Array<RoadStretch & { placeId: string; from: string; named?: true }>;
  // The ways the party has gone between places, by location id, with the
  // bearing and the minutes of each (ways-logic.ts).
  ways?: Way[];
  // What is left of a journey something stopped (stopped-journey.ts): when it
  // stopped, the minutes to go, the minutes of a day of it (0 for a journey of
  // one stretch), what stopped it and in which turn, and how they were going.
  stopped?: {
    at: number;
    minutes: number;
    dayMinutes: number;
    reason: string;
    what?: string;
    turnId?: string;
    aboard?: string;
    pace?: "fast" | "normal" | "slow";
    terrain?: "normal" | "difficult";
    land?: string;
    ids: string[];
  };
  // Each named object by its name in lower case: the damage it has taken,
  // so a door struck twice remembers the first blow, and what the first call
  // naming it decided it is, so a later call that names no material or size
  // does not make the iron gate a wooden one (src/lib/dm/object-damage.ts).
  objects?: Record<string, ObjectRecord>;
  // The stretches travelled in the last day (end instant, minutes, who, and
  // whether they rode it aboard a vehicle), so a leg's forced march counts
  // the hours each traveller marched before it that day (src/lib/srd/
  // travel.ts forcedMarchSpan). Absent: none.
  marched?: Array<{ end: number; minutes: number; ids: string[]; carried?: true }>;
  // Each character's hours in a row in extreme heat and the instant the
  // last of them ended, so the next hour's save goes on from that DC (5 for
  // the first hour, 1 more for each further hour) instead of starting at 5
  // again with each call or leg (src/lib/srd/hazards.ts heatHoursSoFar).
  heat?: Record<string, { hours: number; until: number }>;
  // A crossing to another realm under way (issue 1352,
  // src/lib/dm/realm-travel.ts): where it ends, by which crossing, aboard
  // what, and the miles still to go. A storm or an attack stops the days
  // short; the next travel call goes on from here, and nothing reaches the
  // far shore until the miles are gone.
  journey?: { to: string; toRealm: string; crossing: string; milesLeft: number; vessel?: string };
  // A crossing the party has just finished, or a spell that carried it
  // (Teleport, Plane Shift): the one move into another realm the next
  // move_party may make. `place` "" lets it land anywhere in the realm
  // ("in or near" a place, as Plane Shift lands without a circle).
  arrival?: { realm: string; place: string };
  // A travel spell cast and not yet used (src/lib/dm/magic-passage.ts): the
  // spell, its caster, the instant and the place it was cast at, the plane a
  // Plane Shift rod or a Gate names, and Word of Recall's sanctuary. The next
  // move_party lands the party by it; it lapses when the clock or the party
  // moves on without one.
  passage?: { spell: string; casterId: string; caster: string; at: number; from: string; plane?: string; to?: string };
  // Forbiddance laid at a place, until an instant: no teleport, circle,
  // Plane Shift or Gate lands there.
  wards?: Array<{ place: string; until: number }>;
  // Arrivals at each place, by location id, for how well the party knows it
  // (Teleport's familiarity, src/lib/realms/passage-logic.ts).
  visits?: Record<string, number>;
};

// One named object as the clock keeps it. A clock written before the
// numbers were kept holds the damage alone, which reads as `taken`.
export type ObjectRecord = {
  taken: number;
  ac?: number;
  hp?: number;
  threshold?: number;
  broken?: boolean;
};

const bounded = (value: unknown, min: number, max: number): number | undefined => {
  const number = Number(value);
  return Number.isFinite(number) && value !== null && value !== "" ? Math.max(min, Math.min(max, Math.round(number))) : undefined;
};

function normalizeObjectRecord(raw: unknown): ObjectRecord | null {
  if (typeof raw === "number" || typeof raw === "string") {
    const taken = bounded(raw, 0, 10000);
    return taken === undefined ? null : { taken };
  }
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const entry = raw as Record<string, unknown>;
  const taken = bounded(entry.taken, 0, 10000);
  if (taken === undefined) {
    return null;
  }
  const ac = bounded(entry.ac, 1, 30);
  const hp = bounded(entry.hp, 1, 1000);
  const threshold = bounded(entry.threshold, 1, 100);
  return {
    taken,
    ...(ac !== undefined ? { ac } : {}),
    ...(hp !== undefined ? { hp } : {}),
    ...(threshold !== undefined ? { threshold } : {}),
    ...(entry.broken === true ? { broken: true } : {}),
  };
}

function normalizeSupplies(raw: unknown): MarchState["supplies"] {
  if (!raw || typeof raw !== "object") {
    return undefined;
  }
  const entries = Object.entries(raw as Record<string, { food?: unknown; water?: unknown }>)
    .filter(([id]) => id.length <= 80)
    .slice(0, 50)
    .map(([id, days]): [string, { food: number; water: number }] => [
      id,
      {
        food: Math.min(365, Math.max(0, Math.round(Number(days?.food) || 0))),
        water: Math.min(365, Math.max(0, Math.round(Number(days?.water) || 0))),
      },
    ]);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function normalizeStopped(raw: unknown): MarchState["stopped"] {
  const entry = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  const at = bounded(entry?.at, 0, Number.MAX_SAFE_INTEGER);
  const minutes = bounded(entry?.minutes, 1, 1_000_000);
  if (!entry || at === undefined || minutes === undefined) {
    return undefined;
  }
  const words = (key: string, max: number) => (typeof entry[key] === "string" && entry[key] ? { [key]: entry[key].slice(0, max) } : {});
  return {
    at,
    minutes,
    dayMinutes: bounded(entry.dayMinutes, 0, MINUTES_A_DAY) ?? 0,
    reason: typeof entry.reason === "string" ? entry.reason.slice(0, 240) : "",
    ...words("what", 160),
    ...words("turnId", 80),
    ...words("aboard", 40),
    ...words("land", 40),
    ...(entry.pace === "fast" || entry.pace === "normal" || entry.pace === "slow" ? { pace: entry.pace } : {}),
    ...(entry.terrain === "normal" || entry.terrain === "difficult" ? { terrain: entry.terrain } : {}),
    ids: Array.isArray(entry.ids) ? entry.ids.filter((id): id is string => typeof id === "string" && id.length <= 80).slice(0, 20) : [],
  };
}

const ROADS_MAX = 8;

function normalizeStretch(raw: unknown): RoadStretch | null {
  const entry = raw && typeof raw === "object" ? (raw as { miles?: unknown; minutes?: unknown; course?: { x?: unknown; y?: unknown } | null; aboard?: unknown }) : null;
  if (!entry || !Number.isFinite(Number(entry.miles)) || Number(entry.miles) < 0) {
    return null;
  }
  return {
    miles: Math.min(100_000, Number(entry.miles)),
    ...(Number(entry.minutes) > 0 ? { minutes: Math.min(1_000_000, Number(entry.minutes)) } : {}),
    ...(Number.isFinite(entry.course?.x) && Number.isFinite(entry.course?.y) ? { course: { x: Number(entry.course?.x), y: Number(entry.course?.y) } } : {}),
    ...(typeof entry.aboard === "string" && entry.aboard ? { aboard: entry.aboard.slice(0, 40) } : {}),
  };
}

// The party is still aboard what it rode: the last leg on the road was ridden
// aboard a wagon or a ship (travel's `aboard`) and the clock has not moved
// since it ended. move_party then carries what lies on the deck along.
export function ridingAboard(clock: { instant: number; byItself?: number; marched?: MarchState["marched"] }): boolean {
  const last = clock.marched?.at(-1);
  // By told time (calendar.ts toldInstant): a scene's own minutes aboard are
  // not the leg having ended long ago.
  return Boolean(last?.carried) && last?.end === clock.instant - (clock.byItself ?? 0);
}

export function normalizeMarch(record: Record<string, unknown>): MarchState {
  const travelPace = ["fast", "normal", "slow"].includes(String(record.travelPace))
    ? (record.travelPace as MarchState["travelPace"])
    : undefined;
  const supplies = normalizeSupplies(record.supplies);
  const waterRation = record.waterRation === "half" || record.waterRation === "none" ? record.waterRation : undefined;
  const mealAtDawn = record.mealAtDawn === true ? (true as const) : undefined;
  const objectsRaw = record.objects && typeof record.objects === "object" ? Object.entries(record.objects as Record<string, unknown>) : [];
  const objectEntries = objectsRaw
    .filter(([name]) => name.length <= 60)
    .map(([name, raw]): [string, ObjectRecord | null] => [name, normalizeObjectRecord(raw)])
    .filter((entry): entry is [string, ObjectRecord] => entry[1] !== null)
    .slice(-40);
  const objects = objectEntries.length ? Object.fromEntries(objectEntries) : undefined;
  const restRaw = record.shortRest as { ids?: unknown; sung?: unknown; fed?: unknown } | undefined;
  const ids = (list: unknown) =>
    Array.isArray(list) ? list.filter((id): id is string => typeof id === "string" && id.length <= 80).slice(0, 20) : [];
  const shortRest = restRaw && ids(restRaw.ids).length ? { ids: ids(restRaw.ids), sung: ids(restRaw.sung), fed: ids(restRaw.fed) } : undefined;
  const brokenRaw = record.brokenRest as { at?: unknown; left?: unknown } | null | undefined;
  const brokenAt = bounded(brokenRaw?.at, 0, Number.MAX_SAFE_INTEGER);
  const brokenLeft = bounded(brokenRaw?.left, 1, 14 * 24 * 60);
  const brokenRest = brokenAt !== undefined && brokenLeft !== undefined ? { at: brokenAt, left: brokenLeft } : undefined;
  const id = (value: unknown) => (typeof value === "string" && value.length <= 80 ? value : "");
  const setOutRaw = record.setOut as { placeId?: unknown; ids?: unknown; loop?: unknown } | null | undefined;
  const walked = normalizeStretch(setOutRaw);
  const setOut =
    id(setOutRaw?.placeId) && walked && walked.miles > 0
      ? { placeId: id(setOutRaw?.placeId), ...walked, ...(ids(setOutRaw?.ids).length ? { ids: ids(setOutRaw?.ids) } : {}), ...(setOutRaw?.loop === true ? { loop: true as const } : {}) }
      : undefined;
  const roads = (Array.isArray(record.roads) ? record.roads : [])
    .flatMap((raw: { placeId?: unknown; from?: unknown; named?: unknown } | null) => {
      const stretch = normalizeStretch(raw);
      return stretch && id(raw?.placeId) && id(raw?.from) ? [{ placeId: id(raw?.placeId), from: id(raw?.from), ...stretch, ...(raw?.named === true ? { named: true as const } : {}) }] : [];
    })
    .slice(-ROADS_MAX);
  const marched = (Array.isArray(record.marched) ? record.marched : [])
    .map((leg: { end?: unknown; minutes?: unknown; ids?: unknown; carried?: unknown } | null) => ({
      end: bounded(leg?.end, 0, Number.MAX_SAFE_INTEGER),
      minutes: bounded(leg?.minutes, 1, 48 * 60),
      ids: ids(leg?.ids),
      ...(leg?.carried === true ? { carried: true as const } : {}),
    }))
    .filter((leg): leg is { end: number; minutes: number; ids: string[]; carried?: true } => leg.end !== undefined && leg.minutes !== undefined && leg.ids.length > 0)
    .slice(-12);
  const heatEntries = (record.heat && typeof record.heat === "object" ? Object.entries(record.heat as Record<string, { hours?: unknown; until?: unknown } | null>) : [])
    .filter(([id]) => id.length <= 80)
    .map(([id, run]): [string, { hours: number; until: number } | null] => {
      const hours = bounded(run?.hours, 1, 1000);
      const until = bounded(run?.until, 0, Number.MAX_SAFE_INTEGER);
      return [id, hours !== undefined && until !== undefined ? { hours, until } : null];
    })
    .filter((entry): entry is [string, { hours: number; until: number }] => entry[1] !== null)
    .slice(-50);
  const journeyRaw = record.journey as Record<string, unknown> | undefined;
  const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
  const journey =
    journeyRaw && typeof journeyRaw === "object" && text(journeyRaw.to, 80) && typeof journeyRaw.toRealm === "string"
      ? {
          to: text(journeyRaw.to, 80),
          toRealm: text(journeyRaw.toRealm, 40),
          crossing: text(journeyRaw.crossing, 40),
          milesLeft: Math.max(0, Math.min(100_000, Number(journeyRaw.milesLeft) || 0)),
          ...(text(journeyRaw.vessel, 40) ? { vessel: text(journeyRaw.vessel, 40) } : {}),
        }
      : undefined;
  const arrivalRaw = record.arrival as Record<string, unknown> | undefined;
  const arrival =
    arrivalRaw && typeof arrivalRaw === "object" && typeof arrivalRaw.realm === "string"
      ? { realm: text(arrivalRaw.realm, 40), place: text(arrivalRaw.place, 80) }
      : undefined;
  const passageRaw = record.passage as Record<string, unknown> | undefined;
  const passage =
    passageRaw && typeof passageRaw === "object" && text(passageRaw.spell, 40) && text(passageRaw.casterId, 80)
      ? {
          spell: text(passageRaw.spell, 40),
          casterId: text(passageRaw.casterId, 80),
          caster: text(passageRaw.caster, 80),
          at: bounded(passageRaw.at, 0, Number.MAX_SAFE_INTEGER) ?? 0,
          from: text(passageRaw.from, 80),
          ...(text(passageRaw.plane, 80) ? { plane: text(passageRaw.plane, 80) } : {}),
          ...(text(passageRaw.to, 80) ? { to: text(passageRaw.to, 80) } : {}),
        }
      : undefined;
  const wards = (Array.isArray(record.wards) ? record.wards : [])
    .map((ward: { place?: unknown; until?: unknown } | null) => ({ place: text(ward?.place, 80), until: bounded(ward?.until, 0, Number.MAX_SAFE_INTEGER) }))
    .filter((ward): ward is { place: string; until: number } => ward.place !== "" && ward.until !== undefined)
    .slice(-20);
  const visitEntries = (record.visits && typeof record.visits === "object" ? Object.entries(record.visits as Record<string, unknown>) : [])
    .filter(([id]) => id.length <= 80)
    .map(([id, count]): [string, number | undefined] => [id, bounded(count, 1, 100_000)])
    .filter((entry): entry is [string, number] => entry[1] !== undefined)
    .slice(-300);
  const ways = (Array.isArray(record.ways) ? record.ways : [])
    .map((way: { from?: unknown; to?: unknown; direction?: unknown; minutes?: unknown } | null) => ({
      from: text(way?.from, 80),
      to: text(way?.to, 80),
      direction: normalizeDirection(way?.direction),
      minutes: bounded(way?.minutes, 0, 1_000_000) ?? 0,
    }))
    .filter((way) => way.from !== "" && way.to !== "" && way.from !== way.to)
    .map(({ direction, ...way }): Way => ({ ...way, ...(direction ? { direction } : {}) }))
    .slice(-WAYS_MAX);
  const stopped = normalizeStopped(record.stopped);
  return {
    ...(ways.length ? { ways } : {}),
    ...(stopped ? { stopped } : {}),
    ...(journey ? { journey } : {}),
    ...(arrival ? { arrival } : {}),
    ...(passage ? { passage } : {}),
    ...(wards.length ? { wards } : {}),
    ...(visitEntries.length ? { visits: Object.fromEntries(visitEntries) } : {}),
    ...(travelPace ? { travelPace } : {}),
    ...(supplies ? { supplies } : {}),
    ...(waterRation ? { waterRation } : {}),
    ...(mealAtDawn ? { mealAtDawn } : {}),
    ...(shortRest ? { shortRest } : {}),
    ...(brokenRest ? { brokenRest } : {}),
    ...(setOut ? { setOut } : {}),
    ...(roads.length ? { roads } : {}),
    ...(objects ? { objects } : {}),
    ...(marched.length ? { marched } : {}),
    ...(heatEntries.length ? { heat: Object.fromEntries(heatEntries) } : {}),
  };
}
