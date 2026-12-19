import { z } from "zod";
import { isErrorResponse, requireAdmin } from "@/lib/admin-api";
import { comfySharing } from "@/lib/comfy-beside-storyteller";
import { comfyStatus, resolveComfyUrl } from "@/lib/comfyui";
import { storytellerHost } from "@/lib/gpu-share";
import { configuredDefaultStorySettings } from "@/lib/runtime-defaults";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const asks = z.object({
  url: z.string().trim().max(500).default(""),
  // The storyteller as the form asking has it, saved or not: its provider
  // and, for a server at an address, the address. Left out, or left blank,
  // the server's saved storyteller stands.
  storyteller: z.object({ provider: z.string().trim().max(20).default(""), baseUrl: z.string().trim().max(500).default("") }).optional(),
});

// Reachability + checkpoint list for the Images panel's ComfyUI backend, and
// how the storyteller stands to this ComfyUI (`sharing`,
// src/lib/gpu-share-logic.ts): the panel says so where one graphics card
// holds both (issue 1403).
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
  const { url, storyteller } = asked.data;
  const status = await comfyStatus(url);
  const saved = configuredDefaultStorySettings();
  const host = storytellerHost({
    provider: storyteller?.provider || saved.textProvider,
    baseUrl: storyteller?.baseUrl || saved.customBaseUrl,
  });
  const resolved = resolveComfyUrl(url);
  return Response.json({ ...status, url: resolved, sharing: comfySharing(resolved, status.device, host) });
}
