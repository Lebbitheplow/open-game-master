import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { placeMovePlan } from "@/lib/db/place-realm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// What moving a place to another realm would take with it (issue 1536), for
// the picker to say before anything moves: the parts filed under it, the
// bigger place it would leave, the ways between realms that would stop naming
// it, and, at a play table, the place among them the party stands in, since
// the party then goes with it. The move itself is PATCH /realms/[realmId] with
// `movePlace`. For whoever steers the story, like every realm write.
export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const placeId = new URL(request.url).searchParams.get("place") ?? "";
  const plan = placeId.length <= 80 ? placeMovePlan(campaignId, placeId) : null;
  if (!plan) {
    return Response.json({ error: "That place is not in this campaign." }, { status: 404 });
  }
  return Response.json({
    place: plan.place,
    parts: plan.parts,
    partOf: plan.partOf,
    ways: plan.ways.length,
    // A workshop has no party: nothing there is ever stood in.
    standing: context.campaign.kind === "workshop" ? null : plan.standing,
  });
}
