// A sequel's prologue and the earlier deeds its heroes bring (issue 1352's
// "start a new campaign in said other world with the same cast"). Pure:
// scripts/test-sequel.mjs reads it directly. The rows are written by
// src/lib/db/sequel.ts.
import type { StorySoFar } from "@/lib/story-so-far-logic";

// The prologue is pinned lore, which reaches the GM on every turn (as an
// excerpt, under the lore budget), so it is kept to what a returning table
// would be told at the door: the newest chapter whole, a line each for the
// ones before it, clipped at a sentence.
export const PROLOGUE_MAX_CHARS = 1_500;

function clipAtSentence(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }
  const cut = text.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(".\n"), cut.lastIndexOf("\n\n"));
  return (end > max / 2 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, "")).trim();
}

// The story so far as one entry: each act or chapter under its own heading,
// the way the Story tab tells it, or the running summary when no chapter has
// closed yet. "" when the campaign has no story to tell.
export function prologueBody(story: StorySoFar, summary: string, max: number = PROLOGUE_MAX_CHARS): string {
  const told = story.passages
    .map((passage) => {
      const heading =
        passage.kind === "act"
          ? `Act ${passage.act}${passage.title ? `: ${passage.title}` : ""}`
          : `Chapter ${passage.index}${passage.title ? `: ${passage.title}` : ""}`;
      return `${heading}\n${passage.paragraphs.join("\n\n")}`;
    })
    .join("\n\n")
    .trim();
  return clipAtSentence(told || summary.trim(), max);
}

// The mark a sequel's copy of an earlier campaign's character event carries
// in place of a message seq: before this story began. Every read of "this
// campaign's events" asks for seq >= 0, so the copies are never counted as
// this table's own, rolled back or compacted; they are read as the heroes'
// earlier deeds instead (src/lib/db/character-events.ts).
export const EARLIER_EVENT_SEQ = -1;

// A relationship carried into a sequel before its hero has a seat there is
// keyed by the library character, and moves onto the hero's sheet when the
// player brings that character (src/lib/db/sequel.ts).
export function libraryBondKey(libraryCharacterId: string): string {
  return `library:${libraryCharacterId}`;
}

// What the GM reads about each hero: its own recent events at this table,
// and while it has fewer than `perCharacter` of those, its newest earlier
// deeds from the campaigns before, said as such. Capped at `perCharacter`
// lines a hero, the cap the events line always had.
export function mergeEarlierEvents(own: readonly string[], earlier: readonly string[], perCharacter: number): string[] {
  const room = Math.max(0, perCharacter - own.length);
  return [...own.slice(0, perCharacter), ...earlier.slice(0, room).map((summary) => `Before this story: ${summary}`)];
}
