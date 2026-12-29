// Time told that is far more than the time the clock passed. "Three days on
// the salt road" was told over a turn whose tools had passed nine hours: the
// date, the food, the lights and the next long rest all stayed two days behind
// the story (full arc run 2026-12-28, #29). Time told over a clock that stood
// still is untoldTime's (engine-boundary.ts); this is asked only once an hour
// or more did pass, so a telling is owed one or the other. Pure.
import { describeDuration } from "@/lib/dm/calendar";
import type { NarrationClaim } from "@/lib/dm/claims-logic";

export type TimeShort = { quote: string; hours: number; passed: number };

// The hours are the reader's best estimate of words like "by nightfall", so
// only a wide gap counts: days told over less than two thirds of them, or,
// short of that, three hours and more told over less than a quarter.
const DAYS_TOLD = 36 * 60;

export function toldPastClock(claims: readonly NarrationClaim[], passed: number): TimeShort | null {
  const told = claims
    .flatMap((claim) => (claim.kind === "elapsed" ? [claim] : []))
    .sort((a, b) => b.hours - a.hours)[0];
  if (!told) {
    return null;
  }
  const minutes = told.hours * 60;
  const short = minutes >= DAYS_TOLD ? passed * 1.5 < minutes : minutes - passed >= 3 * 60 && passed * 4 < minutes;
  return short ? { quote: told.quote, hours: told.hours, passed } : null;
}

export function timeShortPrompt(short: TimeShort): string {
  const told = describeDuration(short.hours * 60);
  const passed = describeDuration(short.passed);
  return `[System] Your narration has about ${told} pass ("${short.quote}"), but the clock moved ${passed} this turn, so the date, the light, the food and every timed effect are behind the story. If that time did pass, make up the rest of it, about ${describeDuration(short.hours * 60 - short.passed)}: travel with days for a road (and move_party to the place it ends at), pass_time for a wait; then narrate from the result. If only ${passed} passed, tell the moment again as that.`;
}
