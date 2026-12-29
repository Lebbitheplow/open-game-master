import { getDatabase, parseJson } from "@/lib/db/core";
import { readClockYears, type ClockYears } from "@/lib/worldforge/chapter-dates";

// How the table clock's years read in one of the world's calendars
// (src/lib/worldforge/chapter-dates.ts): one column on the campaign row,
// read and written whole. The campaign's own, so it is not in the world
// document (a copy of the world into another campaign carries none) and not
// in the clock (a rewind of a turn or a chapter leaves it standing).

export function getClockYears(campaignId: string): ClockYears | null {
  const row = getDatabase()
    .prepare(`SELECT clock_years_json FROM campaigns WHERE id = ?`)
    .get(campaignId) as { clock_years_json?: string } | undefined;
  return readClockYears(parseJson(row?.clock_years_json ?? "", null));
}

export function setClockYears(campaignId: string, setting: ClockYears | null) {
  getDatabase()
    .prepare(`UPDATE campaigns SET clock_years_json = ? WHERE id = ?`)
    .run(setting ? JSON.stringify(setting) : "", campaignId);
}
