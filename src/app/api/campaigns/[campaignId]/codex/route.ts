import { isErrorResponse, requireMember, seesStorytellerSecrets, steersStory } from "@/lib/campaign-api";
import { readCodex } from "@/lib/codex/codex";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The Codex (notes wave C1): every person and place this seat may read
// about. A player is sent only the people the table knows and the places
// the party reached, never one the GM hid; whoever runs the story is sent
// every entry, each marked.
export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const steers = steersStory(context);
  return Response.json({
    ...readCodex(context.campaign, { userId: context.user.id, steersStory: steers, storyteller: seesStorytellerSecrets(context) }),
    curates: steers,
  });
}
