import { requestT } from "@/lib/request-locale";
import { z } from "zod";
import { isErrorResponse, requirePrepAuthority } from "@/lib/campaign-api";
import { getEncounterTemplate } from "@/lib/db/encounter-templates";
import { TEMPLATE_NAME_MAX } from "@/lib/dm/encounter-template-logic";
import { templateDifficulty } from "@/lib/dm/encounter-templates";
import { keepFit, proposeFit } from "@/lib/dm/fit-encounter";
import { FIT_WANTS } from "@/lib/workshop/fit-fight-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A prepared fight fitted to another party (src/lib/dm/fit-encounter.ts).
// Without a name it answers with the roster it would be and writes nothing;
// with one it keeps that roster as a fight of its own beside the first.
const bodySchema = z.object({
  size: z.number().int().min(1).max(8),
  level: z.number().int().min(1).max(20),
  want: z.enum(FIT_WANTS),
  keepAs: z.string().trim().min(1).max(TEMPLATE_NAME_MAX).optional(),
});

export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string; templateId: string }> }) {
  const { campaignId, templateId } = await params;
  const context = await requirePrepAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const template = getEncounterTemplate(templateId);
  if (!template || template.campaignId !== campaignId) {
    return Response.json({ error: "No such prepared encounter." }, { status: 404 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Say how many heroes, their level and how hard the fight should be." }, { status: 400 });
  }
  const { size, level, want, keepAs } = parsed.data;
  const levels = Array.from({ length: size }, () => level);
  if (!keepAs) {
    const proposal = proposeFit(context.campaign, template, levels, want);
    return "error" in proposal ? Response.json(proposal, { status: 409 }) : Response.json({ proposal });
  }
  const kept = keepFit(context.campaign, context.user.id, template, levels, want, keepAs);
  if ("error" in kept) {
    return Response.json(kept, { status: 409 });
  }
  return Response.json({ template: { ...kept, readout: templateDifficulty(context.campaign, kept.enemies, kept.extras, requestT(request)) } }, { status: 201 });
}
