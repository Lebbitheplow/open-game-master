import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { nextSessionFor } from "@/lib/db/next-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The Next session page's sheet (src/lib/story/next-session-logic.ts): a
// strong start, open secrets with their clues, likely people, prepared
// fights, unfound treasure and loose threads. For whoever steers the story;
// every line is a spoiler to a player.

export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  if (context.campaign.kind === "workshop") {
    return Response.json({ error: "A workshop has no next session yet: bring it into a campaign first." }, { status: 400 });
  }
  return Response.json({ title: context.campaign.title, sheet: nextSessionFor(context.campaign) });
}
