import { z } from "zod";
import { isErrorResponse, requireMember, requireStoryAuthority, steersStory } from "@/lib/campaign-api";
import { getDiscordLink, recordDiscordPost, setDiscordWebhook } from "@/lib/db/discord";
import { isAgentRequest } from "@/lib/dm/agent-turn";
import { checkWebhook, postToDiscord } from "@/lib/discord/discord";
import { helloPayload, maskWebhook, parseWebhookUrl } from "@/lib/discord/discord-logic";
import { webhookGone } from "@/lib/discord/recap-post";
import { campaignSeats } from "@/lib/db/campaigns";
import { hasHumanDm } from "@/lib/dm/viewer";
import { isPlaytest, isWorkshop } from "@/lib/workshop/kind";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The campaign's Discord channel (docs/sharing.md). Whoever may change the
// campaign's settings (story authority, as the settings route) pastes the
// channel's webhook, tests it or removes it; every member may ask whether
// there is one, so the share dialog can offer "Send to our Discord". The
// webhook address is answered to nobody: it is a password to the channel.
// Whoever manages it is shown it masked (the last digits of its id, never
// its token) with the name Discord gives it, and whether Discord has said
// it is gone.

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
    // A webhook Discord no longer knows offers nobody "Send to our Discord".
    return Response.json({ connected: Boolean(link && !link.gone) });
  }
  return Response.json({
    connected: Boolean(link),
    canManage: true,
    // A person runs this table: each recap waits for them to post it.
    reviewFirst: hasHumanDm(campaignSeats(context.campaign)),
    ...(link
      ? { masked: maskWebhook(link.webhookUrl), ...(link.name ? { name: link.name } : {}), ...(link.gone ? { gone: true } : {}) }
      : {}),
    ...(link?.lastPost ? { lastPost: link.lastPost } : {}),
  });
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
  setDiscordWebhook(campaignId, webhook.url, checked.name);
  return Response.json({ connected: true, canManage: true, masked: maskWebhook(webhook.url), ...(checked.name ? { name: checked.name } : {}) });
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
    if (sent.gone) {
      webhookGone(context.campaign, link.webhookUrl, null);
    }
    return Response.json({ error: sent.error, lastPost, ...(sent.gone ? { gone: true } : {}) }, { status: 502 });
  }
  return Response.json({ ok: true, lastPost });
}
