import { z } from "zod";
import { isErrorResponse, requireGmSide } from "@/lib/campaign-api";
import { engineLine } from "@/lib/i18n/engine-lines";
import { requestT } from "@/lib/request-locale";
import { PLACE_CAUSE_CHARACTERS_MAX, PLACE_STATES, PLACE_WHY_MAX } from "@/lib/world/place-state-logic";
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
  // Who did it: the party, characters of it by id, or the world on its own.
  // Left out (an older screen), it is the faction named, or the world.
  cause: z
    .discriminatedUnion("kind", [
      z.object({ kind: z.literal("party") }),
      z.object({ kind: z.literal("world") }),
      z.object({ kind: z.literal("characters"), ids: z.array(z.string().min(1).max(64)).min(1).max(PLACE_CAUSE_CHARACTERS_MAX) }),
    ])
    .optional(),
});

// Whoever runs the story says what has happened to a place
// (src/lib/world/place-changes.ts): the same path an arc's rung and a filled
// clock take, so the place's history, the news and the map follow alike.
export async function PUT(request: Request, { params }: { params: Promise<{ campaignId: string; locationId: string }> }) {
  const { campaignId, locationId } = await params;
  const t = requestT(request);
  const context = await requireGmSide(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: t("That change could not be read.") }, { status: 400 });
  }
  // Picked from this campaign's factions: an id from anywhere else is refused,
  // not read as a faction's name.
  const factionId = parsed.data.factionId?.trim() ?? "";
  if (factionId && getFaction(factionId)?.campaignId !== campaignId) {
    return Response.json({ error: t("That faction is not in this campaign. Pick again.") }, { status: 400 });
  }
  const changed = changePlace(campaignId, {
    locationId,
    kind: parsed.data.kind,
    faction: factionId,
    why: parsed.data.why,
    by: "gm",
    // "The world" with a faction named is that faction's doing.
    ...(parsed.data.cause && !(parsed.data.cause.kind === "world" && factionId) ? { cause: parsed.data.cause } : {}),
  });
  if ("error" in changed) {
    return Response.json({ error: engineLine(changed.error, t) }, { status: 400 });
  }
  return Response.json({ place: changed.record, changed: changed.changed, standing: changed.standing });
}
