import { isErrorResponse, requireStoryAuthority, seesGmSide } from "@/lib/campaign-api";
import { getCampaignById } from "@/lib/db/campaigns";
import { deleteQuest, getQuest, updateQuest } from "@/lib/db/quests";
import { editQuest } from "@/lib/db/quest-arc";
import { normalizeObjectives, normalizeQuestStatus, questsVisibleTo, QUEST_STATUSES, type QuestStatus } from "@/lib/dm/quest-logic";
import { payQuestReward, questForView } from "@/lib/dm/quest-reward";
import { promisedAgain, readReward } from "@/lib/dm/quest-reward-logic";
import { publishEphemeral } from "@/lib/events";
import { requestT } from "@/lib/request-locale";
import { questBodySchema } from "@/lib/schemas/quest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function requireQuest(campaignId: string, questId: string) {
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const quest = getQuest(questId);
  // A quest this seat is not shown is answered as if there were none: a lead
  // who plays unspoiled is told of no hidden one (issue 1688).
  if (!quest || quest.campaignId !== campaignId || !questsVisibleTo([quest], seesGmSide(context)).length) {
    return Response.json({ error: "Quest not found." }, { status: 404 });
  }
  return quest;
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ campaignId: string; questId: string }> },
) {
  const { campaignId, questId } = await params;
  const quest = await requireQuest(campaignId, questId);
  if (quest instanceof Response) {
    return quest;
  }
  const parsed = questBodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Invalid quest." }, { status: 400 });
  }
  const raw = parsed.data;
  const patch: Parameters<typeof updateQuest>[1] = {};
  if (typeof raw.title === "string" && raw.title.trim()) {
    patch.title = raw.title;
  }
  if (raw.objectives !== undefined) {
    patch.objectives = normalizeObjectives(raw.objectives, quest.objectives);
  }
  if (QUEST_STATUSES.includes(raw.status as QuestStatus)) {
    patch.status = normalizeQuestStatus(raw.status);
  }
  if (raw.visibility === "dm" || raw.visibility === "party") {
    patch.visibility = raw.visibility;
  }
  if (raw.reward?.trim()) {
    const promise = readReward(raw.reward);
    if (!promise) {
      return Response.json({ error: requestT(request)("Write the pay as an amount of coin, like \"50 gp each from Mira\".") }, { status: 400 });
    }
    patch.reward = promisedAgain(quest.reward, promise);
  }
  const edited = editQuest(questId, patch);
  const campaign = raw.pay ? getCampaignById(campaignId) : null;
  if (campaign) {
    payQuestReward(campaign, questId);
  }
  const updated = campaign ? getQuest(questId) : edited;
  publishEphemeral(campaignId, "quests_updated", { at: Date.now() });
  return Response.json({ quest: updated ? questForView(updated) : null });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ campaignId: string; questId: string }> },
) {
  const { campaignId, questId } = await params;
  const quest = await requireQuest(campaignId, questId);
  if (quest instanceof Response) {
    return quest;
  }
  // A quest from the story comes back with the next write of the arc it
  // mirrors; it is settled, not taken off (the panel offers no remove). One
  // whose thread has left the arc answers to nothing and can go.
  if (quest.source === "arc" && quest.sourceRef) {
    return Response.json({ error: "This quest comes from the story. Mark it done or failed instead." }, { status: 409 });
  }
  deleteQuest(questId);
  publishEphemeral(campaignId, "quests_updated", { at: Date.now() });
  return Response.json({ ok: true });
}
