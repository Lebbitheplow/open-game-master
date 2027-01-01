import { stripReasoningArtifacts } from "../story-prompt.ts";
import { normalizeCandidate, type FactCandidate } from "./fact-logic.ts";

// Pure chapter-close decisions, kept free of alias imports so node test
// scripts (scripts/test-chapters.mjs) can load them directly.

// Chapters are paced by the STORY, not by message volume: a chapter closes
// once the DM has reported enough finished story-arc beats (complete_beat),
// beatsRequired of them, so each chapter reads as a real episode rather
// than a single scene. The message counts are only guardrails around that
// signal - a floor so beats finished in three exchanges do not produce a
// stub chapter, and a hard cap so a campaign whose model never calls the
// tool (or that has no arc at all) still gets chapters. A party that spends
// twenty messages searching one room completes no beat and therefore stays
// in the same chapter.
//
// The arcExhausted clause closes promptly on an act this chapter finished
// even when the beat count is short: the next act (or sequel saga) is
// planned at chapter close, so an exhausted arc coasting toward the cap
// would leave the DM steering by nothing. It needs at least one beat from
// this chapter. A chapter that OPENS exhausted (the planning pass failed at
// the previous close) must not close again as its retry: that produced a
// string of eight-message stub chapters whenever the arc model was flaky
// (issue #31). chapter-close.ts plans the next act in place instead.
export function shouldCloseChapter(
  messageCount: number,
  beatsCompleted: number,
  arcExhausted: boolean,
  // `length` is the chapter measured in rounds of the table rather than posts
  // (chapter-close.ts playLength); the floor reads it where it is known.
  options: { min: number; max: number; beatsRequired: number; length?: number },
): boolean {
  if (messageCount >= options.max) {
    return true;
  }
  if ((options.length ?? messageCount) < options.min) {
    return false;
  }
  if (arcExhausted && beatsCompleted >= 1) {
    return true;
  }
  return beatsCompleted >= options.beatsRequired;
}

// ---- moments a chapter does not close in ----
//
// A full campaign's chapters 6, 8 and 10 each closed inside a running fight
// (arc run of 2026-12-26): one at the size cap, one when the judge said a
// beat had landed, one on a quota filled turns before. The recap was written
// before its subject had happened, the chapter's XP and the world's step
// landed between two blows, and the table waited for all of it. An automatic
// close waits for the moment the table is in the middle of to end; what the
// chapter has earned stays counted, so it closes at the end of the turn that
// ends the moment.

// What the table is in the middle of, most binding first.
export type CloseHold = "fight" | "roll" | "posts" | "question" | "ambush" | "aftermath" | "scene" | "rest";

export type TableMoment = {
  // A fight is running.
  fight: boolean;
  // A player still owes dice the story waits on.
  rollOwed: boolean;
  // A player's move the GM has not told the outcome of.
  postsOpen?: boolean;
  // The party lies in wait, creeps up on somebody or holds an action back, and
  // what it waits for has not come (heldBack below).
  ambush?: boolean;
  // The GM handed the floor to named players and waits for their answer, or
  // its last line put a choice to the party.
  questionOpen: boolean;
  // A fight ended and the players have not posted since.
  aftermath?: boolean;
  // A split party: the other group is owed the next reply.
  sceneCutDue: boolean;
  // A short rest whose hit dice are still being chosen.
  restOpen: boolean;
};

export function closeHold(moment: TableMoment): CloseHold | null {
  if (moment.fight) return "fight";
  if (moment.rollOwed) return "roll";
  if (moment.postsOpen) return "posts";
  if (moment.questionOpen) return "question";
  if (moment.ambush) return "ambush";
  if (moment.aftermath) return "aftermath";
  if (moment.sceneCutDue) return "scene";
  if (moment.restOpen) return "rest";
  return null;
}

// The newest round of players' posts: what the last narration answered, and
// whatever came after it. Table talk in between is passed over by the caller.
export function newestRound<Line extends { authorType: string }>(lines: readonly Line[]): Line[] {
  const last = lines.findLastIndex((line) => line.authorType === "player");
  const before = lines.slice(0, last + 1).findLastIndex((line) => line.authorType === "dm");
  return lines.slice(before + 1, last + 1).filter((line) => line.authorType === "player");
}

// Whether a hold still keeps a chapter of this length open. A fight is held
// past the size cap, since the cap is exactly where chapter 6 was cut, but
// not for ever: a fight nobody ends must not stop chapters for good. The
// short moments (a roll, a question, a scene cut, a rest) clear within a
// turn or two and only delay a close the story earned; at the cap the
// chapter closes as it always has, so a GM who asks a formal question every
// turn still gets chapters.
export function holdStands(
  hold: CloseHold | null,
  messageCount: number,
  limits: { max: number; fightOverrun: number },
): boolean {
  if (!hold) {
    return false;
  }
  return messageCount < (hold === "fight" ? limits.max + limits.fightOverrun : limits.max);
}

// Whether a beat that just landed counts toward the chapter's quota. Two
// beats that land within `spacing` messages of each other are one moment of
// play ("reach the village", then "speak to its elder" in the next reply),
// and one moment is one chapter beat no matter how the arc was sliced. The
// arc itself still advances; only the chapter's count holds. A null
// distance means no beat has landed in this chapter yet.
export function beatCountsToward(
  messagesSinceLastBeat: number | null,
  spacing: number,
): boolean {
  return messagesSinceLastBeat === null || messagesSinceLastBeat >= spacing;
}

// Whether this turn spends the backstop beat judge (arc.ts
// judgeBeatCompleted). It never runs in the turn a beat was just reported:
// the tool has already moved [NOW] to the next beat, and asking the judge
// about that one against the same messages is how one arrival used to close
// a whole chapter. It also waits out the spacing after any beat, so the
// scene that landed the last beat can never be read as landing the next.
export function shouldJudgeBeat(input: {
  messageCount: number;
  beatsDone: number;
  beatCompletedThisTurn: boolean;
  messagesSinceLastBeat: number | null;
  messagesSinceLastJudge: number;
  options: { min: number; beatsRequired: number; judgeEvery: number; spacing: number };
}): boolean {
  const { options } = input;
  if (input.beatCompletedThisTurn || input.beatsDone >= options.beatsRequired) {
    return false;
  }
  if (input.messageCount < options.min) {
    return false;
  }
  if (input.messagesSinceLastBeat !== null && input.messagesSinceLastBeat < options.spacing) {
    return false;
  }
  return input.messagesSinceLastJudge >= options.judgeEvery;
}

// Parse the model's chapter JSON with a never-wedge fallback: any failure
// still yields a usable title so the campaign is never stuck mid-close.
// The facts array is a later addition; legacy output without it (and models
// that drop it) parse exactly as before with facts: [].
export function parseChapterJson(
  raw: string,
  chapterIndex: number,
): { title: string; summary: string; highlights: string[]; facts: FactCandidate[] } {
  const fallback = {
    title: `Chapter ${chapterIndex}`,
    summary: "",
    highlights: [] as string[],
    facts: [] as FactCandidate[],
  };
  const cleaned = stripReasoningArtifacts(raw || "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) {
    return fallback;
  }
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as {
      title?: unknown;
      summary?: unknown;
      highlights?: unknown;
      facts?: unknown;
    };
    const title = String(parsed.title ?? "").trim().slice(0, 80);
    const summary = String(parsed.summary ?? "").trim();
    const highlights = Array.isArray(parsed.highlights)
      ? parsed.highlights.map((entry) => String(entry).trim()).filter(Boolean).slice(0, 6)
      : [];
    const facts = Array.isArray(parsed.facts)
      ? parsed.facts
          .map((entry) => normalizeCandidate((entry ?? {}) as Record<string, unknown>))
          .filter((entry): entry is FactCandidate => entry !== null)
          .slice(0, 8)
      : [];
    return { title: title || fallback.title, summary, highlights, facts };
  } catch {
    return fallback;
  }
}
