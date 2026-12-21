import { noteEdit } from "@/lib/db/workshop-coauthors";
import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { insertStoryClock } from "@/lib/db/story-clocks";
import { clockAttachOptions, clockPayload } from "@/lib/db/story-views";
import { publishEphemeral } from "@/lib/events";
import { clockBodySchema } from "@/lib/schemas/story";
import { checkClock } from "@/lib/story/clocks-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Progress clocks (src/lib/story/clocks-logic.ts). GET lists them with what
// each may belong to; POST adds one. The workshop's Storyboard and Factions
// and a campaign's GM panels all read this one route.

export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  return Response.json(clockPayload(context.campaign));
}

export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = clockBodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "That clock could not be read." }, { status: 400 });
  }
  const checked = checkClock(parsed.data);
  if ("error" in checked) {
    return Response.json({ error: checked.error }, { status: 400 });
  }
  const { clock } = checked;
  if (clock.attachKind !== "threat" && !clockAttachOptions(context.campaign)[clock.attachKind].some((entry) => entry.id === clock.attachId)) {
    return Response.json({ error: "What that clock belongs to is not in this campaign. Pick again." }, { status: 400 });
  }
  const created = insertStoryClock(campaignId, clock);
  if ("error" in created) {
    return Response.json({ error: created.error }, { status: 409 });
  }
  publishEphemeral(campaignId, "story_clocks_updated", { at: Date.now() });
  // Who made it, for the first earlier version's line (record-versions.ts).
  noteEdit(campaignId, `clock:${created.id}`, context.user.id);
  return Response.json({ clock: created }, { status: 201 });
}
