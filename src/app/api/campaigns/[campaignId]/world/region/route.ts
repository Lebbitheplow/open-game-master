import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { askedRealm, regionBridge } from "@/lib/db/atlas-region";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The bridge between the Atlas and the playable Region map (audit finding
// WF-09, src/lib/db/atlas-region.ts): which Atlas map stands over the
// Region, whether the Region still shows its picture, and each bound pin
// with its place's marker beside the cell the pin stands on.
// `?realm=` names whose Region (issue 1352); without it, the home realm's,
// which is the only one a client from before realms knows.
export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const realm = askedRealm(campaignId, new URL(request.url).searchParams.get("realm"));
  if ("error" in realm) {
    return Response.json({ error: realm.error }, { status: realm.status });
  }
  return Response.json(regionBridge(campaignId, realm.realmId));
}
