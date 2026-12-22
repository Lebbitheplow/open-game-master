import { isErrorResponse, requireMember, steersStory } from "@/lib/campaign-api";
import { newsForSeat } from "@/lib/world/news";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Word around town (src/lib/world/news-logic.ts): the news this seat may
// read, newest first. A player reads what the party has heard; whoever runs
// the story reads the world's untold news as well, marked, so they can let
// the party hear it. Read again on news_updated and facts_updated.
export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const secrets = steersStory(context);
  return Response.json({ items: newsForSeat(campaignId, secrets), canShare: secrets });
}
