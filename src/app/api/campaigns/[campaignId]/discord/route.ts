import { z } from "zod";
import { isErrorResponse, requireMember, requireStoryAuthority, steersStory } from "@/lib/campaign-api";
import { getDiscordLink, recordDiscordPost, setDiscordWebhook } from "@/lib/db/discord";
import { isAgentRequest } from "@/lib/dm/agent-turn";
import { checkWebhook, postToDiscord } from "@/lib/discord/discord";
import { helloPayload, parseWebhookUrl } from "@/lib/discord/discord-logic";
import { isPlaytest, isWorkshop } from "@/lib/workshop/kind";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The campaign's Discord channel (docs/sharing.md). Whoever may change the
// campaign's settings (story authority, as the settings route) pastes the
// channel's webhook, tests it or removes it; every member may ask whether
// there is one, so the share dialog can offer "Send to our Discord". The
// webhook address is answered to nobody: it is a password to the channel.

const NOT_HERE = "Only a campaign posts to Discord, not a workshop or a test fight.";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const prep = isWorkshop(context.campaign) || isPlaytest(context.campaign);
  const link = prep ? null : getDiscordLink(campaignId);
  if (prep || !steersStory(context)) {
    return Response.json({ connected: Boolean(link) });
  }
  return Response.json({ connected: Boolean(link), canManage: true, ...(link?.lastPost ? { lastPost: link.lastPost } : {}) });
}

// null or "" removes the channel. The address must be a Discord webhook
// (parseWebhookUrl, the guard on where the server will ever post) that
// Discord says exists.
const putSchema = z.object({ webhookUrl: z.string().max(600).nullable() });

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  if (isAgentRequest(request)) {
    return Response.json({ error: "Only a person at the table can change the campaign's Discord channel." }, { status: 403 });
  }
  if (isWorkshop(context.campaign) || isPlaytest(context.campaign)) {
    return Response.json({ error: NOT_HERE }, { status: 400 });
  }
  const parsed = putSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Paste the channel's webhook address, or nothing to remove it." }, { status: 400 });
  }
  const raw = parsed.data.webhookUrl?.trim() ?? "";
  if (!raw) {
    setDiscordWebhook(campaignId, null);
    return Response.json({ connected: false, canManage: true });
  }
  const webhook = parseWebhookUrl(raw);
  if (!webhook.ok) {
    return Response.json({ error: webhook.error }, { status: 400 });
  }
  const checked = await checkWebhook(webhook.url);
  if (!checked.ok) {
    return Response.json({ error: checked.error }, { status: 400 });
  }
  setDiscordWebhook(campaignId, webhook.url);
  return Response.json({ connected: true, canManage: true });
}

const postSchema = z.object({ action: z.literal("test") });

// The settings row's Test: a hello in the channel, so the GM sees where the
// recaps will land before a session ends.
export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  if (isAgentRequest(request)) {
    return Response.json({ error: "Only a person at the table can post to the campaign's Discord." }, { status: 403 });
  }
  if (isWorkshop(context.campaign) || isPlaytest(context.campaign)) {
    return Response.json({ error: NOT_HERE }, { status: 400 });
  }
  const parsed = postSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "The only thing to do here is send a test post." }, { status: 400 });
  }
  const link = getDiscordLink(campaignId);
  if (!link) {
    return Response.json({ error: "This campaign has no Discord channel yet. Paste its webhook first." }, { status: 409 });
  }
  const sent = await postToDiscord(link.webhookUrl, helloPayload(context.campaign.title));
  const lastPost = { at: new Date().toISOString(), ok: sent.ok, kind: "test" as const, ...(sent.ok ? {} : { error: sent.error }) };
  recordDiscordPost(campaignId, link.webhookUrl, lastPost);
  if (!sent.ok) {
    return Response.json({ error: sent.error, lastPost }, { status: 502 });
  }
  return Response.json({ ok: true, lastPost });
}
