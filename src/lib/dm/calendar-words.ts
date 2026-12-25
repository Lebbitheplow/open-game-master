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
  CALENDAR_PRESETS,
  dayPart,
  festivalsOn,
  formatClock,
  formatDate,
  moonsAt,
  seasonOf,
  type CalendarDefinition,
  type CampaignClock,
  type Instant,
} from "@/lib/dm/calendar";
import { hasMessage, type Locale, type TranslateVars } from "@/lib/i18n/translate";

type T = ((english: string, vars?: TranslateVars) => string) & { locale?: Locale };

export function calendarNameWords(t: T, calendar: CalendarDefinition, kind: "month" | "weekday", name: string): string {
  if (!hasMessage(t.locale, name, "calendar.name")) return name;
  const preset = CALENDAR_PRESETS.find(row => row.id === calendar.id);
  if (!preset) return name;
  const known = kind === "month" ? preset.months.some((month, i) => month.name === name && calendar.months[i]?.name === name && calendar.months[i]?.days === month.days)
    : preset.weekdays.some((day, i) => day === name && calendar.weekdays[i] === name);
  return known ? t(name, { context: "calendar.name" }) : name;
}

// Historical engine dates may predate structured display fields. Recognize
// their complete grammar, but localize world names only with a preset witness.
export function storedDateWords(t: T, raw: string, calendar?: CalendarDefinition | null): string {
  if (!hasMessage(t.locale, "{day} {month}, year {year}{suffix} ({time})")) return raw;
  const match = /^(.*?) (\d+), year (-?\d+)(.*?) \((\d{2}:\d{2})\)(.*)$/.exec(raw);
  if (!match) return raw;
  const [, head, day, year, suffix, time, tail] = match;
  const month = calendar?.months.find(row => head === row.name || calendar.weekdays.some(weekday => head === `${weekday}, ${row.name}`));
  const weekday = month && head !== month.name ? head.slice(0, -month.name.length - 2) : "";
  let date: string;
  if (calendar && month) {
    const translated = calendarNameWords(t, calendar, "month", month.name);
    const inDate = translated !== month.name ? t(month.name, { context: "calendar.dateMonth" }) : translated;
    const single = calendar.months.length === 1;
    date = t(single ? "Day {day}, year {year}{suffix} ({time})" : "{day} {month}, year {year}{suffix} ({time})", { day, month: inDate, year, suffix, time });
    if (weekday) date = t("{weekday}, {date}", { weekday: calendarNameWords(t, calendar, "weekday", weekday), date });
  } else date = t("{month} {day}, year {year}{suffix} ({time})", { month: head, day, year, suffix, time });
  const parts = /^, (deep night|before dawn|morning|midday|afternoon|evening|night), (winter|spring|summer|autumn)(.*)$/.exec(tail);
  return date + (parts ? `, ${t(parts[1], { context: "calendar.dayPart" })}, ${t(parts[2], { context: "calendar.season" })}${parts[3]}` : tail);
}

// formatDate, through the catalog: "Bloom 12, year 1 (14:30)".
export function dateWords(t: T, calendar: CalendarDefinition, instant: Instant): string {
  if (hasMessage(t.locale, "{day} {month}, year {year}{suffix} ({time})")) return storedDateWords(t, formatDate(calendar, instant), calendar);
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

// The clock at a glance, for the line under the campaign's title (issue 1607):
// "Bloom 12, 14:30". The weekday, the year and the sky stay with the Timeline
// and the Calendar panel, which have the room. `part` is the part of the day
// alone, for a phone, where the date would push the scene out of the line.
export function shortClockWords(t: T, { calendar, instant }: CampaignClock): { date: string; part: string } {
  const date = breakDown(calendar, instant);
  const time = formatClock(date);
  const name = calendarNameWords(t, calendar, "month", date.monthName);
  // A translated month takes the form it has inside a date (Russian's
  // genitive); a name the table wrote is shown as saved.
  const month = name === date.monthName ? name : t(date.monthName, { context: "calendar.dateMonth" });
  return {
    date: calendar.months.length === 1 ? t("Day {day}, {time}", { day: date.day, time }) : t("{month} {day}, {time}", { month, day: date.day, time }),
    part: t(dayPart(date.hour), { context: "calendar.dayPart" }),
  };
}

// describeInstant, through the catalog: the date, the part of the day, the
// season, then a festival and a full or new moon when there is one.
export function clockWords(t: T, { calendar, instant }: CampaignClock): string {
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
