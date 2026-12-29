// What a journey passes, on the travel tool's own answer
// (src/lib/overworld/way-logic.ts): the known places between here and where
// the call says it is bound, in their order, and who the record has at each.
// Nothing is added when the call names no place, or none lies between.
import { getCurrentLocation, listLocations } from "@/lib/db/locations";
import { listNpcs } from "@/lib/db/npcs";
import { listSheets } from "@/lib/db/sheets";
import type { ToolResult } from "@/lib/dm/tool-errors";
import { containsPhrase } from "@/lib/language/text-logic";
import { wayBetween } from "@/lib/overworld/way-logic";
import { outOfTheWorld } from "@/lib/world/people-now";

const PEOPLE_PER_STOP = 4;

// `rawArguments` is the travel call as it came: its `reason`, or `to`, says
// where the road goes.
export function onTheWay(campaignId: string, rawArguments: string, travelled: ToolResult): ToolResult {
  if (travelled.ok !== true) {
    return travelled;
  }
  const here = getCurrentLocation(campaignId);
  let said = "";
  try {
    const args = JSON.parse(rawArguments || "{}") as { reason?: unknown; to?: unknown };
    said = [args.to, args.reason].filter((text) => typeof text === "string").join("\n");
  } catch {
    return travelled;
  }
  if (!here || !said.trim()) {
    return travelled;
  }
  const places = listLocations(campaignId);
  const bound = new Set(places.filter((place) => [place.name, ...place.aliases].some((name) => containsPhrase(said, name))).map((place) => place.id));
  const stops = bound.size ? wayBetween(places, here.id, bound) : [];
  if (!stops.length) {
    return travelled;
  }
  const sheetIds = new Set(listSheets(campaignId).map((sheet) => sheet.id));
  const cast = listNpcs(campaignId).filter((npc) => !npc.archived && npc.location && (npc.state.custody === "captive" || !outOfTheWorld(npc, sheetIds)));
  const way = stops.map((stop) => {
    const people = cast.filter((npc) => stop.names.some((name) => containsPhrase(npc.location, name))).slice(0, PEOPLE_PER_STOP);
    return people.length ? `${stop.name} (${people.map((npc) => npc.name).join(", ")} there)` : stop.name;
  });
  return { ...travelled, onTheWay: way, note: `${typeof travelled.note === "string" ? `${travelled.note} ` : ""}onTheWay is the known places between, in the order they are passed, and who is at each.` };
}
