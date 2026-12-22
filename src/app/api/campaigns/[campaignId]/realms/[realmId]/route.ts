import { z } from "zod";
import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { publishEphemeral, publishPersisted } from "@/lib/events";
import { getLocation } from "@/lib/db/locations";
import { movePlaceToRealm } from "@/lib/db/place-realm";
import { deleteRealm, getRealm, updateRealm } from "@/lib/db/realms";
import { placeHiddenFromPlayers } from "@/lib/overworld/place-visibility";
import { REALM_KINDS } from "@/lib/realms/realm-logic";
import { recordsChanged } from "@/lib/workshop/record-events";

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
  // With movePlace, an Undo's word on how the place stood here before it
  // left (issue 1536): the bigger place it was part of, or where its own dot
  // stood, and the ways between realms that named it.
  putBack: z
    .object({
      partOf: z.string().trim().max(80).optional(),
      anchor: z.object({ x: z.number(), y: z.number() }).optional(),
      ways: z.array(z.object({ id: z.string().min(1).max(80), end: z.enum(["from", "to"]), place: z.string().trim().min(1).max(80) })).max(40).optional(),
    })
    .optional(),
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
  const { movePlace, putBack, ...patch } = parsed.data;
  if (Object.keys(patch).length) {
    const updated = updateRealm(campaignId, realmId, patch);
    if ("error" in updated) {
      return Response.json({ error: updated.error }, { status: 400 });
    }
  }
  let moved: ReturnType<typeof movePlaceToRealm> | null = null;
  if (movePlace) {
    // A workshop has no party; at a table the party goes with the place it
    // stands in (src/lib/db/place-realm.ts).
    moved = movePlaceToRealm(campaignId, movePlace, realmId, { live: context.campaign.kind !== "workshop", putBack });
    if ("error" in moved) {
      return Response.json({ error: moved.error }, { status: 400 });
    }
    // The place and its parts changed realm: every seat's map and area list
    // hears it, as an arrival is heard. The stream reaches every seat, so a
    // place the players may not see yet is not announced to them.
    for (const id of moved.ids) {
      const location = getLocation(id);
      if (location && !placeHiddenFromPlayers(location)) {
        publishPersisted(campaignId, "location_updated", { location });
      }
    }
    if (moved.ids.length) {
      // A workshop has no table stream: its tools, and the story's seats at a
      // table, read the places and both realms' maps again.
      recordsChanged(campaignId, "location", "world");
      publishEphemeral(campaignId, "region_updated", { realmId: moved.from });
      publishEphemeral(campaignId, "region_updated", { realmId });
    }
  }
  publishEphemeral(campaignId, "realms_updated", { at: Date.now() });
  return Response.json({ realm: getRealm(campaignId, realmId), ...(moved && !("error" in moved) ? { moved } : {}) });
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
