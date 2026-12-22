import { z } from "zod";
import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { PLACE_STATES, PLACE_WHY_MAX } from "@/lib/world/place-state-logic";
import { changePlace } from "@/lib/world/place-changes";
import { getFaction } from "@/lib/db/factions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  // null returns the place to peace.
  kind: z.enum(PLACE_STATES).nullable(),
  // A faction of this campaign, by id.
  factionId: z.string().max(64).optional(),
  why: z.string().max(PLACE_WHY_MAX * 2).optional(),
});

// Whoever runs the story says what has happened to a place
// (src/lib/world/place-changes.ts): the same path an arc's rung and a filled
// clock take, so the place's history, the news and the map follow alike.
export async function PUT(request: Request, { params }: { params: Promise<{ campaignId: string; locationId: string }> }) {
  const { campaignId, locationId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "That change could not be read." }, { status: 400 });
  }
  // Picked from this campaign's factions: an id from anywhere else is refused,
  // not read as a faction's name.
  const factionId = parsed.data.factionId?.trim() ?? "";
  if (factionId && getFaction(factionId)?.campaignId !== campaignId) {
    return Response.json({ error: "That faction is not in this campaign. Pick again." }, { status: 400 });
  }
  const changed = changePlace(campaignId, {
    locationId,
    kind: parsed.data.kind,
    faction: factionId,
    why: parsed.data.why,
    by: "gm",
  });
  if ("error" in changed) {
    return Response.json({ error: changed.error }, { status: 400 });
  }
  return Response.json({ place: changed.record, changed: changed.changed });
}
