import { z } from "zod";
import { compareCampaigns, moveAnswered, moveHello, servedMove } from "@/lib/ops/world-move";
import { WorldArchiveError } from "@/lib/ops/world-archive";
import { requestT } from "@/lib/request-locale";
import { isDeviceWorld } from "@/lib/server-env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const answerSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("done"), device: z.string().max(2000).optional() }),
  z.object({ action: z.literal("release") }),
  // The campaigns the new device already has, before anything is replaced.
  z.object({
    action: z.literal("compare"),
    campaigns: z.array(z.object({ id: z.string().max(100), last: z.string().max(100).nullable() })).max(200),
  }),
]);

// The old device's side of a move to another device
// (src/lib/ops/world-move.ts), asked by the new device's own server. There
// is no login here: the proof only somebody with the code can work out is
// the login, and there is nothing to find unless a move is on.
function served(request: Request) {
  if (!isDeviceWorld()) return { ok: false as const, status: 404, error: requestT(request)("Not found.") };
  return servedMove(request.headers.get("x-move-proof"), request.headers.get("x-move-receiver"));
}

export async function GET(request: Request) {
  const move = served(request);
  if (!move.ok) return Response.json({ error: move.error }, { status: move.status });
  return Response.json(moveHello(move), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const move = served(request);
  if (!move.ok) return Response.json({ error: move.error }, { status: move.status });
  const parsed = answerSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: requestT(request)("Unknown action.") }, { status: 400 });
  if (parsed.data.action === "compare") return Response.json({ standings: compareCampaigns(parsed.data.campaigns) });
  try {
    moveAnswered(move, parsed.data.action, parsed.data.action === "done" ? parsed.data.device : undefined);
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof WorldArchiveError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
