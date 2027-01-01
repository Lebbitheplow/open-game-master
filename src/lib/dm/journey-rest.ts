import { keepRemainder, type StoppedJourney } from "@/lib/dm/stopped-journey";
import { campaignLanguage } from "@/lib/db/campaigns";
import { listLocations } from "@/lib/db/locations";
import { goingTo } from "@/lib/dm/ways-logic";
import type { ToolResult } from "@/lib/dm/tool-errors";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// The bridge between one travel call and the next (stopped-journey.ts): the
// call that goes on with what is left, and what a call that moved leaves.

// The travel call for the rest of a stopped journey: as it was, in days where
// it was one of days, and for those of its travellers still at the table.
export function continued(left: StoppedJourney, sheets: readonly CharacterSheet[]): Record<string, unknown> {
  const ids = left.ids.filter((id) => sheets.some((sheet) => sheet.id === id));
  const hours = Math.max(1, Math.round(left.minutes / 60));
  const day = Math.round(left.dayMinutes / 60);
  return {
    ...(day && hours > day ? { days: Math.max(1, Math.round(hours / day)), hours: day } : { hours }),
    ...(left.aboard ? { aboard: left.aboard } : {}),
    ...(left.pace ? { pace: left.pace } : {}),
    ...(left.terrain ? { terrain: left.terrain } : {}),
    ...(left.land ? { land: left.land } : {}),
    ...(ids.length ? { characterIds: ids } : {}),
    ...(left.reason ? { reason: left.reason } : {}),
  };
}

const legsOf = (gone: ToolResult): ToolResult[] => (Array.isArray(gone.legs) ? (gone.legs as ToolResult[]) : [gone]);
const hoursOf = (leg: ToolResult): number => (typeof leg.hours === "number" ? leg.hours : 0);

// Keeps what is left of the way a call asked for and did not finish, and adds
// the line for its answer. A call with a length of its own, sent while another
// way stood stopped, goes that much of it, unless it is bound elsewhere.
export function rememberRest(
  campaignId: string,
  turnId: string,
  args: { days?: number; reason?: string; aboard?: string; pace?: "fast" | "normal" | "slow"; terrain?: "normal" | "difficult"; land?: string; ids: string[] },
  call: { before: StoppedJourney | null; goesOn: boolean; dayHours: number; gone: ToolResult },
): ToolResult {
  const { before, goesOn, dayHours, gone } = call;
  if (typeof gone.error === "string") {
    return gone;
  }
  const legs = legsOf(gone).filter((leg) => typeof leg.error !== "string");
  const short = legs.reduce((sum, leg) => sum + (typeof leg.hoursAsked === "number" ? Math.max(0, leg.hoursAsked - hoursOf(leg)) : 0), 0);
  const unwalked = args.days === undefined ? 0 : Math.max(0, args.days - legs.length) * dayHours;
  const own = Math.round((short + unwalked) * 60);
  const walked = Math.round(legs.reduce((sum, leg) => sum + hoursOf(leg), 0) * 60);
  const names = before && !goesOn && campaignLanguage(campaignId) === "english" ? listLocations(campaignId).map((place) => place.name) : [];
  const bound = goingTo(args.reason ?? "", names);
  const elsewhere = bound !== null && bound !== goingTo(before?.reason ?? "", names);
  const old = before && !goesOn && !elsewhere ? before.minutes - walked : 0;
  const what = [...legs, ...(Array.isArray(gone.nights) ? (gone.nights as ToolResult[]) : [])].map((part) => part.foundThem).find((found): found is string => typeof found === "string" && found !== "");
  const keep = own >= old ? { reason: args.reason ?? "", dayMinutes: dayHours * 60 } : { reason: before?.reason ?? "", dayMinutes: before?.dayMinutes ?? 0 };
  const note = keepRemainder(campaignId, {
    ...keep,
    minutes: Math.max(own, old),
    turnId,
    ...(what ? { what } : {}),
    ...(args.aboard ?? before?.aboard ? { aboard: args.aboard ?? before?.aboard } : {}),
    ...(args.pace ? { pace: args.pace } : {}),
    ...(args.terrain ? { terrain: args.terrain } : {}),
    ...(args.land ? { land: args.land } : {}),
    ids: args.ids,
  });
  return note ? { ...gone, note: `${typeof gone.note === "string" ? gone.note : ""}${note}` } : gone;
}
