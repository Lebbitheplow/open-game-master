import { publicOrigin } from "@/lib/discord-oauth";
import { protectedResourceMetadata } from "@/lib/agents/oauth-logic";
import { discoveryJson, discoveryPreflight } from "@/lib/agents/oauth-http";

// RFC 9728: where an MCP client signs in to use /api/mcp. The endpoint's
// 401 points at the path form of this document (./api/mcp); a client that
// tries the bare form first finds the same answer here.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return discoveryJson(protectedResourceMetadata(publicOrigin(request)));
}

export const OPTIONS = discoveryPreflight;
