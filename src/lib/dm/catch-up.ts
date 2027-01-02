// The hours between two groups of a split party. Those who ride after the
// others are not there in the minute they say so: a hero twelve hours behind
// the coach joined it on the players' words, or on one move_party, and the
// clock moved two minutes (live session, 2027-01-02; the same told as
// teleporting by a player the day before). Known only where the party has gone
// the way itself (ways.ts); any other distance stays the storyteller's.
import type { Campaign } from "@/lib/db/campaigns";
import { advanceClock, getClock } from "@/lib/db/clock";
import { turnClockMinutes } from "@/lib/db/clock-moves";
import { getLocationByName } from "@/lib/db/locations";
import { getParty } from "@/lib/db/party";
import { tableNote } from "@/lib/dm/between-io";
import { describeDuration, describeInstant, passVerb } from "@/lib/dm/calendar";
import { currentTurnId } from "@/lib/dm/job-control";
import { tableT } from "@/lib/dm/lend-character";
import { refreshSky } from "@/lib/dm/sky";
import { tickWorldTimeskip } from "@/lib/dm/world-tick";
import { minutesFromHere } from "@/lib/dm/ways";

// Nearer than this, coming over is the scene's own minutes (ways.ts).
const FAR_MINUTES = 90;
// Further than this there is a night on the way, and the journey is played.
export const PLAYED_MINUTES = 24 * 60;

// How long those named, who are elsewhere, take to where the scene is. What
// has passed since the scene left them they may have spent on the way.
export function minutesBehind(campaignId: string, hereId: string, ids: readonly string[]): number {
  const far = minutesFromHere(campaignId, hereId);
  const now = getClock(campaignId).instant;
  const turnId = currentTurnId();
  const passed = turnId ? turnClockMinutes(campaignId, turnId) : 0;
  const most = Math.max(0, ...getParty(campaignId).away.filter((group) => group.ids.some((id) => ids.includes(id))).map((group) => {
    const way = far.get(getLocationByName(campaignId, group.place)?.id ?? "") ?? 0;
    return way - Math.max(0, now - group.left, passed);
  }));
  return most >= FAR_MINUTES ? most : 0;
}

// How long the scene takes to go to a place, all of it.
export function minutesAway(campaignId: string, hereId: string, place: string): number {
  const way = minutesFromHere(campaignId, hereId).get(getLocationByName(campaignId, place)?.id ?? "") ?? 0;
  return way >= FAR_MINUTES ? way : 0;
}

// Those hours pass, before the turn that tells them together.
export function passTheWay(campaign: Campaign, minutes: number, place: string) {
  if (minutes <= 0) {
    return;
  }
  const before = getClock(campaign.id);
  const moved = advanceClock(campaign.id, minutes, "minutes");
  if ("error" in moved) {
    return;
  }
  const ticks = Math.floor(moved.minutes / (4 * 60));
  if (ticks > 0) {
    tickWorldTimeskip(campaign.id, ticks);
  }
  refreshSky(campaign.id, { before, minutes: moved.minutes });
  tableNote(campaign, `${describeDuration(moved.minutes)} ${passVerb(moved.minutes)}: ${tableT(campaign)("The way to {place}", { place })}. It is now ${describeInstant(moved.clock.calendar, moved.clock.instant)}.`, "cue-bell");
}
