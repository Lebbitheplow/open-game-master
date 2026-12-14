import { z } from "zod";
import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { describeOverworld } from "@/lib/dm/overworld-describe";
import { trackUtilityCall } from "@/lib/dm/call-tracker";
import { getRealm, partyRealm } from "@/lib/db/realms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// "A chain of islands off a storm coast" in, generator dials and a handful
// of place names out. Writes nothing: the answer is a suggestion the DM then
// previews, rerolls against, and only then applies.
const describeSchema = z.object({
  description: z.string().trim().min(3).max(1_000),
  // Whose map is described (issue 1352): absent, the realm the party stands
  // in, as GET /overworld reads. A named realm's name, kind and look go to
  // the model beside the words, so a plane of fire is not drawn as a meadow.
  realmId: z.string().max(40).optional(),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = describeSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Describe the region first." }, { status: 400 });
  }
  const realm = getRealm(campaignId, parsed.data.realmId ?? partyRealm(campaignId));
  if (!realm) {
    return Response.json({ error: "There is no such realm in this campaign." }, { status: 400 });
  }
  const outcome = await trackUtilityCall(campaignId, "map", () =>
    describeOverworld(context.campaign, parsed.data.description, realm),
  );
  return "error" in outcome
    ? Response.json({ error: outcome.error }, { status: 409 })
    : Response.json({ plan: outcome.plan });
}
