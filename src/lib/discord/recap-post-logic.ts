// A session's recap in the campaign's Discord channel, the pure half: the
// link back to the recap, the embed the channel reads, where a session's
// post stands and what the GM's one button does about it, and when a post
// Discord turned away is tried again. src/lib/discord/recap-post.ts reads
// the rows and sends; scripts/test-discord-recaps.mjs reads this whole.

import { DISCORD_FOOTER, DISCORD_LIMITS, EMBED_COLOR, cutAtSentence, neutralizeMentions, type DiscordEmbed, type DiscordPayload } from "./discord-logic.ts";

// The link back to a session's recap on this server, or "" when the server
// has no address the channel's readers can open: a private network address
// or this machine's own name works only for whoever is at home.
export function recapLink(publicBase: string, campaignId: string, number: number): string {
  let url: URL;
  try {
    url = new URL(publicBase.trim());
  } catch {
    return "";
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return "";
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const local =
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".lan") ||
    host.endsWith(".internal") ||
    !host.includes(".") && !host.includes(":") ||
    /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.)/.test(host) ||
    host === "::1" ||
    /^f[cd][0-9a-f]{2}:/.test(host) ||
    /^fe80:/.test(host);
  if (local || url.username || url.password) {
    return "";
  }
  const base = `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
  return `${base}/campaigns/${encodeURIComponent(campaignId)}?recap=${number}`;
}

// A line of the recap made safe for a channel: no ping, no masked link the
// model or an edit slipped in, and no markdown heading or quote at its start
// that would make one bullet shout over the rest.
function postLine(text: string): string {
  return neutralizeMentions(text.replace(/\s+/g, " ").trim())
    .replace(/\]\(/g, "] (")
    .replace(/^([#>]+|-#)\s/, "\\$1 ");
}

// The recap as the channel reads it: one embed, the campaign above the
// session's number, where the party left off, the session in short, and the
// way back to the whole recap. The party's recap only, the one every seat
// reads: never the GM's track, never a player's own. Under every Discord
// limit, the bullets dropping off the end ("and 2 more") before anything
// else is cut.
export function sessionRecapPayload(input: {
  campaignTitle: string;
  number: number;
  leftOff: string;
  inShort: string[];
  link: string;
  pictureName: string;
  endedAt: string;
}): DiscordPayload {
  const author = cutAtSentence(postLine(input.campaignTitle) || "Open Game Master", DISCORD_LIMITS.title);
  const title = `Session ${input.number}`;
  const linkLine = input.link ? `[Read the whole recap](${input.link})` : "";
  const fixed = author.length + title.length + DISCORD_FOOTER.length + 32;
  const room = Math.min(DISCORD_LIMITS.description, DISCORD_LIMITS.embedTotal - fixed) - (linkLine ? linkLine.length + 2 : 0);
  const parts: string[] = [];
  const leftOff = postLine(input.leftOff);
  if (leftOff) {
    parts.push(`**Where we left off**\n${cutAtSentence(leftOff, Math.min(1_400, room - 20))}`);
  }
  const bullets = input.inShort.map(postLine).filter(Boolean);
  if (bullets.length) {
    const heading = "**In short**";
    let used = parts.join("\n\n").length + heading.length + 4;
    const kept: string[] = [];
    for (const [index, bullet] of bullets.entries()) {
      const line = `• ${cutAtSentence(bullet, 400)}`;
      const rest = bullets.length - index - 1;
      const tail = rest > 0 ? `\nand ${rest} more` : "";
      if (used + line.length + 1 + tail.length > room) {
        kept.push(`and ${bullets.length - index} more`);
        break;
      }
      kept.push(line);
      used += line.length + 1;
    }
    if (kept.length && !kept[0].startsWith("and ")) {
      parts.push(`${heading}\n${kept.join("\n")}`);
    }
  }
  if (!parts.length) {
    parts.push("The session has ended.");
  }
  if (linkLine) {
    parts.push(linkLine);
  }
  const ended = new Date(input.endedAt);
  const embed: DiscordEmbed = {
    author: { name: author },
    title,
    ...(input.link ? { url: input.link } : {}),
    description: parts.join("\n\n"),
    color: EMBED_COLOR,
    ...(input.pictureName ? { image: { url: `attachment://${input.pictureName}` } } : {}),
    footer: { text: DISCORD_FOOTER },
    ...(Number.isFinite(ended.getTime()) ? { timestamp: ended.toISOString() } : {}),
  };
  return {
    embeds: [embed],
    allowed_mentions: { parse: [] },
    // An edit lists the files it keeps: none listed drops an earlier picture.
    attachments: input.pictureName ? [{ id: 0, filename: input.pictureName }] : [],
  };
}

// The length Discord counts against an embed's 6000.
export function embedLength(embed: DiscordEmbed): number {
  return (
    (embed.author?.name.length ?? 0) +
    (embed.title?.length ?? 0) +
    (embed.description?.length ?? 0) +
    (embed.footer?.text.length ?? 0) +
    (embed.fields ?? []).reduce((sum, field) => sum + field.name.length + field.value.length, 0)
  );
}

// Where a session's post stands, as stored (src/lib/db/discord.ts):
//   review   a person runs this table: waiting for them to read it and post
//   queued   about to go, or waiting out Discord's "slow down" (retryAt)
//   posted   in the channel (messageId)
//   failed   it did not go, and nothing more is tried on its own
//   skipped  the session was ended with "do not post"
export type RecapPostState = "review" | "queued" | "posted" | "failed" | "skipped";

// What the GM's one button does for a session's recap, by where its post
// stands: post it for the first time, update the post after the recap
// changed (an edit, or written again), send it again, or nothing (no
// channel, a webhook Discord no longer knows, or one already on its way).
export type RecapPostAction = "post" | "update" | "again" | "retry" | null;

export function recapPostAction(input: {
  connected: boolean;
  gone: boolean;
  hasRecap: boolean;
  state: RecapPostState | null;
  changedSincePost: boolean;
}): RecapPostAction {
  if (!input.connected || input.gone || !input.hasRecap || input.state === "queued") {
    return null;
  }
  if (input.state === "posted") {
    return input.changedSincePost ? "update" : "again";
  }
  if (input.state === "failed") {
    return "retry";
  }
  return "post";
}

// ---- trying again ----

// A post the server sends on its own is tried at most this many times; a
// person pressing the button is always one more try.
export const RECAP_POST_ATTEMPTS = 3;

// When to try a post again after a failure Discord may get over, or null to
// stop: Discord's own retry_after when it said one (held to an hour), else
// half a minute and then two.
export function nextRetryMs(attempt: number, retryAfterMs: number | null): number | null {
  if (attempt >= RECAP_POST_ATTEMPTS) {
    return null;
  }
  if (retryAfterMs !== null && Number.isFinite(retryAfterMs)) {
    return Math.min(3_600_000, Math.max(1_000, Math.round(retryAfterMs)));
  }
  return attempt <= 1 ? 30_000 : 120_000;
}
