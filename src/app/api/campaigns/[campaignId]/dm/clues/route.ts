import { noteEdit } from "@/lib/db/workshop-coauthors";
import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { insertStoryClue, listRevelations } from "@/lib/db/story-clues";
import { clueTargetsFor, cluePayload, resolveClueTarget } from "@/lib/db/story-views";
import { publishEphemeral } from "@/lib/events";
import { clueBodySchema } from "@/lib/schemas/story";
import { checkClue } from "@/lib/story/clues-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Secrets and clues (src/lib/story/clues-logic.ts). GET returns every
// revelation with its clue counts, the clues, the board's warnings and what a
// clue may be found with; POST adds a clue. The same route serves a
// workshop's Storyboard (prep) and a campaign's GM panel (play), because a
// workshop is a campaign row of its own kind.

export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  return Response.json(cluePayload(context.campaign));
}

export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = clueBodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "That clue could not be read." }, { status: 400 });
  }
  const checked = checkClue(parsed.data);
  if ("error" in checked) {
    return Response.json({ error: checked.error }, { status: 400 });
  }
  // A clue points at a revelation this campaign holds, or at none yet (the
  // board's orphan warning names it); never at another campaign's card.
  const revelationId = listRevelations(campaignId).some((entry) => entry.id === checked.clue.revelationId) ? checked.clue.revelationId : "";
  const created = insertStoryClue(campaignId, {
    ...checked.clue,
    revelationId,
    target: resolveClueTarget(clueTargetsFor(context.campaign), parsed.data.target),
  });
  if ("error" in created) {
    return Response.json({ error: created.error }, { status: 409 });
  }
  publishEphemeral(campaignId, "story_clues_updated", { at: Date.now() });
  // Who wrote it, for the first earlier version's line (record-versions.ts).
  noteEdit(campaignId, `clue:${created.id}`, context.user.id);
  return Response.json({ clue: created }, { status: 201 });
}
