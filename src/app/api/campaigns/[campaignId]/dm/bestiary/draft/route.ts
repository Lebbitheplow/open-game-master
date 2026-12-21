import { z } from "zod";
import { isErrorResponse, requireDm } from "@/lib/campaign-api";
import { aiDraft, rollDraft } from "@/lib/bestiary/creature-draft";
import { DRAFT_ROLES, ENVIRONMENTS, IDEA_MAX } from "@/lib/bestiary/creature-draft-logic";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A creature drafted from a line or two at a rating (the Create chooser's
// "Draft" way for creatures): the model picks from the bestiary's catalogue
// and code sets every number, or with mode "roll" the catalogue is rolled,
// which needs no model. Nothing is written here: the draft opens in the
// editor unsaved, as a copy of a book creature does.
const bodySchema = z.object({
  mode: z.enum(["ai", "roll"]),
  idea: z.string().trim().max(IDEA_MAX).default(""),
  cr: z.number().min(0).max(30),
  role: z.enum(DRAFT_ROLES).default("standard"),
  environment: z.enum(ENVIRONMENTS).default("any"),
  // Another roll of the same picks ("Roll again"); absent, the first.
  seed: z.string().trim().max(40).optional(),
});

export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireDm(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: t("Pick a challenge rating, and say in a line or two what the creature is.") }, { status: 400 });
  }
  const { mode, seed, ...input } = parsed.data;
  if (mode === "roll") {
    return Response.json(rollDraft(input, seed ?? "first"));
  }
  const outcome = await aiDraft(context.campaign, input);
  return "error" in outcome ? Response.json({ error: t(outcome.error) }, { status: 502 }) : Response.json(outcome);
}
