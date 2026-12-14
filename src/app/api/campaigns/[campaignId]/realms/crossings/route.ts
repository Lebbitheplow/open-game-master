import { z } from "zod";
import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { publishEphemeral } from "@/lib/events";
import { createCrossing, getRealm } from "@/lib/db/realms";
import { CROSSING_KINDS, crossingFloorMiles } from "@/lib/realms/realm-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createSchema = z.object({
  kind: z.enum(CROSSING_KINDS),
  fromRealm: z.string().max(40),
  toRealm: z.string().max(40),
  fromPlace: z.string().trim().max(80).optional(),
  toPlace: z.string().trim().max(80).optional(),
  miles: z.number().min(0).max(100_000).optional(),
  requirement: z.string().max(200).optional(),
  known: z.boolean().optional(),
});

// A way between two realms, made by whoever steers the story: a sea route
// with its miles, a pass, a portal and what it asks, or a permanent circle.
// The SRD decides which kinds may join which lands (no ship sails to another
// plane), and a sea route or a pass is never shorter than its floor.
export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = createSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "A crossing needs a kind and the two realms it joins." }, { status: 400 });
  }
  const input = parsed.data;
  const to = getRealm(campaignId, input.toRealm);
  if (!to || !getRealm(campaignId, input.fromRealm)) {
    return Response.json({ error: "Both ends of a crossing must be realms of this campaign." }, { status: 400 });
  }
  const floor = crossingFloorMiles(input.kind, to.kind);
  const made = createCrossing(campaignId, { ...input, miles: Math.max(floor, input.miles ?? floor) });
  if ("error" in made) {
    return Response.json({ error: made.error }, { status: 400 });
  }
  publishEphemeral(campaignId, "realms_updated", { at: Date.now() });
  return Response.json({ crossing: made });
}
