// The story so far, for someone who was not there for it: a player who joins
// a table already in play had the whole transcript to read and nothing
// shorter. Built from what the table already keeps and already shows every
// member in the Story tab (the chapters' summaries and the recaps of the acts
// that ended), so it costs no model call and carries nothing the Story tab
// does not. Pure: scripts/test-story-so-far.mjs.
//
// `fromSeq` is where the reader stopped following: only chapters that closed
// after it are told. A newcomer has none; a player back from a missed session
// (issue 997) would pass the last line they saw.
import type { Chapter } from "@/lib/db/chapters";
import type { PublicAct } from "@/lib/dm/arc-logic";
import { clipRecap, recapParagraphs } from "@/lib/recap";

export type StoryChapter = Pick<Chapter, "id" | "index" | "title" | "summary" | "highlights" | "seqEnd" | "status" | "act" | "saga">;
export type StoryAct = Pick<PublicAct, "act" | "sagaIndex" | "title" | "recap">;

export type StoryPassage =
  // An act that ended, in the recap the table heard at its end. It stands
  // for every chapter of that act.
  | { kind: "act"; key: string; act: number; title: string; paragraphs: string[] }
  // A chapter: `whole` carries its summary, otherwise one line of it.
  | { kind: "chapter"; key: string; index: number; title: string; paragraphs: string[]; whole: boolean };

export type StorySoFar = {
  passages: StoryPassage[];
  // Older chapters left out, each still in the Story tab.
  earlier: number;
  // The chapter being played, which has no summary until it closes.
  openChapter: number | null;
};

// The newest chapter is where the party stands, so it is told whole; the
// ones before it get a line each, and only the last few of those, or a long
// campaign's catch-up would be as long as the reading it saves.
export const STORY_SO_FAR_LIMITS = { whole: 1, brief: 8 } as const;
const BRIEF_LIMIT = 240;

function told(chapter: StoryChapter): boolean {
  return Boolean(chapter.summary.trim()) || chapter.highlights.some((line) => line.trim());
}

function actKey(chapter: Pick<StoryChapter, "act" | "saga">): string | null {
  return chapter.act === null ? null : `${chapter.saga ?? 1}:${chapter.act}`;
}

function wholeParagraphs(chapter: StoryChapter): string[] {
  const paragraphs = recapParagraphs(chapter.summary);
  // A table that turned chapter summaries off, or a chapter edited down to
  // its highlights, still has what stood out.
  return paragraphs.length ? paragraphs : chapter.highlights.map((line) => line.trim()).filter(Boolean);
}

// A chapter whose summary the model failed to write closes under the
// server's own stand-in title, "Chapter 3" in English (chapter-close.ts).
// The heading already says "Chapter 3" in the reader's language, so the
// stand-in would only repeat it, in English at a table in another language.
function titleOf(chapter: StoryChapter): string {
  const title = chapter.title.trim();
  return title === `Chapter ${chapter.index}` ? "" : title;
}

function briefLine(chapter: StoryChapter): string {
  return chapter.highlights.find((line) => line.trim())?.trim() || clipRecap(chapter.summary, BRIEF_LIMIT);
}

export function storySoFar(
  input: { chapters: readonly StoryChapter[]; acts?: readonly StoryAct[]; fromSeq?: number },
  limits: { whole: number; brief: number } = STORY_SO_FAR_LIMITS,
): StorySoFar {
  const ordered = [...input.chapters].sort((a, b) => a.index - b.index);
  const openChapter = ordered.find((chapter) => chapter.status === "open")?.index ?? null;
  const fromSeq = input.fromSeq ?? -1;
  const chapters = ordered.filter(
    (chapter) => chapter.status === "closed" && (chapter.seqEnd ?? -1) > fromSeq && told(chapter),
  );
  const newest = chapters.at(-1);
  if (!newest) {
    return { passages: [], earlier: 0, openChapter };
  }
  // The act the story is in stays in chapters; an act before it that ended
  // with a recap is told by that recap instead of chapter by chapter.
  const currentAct = actKey(newest);
  const recapFor = (chapter: StoryChapter): StoryAct | undefined => {
    const key = actKey(chapter);
    if (key === null || key === currentAct) {
      return undefined;
    }
    return input.acts?.find((act) => act.act === chapter.act && act.sagaIndex === (chapter.saga ?? 1) && act.recap.trim());
  };

  const standing = chapters.filter((chapter) => !recapFor(chapter));
  const wholeFrom = Math.max(0, standing.length - Math.max(1, limits.whole));
  const briefFrom = Math.max(0, wholeFrom - Math.max(0, limits.brief));

  const passages: StoryPassage[] = [];
  const actsTold: StoryAct[] = [];
  // Where this chapter stands among the ones told as chapters.
  let at = -1;
  for (const chapter of chapters) {
    const act = recapFor(chapter);
    if (act) {
      if (!actsTold.includes(act)) {
        actsTold.push(act);
        passages.push({ kind: "act", key: `act:${act.sagaIndex}:${act.act}`, act: act.act, title: act.title, paragraphs: recapParagraphs(act.recap) });
      }
      continue;
    }
    at += 1;
    if (at < briefFrom) {
      continue;
    }
    const whole = at >= wholeFrom;
    passages.push({
      kind: "chapter",
      key: `chapter:${chapter.id}`,
      index: chapter.index,
      title: titleOf(chapter),
      paragraphs: whole ? wholeParagraphs(chapter) : [briefLine(chapter)],
      whole,
    });
  }
  return { passages, earlier: briefFrom, openChapter };
}
