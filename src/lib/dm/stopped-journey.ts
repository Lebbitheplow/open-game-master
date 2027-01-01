import { getClock, setStoppedJourney } from "@/lib/db/clock";
import { campaignLanguage } from "@/lib/db/campaigns";
import { describeDuration, MINUTES_PER_DAY, type CampaignClock } from "@/lib/dm/calendar";
import { goingTo, namesPlaceIn } from "@/lib/dm/ways-logic";
import type { ToolError } from "@/lib/dm/tool-errors";

// The rest of a journey something stopped. Ten hours of rowing were cut short
// after two, and nothing kept the eight: the next call sailed two hours "toward
// Amberley Stair" and arrived, and the one after sailed there again (full epic
// run 2027-01-01, #36). The clock keeps what is left, travel with no length
// goes on with it, and a move to the place it was bound for is asked about
// while hours are left.

export type StoppedJourney = NonNullable<CampaignClock["stopped"]>;

// A way left lying this long is another journey.
const LAPSES = 2 * MINUTES_PER_DAY;
// Less than this is no way left to speak of.
export const LEFT_WORTH_MINUTES = 30;

export function stoppedJourney(campaignId: string): StoppedJourney | null {
  const clock = getClock(campaignId);
  return clock.stopped && clock.instant - clock.stopped.at <= LAPSES ? clock.stopped : null;
}

// What is left after a call that moved: `own` minutes of the way it asked
// for, or of the one stopped before it when that one was gone on with a
// length of its own. Null clears it. Returns the line for the tool's answer.
export function keepRemainder(campaignId: string, left: Omit<StoppedJourney, "at"> | null): string {
  if (!left || left.minutes < LEFT_WORTH_MINUTES) {
    if (getClock(campaignId).stopped) {
      setStoppedJourney(campaignId, null);
    }
    return "";
  }
  setStoppedJourney(campaignId, { ...left, at: getClock(campaignId).instant });
  return ` The way is not done: about ${describeDuration(left.minutes)} of it are left, kept on the clock. ${left.what ? "Once what found them is played, " : ""}travel with no days, hours or miles goes on with it.`;
}

// The line of GAME STATE, while a way is left.
export function stoppedJourneyLine(campaignId: string): string | null {
  const left = stoppedJourney(campaignId);
  return left
    ? `A journey stands stopped${left.what ? ` (${left.what})` : ""}: ${left.reason ? `"${left.reason}", ` : ""}about ${describeDuration(left.minutes)} still to go. travel with no days, hours or miles goes on with it.`
    : null;
}

// Whether a place is the one a stopped journey was bound for.
function boundFor(campaignId: string, reason: string, name: string): boolean {
  return campaignLanguage(campaignId) === "english" ? goingTo(reason, [name]) !== null : namesPlaceIn(reason, name);
}

// move_party to where a stopped journey was bound, with hours of it left:
// asked once for each length left. The same call again stands (they were
// towed in, or it lay nearer), and the rest of the way is done with. A restart
// forgets the question, and it is asked once more.
const asked = new Map<string, string>();

export function arrivesTooSoon(campaignId: string, name: string): ToolError | null {
  const left = stoppedJourney(campaignId);
  if (!left || !boundFor(campaignId, left.reason, name)) {
    return null;
  }
  const question = `${name}|${left.minutes}`;
  if (asked.get(campaignId) === question) {
    asked.delete(campaignId);
    setStoppedJourney(campaignId, null);
    return null;
  }
  asked.set(campaignId, question);
  return {
    error: `${name} is still about ${describeDuration(left.minutes)} off: the journey there was stopped${left.what ? ` by ${left.what}` : ""}. Nothing was recorded. Play what stopped it, or say how it passes them by; then travel with no days, hours or miles goes the rest of the way, and this move follows it. If they are there already, send the same call again.`,
    retry: true,
  };
}
