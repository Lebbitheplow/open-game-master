import { z } from "zod";
import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { isAgentRequest } from "@/lib/dm/agent-turn";
import { ensureDiscordRecapPosts, recapPostView, send } from "@/lib/discord/recap-post";
import { isPlaytest, isWorkshop } from "@/lib/workshop/kind";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One session's recap in the campaign's Discord channel
// (src/lib/discord/recap-post.ts), for whoever runs the story: where its
// post stands, and the one button that posts it, updates the post after an
// edit, or sends it again. Nothing here carries the webhook's address.

type Params = { params: Promise<{ campaignId: string; number: string }> };

function sessionNumber(raw: string): number | null {
  const number = Number(raw);
  return Number.isInteger(number) && number > 0 && number < 100_000 ? number : null;
}

declare global {
  var __odmDiscordRecapPressing: Set<string> | undefined;
}

export async function GET(_request: Request, { params }: Params) {
  const { campaignId, number: raw } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const number = sessionNumber(raw);
  if (!number) {
    return Response.json({ error: "No such session." }, { status: 404 });
  }
  if (isWorkshop(context.campaign) || isPlaytest(context.campaign)) {
    return Response.json({ post: null });
  }
  return Response.json({ post: recapPostView(context.campaign, number) });
}

const postSchema = z.object({ action: z.literal("post") });

export async function POST(request: Request, { params }: Params) {
  const { campaignId, number: raw } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  if (isAgentRequest(request)) {
    return Response.json({ error: "Only a person at the table can post to the campaign's Discord." }, { status: 403 });
  }
  if (isWorkshop(context.campaign) || isPlaytest(context.campaign)) {
    return Response.json({ error: "Only a campaign posts to Discord, not a workshop or a test fight." }, { status: 400 });
  }
  const number = sessionNumber(raw);
  const parsed = postSchema.safeParse(await request.json().catch(() => null));
  if (!number || !parsed.success) {
    return Response.json({ error: "Say which session's recap to post." }, { status: 400 });
  }
  ensureDiscordRecapPosts();
  const view = recapPostView(context.campaign, number);
  if (!view.action) {
    const why = !view.connected
      ? "This campaign has no Discord channel yet. Paste its webhook in the campaign's settings, under Discord."
      : view.gone
        ? "Discord says the channel's webhook no longer exists. Paste a new one in the campaign's settings, under Discord."
        : view.state === "queued"
          ? "This recap is already on its way to Discord."
          : "This session has no recap to post yet.";
    return Response.json({ error: why, post: view }, { status: 409 });
  }
  // A double press posts once.
  const pressing = (globalThis.__odmDiscordRecapPressing ??= new Set());
  const key = `${campaignId}:${number}`;
  if (pressing.has(key)) {
    return Response.json({ error: "This recap is already on its way to Discord.", post: view }, { status: 409 });
  }
  pressing.add(key);
  try {
    const outcome = await send(campaignId, number, { manual: true });
    const post = recapPostView(context.campaign, number);
    if (!outcome.ok) {
      return Response.json({ error: outcome.error, retryAt: outcome.retryAt, post }, { status: 502 });
    }
    return Response.json({ ok: true, mode: outcome.mode, post });
  } finally {
    pressing.delete(key);
  }
}
