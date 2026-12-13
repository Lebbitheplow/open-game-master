import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { askedRealm, backdropFromAtlas, unlinkRegionMap } from "@/lib/db/atlas-region";
import { publishEphemeral } from "@/lib/events";
import { recordsChanged } from "@/lib/workshop/record-events";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// `realmId` names whose Region (issue 1352): absent, the home realm's.
const backdropSchema = z.object({ mapId: z.string().optional(), apply: z.boolean().optional(), realmId: z.string().max(40).optional() });

// The Region's picture changed too, so every seat on that realm's map
// draws it again.
function changed(campaignId: string, realmId: string) {
  publishEphemeral(campaignId, "world_updated", { at: Date.now() });
  publishEphemeral(campaignId, "region_updated", { realmId });
  recordsChanged(campaignId, "world");
}

// "Use this Atlas map as the Region backdrop" (audit finding WF-09).
// { mapId, apply?: boolean }. Without `apply` it answers with what would
// change: the Region's picture before and after, the map that stood over
// the Region until now, and the pins that would stop moving their places.
// With it, the Region shows the map's own uploaded picture and the map is
// recorded as the one over the Region.
export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = backdropSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Name the map." }, { status: 400 });
  }
  const raw = parsed.data;
  const mapId = typeof raw.mapId === "string" ? raw.mapId.trim().slice(0, 80) : "";
  if (!mapId) {
    return Response.json({ error: "Name the map." }, { status: 400 });
  }
  const realm = askedRealm(campaignId, raw.realmId);
  if ("error" in realm) {
    return Response.json({ error: realm.error }, { status: realm.status });
  }
  const result = await backdropFromAtlas(campaignId, mapId, raw.apply === true, realm.realmId);
  if ("error" in result) {
    return Response.json({ error: result.error }, { status: result.status });
  }
  if (result.applied) changed(campaignId, realm.realmId);
  return Response.json(result);
}

// The map stops standing over the Region; every place stays where it is.
// ?clear=1 also takes the picture off the Region, while it is still the
// map's own. ?realm= names whose Region; without it, the home realm's.
export async function DELETE(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const query = new URL(request.url).searchParams;
  const realm = askedRealm(campaignId, query.get("realm"));
  if ("error" in realm) {
    return Response.json({ error: realm.error }, { status: realm.status });
  }
  const result = unlinkRegionMap(campaignId, query.get("clear") === "1", realm.realmId);
  if (result.map) changed(campaignId, realm.realmId);
  return Response.json(result);
}
