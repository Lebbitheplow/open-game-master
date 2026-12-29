import { isErrorResponse, requireMember, requireStoryAuthority, steersStory } from "@/lib/campaign-api";
import { insertQuest, listQuests } from "@/lib/db/quests";
import { normalizeObjectives, normalizeQuestStatus, questsVisibleTo } from "@/lib/dm/quest-logic";
import { questForView } from "@/lib/dm/quest-reward";
import { promisedAgain, readReward } from "@/lib/dm/quest-reward-logic";
import { publishEphemeral } from "@/lib/events";
import { requestT } from "@/lib/request-locale";
import { questBodySchema } from "@/lib/schemas/quest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The quest log (docs/vtt-parity-implementation-plan.md section 5.7).
// Everyone reads the party's; whoever steers the story writes.
export async function GET(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  return Response.json({ quests: questsVisibleTo(listQuests(campaignId), steersStory(context)).map(questForView) });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = questBodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Invalid quest." }, { status: 400 });
  }
  const raw = parsed.data;
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  if (!title) {
    return Response.json({ error: "A quest needs a title." }, { status: 400 });
  }
  const promise = raw.reward?.trim() ? readReward(raw.reward) : null;
  if (raw.reward?.trim() && !promise) {
    return Response.json({ error: requestT(request)("Write the pay as an amount of coin, like \"50 gp each from Mira\".") }, { status: 400 });
  }
  const quest = insertQuest({
    campaignId,
    title,
    objectives: normalizeObjectives(raw.objectives),
    status: normalizeQuestStatus(raw.status),
    visibility: raw.visibility === "dm" ? "dm" : "party",
    source: "dm",
    reward: promise ? promisedAgain(null, promise) : null,
  });
  publishEphemeral(campaignId, "quests_updated", { at: Date.now() });
  return Response.json({ quest: questForView(quest) });
}
