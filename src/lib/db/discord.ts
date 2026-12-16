import { getDatabase } from "@/lib/db/core";
import { readDiscordLink, type DiscordLastPost, type DiscordLink } from "@/lib/discord/discord-logic";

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

// `webhookUrl` is one parseWebhookUrl already accepted; null removes the
// channel and what is known of its last post.
export function setDiscordWebhook(campaignId: string, webhookUrl: string | null): void {
  getDatabase()
    .prepare(`UPDATE campaigns SET discord_json = ? WHERE id = ?`)
    .run(webhookUrl ? JSON.stringify({ webhookUrl }) : "", campaignId);
}

// The heroes' timeline entries written during a session (its seq span), for
// the recap's highlights: the same rows each hero's journey shows the table.
export function deedsInSpan(campaignId: string, fromSeq: number, toSeq: number): Array<{ kind: string; summary: string }> {
  return getDatabase()
    .prepare(
      `SELECT kind, summary FROM character_events WHERE campaign_id = ? AND seq BETWEEN ? AND ? ORDER BY seq ASC LIMIT 200`,
    )
    .all(campaignId, fromSeq, toSeq) as Array<{ kind: string; summary: string }>;
}

// How the last post went, for the settings row. Kept only while the same
// address is stored, so a post that finished after the GM changed or removed
// the channel does not write the old address back.
export function recordDiscordPost(campaignId: string, webhookUrl: string, post: DiscordLastPost): void {
  const link = getDiscordLink(campaignId);
  if (!link || link.webhookUrl !== webhookUrl) {
    return;
  }
  getDatabase()
    .prepare(`UPDATE campaigns SET discord_json = ? WHERE id = ?`)
    .run(JSON.stringify({ webhookUrl, lastPost: post }), campaignId);
}
