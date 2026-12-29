import { breakDown, type CalendarDefinition, type Instant } from "../dm/calendar.ts";
import { absoluteYear } from "./time.ts";
import type { ChapterBandRow } from "./chapter-band.ts";
import type { Calendar, WorldEvent, YearValue } from "./model.ts";

// Where the campaign's chapters fall among its world's years. The table's
// clock counts its own years (src/lib/dm/calendar.ts) and the world's
// calendars count theirs (time.ts); the campaign says once how the first
// reads in the second: its clock's years, in one of the world's calendars,
// so many years on (ClockYears). A chapter that closed with the clock's
// moment on record then has a year in that calendar and stands among the
// world's events at it; every other chapter keeps the band after them
// (chapter-band.ts). The setting is the campaign's own, not the world's: two
// campaigns played in copies of one world each say their own. Pure.

// The clock's year plus `shift` is the year in the calendar `calendarId`.
export type ClockYears = { calendarId: string; shift: number };

// Years either way a setting may move the clock's: wider than any calendar
// a world keeps, and narrow enough that the sum stays a whole number.
export const SHIFT_LIMIT = 1_000_000;

// The stored setting, read leniently: anything that names no calendar or no
// whole number of years is no setting.
export function readClockYears(raw: unknown): ClockYears | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const calendarId = typeof record.calendarId === "string" ? record.calendarId.trim().slice(0, 80) : "";
  const shift = typeof record.shift === "number" ? Math.round(record.shift) : NaN;
  if (!calendarId || !Number.isFinite(shift) || Math.abs(shift) > SHIFT_LIMIT) return null;
  return { calendarId, shift };
}

// The setting as it stands in this world: none once the calendar it names
// is gone (removed by hand, or replaced by an import), so chapters fall back
// to the band instead of being dated in a reckoning nobody can read.
export function clockYearsIn(setting: ClockYears | null, calendars: readonly Pick<Calendar, "id">[]): ClockYears | null {
  return setting && calendars.some((calendar) => calendar.id === setting.calendarId) ? setting : null;
}

// The year the table's clock shows at a moment.
export function clockYear(calendar: CalendarDefinition, instant: Instant): number {
  return breakDown(calendar, instant).year;
}

// The clock's year each chapter closed in, by chapter id, read with the
// calendar the clock keeps now (a calendar swapped since describes the same
// moments differently, chapters included). A chapter with no moment on
// record (closed before moments were kept, or still open) has none.
export function chapterClockYears(chapters: readonly { id: string; clockInstant: number | null }[], calendar: CalendarDefinition): Record<string, number> {
  const years: Record<string, number> = {};
  for (const chapter of chapters) {
    if (chapter.clockInstant !== null) years[chapter.id] = clockYear(calendar, chapter.clockInstant);
  }
  return years;
}

// A clock's year in the world's calendar, the shape an event's date has.
export function worldYearOf(year: number, setting: ClockYears): YearValue {
  return { calendarId: setting.calendarId, yearNum: year + setting.shift, year: "" };
}

// The setting that makes the clock's `year` read as `worldYear`.
export function clockYearsFor(calendarId: string, year: number, worldYear: number): ClockYears | null {
  return readClockYears({ calendarId, shift: Math.round(worldYear) - year });
}

export type DatedChapter = { row: ChapterBandRow; when: YearValue };

// The one reader of where each chapter goes. `placed` stand among the
// world's events at their year; `band` keep the band after them: every
// chapter while the campaign has no setting (or its calendar is gone), a
// chapter with no moment on record, and a chapter already kept as an event,
// which that event stands for on the line wherever the game master dated it.
export function placeChapters(
  rows: readonly ChapterBandRow[],
  years: Readonly<Record<string, number>>,
  setting: ClockYears | null,
  calendars: readonly Pick<Calendar, "id">[],
): { placed: DatedChapter[]; band: ChapterBandRow[] } {
  const held = clockYearsIn(setting, calendars);
  const placed: DatedChapter[] = [];
  const band: ChapterBandRow[] = [];
  for (const row of rows) {
    const year = years[row.id];
    if (held && year !== undefined && !row.keptAs) placed.push({ row, when: worldYearOf(year, held) });
    else band.push(row);
  }
  return { placed, band };
}

// The date a chapter is kept under: its year in the world's calendar when it
// has one, whether it stands on the line or not; otherwise none.
export function chapterWhen(row: Pick<ChapterBandRow, "id">, years: Readonly<Record<string, number>>, setting: ClockYears | null, calendars: readonly Pick<Calendar, "id">[]): YearValue | null {
  const held = clockYearsIn(setting, calendars);
  const year = years[row.id];
  return held && year !== undefined ? worldYearOf(year, held) : null;
}

export type LineItem = { kind: "event"; event: WorldEvent } | { kind: "chapter"; chapter: DatedChapter };

// The Timeline's line: the world's events in their order (time.ts
// sortEvents) with the placed chapters among them. A chapter follows the
// events of its own year, since what the table played came after what the
// world already held of that year, and chapters keep their play order among
// themselves. Undated events stay last.
export function timelineLine(sorted: readonly WorldEvent[], placed: readonly DatedChapter[], calendars: Calendar[]): LineItem[] {
  const chapters = placed
    .map((chapter) => ({ chapter, at: absoluteYear(chapter.when, calendars) }))
    .sort((a, b) => a.at - b.at || a.chapter.row.index - b.chapter.row.index);
  const line: LineItem[] = [];
  let next = 0;
  for (const event of sorted) {
    const at = absoluteYear(event.when, calendars);
    while (next < chapters.length && chapters[next].at < at) {
      line.push({ kind: "chapter", chapter: chapters[next].chapter });
      next += 1;
    }
    line.push({ kind: "event", event });
  }
  for (; next < chapters.length; next += 1) line.push({ kind: "chapter", chapter: chapters[next].chapter });
  return line;
}
