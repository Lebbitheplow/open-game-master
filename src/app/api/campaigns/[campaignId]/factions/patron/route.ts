import { z } from "zod";
import { isErrorResponse, requireMember, steersStory, seesGmSide } from "@/lib/campaign-api";
import { getFaction } from "@/lib/db/factions";
import { getParty, setParty } from "@/lib/db/party";
import { getSheetById } from "@/lib/db/sheets";
import { publishEphemeral } from "@/lib/events";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A character's patron god (issue 429's faith field): one of the campaign's
// gods (a faction of kind deity), or none. The player chooses for their own
// character, and whoever steers the story may set it for anyone. Favour is
// kept per god, so a character who turns to another god keeps what the old
// one thinks of them.
const patronSchema = z.object({
  characterId: z.string().trim().min(1).max(80),
  deityId: z.string().trim().max(80),
});

export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = patronSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Say which character and which god." }, { status: 400 });
  }
  const sheet = getSheetById(parsed.data.characterId);
  if (!sheet || sheet.campaignId !== campaignId || sheet.isCompanion || (sheet.userId !== context.user.id && !steersStory(context))) {
    return Response.json({ error: "Character not found." }, { status: 404 });
  }
  const deityId = parsed.data.deityId;
  if (deityId) {
    const deity = getFaction(deityId);
    // One the party has not heard of is refused in the same words to a
    // player, who is not to learn that it is there.
    if (!deity || deity.campaignId !== campaignId || deity.kind !== "deity" || (deity.hidden && !seesGmSide(context))) {
      return Response.json({ error: "That is not one of this world's gods." }, { status: 400 });
    }
    if (deity.hidden) {
      return Response.json({ error: requestT(request)("The party has not heard of {god} yet. Show it to them in Factions first.", { god: deity.name }) }, { status: 409 });
    }
  }
  const party = getParty(campaignId);
  const patrons = { ...party.patrons };
  if (deityId) patrons[sheet.id] = deityId;
  else delete patrons[sheet.id];
  setParty(campaignId, { ...party, patrons });
  publishEphemeral(campaignId, "factions_updated", { at: Date.now() });
  return Response.json({ ok: true, characterId: sheet.id, deityId });
}
