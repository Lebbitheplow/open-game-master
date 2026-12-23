import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { getLocation } from "@/lib/db/locations";
import { applyPlayLink } from "@/lib/db/world-forge";
import { publishEphemeral, publishPersisted } from "@/lib/events";
import { placeHiddenFromPlayers } from "@/lib/overworld/place-visibility";
import { recordsChanged } from "@/lib/workshop/record-events";
import { ALL_PLAY_FIELDS, type PlayField } from "@/lib/worldforge/play-fields";
import { z } from "zod";
import { engineLine } from "@/lib/i18n/engine-lines";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const playSchema = z.object({ field: z.string().optional(), link: z.string().optional(), truth: z.boolean().optional() });

// One of a Cast member's World links, set into play (audit finding WF-12):
// their faction from a "member of" link, their home from a "lives in" or
// "located in" link. { field: "faction" | "home", link: <link id>,
// truth?: true to apply a hidden truth }. A false belief is refused.
// A place's "located in" link is set the same way with field "parent": it
// becomes the bigger place the region map files the place under.
export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string; ref: string }> }) {
  const { campaignId, ref } = await params;
  const t = requestT(request);
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = playSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: t("Name a faction or a home, and the link to use.") }, { status: 400 });
  }
  const raw = parsed.data;
  const field = raw.field as PlayField;
  const link = typeof raw.link === "string" ? raw.link.slice(0, 80) : "";
  if (!ALL_PLAY_FIELDS.includes(field) || !link) {
    return Response.json({ error: t("Name a faction or a home, and the link to use.") }, { status: 400 });
  }
  const result = applyPlayLink(campaignId, ref.includes("%") ? decodeURIComponent(ref) : ref, field, link, raw.truth === true);
  if ("error" in result) {
    return Response.json({ error: engineLine(result.error, t) }, { status: result.status ?? 400 });
  }
  publishEphemeral(campaignId, "world_updated", { at: Date.now() });
  if (field === "parent") {
    // The table hears of the place the way the region map's own "Part of"
    // tells it: the area list from the stream (never a place the players
    // may not see yet), and the map of its realm drawn again.
    const place = getLocation(result.entity.id);
    if (place && !placeHiddenFromPlayers(place)) publishPersisted(campaignId, "location_updated", { location: place });
    publishEphemeral(campaignId, "region_updated", { realmId: place?.realmId ?? "" });
    recordsChanged(campaignId, "world");
    return Response.json(result);
  }
  recordsChanged(campaignId, "npc", "world");
  return Response.json(result);
}
