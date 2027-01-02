// Where the map has a party that has walked on. travel moves nobody on the
// map, so after 42 miles east the last place on record was the camp of two
// days before, and move_party named it again with the new camp's layout: the
// new camp was filed at the old one, its story, its light and its loot with it
// (full arc run 2026-12-28, #31). The clock keeps where the march set out and
// how far it has come; the first call that would file somewhere new under the
// old place's name is asked about once, before anything is recorded.
import { getClock, setMarchSetOut, setRoads } from "@/lib/db/clock";
import { getCurrentLocation, getLocation, getLocationByName, listLocations } from "@/lib/db/locations";
import { describeDuration } from "@/lib/dm/calendar";
import { campaignLanguage } from "@/lib/db/campaigns";
import { currentTurnId } from "@/lib/dm/job-control";
import type { RoadStretch } from "@/lib/dm/march-state";
import type { ToolError } from "@/lib/dm/tool-errors";
import { recordWay } from "@/lib/dm/ways";
import { goesBack, goingTo, headingIn, pointOf, roundTrip, type Heading } from "@/lib/dm/ways-logic";
import { textKey } from "@/lib/language/text-logic";
import type { PlaceDirection } from "@/lib/overworld/places";

// Two hours at a normal pace: nearer than this the party may well be in the
// country around the place it left.
const AWAY_MILES = 6;
// And by the clock, for a boat that makes a mile and a half an hour. An
// hour's walk out and home is the scene's own telling.
export const AWAY_MINUTES = 90;

export function farEnough(stretch: RoadStretch): boolean {
  return stretch.miles >= AWAY_MILES || (stretch.minutes ?? 0) >= AWAY_MINUTES;
}

// The stretch of road a place stands for, or null for any other place
// (on-the-road.ts).
export function roadAt(campaignId: string, placeId: string) {
  return getClock(campaignId).roads?.find((road) => road.placeId === placeId) ?? null;
}

// Two stretches of one way, walked one after the other.
export function joined(first: RoadStretch | null, then: RoadStretch): RoadStretch {
  const aboard = then.aboard ?? first?.aboard;
  const minutes = (first?.minutes ?? 0) + (then.minutes ?? 0);
  const course = first?.course || then.course ? { x: (first?.course?.x ?? 0) + (then.course?.x ?? 0), y: (first?.course?.y ?? 0) + (then.course?.y ?? 0) } : undefined;
  return { miles: Math.round(((first?.miles ?? 0) + then.miles) * 10) / 10, minutes, ...(course ? { course } : {}), ...(aboard ? { aboard } : {}) };
}

// Where the running turn's own move_party brought the party from: a reply's
// move runs before its travel (turn.ts), and that travel is the way it came.
// `minutes` is what the way has taken so far, and `beside` that the travel of
// the same reply is still to run. A restart gives the turn up, and its arrival with it.
const cameThisTurn = new Map<string, { turnId: string; from: string; to: string; minutes: number; beside?: true }>();

export function noteArrival(campaignId: string, from: string, to: string, minutes = 0) {
  const turnId = currentTurnId();
  if (turnId) {
    cameThisTurn.set(campaignId, { turnId, from, to, minutes });
  }
}

// A reply's travel beside the move that has just run: every stretch of it is
// the way here, whatever its note says. Once the reply is done (`false`) the
// next travel goes on from where they stand.
export function travelBeside(campaignId: string, beside: boolean) {
  const came = arrivedThisTurn(campaignId);
  if (came) {
    cameThisTurn.set(campaignId, { ...came, beside: beside || undefined });
  }
}

// Who the running turn's travel took, when it was only some of the scene: the
// move_party that follows and names nobody is theirs (party-split.ts whoGoes).
const marchedThisTurn = new Map<string, { turnId: string; placeId: string; ids: string[] }>();

export function marchersThisTurn(campaignId: string): string[] {
  const march = marchedThisTurn.get(campaignId);
  return march && march.turnId === currentTurnId() && march.placeId === getCurrentLocation(campaignId)?.id ? march.ids : [];
}

export function arrivedThisTurn(campaignId: string): { turnId: string; from: string; to: string; minutes: number; beside?: true } | null {
  const came = cameThisTurn.get(campaignId);
  return came && came.turnId === currentTurnId() && came.to === getCurrentLocation(campaignId)?.id ? came : null;
}

const sameWalkers = (one: readonly string[] | undefined, other: readonly string[] | undefined) => (one ?? []).length === (other ?? []).length && (one ?? []).every((id) => other?.includes(id));

// Everyone in the scene has walked `miles` more, in `minutes`, on a journey
// told in `reason`; or only those of them `ids` names. Returns what the travel
// result says of the map, "" while they are still near the place they set out
// from. `setsOff`: the place they boarded this turn leaves with them, and the
// travel beside that move is its own (on-the-road.ts).
export function marchedOn(campaignId: string, miles: number, minutes: number, reason: string, by: { aboard?: string; ids?: string[]; setsOff?: boolean } = {}): string {
  const here = getCurrentLocation(campaignId);
  if (!here || miles <= 0) {
    return "";
  }
  const english = campaignLanguage(campaignId) === "english";
  const heading = english ? headingIn(reason) : null;
  const came = arrivedThisTurn(campaignId);
  const bound = came && english ? goingTo(reason, listLocations(campaignId).map((place) => place.name)) : null;
  // The travel of the reply that arrived is the way here, if it names no other
  // place: read as a march on, it had the party on the road out of the town it
  // had just reached.
  if (came && !by.setsOff && (bound === here.name || (!bound && came.beside))) {
    const direction = pointOf(heading, 1);
    came.minutes += minutes;
    recordWay(campaignId, { from: came.from, to: came.to, ...(direction ? { direction } : {}), minutes: came.minutes });
    return "";
  }
  const road = roadAt(campaignId, here.id);
  const stood = getClock(campaignId).setOut;
  const before = road && !by.ids ? road : stood?.placeId === here.id && sameWalkers(stood.ids, by.ids) ? stood : null;
  const start = (road && getLocation(road.from)?.name) || here.name;
  // The way back is taken off the way out.
  const back = Boolean(before) && english && (goingTo(reason, [start]) !== null || goesBack(reason));
  const walked = Math.max(0, Math.round(((before?.miles ?? 0) + (back ? -miles : miles)) * 10) / 10);
  const course: Heading | undefined = heading || before?.course ? { x: (before?.course?.x ?? 0) + (heading?.x ?? 0) * minutes, y: (before?.course?.y ?? 0) + (heading?.y ?? 0) * minutes } : undefined;
  const aboard = by.aboard ?? before?.aboard;
  const stretch: RoadStretch = { miles: walked, minutes: Math.max(0, (before?.minutes ?? 0) + (back ? -minutes : minutes)), ...(course ? { course } : {}), ...(aboard ? { aboard } : {}) };
  if (road && !by.ids) {
    setRoads(campaignId, (getClock(campaignId).roads ?? []).map((entry) => (entry === road || entry.placeId === road.placeId ? { placeId: road.placeId, from: road.from, ...stretch, ...(road.named ? { named: true as const } : {}) } : entry)));
    return walked > 0 ? ` They are on the way still, ${walked} miles from ${start}: where they stop is a place with a name of its own (move_party).` : ` They are back at ${start}: move_party says so.`;
  }
  const loop = english && roundTrip(reason);
  setMarchSetOut(campaignId, walked > 0 ? { placeId: here.id, ...stretch, ...(by.ids ? { ids: by.ids } : {}), ...(loop ? { loop: true as const } : {}) } : null);
  const turnId = currentTurnId();
  if (by.ids && turnId && !loop) {
    marchedThisTurn.set(campaignId, { turnId, placeId: here.id, ids: by.ids });
  }
  return walked >= AWAY_MILES && !by.ids ? ` The map still has them at ${here.name}, ${walked} miles back: where they stop now is another place, with a name of its own (move_party).` : "";
}

// Those in the scene stand in another place than they did: the way there is kept,
// with its hours (or `walked`, the scene's own minutes of a near move) and its
// bearing, the one move_party named or else the course the journey was told
// with. Returns both for the region map, which puts a new place there.
export function arrivedAt(campaignId: string, from: string, to: string, said: PlaceDirection | null, walked: number): { direction: PlaceDirection | null; minutes: number } {
  const setOut = getClock(campaignId).setOut;
  const road = roadAt(campaignId, from);
  const march = setOut?.placeId === from ? joined(road, setOut) : road;
  const minutes = march?.minutes ?? 0;
  const direction = said ?? (march ? pointOf(march.course, minutes) : null);
  const start = road?.from ?? from;
  recordWay(campaignId, { from: start, to, ...(direction && (minutes || walked) >= AWAY_MINUTES ? { direction } : {}), minutes: minutes || walked });
  // What they came in stands where they got down.
  if (road?.named) {
    recordWay(campaignId, { from, to, minutes: 0 });
  }
  noteArrival(campaignId, start, to, minutes);
  return { direction, minutes };
}

// Asked once: the walk is forgotten with the question, so the same call sent
// again stands (they did turn back), and so does whatever the table does next.
export function filedAtSetOut(campaignId: string, call: { tool: string; name: string; layout: string }): ToolError | null {
  const setOut = getClock(campaignId).setOut;
  const here = setOut ? getCurrentLocation(campaignId) : null;
  // Where only some of them walked on, the rest are at the place it names.
  if (!setOut || !here || setOut.ids || here.id !== setOut.placeId || !farEnough(setOut)) {
    return null;
  }
  const returns = call.tool === "move_party" && getLocationByName(campaignId, call.name)?.id === here.id;
  const redraws = call.tool === "update_location" && call.layout.trim() !== "" && textKey(call.layout) !== textKey(here.layoutDescription);
  // A boat an hour out may well still be described as where it was; a party
  // that is back there is not, without the hours back.
  if (!returns && (!redraws || setOut.miles < AWAY_MILES)) {
    return null;
  }
  setMarchSetOut(campaignId, null);
  return {
    error: `The party has walked ${setOut.miles} miles since ${here.name}, so where they stand now is another place, and this call would file it as ${here.name}. Nothing was recorded. Call move_party with a name for the place they have reached (a camp or a stretch of road has one too: "Camp on the salt flats") and its layout. If they did come back to ${here.name}, the way back takes its time too${setOut.minutes ? `, about ${describeDuration(setOut.minutes)}` : ""}: call travel for it first, or where that time has passed already, send the same call again.`,
    retry: true,
  };
}
