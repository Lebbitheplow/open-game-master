import { z } from "zod";
import { publicOrigin } from "@/lib/discord-oauth";
import { clientCredentials } from "@/lib/agents/oauth-logic";
import { authenticateOAuthClient, exchangeAuthorizationCode, refreshOAuthTokens } from "@/lib/agents/oauth";
import { oauthJson, readForm } from "@/lib/agents/oauth-http";

// The OAuth token endpoint: a code for tokens, or a refresh token for new
// ones (src/lib/agents/oauth.ts).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const grantSchema = z.enum(["authorization_code", "refresh_token"]);

export async function POST(request: Request) {
  const form = await readForm(request);
  const credentials = clientCredentials(request.headers.get("authorization"), form);
  if ("error" in credentials) {
    return oauthJson(credentials, 400);
  }
  const client = authenticateOAuthClient(credentials.clientId, credentials.secret);
  if (!client) {
    return oauthJson(
      { error: "invalid_client", error_description: "This app is unknown here, or its credentials are wrong. Register it again." },
      401,
      { "WWW-Authenticate": 'Basic realm="open-game-master"' },
    );
  }
  const grantType = grantSchema.safeParse(form.get("grant_type"));
  if (!grantType.success) {
    return oauthJson(
      { error: "unsupported_grant_type", error_description: "Use authorization_code or refresh_token." },
      400,
    );
  }
  const outcome =
    grantType.data === "authorization_code"
      ? exchangeAuthorizationCode(client, form, publicOrigin(request))
      : refreshOAuthTokens(client, form);
  if ("status" in outcome) {
    const { status, ...error } = outcome;
    return oauthJson(error, status);
  }
  return oauthJson(outcome);
}
