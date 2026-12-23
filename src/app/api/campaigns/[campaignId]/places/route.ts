import { isErrorResponse, requireMember, steersStory } from "@/lib/campaign-api";
import { hiddenFactionIds, listFactions } from "@/lib/db/factions";
import { listPlaceRecords } from "@/lib/db/place-states";
import { listSheets } from "@/lib/db/sheets";
import { factionHue, placeStateForSeat } from "@/lib/world/place-state-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// What has happened to each place (src/lib/world/place-state-logic.ts), as
// this seat may see it: whoever runs the story sees every state and the
// history whole, a player only what the party has heard. Read again on the
// contentless places_updated. A place that never changed is not listed.
export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const secrets = steersStory(context);
  const hidden = secrets ? undefined : hiddenFactionIds(campaignId);
  const places = listPlaceRecords(campaignId).flatMap((record) => {
    const seen = placeStateForSeat(record.state, record.history, secrets, hidden);
    return seen.state || seen.history.length ? [{ locationId: record.locationId, name: record.name, state: seen.state, history: seen.history }] : [];
  });
  return Response.json({
    places,
    // The factions a state may name, with the colour the map gives each.
    // Only whoever may change a place is sent the whole list to pick from.
    factions: secrets ? listFactions(campaignId).map((faction) => ({ id: faction.id, name: faction.name, hue: factionHue(faction.id) })) : [],
    // The characters "who did it" may name, for the same seat.
    characters: secrets
      ? listSheets(campaignId)
          .filter((sheet) => !sheet.isCompanion)
          .map((sheet) => ({ id: sheet.id, name: sheet.name }))
      : [],
    canChange: secrets,
  });
}
