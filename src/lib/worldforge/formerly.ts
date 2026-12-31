// A tie that has ended (the factions design, step 5; ruled in the dev chat,
// 2026-12-29: "History: A. 'Formerly', with optional years and a short
// note"). A past tie is the same link with its words opened by "formerly":
// "formerly serves", "formerly member of". It may keep the years it held and
// a short note (WorldLink.past).
//
// The wording is the carrier on purpose. Every reader of a tie the game acts
// on asks for the exact word ("serves", "member of", "ruled by", "lives in",
// the family and chain words), so a link worded "formerly serves" is a tie
// to none of them, with nothing for a reader to remember to check; a host
// from before this reads it as a link in its author's own words, never as a
// live tie; and every place that shows or tells a link (an entry's page, the
// web, Ask, the party's web, an export) already says "formerly" because it
// says the link's words. This module is the one place that makes and reads
// the wording.
//
// Pure, no "@/" imports: the model's floor, the editor and the scripts use
// it. scripts/test-formerly.mjs drives it directly.
import { textKey } from "../language/text-logic.ts";

const OPENING = "formerly ";
// A link's words are held to 60 letters (model.ts readLink), the opening
// among them.
export const PAST_WORDS_MAX = 60 - OPENING.length;
// A year is text, since each world counts its own ("1203", "3rd year of the
// Flood"); short, as it is read beside the tie.
export const PAST_YEAR_MAX = 24;
export const PAST_NOTE_MAX = 160;

// The years a past tie held and a short note on it. Each part is there only
// when its author wrote it.
export type PastMark = { since?: string; until?: string; note?: string };

// Whether a link's words say the tie has ended.
export function isPast(label: string): boolean {
  const key = textKey(label);
  return key.startsWith(OPENING) && key.length > OPENING.length;
}

// The words of the tie itself: "formerly serves" is "serves". A live link's
// words come back as they are.
export function liveWords(label: string): string {
  const words = label.trim();
  return isPast(words) ? words.slice(OPENING.length).trim() : words;
}

// The same tie, ended: "serves" is "formerly serves". Words already past
// stay as they are. `was` is what the link says now: a past tie its author
// worded ("Formerly  serves") and whose words nobody changed keeps their
// letters, so opening it in the editor and saving it changes nothing.
export function pastWords(label: string, was = ""): string {
  const words = label.trim();
  if (isPast(was) && liveWords(was) === words) return was.trim();
  return isPast(words) || !words ? words : `${OPENING}${words.slice(0, PAST_WORDS_MAX)}`;
}

const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : typeof value === "number" && Number.isFinite(value) ? String(value).slice(0, max) : "");

// A link's `past` as it is kept: only on a link whose words are past, only
// the parts written, and absent when none is, so a link nobody dated reads
// as it always has.
export function pastSlot(raw: unknown, label: string): { past?: PastMark } {
  if (!isPast(label) || !raw || typeof raw !== "object") return {};
  const from = raw as Record<string, unknown>;
  const since = text(from.since, PAST_YEAR_MAX);
  const until = text(from.until, PAST_YEAR_MAX);
  const note = text(from.note, PAST_NOTE_MAX);
  if (!since && !until && !note) return {};
  return { past: { ...(since ? { since } : {}), ...(until ? { until } : {}), ...(note ? { note } : {}) } };
}

// What the mark adds to what a link says (model.ts linkFingerprint): nothing
// for a link with no mark, so every print kept before the mark existed still
// matches.
export function pastPrint(past: PastMark | undefined): string[] {
  return past ? [`past:${past.since ?? ""}~${past.until ?? ""}~${past.note ?? ""}`] : [];
}

// The years as one short reading: "1203 to 1210", "from 1203", "until
// 1210", or "" with neither. The words are the caller's, in its reader's
// language.
export type YearWords = { span: (since: string, until: string) => string; since: (year: string) => string; until: (year: string) => string };

export function pastYears(past: PastMark | undefined, words: YearWords): string {
  if (past?.since && past.until) return words.span(past.since, past.until);
  if (past?.since) return words.since(past.since);
  return past?.until ? words.until(past.until) : "";
}

// The mark in English, for the readers that answer in the storyteller's
// working language (Ask's card of ties): " (1203 to 1210; left after the
// purge)", or "".
export function pastSaid(past: PastMark | undefined): string {
  const years = pastYears(past, { span: (since, until) => `${since} to ${until}`, since: (year) => `from ${year}`, until: (year) => `until ${year}` });
  const parts = [years, past?.note ?? ""].filter(Boolean);
  return parts.length ? ` (${parts.join("; ")})` : "";
}
