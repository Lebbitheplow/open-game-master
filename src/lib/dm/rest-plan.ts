// How long the rest being called takes: the hours of its kind, the wait in
// camp before them when the players named an end, or what is left of a rest
// something broke into. Read once, before the clock moves
// (rest-tools.ts handleTakeRest); the words and the sums are
// rest-until-logic.ts's.
import type { Campaign } from "@/lib/db/campaigns";
import { getClock } from "@/lib/db/clock";
import { getDmTurn } from "@/lib/db/dm-turns";
import { breakDown, describeDuration, MINUTES_PER_DAY, restMinutes } from "@/lib/dm/calendar";
import { REST_GOES_ON_MINUTES } from "@/lib/dm/march-state";
import { partyWordsThisTurn } from "@/lib/dm/player-word";
import { longRestCountsFrom, whoGainsLongRest } from "@/lib/dm/rest-benefits";
import { asksForRest, planRest, restsUntilDaybreak, restUntilOf, untilItCounts, waitsUntilItCounts, type RestPlan, type RestUntil } from "@/lib/dm/rest-until-logic";
import { clockTimeFrom } from "@/lib/dm/scene-time-logic";
import { sunFor } from "@/lib/dm/sun-logic";
import type { ToolError } from "@/lib/dm/tool-errors";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// The longest a party that asked for a night's rest waits for it to count:
// an evening in camp. Past it they are told the hour instead.
const WAIT_TO_COUNT_MINUTES = 8 * 60;
// Asked to wait for just that, they wait it out however far off it is, and a
// long rest is never more than a day away.
const ASKED_TO_WAIT_MINUTES = MINUTES_PER_DAY;

export type RestCourse = Omit<RestPlan, "over"> & {
  over?: RestPlan["over"] | "waitedToCount";
  // The rest a disturbance broke off goes on (march-state.ts brokenRest).
  goesOn?: true;
};

export function courseOfRest(
  campaign: Campaign,
  turnId: string,
  args: { kind: "short" | "long"; until?: string; reason?: string },
  sheets: CharacterSheet[],
  // The night's camp of a journey (world-tools.ts travelDays): its hours are
  // the journey's to say.
  camp = false,
): RestCourse | ToolError {
  const variant = campaign.gameSettings.variantRules.restVariant;
  const length = restMinutes(args.kind, variant);
  const clock = getClock(campaign.id);
  const now = clock.instant;
  const whole: RestCourse = { minutes: length, waited: 0 };
  const broken = args.kind === "long" ? clock.brokenRest : undefined;
  // Never one the clock has yet to reach: a GM who set it back has undone it.
  if (broken && now >= broken.at && now - broken.at < REST_GOES_ON_MINUTES) {
    return { minutes: broken.left, waited: 0, goesOn: true };
  }
  if (camp) {
    return whole;
  }
  const sunrise = sunFor(clock.calendar, breakDown(clock.calendar, now).month).sunrise;
  const named = args.until?.trim() ? restUntilOf(args.until, sunrise) : null;
  const forItToCount = args.kind === "long" && !named && untilItCounts(args.until ?? "");
  if (args.until?.trim() && !named && !forItToCount) {
    return { error: `take_rest's until is a clock time such as "06:00", "first light", or "it counts" (the first hour a long rest counts); "${args.until.trim()}" is none of them. Send it again, or leave it out for a rest of ${describeDuration(length)} from now. Nobody rested and no time passed.`, retry: true };
  }
  const ai = getDmTurn(turnId)?.actor === "ai";
  const language = campaign.gameSettings.tableLanguage ?? "english";
  const posts = ai ? partyWordsThisTurn(campaign.id) : "";
  // To wait for the hour a long rest counts, said by the storyteller or by
  // the players themselves.
  const waitsForIt = forItToCount || (args.kind === "long" && !named && (waitsUntilItCounts(posts, language) || waitsUntilItCounts(args.reason ?? "", language)));
  // The end the players named, or the storyteller for them in the reason: a
  // small model writes "until first light" there and leaves the field out.
  const saidDaybreak = args.kind === "long" && (restsUntilDaybreak(args.reason ?? "", language) || restsUntilDaybreak(posts, language));
  const until: RestUntil | null = length > MINUTES_PER_DAY || waitsForIt ? null : (named ?? (saidDaybreak ? { minute: sunrise * 60, daybreak: true } : null));
  if (args.kind === "short") {
    return until ? planRest({ start: now, length, until, helps: true }) : whole;
  }
  const gains = (minutes: number) => whoGainsLongRest(campaign.id, sheets, now + minutes);
  let course: RestCourse = whole;
  if (until) {
    const asked = planRest({ start: now, length, until, helps: true });
    course = planRest({ start: now, length, until, helps: gains(length).resting.length > 0, countsFrom: longRestCountsFrom(campaign.id, gains(asked.minutes).tooSoon, 0) });
  }
  const { resting, tooSoon } = gains(course.minutes);
  // With part of the party free to rest already, the wait is for the others.
  if (waitsForIt ? !tooSoon.length : !ai || resting.length || !tooSoon.length) {
    return course;
  }
  // A long rest nobody gains from, too soon after the last. Run anyway, it
  // cost the table a night: eight hours of the clock for nothing, and once a
  // whole second night on the words of the round before (arc run 2026-12-28,
  // #8). So the players' newest posts must ask for it, and a night they ask
  // for waits in camp until it counts, when that is an evening away.
  const countsFrom = longRestCountsFrom(campaign.id, tooSoon, length);
  const wait = countsFrom - now;
  if (ai && !waitsUntilItCounts(posts, language) && asksForRest(posts, language) === false) {
    return {
      error: `Nobody would gain from a long rest now: a character has one in 24 hours, and one begun at ${clockTimeFrom(clock.calendar, now, countsFrom)} or later will count. The players' newest posts do not ask for a rest, so nobody rested and no time passed: answer what they say. If they do want to stop, take_rest short is an hour, and take_rest long with until "it counts" waits for that hour and then rests.`,
      refused: "rules",
    };
  }
  return !until && wait > 0 && wait <= (waitsForIt ? ASKED_TO_WAIT_MINUTES : WAIT_TO_COUNT_MINUTES) ? { minutes: wait + length, waited: wait, over: "waitedToCount" } : course;
}

// Why the rest took the time it took, for the storyteller to tell: "" for a
// rest of its plain hours.
export function courseWords(course: RestCourse, kind: "short" | "long", length: number): string {
  const rest = describeDuration(length);
  if (course.goesOn) {
    return `The rest that was broken off went on for the ${describeDuration(course.minutes)} it had left, and counts as one rest.`;
  }
  if (course.cut) {
    return `They rested until the hour asked for, ${describeDuration(course.minutes)} from when they lay down.`;
  }
  if (course.over === "needs") {
    return `A ${kind} rest takes ${rest}, so it ended later than the hour asked for.`;
  }
  const waited = course.waited > 0 ? `They spent ${describeDuration(course.waited)} in camp first, then rested ${rest}.` : "";
  const why = course.over === "sleptIn" ? " They slept in past first light, so that the night counts (one long rest in 24 hours)." : course.over === "waitedToCount" ? " Begun sooner it would not have counted (one long rest in 24 hours)." : "";
  return `${waited}${why}`.trim();
}
