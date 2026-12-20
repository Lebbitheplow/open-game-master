import { z } from "zod";
import { parseClientRegistration } from "@/lib/agents/oauth-logic";
import { registerOAuthClient, registrationAllowed } from "@/lib/agents/oauth";
import { clientIp } from "@/lib/login-throttle";
import { oauthJson } from "@/lib/agents/oauth-http";

// RFC 7591 dynamic registration: an MCP client (a Claude custom connector,
// for one) registers itself before it sends a player to approve it. Open to
// anyone, as the MCP spec expects; registering grants nothing until a
// signed-in player approves the app (src/lib/agents/oauth.ts).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The shape of RFC 7591's metadata that this server reads; the rest of what
// a client sends is kept for parseClientRegistration to ignore, as the RFC
// allows. The values themselves are judged there.
const registrationSchema = z
  .object({
    redirect_uris: z.array(z.string().max(2000)).max(20),
    client_name: z.string().max(500).optional(),
    grant_types: z.array(z.string().max(100)).max(10).optional(),
    response_types: z.array(z.string().max(100)).max(10).optional(),
    token_endpoint_auth_method: z.string().max(100).optional(),
  })
  .passthrough();

export async function POST(request: Request) {
  if (!registrationAllowed(clientIp(request))) {
    return oauthJson(
      { error: "temporarily_unavailable", error_description: "Too many apps registered from this address. Try again in an hour." },
      429,
      { "Retry-After": "3600" },
    );
  }
  const parsed = registrationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return oauthJson(
      { error: "invalid_client_metadata", error_description: "Send the client's metadata as JSON, with its redirect_uris." },
      400,
    );
  }
  const body = parsed.data;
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
        ? body.token_endpoint_auth_method
        : "none",
    },
    201,
  );
}
