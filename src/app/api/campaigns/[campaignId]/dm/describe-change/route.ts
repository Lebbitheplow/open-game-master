import { z } from "zod";
import { isErrorResponse, requireDm } from "@/lib/campaign-api";
import { checkMonsterDraft } from "@/lib/bestiary/monster-draft";
import { describeChange } from "@/lib/dm/describe-change";
import { HOMEBREW_NAME_MAX } from "@/lib/schemas/homebrew";
import { DESCRIBE_MAX } from "@/lib/workshop/describe-change-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A change to a creature, an item or a spell asked for in words, answered
// with suggestions to tick. Nothing is written here.
const bodySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("monster"), asked: z.string().trim().min(1).max(DESCRIBE_MAX), draft: z.unknown() }),
  z.object({
    kind: z.enum(["item", "spell"]),
    asked: z.string().trim().min(1).max(DESCRIBE_MAX),
    name: z.string().trim().max(HOMEBREW_NAME_MAX).default(""),
    data: z.record(z.string(), z.unknown()),
  }),
]);

export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireDm(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Say what should change." }, { status: 400 });
  }
  const body = parsed.data;
  if (body.kind === "monster") {
    const checked = checkMonsterDraft(body.draft);
    if ("error" in checked) {
      return Response.json({ error: checked.error }, { status: 400 });
    }
    const outcome = await describeChange(context.campaign, { kind: "monster", draft: checked.draft }, body.asked);
    return "error" in outcome ? Response.json(outcome, { status: 502 }) : Response.json(outcome);
  }
  const outcome = await describeChange(context.campaign, { kind: body.kind, name: body.name, data: body.data }, body.asked);
  return "error" in outcome ? Response.json(outcome, { status: 502 }) : Response.json(outcome);
}
