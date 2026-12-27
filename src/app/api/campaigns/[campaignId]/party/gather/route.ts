import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { getCurrentLocation } from "@/lib/db/locations";
import { getParty } from "@/lib/db/party";
import { EVERYONE } from "@/lib/dm/party-split-logic";
import { handleLocationCall } from "@/lib/dm/turn-location";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A split party put back together by whoever steers the story: the Game
// Master at a table a person runs, the party lead of an AI-run one. A full
// campaign had a hero split off who never left, and the lead could only ask
// the AI out of character to put it right, which it agreed to and did not do
// for two more rounds (arc run 2026-12-26): reverting the turn takes its
// story with it, and a lead note is a wish. This is the move the AI makes
// with move_party and characterIds ["everyone"], made by the server: everyone
// is where the story is now, the table reads "together again", and a place
// the split alone had made is taken off the map (party-split.ts).
export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);
  const here = getCurrentLocation(campaignId);
  if (!getParty(campaignId).away.length || !here) {
    return Response.json({ error: t("The party is not split up.") }, { status: 409 });
  }
  const moved = handleLocationCall(context.campaign, "move_party", JSON.stringify({ name: here.name, characterIds: [EVERYONE] }), false, true);
  if ("error" in moved) {
    return Response.json({ error: String(moved.error) }, { status: 409 });
  }
  return Response.json({ party: getParty(campaignId) });
}
