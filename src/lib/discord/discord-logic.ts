// Posting to a campaign's Discord channel (docs/sharing.md), the pure half:
// which addresses the server will post to, what is stored of the channel,
// the shape of a share and a hello, the highlights of a session read from
// rows handed in (the session recap reads them), the limits a member's
// share is held to, and what Discord's refusals mean. A session's recap
// post has its own pure half (recap-post-logic.ts). discord.ts sends;
// nothing here touches the network or the database, so
// scripts/test-discord-logic.mjs reads it whole.

// What Discord itself refuses past (its API's documented limits): a message's
// text, an embed's parts, and the embed as a whole.
export const DISCORD_LIMITS = {
  content: 2000,
  title: 256,
  description: 4096,
  fieldName: 256,
  fieldValue: 1024,
  fields: 25,
  footer: 2048,
  embedTotal: 6000,
} as const;

// Discord takes 10 MB a message from a webhook in a server without boosts.
// The server stays under it with room for the JSON beside the files.
export const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;

export const DISCORD_FOOTER = "Made with Open Game Master · opengamemaster.com";

// The table's gold, so a recap card looks like it came from the same place.
export const EMBED_COLOR = 0xd4ab3a;

// ---- the address ----

// The hosts a webhook URL copied from Discord can carry. Anything else is
// refused: the server posts only to Discord, never to an address a member
// typed (the SSRF guard), and the address it stores is rebuilt on
// discord.com from the id and token alone.
const WEBHOOK_HOSTS = new Set([
  "discord.com",
  "discordapp.com",
  "ptb.discord.com",
  "canary.discord.com",
  "ptb.discordapp.com",
  "canary.discordapp.com",
]);

const WEBHOOK_PATH = /^\/api\/webhooks\/(\d{15,22})\/([A-Za-z0-9_-]{20,200})\/?$/;

export type WebhookParse = { ok: true; url: string; id: string } | { ok: false; error: string };

const NOT_A_WEBHOOK =
  "That is not a Discord webhook address. In Discord, open the channel's settings, then Integrations, Webhooks, and Copy Webhook URL.";

export function parseWebhookUrl(raw: unknown): WebhookParse {
  if (typeof raw !== "string") {
    return { ok: false, error: NOT_A_WEBHOOK };
  }
  const text = raw.trim();
  if (!text || text.length > 512) {
    return { ok: false, error: NOT_A_WEBHOOK };
  }
  // A query or a fragment could carry ?wait or ?thread_id that changes where
  // a post lands; a copied webhook URL has neither, so neither is accepted.
  if (text.includes("?") || text.includes("#") || /\s/.test(text)) {
    return { ok: false, error: NOT_A_WEBHOOK };
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, error: NOT_A_WEBHOOK };
  }
  if (url.protocol !== "https:") {
    return { ok: false, error: "A Discord webhook address starts with https://discord.com/api/webhooks/." };
  }
  if (url.username || url.password || url.port || !WEBHOOK_HOSTS.has(url.hostname)) {
    return { ok: false, error: NOT_A_WEBHOOK };
  }
  const match = WEBHOOK_PATH.exec(url.pathname);
  if (!match) {
    return { ok: false, error: NOT_A_WEBHOOK };
  }
  const [, id, token] = match;
  return { ok: true, url: `https://discord.com/api/webhooks/${id}/${token}`, id };
}

// ---- what is stored ----

export type DiscordPostKind = "recap" | "share" | "test";
export type DiscordLastPost = { at: string; ok: boolean; kind: DiscordPostKind; error?: string };
// `name` is what Discord calls the webhook (it is who the posts come from),
// read when it was saved, so the settings can say which channel this is
// without ever showing the address. `gone` is set when Discord answers that
// the webhook no longer exists: nothing is posted to it again on its own
// until a new one is pasted.
export type DiscordLink = { webhookUrl: string; name?: string; gone?: boolean; lastPost?: DiscordLastPost };

// The stored column read back, or null for none: a row written by hand or a
// URL that no longer passes the guard is no channel at all.
export function readDiscordLink(raw: string | null | undefined): DiscordLink | null {
  if (!raw) {
    return null;
  }
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as { webhookUrl?: unknown; name?: unknown; gone?: unknown; lastPost?: unknown };
  const parsed = parseWebhookUrl(record.webhookUrl);
  if (!parsed.ok) {
    return null;
  }
  const last = record.lastPost as Partial<DiscordLastPost> | undefined;
  const lastPost: DiscordLastPost | undefined =
    last && typeof last.at === "string" && typeof last.ok === "boolean" && (last.kind === "recap" || last.kind === "share" || last.kind === "test")
      ? { at: last.at, ok: last.ok, kind: last.kind, ...(typeof last.error === "string" && last.error ? { error: last.error.slice(0, 300) } : {}) }
      : undefined;
  const name = typeof record.name === "string" ? webhookName(record.name) : "";
  return {
    webhookUrl: parsed.url,
    ...(name ? { name } : {}),
    ...(record.gone === true ? { gone: true } : {}),
    ...(lastPost ? { lastPost } : {}),
  };
}

// A webhook's name as Discord answered it, made safe to show: one line,
// no mention, short.
export function webhookName(raw: unknown): string {
  if (typeof raw !== "string") {
    return "";
  }
  return neutralizeMentions(raw.replace(/\s+/g, " ").trim()).slice(0, 80);
}

// The address as the settings show it back: the host and the last digits of
// the webhook's id, never its token. Enough to tell two channels apart.
export function maskWebhook(url: string): string {
  const parsed = parseWebhookUrl(url);
  if (!parsed.ok) {
    return "";
  }
  return `discord.com/api/webhooks/…${parsed.id.slice(-4)}/••••••••`;
}

// ---- text ----

// Story text reaches a channel full of people: "@everyone" and "@here" are
// broken with a zero-width space and a <@id> mention loses its bracket, so
// the words still read and nothing pings, whatever allowed_mentions does.
export function neutralizeMentions(text: string): string {
  return text.replace(/@(everyone|here)/gi, "@\u200b$1").replace(/<@([!&]?\d)/g, "<@\u200b$1");
}

// Cut to `max` characters at the last sentence end that keeps at least half,
// else at the last space, with an ellipsis. Whole text that fits is kept.
export function cutAtSentence(text: string, max: number): string {
  const clean = text.trim();
  if (clean.length <= max) {
    return clean;
  }
  const room = clean.slice(0, Math.max(0, max - 1));
  let end = -1;
  const sentence = /[.!?…]["'”’)\]]*(?=\s)/g;
  for (let match = sentence.exec(room); match; match = sentence.exec(room)) {
    end = match.index + match[0].length;
  }
  if (end >= max / 2) {
    return room.slice(0, end).trim();
  }
  const space = room.lastIndexOf(" ");
  const cut = space >= max / 2 ? room.slice(0, space) : room;
  return `${cut.trimEnd()}…`;
}

// A file name Discord shows and an embed can point at with attachment://:
// letters, digits, dot, dash and underscore only.
export function safeFileName(name: string, fallback: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+/, "").slice(-80);
  return cleaned && /\.[A-Za-z0-9]{2,5}$/.test(cleaned) ? cleaned : fallback;
}

// A shared file's name as Discord shows it: the member's own name with the
// extension of what its bytes are, whatever extension it came with.
export function shareFileName(given: string, kind: "png" | "pdf"): string {
  return safeFileName(`${given.replace(/\.[^.]*$/, "")}.${kind}`, `share.${kind}`);
}

// ---- payloads ----

export type DiscordField = { name: string; value: string; inline?: boolean };
export type DiscordEmbed = {
  author?: { name: string };
  title?: string;
  url?: string;
  timestamp?: string;
  description?: string;
  color?: number;
  fields?: DiscordField[];
  image?: { url: string };
  footer?: { text: string };
};
export type DiscordPayload = {
  content?: string;
  embeds?: DiscordEmbed[];
  allowed_mentions: { parse: string[] };
  attachments?: Array<{ id: number; filename: string }>;
};

// A member's card or PDF from the share dialog, with its caption as the
// message's text.
export function sharePayload(caption: string, fileName: string): DiscordPayload {
  const content = cutAtSentence(neutralizeMentions(caption), DISCORD_LIMITS.content);
  return {
    ...(content ? { content } : {}),
    allowed_mentions: { parse: [] },
    attachments: [{ id: 0, filename: fileName }],
  };
}

// The Test button's post: says who is connected, so whoever reads the
// channel knows what the webhook is for.
export function helloPayload(campaignTitle: string): DiscordPayload {
  const name = campaignTitle.trim() || "this campaign";
  return {
    content: cutAtSentence(
      neutralizeMentions(`Open Game Master is connected to this channel. Session recaps from ${name} will appear here.`),
      DISCORD_LIMITS.content,
    ),
    allowed_mentions: { parse: [] },
  };
}

export type RecapHighlight = { name: string; lines: string[] };

// ---- the session's highlights ----

export type FightRow = { outcome: string; rounds: number; kills: number; fled?: number; spared?: number };
export type DeedRow = { kind: string; summary: string };
export type QuestRow = { title: string; status: string; visibility: string; updatedAt: string };
export type ChapterRow = { index: number; title: string; status: string; seqEnd: number | null };

const OUTCOME_WORDS: Record<string, string> = {
  victory: "Victory",
  enemies_fled: "The foes fled",
  party_fled: "The party fled",
  party_defeated: "The party fell",
  truce: "A truce",
};

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

// What happened this session worth a line, from the rows of its span: its
// fights (as the after-the-fight cards counted them), the heroes' level-ups,
// deaths and finds (their timelines), the party's quests finished, and the
// chapters closed. Only what the whole party saw: a GM-only quest stays out.
export function sessionHighlights(input: {
  fights: FightRow[];
  deeds: DeedRow[];
  quests: QuestRow[];
  chapters: ChapterRow[];
  span: { fromSeq: number; toSeq: number; startedAt: string };
}): RecapHighlight[] {
  const fights = input.fights.map((fight) => {
    const parts = [plural(Math.max(1, fight.rounds), "round", "rounds")];
    if (fight.kills > 0) parts.push(plural(fight.kills, "foe down", "foes down"));
    if ((fight.spared ?? 0) > 0) parts.push(`${fight.spared} spared`);
    if ((fight.fled ?? 0) > 0) parts.push(`${fight.fled} fled`);
    const outcome = OUTCOME_WORDS[fight.outcome] ?? "Fight over";
    return `${outcome} in ${parts.join(", ")}`;
  });
  const deedsOf = (kinds: string[]) =>
    [...new Set(input.deeds.filter((deed) => kinds.includes(deed.kind)).map((deed) => deed.summary.trim()).filter(Boolean))];
  const quests = input.quests
    .filter((quest) => quest.status === "done" && quest.visibility !== "dm" && quest.updatedAt >= input.span.startedAt)
    .map((quest) => quest.title.trim())
    .filter(Boolean);
  const chapters = input.chapters
    .filter((chapter) => chapter.status === "closed" && chapter.seqEnd !== null && chapter.seqEnd >= input.span.fromSeq && chapter.seqEnd <= input.span.toSeq)
    .map((chapter) => (chapter.title.trim() ? `Chapter ${chapter.index}: ${chapter.title.trim()}` : `Chapter ${chapter.index}`));
  return [
    { name: fights.length === 1 ? "Fight" : "Fights", lines: fights },
    { name: "Level ups", lines: deedsOf(["level_up"]) },
    { name: "Fallen", lines: deedsOf(["death"]) },
    { name: "Found and earned", lines: deedsOf(["item", "achievement"]) },
    { name: "Quests completed", lines: quests },
    { name: "Chapters closed", lines: chapters },
  ].filter((highlight) => highlight.lines.length);
}

// ---- a member's share ----

export type ShareKind = "png" | "pdf";

// What the share route accepts, by its first bytes rather than its name or
// the type the browser claimed: a PNG card or a PDF, nothing else.
export function sniffShareFile(bytes: Uint8Array): ShareKind | null {
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= png.length && png.every((byte, at) => bytes[at] === byte)) {
    return "png";
  }
  // %PDF-
  if (bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) {
    return "pdf";
  }
  return null;
}

export const SHARE_LIMITS = { gapMs: 10_000, perHour: 20 } as const;

// Whether one more share fits a member's recent posts to the channel (their
// times, in ms): one every ten seconds and twenty an hour, so a stuck button
// or a bored player cannot flood the table's channel or get its webhook
// rate-limited by Discord for everyone.
export function shareAllowed(
  times: readonly number[],
  now: number,
  limits: { gapMs: number; perHour: number } = SHARE_LIMITS,
): { ok: true } | { ok: false; retryAfterSec: number } {
  const hour = times.filter((at) => now - at < 3_600_000);
  const last = hour.length ? Math.max(...hour) : -Infinity;
  if (now - last < limits.gapMs) {
    return { ok: false, retryAfterSec: Math.ceil((limits.gapMs - (now - last)) / 1000) };
  }
  if (hour.length >= limits.perHour) {
    const oldest = Math.min(...hour);
    return { ok: false, retryAfterSec: Math.ceil((3_600_000 - (now - oldest)) / 1000) };
  }
  return { ok: true };
}

// ---- Discord's answers ----

// A failed post said in plain words, from Discord's status. The address never
// appears in it: the caller redacts anything else it adds.
export function discordErrorWords(status: number): string {
  if (status === 401 || status === 403 || status === 404) {
    return "Discord says this channel's webhook no longer exists. Paste a new one in the campaign's settings.";
  }
  if (status === 413) {
    return "Discord would not take a file that large.";
  }
  if (status === 429) {
    return "Discord asked us to slow down. Try again in a minute.";
  }
  if (status >= 500) {
    return "Discord is having trouble right now. Try again later.";
  }
  return "Discord did not take the post.";
}

// What a refusal means for what comes next. A webhook that is gone (401,
// 403, or 404 with any code but Unknown Message) is never tried again on its
// own; a message that is gone (Discord's code 10008, after it was deleted in
// the channel) is posted afresh; a 429, a 5xx or no answer may be tried later.
export type DiscordFailure = { gone: boolean; unknownMessage: boolean; retryable: boolean };

export function classifyFailure(status: number, code: unknown): DiscordFailure {
  if (status === 404 && code === 10008) {
    return { gone: false, unknownMessage: true, retryable: false };
  }
  if (status === 401 || status === 403 || status === 404) {
    return { gone: true, unknownMessage: false, retryable: false };
  }
  return { gone: false, unknownMessage: false, retryable: status === 0 || status === 429 || status >= 500 };
}

// How long a 429 asks to wait, in ms (held to an hour): Discord sends
// retry_after in seconds, in the body or the Retry-After header. The sender
// waits a short one out itself and hands a long one back to be tried later.
export function retryAfterMs(bodyRetryAfter: unknown, header: string | null, capMs = 3_600_000): number {
  const fromBody = typeof bodyRetryAfter === "number" && Number.isFinite(bodyRetryAfter) ? bodyRetryAfter : NaN;
  const fromHeader = header ? Number(header) : NaN;
  const seconds = Number.isFinite(fromBody) ? fromBody : Number.isFinite(fromHeader) ? fromHeader : 1;
  return Math.min(capMs, Math.max(0, Math.round(seconds * 1000)));
}
