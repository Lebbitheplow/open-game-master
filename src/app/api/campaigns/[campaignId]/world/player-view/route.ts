import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { ordinaryPlayerWorld } from "@/lib/db/player-world";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// "View as a player" in WorldForge: the world as an ordinary player of this
// table receives it (src/lib/worldforge/player-view-logic.ts says what each
// part is and which projection it reuses). The story's seat only: it is the
// GM checking their own work, and it counts what it leaves out.
export async function GET(_request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  return Response.json(ordinaryPlayerWorld(campaignId));
}
