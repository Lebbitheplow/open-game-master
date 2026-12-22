import { z } from "zod";
import { currentUser, unauthorized } from "@/lib/auth";
import { getWorkshopForEditor } from "@/lib/db/workshops";
import { stepClaim, workshopClaims } from "@/lib/workshop/editing-claims";
import { CLAIM_KINDS, claimKey } from "@/lib/workshop/editing-claims-logic";
import { lastEdit } from "@/lib/db/workshop-coauthors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Turn-taking on a shared workshop's entries (src/lib/workshop/
// editing-claims-logic.ts): an editor opening an entry asks for it ("open"),
// keeps it while open ("beat"), lets it go ("close"), or takes it from
// whoever has it ("take"). The answer says who holds it now and whether
// that is the caller. GET lists every entry someone holds.
const bodySchema = z.object({
  kind: z.enum(CLAIM_KINDS),
  recordId: z.string().trim().min(1).max(120),
  action: z.enum(["open", "beat", "close", "take"]),
});

async function resolve(workshopId: string) {
  const user = await currentUser();
  if (!user) return { error: unauthorized() };
  const workshop = getWorkshopForEditor(workshopId, user.id);
  if (!workshop) return { error: Response.json({ error: "Workshop not found." }, { status: 404 }) };
  return { user, workshop };
}

export async function GET(_request: Request, { params }: { params: Promise<{ workshopId: string }> }) {
  const { workshopId } = await params;
  const resolved = await resolve(workshopId);
  if (resolved.error) return resolved.error;
  return Response.json({ claims: workshopClaims(resolved.workshop.id) });
}

export async function POST(request: Request, { params }: { params: Promise<{ workshopId: string }> }) {
  const { workshopId } = await params;
  const resolved = await resolve(workshopId);
  if (resolved.error) return resolved.error;
  // A beacon sent as the page closes arrives as text.
  const raw = await request.text().catch(() => "");
  let body: unknown = {};
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch {
    body = {};
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Say which entry, and whether you open, keep, close or take it." }, { status: 400 });
  }
  const { kind, recordId, action } = parsed.data;
  const { user, workshop } = resolved;
  const step = stepClaim(workshop.id, kind, recordId, { userId: user.id, name: user.username }, action);
  // Opening also says when the record was last saved, and by whom: the
  // editor sends that time back with its save as `base`, so a save over a
  // newer one by someone else is refused (src/lib/workshop/record-guard.ts).
  const last = action === "open" ? lastEdit(workshop.id, claimKey(kind, recordId)) : null;
  const saved = action === "open" ? { saved: last ? { name: last.username, at: last.at } : null } : {};
  return Response.json({ ...step, mine: step.holder?.userId === user.id, ...saved });
}
