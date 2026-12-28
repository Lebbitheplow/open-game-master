import { LIMITS, newId, type WorldEvent } from "./model.ts";

// The campaign's chapters on its world's Timeline. At a table the Timeline
// ends with a band of the story's closed chapters, in the order they were
// played, each under the in-world date it closed on. A chapter can be kept
// as an event: a draft the game master then edits, marked with the chapter
// it came from (WorldEvent.fromChapter) so it is kept once. The band is not
// placed among the dated events: the table's clock and the world's calendars
// are two reckonings, and nothing yet says how one reads in the other. Pure.

// What the band reads of a chapter (src/lib/db/chapters.ts Chapter).
export type BandChapter = {
  id: string;
  index: number;
  title: string;
  summary: string;
  status: string;
  clockLabel: string;
  act: number | null;
};

export type ChapterBandRow = {
  id: string;
  index: number;
  // "" when the chapter closed with no title: the view names it by number.
  title: string;
  // The in-world date it closed on, in words; "" when none was recorded.
  when: string;
  act: number | null;
  summary: string;
  // Closed, and its title and summary still being written behind play
  // (src/lib/dm/chapter-upkeep.ts). Kept as an event before then it would be
  // an empty "Chapter 3" for good, since a chapter is kept once.
  owed: boolean;
  // The id of the event this chapter was kept as, while that event stands.
  keptAs: string | null;
};

// The band's rows: closed chapters only (the open one is still being
// played), in play order. `owed` are the ids of those whose words are still
// being written.
export function chapterBand(chapters: readonly BandChapter[], events: readonly Pick<WorldEvent, "id" | "fromChapter">[], owed: readonly string[] = []): ChapterBandRow[] {
  const kept = new Map<string, string>();
  for (const event of events) {
    if (event.fromChapter && !kept.has(event.fromChapter)) kept.set(event.fromChapter, event.id);
  }
  return chapters
    .filter((chapter) => chapter.status === "closed")
    .sort((a, b) => a.index - b.index)
    .map((chapter) => ({
      id: chapter.id,
      index: chapter.index,
      title: chapter.title.trim(),
      when: chapter.clockLabel.trim(),
      act: chapter.act,
      summary: chapter.summary.trim(),
      owed: owed.includes(chapter.id),
      keptAs: kept.get(chapter.id) ?? null,
    }));
}

// The draft event a chapter is kept as: its title and its summary, undated
// (the chapter's date is the table clock's, not a year in a calendar), for
// the game master to date, link and make canon. `untitled` names a chapter
// that closed with no title, in the reader's language.
export function eventFromChapter(row: Pick<ChapterBandRow, "id" | "title" | "summary">, calendarId: string, untitled: string): WorldEvent {
  return {
    id: newId("ev"),
    title: (row.title || untitled).slice(0, LIMITS.name),
    body: row.summary.slice(0, LIMITS.note),
    era: "",
    when: { calendarId, yearNum: null, year: "" },
    refs: [],
    canon: "draft",
    fromChapter: row.id,
  };
}
