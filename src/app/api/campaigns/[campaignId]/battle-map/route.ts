import { capsFor, isErrorResponse, requireMember } from "@/lib/campaign-api";
import { buildPlayerMapView } from "@/lib/battlemap/view";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The caller's fogged projection of the active battle map. Per-character
// fog of war means this is always self-scoped and server-filtered; the
// shared stream carries only the contentless battle_map_updated ping.
//
// `?table=1` is the TV's (table/page.tsx): the table's view whoever's seat
// opened it, so a GM's TV shows the whole board but nothing the GM keeps
// from the players (view.ts `table`).
export async function GET(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const table = new URL(request.url).searchParams.get("table") === "1";
  return Response.json({
    view: buildPlayerMapView(campaignId, context.user.id, {
      fullVision: capsFor(context).fullMap,
      enemyNumbers: !table && capsFor(context).enemyNumbers,
      table,
    }),
  });
}
