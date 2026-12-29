// When a fact that counts from its telling was noted (fact-age-logic.ts), by
// the campaign's clock.
import type { Campaign } from "@/lib/db/campaigns";
import { instantAt } from "@/lib/db/clock-moves";
import type { WorldFact } from "@/lib/db/facts";
import { breakDown, MINUTES_PER_DAY } from "@/lib/dm/calendar";
import { countsFromTheTelling } from "@/lib/dm/fact-age-logic";

export function notedOn(campaign: Pick<Campaign, "id" | "clock">, fact: Pick<WorldFact, "fact" | "createdAt">): { notedOn?: string } {
  if (!countsFromTheTelling(fact.fact)) {
    return {};
  }
  const { calendar, instant } = campaign.clock;
  const then = instantAt(campaign.id, fact.createdAt);
  if (then === null || Math.floor(then / MINUTES_PER_DAY) === Math.floor(instant / MINUTES_PER_DAY)) {
    return {};
  }
  const date = breakDown(calendar, then);
  return { notedOn: calendar.months.length === 1 ? `day ${date.day}, year ${date.year}` : `${date.monthName} ${date.day}, year ${date.year}` };
}
