import { currentUser, unauthorized } from "@/lib/auth";
import { getWorkshopForEditor } from "@/lib/db/workshops";
import { requestT } from "@/lib/request-locale";
import { simulateWorkshopFight } from "@/lib/workshop/fight-sim";
import { testFightBodySchema } from "@/lib/workshop/test-fight-schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The Test fight sheet's numbers (src/lib/workshop/fight-sim.ts): a
// prepared fight, or one creature from the bestiary, played out a few
// hundred times by the rules against the party the sheet has picked, from
// the moment it has picked. Nothing is stored and no table is made, so it
// asks only that the workshop is the caller's.

export async function POST(request: Request, { params }: { params: Promise<{ workshopId: string }> }) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  const { workshopId } = await params;
  const workshop = getWorkshopForEditor(workshopId, user.id);
  if (!workshop) {
    return Response.json({ error: "Workshop not found." }, { status: 404 });
  }
  const parsed = testFightBodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Pick a fight and who fights it." }, { status: 400 });
  }
  const { templateId, creature, party, condition } = parsed.data;
  const outcome = simulateWorkshopFight({
    workshop,
    // The asker's own library, which the sheet offers heroes and allies
    // from. The foes are read through the workshop's authors
    // (spellAuthorsFor(workshop)), its owner's shelf, for a co-author too.
    userId: user.id,
    fight: creature ? { creature } : { templateId: templateId ?? "" },
    party: party ?? { kind: "stand-ins" },
    condition: condition ?? "fresh",
    t: requestT(request),
  });
  if (!outcome.ok) {
    return Response.json({ error: outcome.error }, { status: outcome.status });
  }
  return Response.json(outcome.result);
}
