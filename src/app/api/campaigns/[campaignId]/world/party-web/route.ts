import { isErrorResponse, requireMember } from "@/lib/campaign-api";
import { partyWebFor } from "@/lib/db/player-world";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The web of what the party knows, for every seat at the table
// (src/lib/worldforge/party-web.ts holds the rules). Any member is answered
// the same: the entries of the players' own projection by ref and name, the
// links between them the GM marked as learned (their words and direction,
// never whether they are true), and a blank ring for each entry one link
// beyond. It is cut here; the world's document is the story's seat's alone
// (/world) and never crosses to a player's browser.
export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  if (context.campaign.kind === "workshop") {
    return Response.json({ error: requestT(request)("A workshop has no party.") }, { status: 400 });
  }
  return Response.json(partyWebFor(campaignId));
}
