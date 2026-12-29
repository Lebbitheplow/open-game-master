// A rest or hours the narration told again after it was sent back for them
// (full arc run 2026-12-28, #4): the party bedded down, the correction asked
// for take_rest, the model sent the same words back and called nothing, and the
// table read a night's sleep that healed nobody. What the server does then is
// decided here; time-told.ts does it. Pure.

import { clipText } from "@/lib/language/text-logic";
import { FACT_MAX_CHARS } from "@/lib/dm/fact-logic";
import type { NarrationClaim } from "@/lib/dm/claims-logic";

export type TimeClaim = Extract<NarrationClaim, { kind: "rested" | "elapsed" }>;

// A player's words that lay the party down, in the table languages. A question
// ("can we rest here?") asks for one as much as a plan does, since the story
// went on to tell the rest.
const RESTS =
  /(?<!\p{L})(?:(?:long |short |full |night'?s )?rest(?:s|ing|ed)?|sleeps?|sleeping|bed(?:s|ding)? down|(?:make|set up|pitch|break for) camp|camp here|rasten|rasts?t?|schlafen|schlafe|schläft|(?:lange|kurze) rast|lager(?:n)?|übernachten|dormir|dors|dormons|repos(?:e|ons|er)?|camp(?:ons|er)|descans(?:o|ar|amos)|duermo|dormimos|acamp(?:o|ar|amos|iamo|are)|ripos(?:o|are|iamo|iamoci)|dormiamo|dormo|dormimos)(?!\p{L})/iu;
// "The rest of them", "for the rest", "rest my hand on": no sleep.
const NO_REST = /(?<!\p{L})(?:(?:the|for the) rest (?:of|is|are|goes?)|rests? (?:my|his|her|their|a|an|the|it|one|both) |rests? (?:on|against|in) |not (?:rest|sleep)|n[oe]ver (?:rest|sleep)|(?:won't|don't|can't|cannot) (?:rest|sleep)|no (?:rest|sleep))/iu;

export function restAsked(posts: readonly string[]): boolean {
  return posts.some((post) =>
    post
      .replace(/[‘’]/g, "'")
      .split(/(?<=[.!?])\s+|\n+/)
      .some((sentence) => RESTS.test(sentence) && !NO_REST.test(sentence)),
  );
}

// Longer than this is a march or a downtime with rules of its own.
const MAX_HOURS = 12;

export type TimeCall = { name: "take_rest" | "pass_time"; args: Record<string, unknown> };

// The call the story made, or null when the server should not guess: a rest no
// player asked for spends the one long rest of the day for them.
export function timeCall(claim: TimeClaim, posts: readonly string[]): TimeCall | null {
  if (claim.kind === "rested") {
    return restAsked(posts) ? { name: "take_rest", args: { kind: claim.rest, reason: "The rest the story told" } } : null;
  }
  return claim.hours >= 1 && claim.hours <= MAX_HOURS ? { name: "pass_time", args: { amount: Math.round(claim.hours), unit: "hours", reason: "The hours the story told" } } : null;
}

export const UNTOLD_TIME = "Time told with no clock";

// What the next turn's GM reads when the server did not make the call, or the
// rules refused it.
export function timeToldNote(claim: TimeClaim, refused: string | null): string {
  const told = claim.kind === "rested" ? `had the party take a ${claim.rest} rest` : `let ${claim.hours === 1 ? "an hour" : `${claim.hours} hours`} pass`;
  const way = refused
    ? `but the engine refused it: ${clipText(refused, 160)} Tell it as it is before anything new.`
    : claim.kind === "rested"
      ? `but no take_rest ran: nobody got anything back and the clock stands. If they did rest, call take_rest with kind ${claim.rest} before anything else; if not, tell it so.`
      : `but the clock stands. If that time passed, call pass_time before anything else; if not, tell it so.`;
  const note = (words: string) => `Your last narration ${told} ("${words}"), ${way}`;
  return note(clipText(claim.quote, Math.max(20, FACT_MAX_CHARS - note("").length)));
}
