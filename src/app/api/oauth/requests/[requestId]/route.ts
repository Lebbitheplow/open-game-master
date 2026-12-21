import { z } from "zod";
import { currentUser, unauthorized } from "@/lib/auth";
import { publicOrigin } from "@/lib/discord-oauth";
import { AGENT_SCOPES } from "@/lib/agents/grants";
import { authorizationView, decideAuthorization } from "@/lib/agents/oauth";

// The approval page's view of a waiting OAuth sign-in (GET), and the
// player's answer to it (POST). The answer carries the session cookie, so
// it is only taken as JSON from this server's own pages: a form posted from
// another site can send neither the JSON type nor, under SameSite=Lax, the
// cookie, and a request that names another origin is refused outright.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ requestId: string }> };

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(_request: Request, { params }: Params) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  const { requestId } = await params;
  const view = authorizationView(requestId);
  if (!view) {
    return Response.json({ error: "This sign-in has expired. Start it again from the app." }, { status: 404, headers: NO_STORE });
  }
  return Response.json({ request: view }, { headers: NO_STORE });
}

const decisionSchema = z.discriminatedUnion("approve", [
  z.object({ approve: z.literal(false) }),
  z.object({
    approve: z.literal(true),
    scopes: z.array(z.enum(AGENT_SCOPES)).min(1).max(AGENT_SCOPES.length),
    campaignId: z.string().trim().max(64).nullable().optional(),
  }),
]);

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || request.headers.get("host") || "";
    return new URL(origin).host === host || origin === publicOrigin(request);
  } catch {
    return false;
  }
}

export async function POST(request: Request, { params }: Params) {
  if (!(request.headers.get("content-type") ?? "").toLowerCase().includes("application/json") || !sameOrigin(request)) {
    return Response.json({ error: "Answer from this server's own page." }, { status: 403, headers: NO_STORE });
  }
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  const parsed = decisionSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message || "Invalid request." }, { status: 400, headers: NO_STORE });
  }
  const { requestId } = await params;
  const decision = parsed.data.approve
    ? { approve: true as const, scopes: parsed.data.scopes, campaignId: parsed.data.campaignId || null }
    : { approve: false as const };
  const outcome = decideAuthorization(user, requestId, decision, publicOrigin(request));
  if ("error" in outcome) {
    return Response.json({ error: outcome.error }, { status: outcome.status, headers: NO_STORE });
  }
  return Response.json({ redirect: outcome.redirect }, { headers: NO_STORE });
}
