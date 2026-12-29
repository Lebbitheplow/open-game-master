import { z } from "zod";
import { isErrorResponse, requireMember, steersStory } from "@/lib/campaign-api";
import { getSheetById, getSheetForUser } from "@/lib/db/sheets";
import { PET_NAME_MAX } from "@/lib/dm/pet-name-logic";
import { renameCreature } from "@/lib/dm/pet-name";
import { localeFromAcceptLanguage } from "@/lib/rulebook/book";
import { translate } from "@/lib/messages-logic";
import { requestProblem } from "@/lib/schemas/request-problem-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const renameSchema = z.object({
  // The owner; the caller's own hero when left out.
  characterId: z.string().trim().max(80).optional(),
  // The pet by the name it has, or a creature the owner's spell made by its
  // sheet's id.
  creature: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(PET_NAME_MAX),
});

// A player names the creature bound to them: a familiar, a companion, a
// drake, a steed (src/lib/dm/pet-name.ts). Whoever runs the story may do it
// for any of the party.
export async function PATCH(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = (key: string, vars?: Record<string, string | number>) => translate(localeFromAcceptLanguage(request.headers.get("accept-language")), key, vars);
  const body: unknown = await request.json().catch(() => ({}));
  const parsed = renameSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: requestProblem(parsed.error, body, t, t("Invalid sheet update.")) }, { status: 400 });
  }
  const { characterId, creature, name } = parsed.data;
  const owner = characterId ? getSheetById(characterId) : getSheetForUser(campaignId, context.user.id);
  if (!owner || owner.campaignId !== campaignId || (owner.userId !== context.user.id && !steersStory(context))) {
    return Response.json({ error: t("That is not one of your characters.") }, { status: 404 });
  }
  const renamed = renameCreature(context.campaign, owner, creature, name);
  return "error" in renamed ? Response.json({ error: renamed.error }, { status: 409 }) : Response.json(renamed);
}
