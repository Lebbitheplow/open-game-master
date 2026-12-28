import { z } from "zod";
import { isErrorResponse, requirePrepAuthority } from "@/lib/campaign-api";
import { companySources, fillFromFaction } from "@/lib/dm/company-fill";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// "Fill from faction" on a prepared fight (src/lib/dm/company-fill.ts). GET
// lists the factions and cultures that have a usual company, so the form
// offers the button only when one does. POST answers the roster one of them
// fields against this table's party and writes nothing: the form keeps it,
// and the fight is saved as any other.
const bodySchema = z.object({ ref: z.string().trim().min(1).max(120) });

export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requirePrepAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  return Response.json({ sources: companySources(campaignId) });
}

export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requirePrepAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: t("Say which faction or culture to fill the fight from.") }, { status: 400 });
  }
  const roster = fillFromFaction(context.campaign, parsed.data.ref);
  if ("refused" in roster) {
    return roster.refused === "none"
      ? Response.json({ error: t("That faction or culture lists no usual company.") }, { status: 404 })
      : Response.json({ error: t("None of that company's creatures can be found at this table any more.") }, { status: 409 });
  }
  return Response.json({ roster });
}
