import { moveStream, servedMove } from "@/lib/ops/world-move";
import { WorldArchiveError } from "@/lib/ops/world-archive";
import { requestT } from "@/lib/request-locale";
import { isDeviceWorld } from "@/lib/server-env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The packed world, sealed, from frame ?from= to the end; a dropped
// connection asks again from the frame it was missing. Who may ask is
// decided as in ../route.ts.
export async function GET(request: Request) {
  if (!isDeviceWorld()) return Response.json({ error: requestT(request)("Not found.") }, { status: 404 });
  const receiver = request.headers.get("x-move-receiver") ?? "";
  const move = servedMove(request.headers.get("x-move-proof"), receiver);
  if (!move.ok) return Response.json({ error: move.error }, { status: move.status });
  const from = Number(new URL(request.url).searchParams.get("from") ?? "0");
  try {
    const { body, length } = await moveStream(move, receiver, from);
    return new Response(body, {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(length),
        // No proxy on the way keeps a copy or repacks it.
        "Cache-Control": "no-store, no-transform",
      },
    });
  } catch (error) {
    if (error instanceof WorldArchiveError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
