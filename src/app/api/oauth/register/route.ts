import { parseClientRegistration } from "@/lib/agents/oauth-logic";
import { registerOAuthClient } from "@/lib/agents/oauth";
import { oauthJson } from "@/lib/agents/oauth-http";

// RFC 7591 dynamic registration: an MCP client (a Claude custom connector,
// for one) registers itself before it sends a player to approve it. Open to
// anyone, as the MCP spec expects; registering grants nothing until a
// signed-in player approves the app (src/lib/agents/oauth.ts).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const registration = parseClientRegistration(body);
  if ("error" in registration) {
    return oauthJson(registration, 400);
  }
  const registered = registerOAuthClient(registration);
  if ("error" in registered) {
    return oauthJson(registered, 503, { "Retry-After": "3600" });
  }
  const { client, secret, issuedAt } = registered;
  return oauthJson(
    {
      client_id: client.id,
      client_id_issued_at: issuedAt,
      ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
      client_name: client.name,
      redirect_uris: client.redirectUris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: secret
        ? (body as { token_endpoint_auth_method?: string }).token_endpoint_auth_method
        : "none",
    },
    201,
  );
}
