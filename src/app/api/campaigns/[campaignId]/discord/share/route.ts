import { z } from "zod";
import { isErrorResponse, requireMember } from "@/lib/campaign-api";
import { getDiscordLink, recordDiscordPost } from "@/lib/db/discord";
import { isAgentRequest } from "@/lib/dm/agent-turn";
import { postToDiscord } from "@/lib/discord/discord";
import { webhookGone } from "@/lib/discord/recap-post";
import { MAX_ATTACHMENT_BYTES, shareAllowed, shareFileName, sharePayload, sniffShareFile } from "@/lib/discord/discord-logic";
import { isPlaytest, isWorkshop } from "@/lib/workshop/kind";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A member's share card or PDF, sent from the share dialog to the campaign's
// Discord channel (src/lib/share/deliver.ts sendToDiscord): multipart, with
// `file` and `caption`. The server holds the channel's address, so a player
// posts there without ever seeing it. Only a PNG or a PDF, read by its first
// bytes, and a few a member at a time.

declare global {
  var __odmDiscordShares: Map<string, number[]> | undefined;
}

function recentShares(): Map<string, number[]> {
  return (globalThis.__odmDiscordShares ??= new Map());
}

const textSchema = z.object({ caption: z.string().max(4000).optional() });

export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  if (isAgentRequest(request)) {
    return Response.json({ error: "Only a person at the table can post to the campaign's Discord." }, { status: 403 });
  }
  if (isWorkshop(context.campaign) || isPlaytest(context.campaign)) {
    return Response.json({ error: "Only a campaign posts to Discord, not a workshop or a test fight." }, { status: 400 });
  }
  const link = getDiscordLink(campaignId);
  if (!link || link.gone) {
    return Response.json(
      { error: "This campaign has no Discord channel. Whoever runs the game can add one in the campaign's settings." },
      { status: 409 },
    );
  }
  // Refused before the body is read when it says it is too large.
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_ATTACHMENT_BYTES + 64 * 1024) {
    return Response.json({ error: "That is too large to post to Discord: 8 MB at most." }, { status: 413 });
  }
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof Blob)) {
    return Response.json({ error: "Send the picture or the PDF as a file." }, { status: 400 });
  }
  const caption = form.get("caption");
  const text = textSchema.safeParse({ caption: typeof caption === "string" ? caption : undefined });
  if (!text.success) {
    return Response.json({ error: "The caption is too long." }, { status: 400 });
  }
  if (file.size > MAX_ATTACHMENT_BYTES) {
    return Response.json({ error: "That is too large to post to Discord: 8 MB at most." }, { status: 413 });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffShareFile(bytes);
  if (!kind) {
    return Response.json({ error: "Only a picture card (PNG) or a PDF can be sent to Discord." }, { status: 400 });
  }

  const key = `${campaignId}:${context.user.id}`;
  const now = Date.now();
  const shares = recentShares();
  const times = (shares.get(key) ?? []).filter((at) => now - at < 3_600_000);
  const allowed = shareAllowed(times, now);
  if (!allowed.ok) {
    return Response.json(
      { error: `You have sent a lot to Discord just now. Try again in ${allowed.retryAfterSec} seconds.` },
      { status: 429, headers: { "Retry-After": String(allowed.retryAfterSec) } },
    );
  }
  // Counted before the post goes, so several presses at once are all counted.
  shares.set(key, [...times, now]);

  const name = shareFileName(file instanceof File ? file.name : "", kind);
  const sent = await postToDiscord(link.webhookUrl, sharePayload(text.data.caption ?? "", name), [
    { name, bytes, mime: kind === "png" ? "image/png" : "application/pdf" },
  ]);
  recordDiscordPost(campaignId, link.webhookUrl, {
    at: new Date().toISOString(),
    ok: sent.ok,
    kind: "share",
    ...(sent.ok ? {} : { error: sent.error }),
  });
  if (!sent.ok) {
    if (sent.gone) {
      webhookGone(context.campaign, link.webhookUrl, null);
    }
    return Response.json({ error: sent.error }, { status: 502 });
  }
  return Response.json({ ok: true });
}
