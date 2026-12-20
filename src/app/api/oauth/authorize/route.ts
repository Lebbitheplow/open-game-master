import { publicOrigin } from "@/lib/discord-oauth";
import { judgeAuthorizeRequest, redirectWith } from "@/lib/agents/oauth-logic";
import { getOAuthClient, startAuthorization } from "@/lib/agents/oauth";

// The OAuth authorization endpoint. The request is checked here, held
// under a short id, and the player is sent to the approval page
// (src/app/connect-agent), which asks them to sign in first if they are
// not. A request naming an unknown app or an address it never registered
// is answered here in words and never redirected, so this endpoint cannot
// be used to send anyone to an arbitrary address.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function plainPage(message: string): Response {
  return new Response(`Open Game Master could not start this sign-in.\n\n${message}\n`, {
    status: 400,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

export function GET(request: Request) {
  const origin = publicOrigin(request);
  const query = new URL(request.url).searchParams;
  const client = getOAuthClient(query.get("client_id"));
  const verdict = judgeAuthorizeRequest(query, client, origin);
  if (verdict.kind === "show") {
    return plainPage(verdict.message);
  }
  if (verdict.kind === "redirect") {
    const location = redirectWith(verdict.redirectUri, { ...verdict.error, state: verdict.state, iss: origin });
    return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "no-store" } });
  }
  const requestId = startAuthorization(verdict.params, client!);
  return new Response(null, {
    status: 302,
    // A path, not an address: the player stays on whichever address they
    // reached this server by, where their sign-in cookie is.
    headers: { Location: `/connect-agent/${requestId}`, "Cache-Control": "no-store" },
  });
}
