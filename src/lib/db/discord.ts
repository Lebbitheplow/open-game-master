import { getDatabase, nowIso } from "@/lib/db/core";
import { parseWebhookUrl, readDiscordLink, type DiscordLastPost, type DiscordLink } from "@/lib/discord/discord-logic";
import type { RecapPostState } from "@/lib/discord/recap-post-logic";

// A campaign's Discord channel (campaigns.discord_json, src/lib/db/core.ts).
// The webhook address is a password to the channel: it is read here and in
// the routes that post, never put on the Campaign the table is sent, and
// never answered to anyone, not even the GM who pasted it.

export function getDiscordLink(campaignId: string): DiscordLink | null {
  const row = getDatabase()
    .prepare(`SELECT discord_json FROM campaigns WHERE id = ?`)
    .get(campaignId) as { discord_json: string } | undefined;
  return readDiscordLink(row?.discord_json);
}

function writeLink(campaignId: string, link: DiscordLink | null): void {
  getDatabase()
    .prepare(`UPDATE campaigns SET discord_json = ? WHERE id = ?`)
    .run(link ? JSON.stringify(link) : "", campaignId);
}

// `webhookUrl` is one parseWebhookUrl already accepted, `name` what Discord
// calls it; null removes the channel and what is known of its last post. A
// webhook pasted again starts fresh: no longer gone.
export function setDiscordWebhook(campaignId: string, webhookUrl: string | null, name = ""): void {
  writeLink(campaignId, webhookUrl ? { webhookUrl, ...(name ? { name } : {}) } : null);
}

// How the last post went, for the settings row. Kept only while the same
// address is stored, so a post that finished after the GM changed or removed
// the channel does not write the old address back. A post that went through
// shows the webhook is there after all.
export function recordDiscordPost(campaignId: string, webhookUrl: string, post: DiscordLastPost): void {
  const link = getDiscordLink(campaignId);
  if (!link || link.webhookUrl !== webhookUrl) {
    return;
  }
  const { gone: _gone, ...rest } = link;
  writeLink(campaignId, { ...rest, ...(post.ok || !link.gone ? {} : { gone: true }), lastPost: post });
}

// Discord said the webhook no longer exists. Returns true the first time, so
// whoever runs the story hears it once, not on every refused post.
export function markWebhookGone(campaignId: string, webhookUrl: string): boolean {
  const link = getDiscordLink(campaignId);
  if (!link || link.webhookUrl !== webhookUrl || link.gone) {
    return false;
  }
  writeLink(campaignId, { ...link, gone: true });
  return true;
}

// The webhook's id: which channel a post went through, without its token.
export function webhookId(webhookUrl: string): string {
  const parsed = parseWebhookUrl(webhookUrl);
  return parsed.ok ? parsed.id : "";
}

// ---- each session's recap post ----

export type RecapPost = {
  campaignId: string;
  number: number;
  state: RecapPostState;
  messageId: string;
  webhookId: string;
  postedAt: string | null;
  recapAt: string;
  attempts: number;
  retryAt: string | null;
  error: string;
  updatedAt: string;
};

type RecapPostRow = {
  campaign_id: string;
  number: number;
  state: string;
  message_id: string;
  webhook_id: string;
  posted_at: string | null;
  recap_at: string;
  attempts: number;
  retry_at: string | null;
  error: string;
  updated_at: string;
};

const STATES: readonly RecapPostState[] = ["review", "queued", "posted", "failed", "skipped"];

function mapPost(row: RecapPostRow): RecapPost {
  return {
    campaignId: row.campaign_id,
    number: row.number,
    state: (STATES as readonly string[]).includes(row.state) ? (row.state as RecapPostState) : "failed",
    messageId: row.message_id,
    webhookId: row.webhook_id,
    postedAt: row.posted_at,
    recapAt: row.recap_at,
    attempts: row.attempts,
    retryAt: row.retry_at,
    error: row.error,
    updatedAt: row.updated_at,
  };
}

export function getRecapPost(campaignId: string, number: number): RecapPost | null {
  const row = getDatabase()
    .prepare(`SELECT * FROM session_discord_posts WHERE campaign_id = ? AND number = ?`)
    .get(campaignId, number) as RecapPostRow | undefined;
  return row ? mapPost(row) : null;
}

// Every post waiting to be tried again, for the timers a restart lost.
export function listQueuedRecapPosts(): RecapPost[] {
  return (getDatabase().prepare(`SELECT * FROM session_discord_posts WHERE state = 'queued'`).all() as RecapPostRow[]).map(mapPost);
}

// Writes the fields given over what is stored (a new row starts empty).
export function saveRecapPost(
  campaignId: string,
  number: number,
  patch: Partial<Omit<RecapPost, "campaignId" | "number" | "updatedAt">> & { state: RecapPostState },
): RecapPost {
  const current = getRecapPost(campaignId, number);
  const next = {
    message_id: patch.messageId ?? current?.messageId ?? "",
    webhook_id: patch.webhookId ?? current?.webhookId ?? "",
    posted_at: patch.postedAt !== undefined ? patch.postedAt : (current?.postedAt ?? null),
    recap_at: patch.recapAt ?? current?.recapAt ?? "",
    attempts: patch.attempts ?? current?.attempts ?? 0,
    retry_at: patch.retryAt !== undefined ? patch.retryAt : null,
    error: patch.error ?? "",
  };
  getDatabase()
    .prepare(
      `INSERT INTO session_discord_posts (campaign_id, number, state, message_id, webhook_id, posted_at, recap_at, attempts, retry_at, error, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (campaign_id, number) DO UPDATE SET
         state = excluded.state, message_id = excluded.message_id, webhook_id = excluded.webhook_id,
         posted_at = excluded.posted_at, recap_at = excluded.recap_at, attempts = excluded.attempts,
         retry_at = excluded.retry_at, error = excluded.error, updated_at = excluded.updated_at`,
    )
    .run(campaignId, number, patch.state, next.message_id, next.webhook_id, next.posted_at, next.recap_at, next.attempts, next.retry_at, next.error.slice(0, 300), nowIso());
  return getRecapPost(campaignId, number)!;
}
