import { z } from "zod";
import { isErrorResponse, requireVoice } from "@/lib/campaign-api";
import { requestDmTurn } from "@/lib/dm/loop";
import { passTable } from "@/lib/dm/table-wait";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Wait for the table: "go on without me" for this beat. The DM stops
// waiting on this player, and when they were the last one it waits on, the
// held turn runs now (src/lib/dm/table-wait.ts). Nothing is posted to the
// transcript; the pass is a table_pass event every seat and agent reads.
//
// Where every player fields all their characters (issue 1185) each one is a
// seat: `characterId` passes for that one, and without it the pass is for
// every one of the player's still owed. An empty body is the whole player,
// as the banner's Pass and an older agent send it.
const passSchema = z.object({ characterId: z.string().trim().min(1).max(80).optional() });

export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireVoice(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const text = await request.text().catch(() => "");
  let raw: unknown = {};
  try {
    raw = text.trim() ? JSON.parse(text) : {};
  } catch {
    return Response.json({ error: "That pass could not be read." }, { status: 400 });
  }
  const parsed = passSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: "That pass could not be read." }, { status: 400 });
  }
  const result = passTable(campaignId, context.user.id, parsed.data.characterId);
  if (!result.ok) {
    return Response.json({ error: result.error }, { status: result.status });
  }
  if (result.fire) {
    requestDmTurn(campaignId);
  }
  return Response.json({ ok: true, woke: result.fire });
}
