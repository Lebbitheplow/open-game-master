import { clientCredentials } from "@/lib/agents/oauth-logic";
import { authenticateOAuthClient, revokeOAuthToken } from "@/lib/agents/oauth";
import { oauthJson, readForm } from "@/lib/agents/oauth-http";

// RFC 7009: an app signing out ends its connection, as Revoke in Settings
// does. The answer is 200 whether or not the token was the app's.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const form = await readForm(request);
  const credentials = clientCredentials(request.headers.get("authorization"), form);
  if ("error" in credentials) {
    return oauthJson(credentials, 400);
  }
  const client = authenticateOAuthClient(credentials.clientId, credentials.secret);
  if (!client) {
    return oauthJson({ error: "invalid_client", error_description: "This app is unknown here, or its credentials are wrong." }, 401);
  }
  revokeOAuthToken(client, form.get("token") ?? "");
  return new Response(null, { status: 200, headers: { "Cache-Control": "no-store" } });
}
