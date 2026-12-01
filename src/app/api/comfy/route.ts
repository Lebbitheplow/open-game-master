import { z } from "zod";
import { isErrorResponse, requireAdmin } from "@/lib/admin-api";
import { comfyStatus, resolveComfyUrl } from "@/lib/comfyui";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const asks = z.object({ url: z.string().trim().max(500).default("") });

// Reachability + checkpoint list for the Images panel's ComfyUI backend.
// Admin only: the caller supplies the URL the server will fetch, which in a
// player's hands is a free port scanner against the host's network.
export async function POST(request: Request) {
  const admin = await requireAdmin();
  if (isErrorResponse(admin)) {
    return admin;
  }
  const asked = asks.safeParse(await request.json().catch(() => ({})));
  if (!asked.success) {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const { url } = asked.data;
  return Response.json({ ...(await comfyStatus(url)), url: resolveComfyUrl(url) });
}
