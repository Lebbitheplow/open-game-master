import { isErrorResponse, requireMember } from "@/lib/campaign-api";
import { campaignTallies } from "@/lib/tallies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The party's tallies (src/lib/tallies.ts), for the sheet's Tallies and the
// Party tab. Every member reads every character's: the counts come only
// from what the whole table saw (open rolls, the sheets' change log, the
// fights), the same record the event log and the after-fight card show.
export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  return Response.json(campaignTallies(campaignId));
}
