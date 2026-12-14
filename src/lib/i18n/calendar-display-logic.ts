// Presentation only. The engine keeps its English calendar labels, including
// old chapter/message snapshots; names written by a world author stay theirs.
import { CALENDAR_PRESETS, DAY_PARTS, SEASONS, describeInstant, formatDate, type CalendarDefinition, type Instant } from "@/lib/dm/calendar";
import { translate, translatePlural, type Locale } from "./translate";

export function calendarName(locale: Locale, calendar: CalendarDefinition | null, kind: "month" | "weekday" | "calendar", name: string): string {
  if (locale !== "ru") return name;
  const preset = calendar && CALENDAR_PRESETS.find((entry) => entry.id === calendar.id);
  if (!preset) return name;
  const known = kind === "calendar" ? name === preset.name && name === calendar?.name
    : kind === "month" ? preset.months.some((month, index) => month.name === name && calendar?.months[index]?.name === name && calendar.months[index]?.days === month.days)
    : preset.weekdays.some((day, index) => day === name && calendar?.weekdays[index] === name);
  return known ? translate(locale, name, { context: "calendar.name" }) : name;
}

function calendarTail(locale: Locale, tail: string, calendar: CalendarDefinition | null): string {
  const [, part, season, ...rest] = tail.split(", ");
  if (!(DAY_PARTS as readonly string[]).includes(part) || !(SEASONS as readonly string[]).includes(season)) return tail;
  let remaining = rest.length ? `, ${rest.join(", ")}` : "";
  let out = `, ${translate(locale, part, { context: "calendar.part" })}, ${translate(locale, season, { context: "calendar.part" })}`;
  // Consume complete, known names. Splitting all commas would translate a
  // festival or moon actually named "Bloom, spring" as if spring were a season.
  const named = [
    ...(calendar?.festivals ?? []).map(({ name }) => ({ source: `, the day of ${name}`, text: translate(locale, "the day of {name}", { name }) })),
    ...(calendar?.moons ?? []).flatMap(({ name }) => ["full", "new"].map(phase => ({ source: `, under a ${phase} ${name}`, text: translate(locale, phase === "full" ? "under a full {name}" : "under a new {name}", { name }) }))),
  ].sort((a, b) => b.source.length - a.source.length);
  while (remaining) {
    const next = named.find(entry => remaining.startsWith(entry.source) && (remaining.length === entry.source.length || remaining.slice(entry.source.length).startsWith(", ")));
    if (!next) break;
    out += `, ${next.text}`;
    remaining = remaining.slice(next.source.length);
  }
  return out + remaining;
}

// A strictly delimited engine date, never a general search/replace over prose.
// Unknown historical calendars still get localized punctuation/year/time words
// without guessing the origin of their month or weekday names.
export function calendarLabel(locale: Locale, label: string, calendar: CalendarDefinition | null = null): string {
  if (locale !== "ru" || !label) return label;
  const match = /^(.*) (\d+), year (\d+)(.*?) \((\d{2}:\d{2})\)(.*)$/.exec(label);
  if (!match) return label;
  const [, head, day, year, suffix, time, tail] = match;
  let month = "";
  let weekday = "";
  for (const name of calendar?.months.length === 1 ? ["Day"] : calendar?.months.map(entry => entry.name) ?? []) {
    if (head === name) { month = name; break; }
    const dayName = calendar?.weekdays.find(day => head === `${day}, ${name}`);
    if (dayName) { month = name; weekday = calendarName(locale, calendar, "weekday", dayName); break; }
  }
  const vars = { day, month: head, year, suffix, time };
  // No provenance for a historical header: keep its names and their order.
  if (!month) return translate(locale, "{month} {day}, year {year}{suffix} ({time})", vars) + calendarTail(locale, tail, calendar);
  const monthLabel = calendar?.months.length === 1 && month === "Day"
    ? translate(locale, "Day", { context: "calendar.name" }) : calendarName(locale, calendar, "month", month);
  const inDate = locale === "ru" && monthLabel !== month ? translate(locale, month, { context: "calendar.dateMonth" }) : monthLabel;
  const date = translate(locale, calendar?.months.length === 1 ? "{month} {day}, year {year}{suffix} ({time})" : "{day} {month}, year {year}{suffix} ({time})", { day, month: inDate, year, suffix, time });
  return `${weekday ? `${weekday}, ` : ""}${date}${calendarTail(locale, tail, calendar)}`;
}

export function displayInstant(locale: Locale, calendar: CalendarDefinition, instant: Instant): string {
  return calendarLabel(locale, describeInstant(calendar, instant), calendar);
}

export function displayDate(locale: Locale, calendar: CalendarDefinition, instant: Instant): string {
  return calendarLabel(locale, formatDate(calendar, instant), calendar);
}

export function durationLabel(locale: Locale, english: string): string {
  if (locale !== "ru") return english;
  const match = /^(\d+) (minute|hour|day|week)s?$/.exec(english);
  if (!match) return english;
  const [, count, unit] = match;
  return translatePlural(locale, `{count} ${unit}`, `{count} ${unit}s`, { count: Number(count) });
}
