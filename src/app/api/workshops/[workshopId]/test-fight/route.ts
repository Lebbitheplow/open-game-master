import { currentUser, unauthorized } from "@/lib/auth";
import { testFightsOf } from "@/lib/db/test-fights";
import { getWorkshopForEditor } from "@/lib/db/workshops";
import { canCreateCampaigns, TEST_FIGHT_REFUSED } from "@/lib/shared-host";
import { standInClasses } from "@/lib/workshop/stand-ins";
import { testFightBodySchema } from "@/lib/workshop/test-fight-schema";
import { endTestFights, openTestFight, testFightReadiness } from "@/lib/workshop/test-fight";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A workshop's test fight (issue 553, src/lib/workshop/test-fight.ts): what
// the Test fight sheet reads before it offers the button (whether an AI DM
// is there to run one, the stand-in party, the test already open), starting
// one, by the AI DM or by its author, and ending it. The body
// (test-fight-schema.ts) names a prepared fight or one bestiary creature,
// and the moment the party starts at.

async function resolve(workshopId: string) {
  const user = await currentUser();
  if (!user) {
    return { error: unauthorized() };
  }
  const workshop = getWorkshopForEditor(workshopId, user.id);
  if (!workshop) {
    return { error: Response.json({ error: "Workshop not found." }, { status: 404 }) };
  }
  return { user, workshop };
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ workshopId: string }> },
) {
  const { workshopId } = await params;
  const resolved = await resolve(workshopId);
  if (resolved.error) {
    return resolved.error;
  }
  const { user, workshop } = resolved;
  const readiness = await testFightReadiness(workshop);
  const party = workshop.gameSettings.targetParty;
  return Response.json({
    ready: readiness.ready,
    reason: readiness.reason,
    // Said before the button, so the sheet never offers a start it refuses.
    refused: canCreateCampaigns(user) ? "" : TEST_FIGHT_REFUSED,
    standIns: { size: party.size, level: party.level, classes: standInClasses(party.size) },
    open: testFightsOf(workshop.id, user.id)[0] ?? null,
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ workshopId: string }> },
) {
  const { workshopId } = await params;
  const resolved = await resolve(workshopId);
  if (resolved.error) {
    return resolved.error;
  }
  if (!canCreateCampaigns(resolved.user)) {
    return Response.json({ error: TEST_FIGHT_REFUSED }, { status: 403 });
  }
  const parsed = testFightBodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Pick a fight and who fights it." }, { status: 400 });
  }
  const runner = parsed.data.runner ?? ((await testFightReadiness(resolved.workshop)).ready ? "ai" : "person");
  const outcome = await openTestFight({
    workshop: resolved.workshop,
    userId: resolved.user.id,
    fight: parsed.data.creature ? { creature: parsed.data.creature } : { templateId: parsed.data.templateId ?? "" },
    party: parsed.data.party,
    condition: parsed.data.condition ?? "fresh",
    runner,
  });
  if (!outcome.ok) {
    return Response.json({ error: outcome.error }, { status: outcome.status });
  }
  // `mapError`: the fight's saved map could not be laid (the table says so too).
  return Response.json({ ok: true, campaignId: outcome.campaignId, ...(outcome.mapError ? { mapError: outcome.mapError } : {}) });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ workshopId: string }> },
) {
  const { workshopId } = await params;
  const resolved = await resolve(workshopId);
  if (resolved.error) {
    return resolved.error;
  }
  return Response.json({ ok: true, ended: endTestFights(resolved.workshop.id, resolved.user.id) });
}
