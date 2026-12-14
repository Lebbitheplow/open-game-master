import type { CalendarDefinition } from "@/lib/dm/calendar";
import { calendarLabel, durationLabel } from "./calendar-display-logic";
import { translate, type Locale } from "./translate";

// These are the server's persisted templates, not narration or a player's
// prose. Translate only the frame; routes, reasons and names remain verbatim.
export function timeSystemNote(locale: Locale, raw: string, calendar: CalendarDefinition | null = null): string {
  if (locale !== "ru") return raw;
  const t = (key: string, vars?: Record<string, string | number>) => translate(locale, key, vars);
  const marker = ". It is now ";
  const at = raw.lastIndexOf(marker);
  const head = at >= 0 ? raw.slice(0, at) : raw.replace(/\.$/, "");
  let text: string | null = null;
  let match = /^The party travels(?: for (\d+ (?:minute|hour|day|week)s?))?([\s\S]*)$/.exec(head);
  if (match) text = (match[1] ? t("The party travels for {duration}", { duration: durationLabel(locale, match[1]) }) : t("The party travels")) + match[2];
  match = /^(\d+ (?:minute|hour|day|week)s?) (?:pass(?:es)?|of downtime passes)([\s\S]*)$/.exec(head);
  if (match) text = t(head.includes(" of downtime passes") ? "Downtime: {duration}" : "Time passes: {duration}", { duration: durationLabel(locale, match[1]) }) + match[2];
  match = /^(The party takes|Inside the genie's vessel, the party takes) a (short|long) rest \((\d+ (?:minute|hour|day|week)s?)\)$/.exec(head);
  if (match) {
    text = t(match[2] === "short" ? "The party takes a short rest ({duration})" : "The party takes a long rest ({duration})", { duration: durationLabel(locale, match[3]) });
    if (match[1].startsWith("Inside")) text = t("Inside the genie's vessel: {rest}", { rest: text });
  }
  if (text === null) return raw;
  if (at < 0) return text + (raw.endsWith(".") ? "." : "");
  const after = raw.slice(at + marker.length);
  const date = /^(.*?, year \d+.*? \(\d{2}:\d{2}\)(?:, (?:deep night|before dawn|morning|midday|afternoon|evening|night), (?:winter|spring|summer|autumn))?(?:, the day of [^.]+|, under a (?:full|new) [^.]+)*)(\.|$)([\s\S]*)$/.exec(after);
  if (!date) return raw;
  const suffix = date[3].replace(/^ No benefit from it for ([^.]+)\./, (_, names: string) => ` ${t("No benefit from it for {names}.", { names })}`)
    .replace(/^ Each day ended in a night's long rest \(long rests taken: (.+)\)\./, (_, rests: string) => ` ${t("Each day ended in a night's long rest (long rests taken: {rests}).", { rests: rests.replace(/ one(?=, |$)/g, " 1") })}`);
  return `${text}. ${t("It is now {date}.", { date: calendarLabel(locale, date[1], calendar) })}${suffix}`;
}
