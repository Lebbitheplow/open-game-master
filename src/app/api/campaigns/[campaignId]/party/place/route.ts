import { z } from "zod";
import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { correctPartyPlace } from "@/lib/dm/place-correction";
import { requestT } from "@/lib/request-locale";
import { isWorkshop } from "@/lib/workshop/kind";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Where the party really is, said by whoever steers the story (issue 1630):
// a place on record by its id, or any place by name. No turn is taken and no
// time passes (src/lib/dm/place-correction.ts). `characterIds` says who is
// there, for a party that is split up; left out, it is those the story is
// with.
const characterIds = z.array(z.string().min(1).max(80)).min(1).max(40).optional();
const bodySchema = z.union([
  z.object({ locationId: z.string().min(1).max(80), characterIds }).strict(),
  z.object({ name: z.string().trim().min(1).max(80), characterIds }).strict(),
]);

export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);
  if (isWorkshop(context.campaign)) {
    return Response.json({ error: t("A workshop has no party to place. The party is placed at the table, as it travels.") }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: t("Say where the party is.") }, { status: 400 });
  }
  const { characterIds: who, ...place } = parsed.data;
  const corrected = correctPartyPlace(context.campaign, place, who);
  if (!corrected.ok) {
    return Response.json({ error: t(corrected.error, { place: corrected.place ?? "" }) }, { status: corrected.status });
  }
  // Its name alone: the table's stream carries the place, as it does an
  // arrival, and this answer reaches a lead who plays unspoiled.
  return Response.json({ location: { id: corrected.location.id, name: corrected.location.name } });
}
