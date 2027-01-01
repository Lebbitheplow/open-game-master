// Where the map has a party that has walked on. travel moves nobody on the
// map, so after 42 miles east the last place on record was the camp of two
// days before, and move_party named it again with the new camp's layout: the
// new camp was filed at the old one, its story, its light and its loot with it
// (full arc run 2026-12-28, #31). The clock keeps where the march set out and
// how far it has come; the first call that would file somewhere new under the
// old place's name is asked about once, before anything is recorded.
import { getClock, setMarchSetOut } from "@/lib/db/clock";
import { getCurrentLocation, getLocationByName } from "@/lib/db/locations";
import { describeDuration } from "@/lib/dm/calendar";
import { campaignLanguage } from "@/lib/db/campaigns";
import { currentTurnId } from "@/lib/dm/job-control";
import type { ToolError } from "@/lib/dm/tool-errors";
import { recordWay } from "@/lib/dm/ways";
import { goesBack, goingTo, headingIn, pointOf, type Heading } from "@/lib/dm/ways-logic";
import { textKey } from "@/lib/language/text-logic";
import type { PlaceDirection } from "@/lib/overworld/places";

// Two hours at a normal pace: nearer than this the party may well be in the
// country around the place it left.
const AWAY_MILES = 6;
// And by the clock, for a boat that makes a mile and a half an hour. An
// hour's walk out and home is the scene's own telling.
const AWAY_MINUTES = 90;

// Where the running turn's own move_party brought the party from: a reply's
// move runs before its travel (turn.ts), and that travel is the way it came.
// A restart gives the turn up, and its arrival with it.
const cameThisTurn = new Map<string, { turnId: string; from: string; to: string }>();

export function noteArrival(campaignId: string, from: string, to: string) {
  const turnId = currentTurnId();
  if (turnId) {
    cameThisTurn.set(campaignId, { turnId, from, to });
  }
}

export function arrivedThisTurn(campaignId: string): { from: string; to: string } | null {
  const came = cameThisTurn.get(campaignId);
  return came && came.turnId === currentTurnId() && came.to === getCurrentLocation(campaignId)?.id ? came : null;
}

// The whole party has walked `miles` more, in `minutes`, on a journey told in
// `reason`. Returns what the travel result says of the map, "" while they are
// still near the place they set out from.
export function marchedOn(campaignId: string, miles: number, minutes: number, reason: string): string {
  const here = getCurrentLocation(campaignId);
  if (!here || miles <= 0) {
    return "";
  }
  const english = campaignLanguage(campaignId) === "english";
  const heading = english ? headingIn(reason) : null;
  const came = arrivedThisTurn(campaignId);
  if (came && english && goingTo(reason, [here.name])) {
    const direction = pointOf(heading, 1);
    recordWay(campaignId, { from: came.from, to: came.to, ...(direction ? { direction } : {}), minutes });
    return "";
  }
  const stood = getClock(campaignId).setOut;
  const before = stood?.placeId === here.id ? stood : null;
  // The way back is taken off the way out.
  const back = Boolean(before) && english && (goingTo(reason, [here.name]) !== null || goesBack(reason));
  const walked = Math.max(0, Math.round(((before?.miles ?? 0) + (back ? -miles : miles)) * 10) / 10);
  const course: Heading | undefined = heading || before?.course ? { x: (before?.course?.x ?? 0) + (heading?.x ?? 0) * minutes, y: (before?.course?.y ?? 0) + (heading?.y ?? 0) * minutes } : undefined;
  setMarchSetOut(campaignId, walked > 0 ? { placeId: here.id, miles: walked, minutes: Math.max(0, (before?.minutes ?? 0) + (back ? -minutes : minutes)), ...(course ? { course } : {}) } : null);
  return walked >= AWAY_MILES ? ` The map still has them at ${here.name}, ${walked} miles back: where they stop now is another place, with a name of its own (move_party).` : "";
}

// The whole party stands in another place than it did: the way there is kept,
// with its hours (or `walked`, the scene's own minutes of a near move) and its
// bearing, the one move_party named or else the course the journey was told
// with. Returns both for the region map, which puts a new place there.
export function arrivedAt(campaignId: string, from: string, to: string, said: PlaceDirection | null, walked: number): { direction: PlaceDirection | null; minutes: number } {
  const setOut = getClock(campaignId).setOut;
  const march = setOut?.placeId === from ? setOut : null;
  const minutes = march?.minutes ?? 0;
  const direction = said ?? (march ? pointOf(march.course, minutes) : null);
  recordWay(campaignId, { from, to, ...(direction && minutes >= AWAY_MINUTES ? { direction } : {}), minutes: minutes || walked });
  noteArrival(campaignId, from, to);
  return { direction, minutes };
}

// Asked once: the walk is forgotten with the question, so the same call sent
// again stands (they did turn back), and so does whatever the table does next.
export function filedAtSetOut(campaignId: string, call: { tool: string; name: string; layout: string }): ToolError | null {
  const setOut = getClock(campaignId).setOut;
  const here = setOut ? getCurrentLocation(campaignId) : null;
  if (!setOut || !here || here.id !== setOut.placeId || (setOut.miles < AWAY_MILES && (setOut.minutes ?? 0) < AWAY_MINUTES)) {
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
