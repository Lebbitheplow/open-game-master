// Answers for the OAuth endpoints (src/app/api/oauth, src/app/.well-known):
// tokens and errors are never cached (RFC 6749 5.1), and the discovery
// documents may be read from any page, since they hold nothing private and
// browser-based MCP clients read them before they sign in.

export function oauthJson(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", Pragma: "no-cache", "X-Content-Type-Options": "nosniff", ...extra },
  });
}

export function discoveryJson(body: unknown): Response {
  return Response.json(body, {
    headers: {
      "Cache-Control": "public, max-age=300",
      // Without a public URL set, the addresses in these documents come
      // from the request's own host headers (publicOrigin), so a shared
      // cache must not hand one host's answer to a request for another.
      Vary: "Host, X-Forwarded-Host, X-Forwarded-Proto",
      "Access-Control-Allow-Origin": "*",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export function discoveryPreflight(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "MCP-Protocol-Version",
      "Access-Control-Max-Age": "600",
    },
  });
}

// The token and revocation endpoints take a form (RFC 6749 4.1.3); a JSON
// body is read too, since some clients send one.
export async function readForm(request: Request): Promise<URLSearchParams> {
  const type = (request.headers.get("content-type") ?? "").toLowerCase();
  if (type.includes("application/json")) {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const form = new URLSearchParams();
    for (const [key, value] of Object.entries(body && typeof body === "object" ? body : {})) {
      if (typeof value === "string") form.set(key, value);
    }
    return form;
  }
  return new URLSearchParams(await request.text().catch(() => ""));
}
