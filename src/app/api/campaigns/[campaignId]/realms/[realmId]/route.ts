import { z } from "zod";
import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { publishEphemeral, publishPersisted } from "@/lib/events";
import { getLocation, listLocations } from "@/lib/db/locations";
import { deleteRealm, getRealm, setLocationRealm, updateRealm } from "@/lib/db/realms";
import { REALM_KINDS } from "@/lib/realms/realm-logic";
import { placeTree } from "@/lib/overworld/places";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The home realm is addressed as "home" in the path: an empty segment is no
// path at all.
function realmIdOf(segment: string): string {
  return segment === "home" ? "" : segment;
}

const patchSchema = z.object({
  name: z.string().trim().max(80).optional(),
  kind: z.enum(REALM_KINDS).optional(),
  parentId: z.string().max(40).optional(),
  climate: z.string().max(40).optional(),
  danger: z.number().int().min(0).max(400).optional(),
  flavor: z.string().max(600).optional(),
  discovered: z.boolean().optional(),
  // Moves a place, with every part of it, into this realm.
  movePlace: z.string().min(1).max(80).optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ campaignId: string; realmId: string }> },
) {
  const { campaignId, realmId: segment } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const realmId = realmIdOf(segment);
  if (!getRealm(campaignId, realmId)) {
    return Response.json({ error: "That realm is not in this campaign." }, { status: 404 });
  }
  const parsed = patchSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Invalid realm update." }, { status: 400 });
  }
  const { movePlace, ...patch } = parsed.data;
  if (Object.keys(patch).length) {
    const updated = updateRealm(campaignId, realmId, patch);
    if ("error" in updated) {
      return Response.json({ error: updated.error }, { status: 400 });
    }
  }
  if (movePlace) {
    const moved = setLocationRealm(campaignId, movePlace, realmId);
    if ("error" in moved) {
      return Response.json({ error: moved.error }, { status: 400 });
    }
    // The place and its parts changed realm: every seat's map and area list
    // hears it, as an arrival is heard.
    const tree = placeTree(listLocations(campaignId));
    for (const id of [movePlace, ...tree.descendantsOf(movePlace)]) {
      const location = getLocation(id);
      if (location) {
        publishPersisted(campaignId, "location_updated", { location });
      }
    }
  }
  publishEphemeral(campaignId, "realms_updated", { at: Date.now() });
  return Response.json({ realm: getRealm(campaignId, realmId) });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ campaignId: string; realmId: string }> },
) {
  const { campaignId, realmId: segment } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const removed = deleteRealm(campaignId, realmIdOf(segment));
  if ("error" in removed) {
    return Response.json({ error: removed.error }, { status: 400 });
  }
  publishEphemeral(campaignId, "realms_updated", { at: Date.now() });
  return Response.json({ ok: true });
}
