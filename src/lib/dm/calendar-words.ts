// The clock's date as the Calendar panel shows it, in the reader's language.
//
// The server's own lines (formatDate and describeInstant in calendar.ts) stay
// English: the narrator's prompt, the log and the status bar read them. These
// say the same thing through the reader's catalog, so in English they must
// come out exactly as the server's do (scripts/test-calendar.mjs holds the two
// together). Only the words around the date are translated: a world's month,
// weekday, festival and moon names are the table's own and are shown as saved.
import {
  breakDown,
  dayPart,
  festivalsOn,
  formatClock,
  moonsAt,
  seasonOf,
  type CalendarDefinition,
  type CampaignClock,
  type Instant,
} from "@/lib/dm/calendar";
import type { Locale, TranslateVars } from "@/lib/i18n/translate";
import { displayDate, displayInstant } from "@/lib/i18n/calendar-display-logic";

type T = ((english: string, vars?: TranslateVars) => string) & { locale?: Locale };

// formatDate, through the catalog: "Bloom 12, year 1 (14:30)".
export function dateWords(t: T, calendar: CalendarDefinition, instant: Instant): string {
  if (t.locale === "ru") return displayDate("ru", calendar, instant);
  const date = breakDown(calendar, instant);
  const vars = {
    day: date.day,
    month: date.monthName,
    year: date.year,
    time: formatClock(date),
    suffix: calendar.yearSuffix ? ` ${calendar.yearSuffix}` : "",
  };
  const said =
    calendar.months.length === 1
      ? t("Day {day}, year {year}{suffix} ({time})", vars)
      : t("{month} {day}, year {year}{suffix} ({time})", vars);
  return date.weekday ? t("{weekday}, {date}", { weekday: date.weekday, date: said }) : said;
}

// describeInstant, through the catalog: the date, the part of the day, the
// season, then a festival and a full or new moon when there is one.
export function clockWords(t: T, { calendar, instant }: CampaignClock): string {
  if (t.locale === "ru") return displayInstant("ru", calendar, instant);
  const date = breakDown(calendar, instant);
  const parts = [
    dateWords(t, calendar, instant),
    t(dayPart(date.hour), { context: "calendar.dayPart" }),
    t(seasonOf(calendar, date.month), { context: "calendar.season" }),
  ];
  for (const festival of festivalsOn(calendar, instant)) {
    parts.push(t("the day of {name}", { name: festival.name }));
  }
  for (const { moon, phase } of moonsAt(calendar, instant)) {
    if (phase === "full") parts.push(t("under a full {name}", { name: moon.name }));
    if (phase === "new") parts.push(t("under a new {name}", { name: moon.name }));
  }
  return parts.join(", ");
}
