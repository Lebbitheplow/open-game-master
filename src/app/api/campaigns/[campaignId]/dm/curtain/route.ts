import { z } from "zod";
import { isErrorResponse, requireDm } from "@/lib/campaign-api";
import { setCurtain } from "@/lib/dm/table-curtain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The GM lowers or raises the standby screen (src/lib/dm/table-curtain.ts).
// It plays nothing and moves nothing, so a table break does not stop it: a
// break is just when a GM wants to set up the next scene.

const bodySchema = z.object({ down: z.boolean() });

export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireDm(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Say whether the standby screen goes down or up." }, { status: 400 });
  }
  const curtain = setCurtain(campaignId, parsed.data.down, context.user.username);
  return Response.json({ ok: true, curtain });
}
