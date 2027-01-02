import { getClock, setWays } from "@/lib/db/clock";
import { campaignLanguage } from "@/lib/db/campaigns";
import { turnClockMinutes } from "@/lib/db/clock-moves";
import { getLocation, listLocations } from "@/lib/db/locations";
import { describeDuration } from "@/lib/dm/calendar";
import { currentTurnId } from "@/lib/dm/job-control";
import type { ToolError } from "@/lib/dm/tool-errors";
import { goingTo, headingIn, minutesFrom, namesPlaceIn, pointOf, roundTrip, runsAgainst, waysFrom, withWay, type Way } from "@/lib/dm/ways-logic";
import { placeTree } from "@/lib/overworld/places";

// The ways the party has gone between its places, kept on the clock
// (march-state.ts `ways`) and read back to the storyteller (ways-logic.ts has
// the reading, and why).

// Nearer than this, going there is the scene's own minutes.
const FAR_MINUTES = 90;
// A way of more than a day's walk has a camp on it, and is travel's to run.
const A_DAY_MINUTES = 8 * 60;
// The lines GAME STATE gives the places that lie from here.
const LINES_MOST = 6;

// A voyage from a berth in one town to a quay in another is the way between
// the towns. Two places of one town keep their own names.
function endsOf(campaignId: string) {
  const places = listLocations(campaignId);
  const tree = placeTree(places);
  const byId = new Map(places.map((place) => [place.id, place]));
  return { places, byId, tree };
}

// The ways as they lie from here, with the roads somebody is on
// (on-the-road.ts): each is its own way back to where it began, and from the
// one they stand on every other place is as far as what is left of the way.
// Counted only from here: the country beside a road is no short cut.
function waysNow(campaignId: string, hereId: string, tree: ReturnType<typeof placeTree>): Way[] {
  const { ways = [], roads = [] } = getClock(campaignId);
  const on = roads.find((road) => road.placeId === hereId);
  const start = on ? tree.topOf(on.from) : "";
  return [
    ...ways,
    ...roads.map((road) => {
      const direction = pointOf(road.course, road.minutes ?? 0);
      return { from: tree.topOf(road.from), to: road.placeId, ...(direction ? { direction } : {}), minutes: road.minutes ?? 0 };
    }),
    ...(on ? waysFrom(ways, start).map((way) => ({ from: hereId, to: way.to, minutes: Math.max(0, way.minutes - (on.minutes ?? 0)) })) : []),
  ];
}

// A way just gone. `minutes` 0: a step, kept only for the ways it joins.
export function recordWay(campaignId: string, way: Way) {
  if (way.from === way.to) {
    return;
  }
  const { byId, tree } = endsOf(campaignId);
  if (!byId.has(way.from) || !byId.has(way.to)) {
    return;
  }
  const from = tree.topOf(way.from);
  const to = tree.topOf(way.to);
  const ways = getClock(campaignId).ways ?? [];
  setWays(campaignId, withWay(ways, from === to ? way : { ...way, from, to }));
}

// Every way to a place that is under way itself, a coach or a ship: where it
// stood before is no nearer to it for that.
export function forgetWays(campaignId: string, placeId: string) {
  setWays(campaignId, (getClock(campaignId).ways ?? []).filter((way) => way.from !== placeId && way.to !== placeId));
}

// Each place a way leads to from here, or from the bigger place this is part of.
function fromHere(campaignId: string, hereId: string) {
  const { byId, tree } = endsOf(campaignId);
  const ways = waysNow(campaignId, hereId, tree);
  const seen = new Set<string>();
  return [...new Set([hereId, tree.topOf(hereId)])]
    .flatMap((id) => waysFrom(ways, id))
    .filter((way) => byId.has(way.to) && way.to !== hereId && !seen.has(way.to) && seen.add(way.to))
    .map((way) => ({ ...way, name: byId.get(way.to)?.name ?? "" }));
}

// GAME STATE: where the places the party has come from lie, as it went there.
export function wayLines(campaignId: string, hereId: string): string[] {
  const clock = getClock(campaignId);
  const road = clock.roads?.find((entry) => entry.placeId === hereId);
  const around = fromHere(campaignId, hereId);
  const start = road ? around.find((way) => way.to === road.from) : undefined;
  const origin = road ? (getLocation(road.from)?.name ?? "") : "";
  const onRoad = road && origin
    ? [`They are under way${road.aboard ? ` aboard the ${road.aboard}` : ""}: ${describeDuration(road.minutes ?? 0)} and ${road.miles} miles out of ${origin}${start?.direction ? `, which lies ${start.direction}` : ""}. Nothing and nobody of ${origin} is here. travel passes more of the way; move_party names the place they reach.`]
    : [];
  const roads = new Set((clock.roads ?? []).map((entry) => entry.placeId));
  const told = around
    .filter((way) => way.direction && way.minutes >= FAR_MINUTES && way.to !== road?.from && !roads.has(way.to))
    .slice(-LINES_MOST)
    .map((way) => `${way.name} lies ${way.direction}, ${describeDuration(way.minutes)} away`);
  return [...onRoad, ...(told.length ? [`As the party has gone: ${told.join("; ")}.`] : [])];
}

// Each question is put once; the same call again stands. A restart forgets
// the question, and it is asked once more, which costs the turn one call.
const asked = new Map<string, string>();

function once(campaignId: string, question: string, error: string): ToolError | null {
  if (asked.get(campaignId) === question) {
    asked.delete(campaignId);
    return null;
  }
  asked.set(campaignId, question);
  return { error, retry: true };
}

// A journey to where the party already stands, or one told the other way from
// where the place lies. Asked before anything moves. `arrivedNow`: the same
// reply's move_party ran first, so this is the way it came.
export function journeyAsked(campaignId: string, here: { id: string; name: string } | null, reason: string, arrivedNow: boolean): ToolError | null {
  if (!here || !reason || campaignLanguage(campaignId) !== "english") {
    return null;
  }
  const bound = goingTo(reason, listLocations(campaignId).map((place) => place.name));
  const away = getClock(campaignId).setOut;
  if (bound === here.name && !arrivedNow && !roundTrip(reason) && away?.placeId !== here.id) {
    return once(
      campaignId,
      `here|${here.name}`,
      `The party is at ${here.name} already: the way there is done and takes no more time. Nothing moved: the clock and the march are as they were. Go on with the scene at ${here.name}. If they left and are coming back, send the same call again.`,
    );
  }
  const course = headingIn(reason);
  const way = bound && course ? fromHere(campaignId, here.id).find((entry) => entry.name === bound) : undefined;
  if (bound && course && way?.direction && runsAgainst(course, way.direction)) {
    return once(
      campaignId,
      `course|${here.name}|${bound}`,
      `${bound} lies ${way.direction} of ${here.name}: that is the way the party went between them before. Nothing moved. Send travel again with the reason put right, and tell it so; if the way there really starts out otherwise, send the same call again.`,
    );
  }
  return null;
}

// The minutes the ways the party has gone take from here to each place on
// record, by id: a part of a town is as far as the town.
export function minutesFromHere(campaignId: string, hereId: string): Map<string, number> {
  const { places, tree } = endsOf(campaignId);
  const far = minutesFrom(waysNow(campaignId, hereId, tree), tree.topOf(hereId));
  return new Map(places.flatMap((place) => {
    const minutes = far.get(tree.topOf(place.id));
    return minutes ? [[place.id, minutes] as const] : [];
  }));
}

// The hours a move would leave out: the way from here to a place on record
// took them, and no travel has passed them since the party came here.
export function hoursLeftOut(campaignId: string, hereId: string, to: { id?: string; text: string }): { minutes: number; name: string } | null {
  const clock = getClock(campaignId);
  const { places, byId, tree } = endsOf(campaignId);
  const ways = waysNow(campaignId, hereId, tree);
  const from = clock.roads?.find((road) => road.placeId === hereId)?.from;
  const minutes = minutesFrom(ways, hereId);
  const top = tree.topOf(hereId);
  for (const [id, more] of top === hereId ? [] : minutesFrom(ways, top)) {
    minutes.set(id, Math.min(minutes.get(id) ?? Infinity, more));
  }
  const target = to.id
    ? byId.get(to.id)
    : places.filter((place) => place.id !== hereId && place.id !== from && namesPlaceIn(to.text, place.name)).sort((a, b) => b.name.length - a.name.length)[0];
  const there = target ? [target.id, tree.topOf(target.id), ...(to.id ? [] : tree.descendantsOf(target.id))].filter((id) => id !== hereId && (!to.id || id !== top)) : [];
  const way = Math.min(...there.map((id) => minutes.get(id) ?? Infinity));
  const turnId = currentTurnId();
  const passed = Math.max(clock.setOut?.placeId === hereId ? clock.setOut.minutes ?? 0 : 0, turnId ? turnClockMinutes(campaignId, turnId) : 0);
  return target && Number.isFinite(way) && way >= FAR_MINUTES && passed < way / 2 ? { minutes: way, name: target.name } : null;
}

// move_party back over hours with no travel: they were three hours out to sea,
// and the next call had them at the quay in the same minute (full epic run
// 2027-01-01, #36). Up to a day's walk the move itself takes those hours
// (scene-time.ts noteMove); more than that is asked about.
export function moveAsked(campaignId: string, hereId: string, to: { id: string; name: string }, left: { minutes: number } | null): ToolError | null {
  return left && left.minutes > A_DAY_MINUTES
    ? once(
        campaignId,
        `move|${hereId}|${to.id}`,
        `${to.name} is about ${describeDuration(left.minutes)} from here by the way the party came. Nothing was recorded. Call travel first (hours ${Math.max(1, Math.round(left.minutes / 60))}), then this move. If they got there faster, or that time has passed already, send the same call again.`,
      )
    : null;
}

