import { publicOrigin } from "@/lib/discord-oauth";
import { authorizationServerMetadata } from "@/lib/agents/oauth-logic";
import { discoveryJson, discoveryPreflight } from "@/lib/agents/oauth-http";

// RFC 8414: how an MCP client signs in here (src/lib/agents/oauth.ts).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return discoveryJson(authorizationServerMetadata(publicOrigin(request)));
}

export const OPTIONS = discoveryPreflight;
