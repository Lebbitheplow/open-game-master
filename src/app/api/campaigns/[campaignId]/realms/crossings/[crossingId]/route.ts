import { z } from "zod";
import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { publishEphemeral } from "@/lib/events";
import { deleteCrossing, getCrossing, getRealm, updateCrossing } from "@/lib/db/realms";
import { crossingFloorMiles } from "@/lib/realms/realm-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const patchSchema = z.object({
  fromPlace: z.string().trim().max(80).optional(),
  toPlace: z.string().trim().max(80).optional(),
  miles: z.number().min(0).max(100_000).optional(),
  requirement: z.string().max(200).optional(),
  known: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ campaignId: string; crossingId: string }> },
) {
  const { campaignId, crossingId } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const current = getCrossing(campaignId, crossingId);
  if (!current) {
    return Response.json({ error: "That crossing is not in this campaign." }, { status: 404 });
  }
  const parsed = patchSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Invalid crossing update." }, { status: 400 });
  }
  const floor = crossingFloorMiles(current.kind, getRealm(campaignId, current.toRealm)?.kind ?? "realm");
  const patch = parsed.data.miles === undefined ? parsed.data : { ...parsed.data, miles: Math.max(floor, parsed.data.miles) };
  const updated = updateCrossing(campaignId, crossingId, patch);
  publishEphemeral(campaignId, "realms_updated", { at: Date.now() });
  return Response.json({ crossing: updated });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ campaignId: string; crossingId: string }> },
) {
  const { campaignId, crossingId } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  if (!deleteCrossing(campaignId, crossingId)) {
    return Response.json({ error: "That crossing is not in this campaign." }, { status: 404 });
  }
  publishEphemeral(campaignId, "realms_updated", { at: Date.now() });
  return Response.json({ ok: true });
}
