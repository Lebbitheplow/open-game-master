import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { shareNews } from "@/lib/world/news";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Whoever runs the story lets the party hear one piece of the world's news
// (src/lib/world/news.ts shareNews): a messenger, a letter, a tavern's talk
// the story did not wait for an arrival to tell.
export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string; factId: string }> }) {
  const { campaignId, factId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const refused = shareNews(context.campaign, factId);
  if (refused) {
    return Response.json({ error: refused.error }, { status: 400 });
  }
  return Response.json({ heard: true });
}
