// Posting to a campaign's Discord channel (docs/sharing.md), the pure half:
// which addresses the server will post to, the shape of what it posts, the
// highlights of a session read from rows handed in, and the limits a member's
// share is held to. src/lib/discord/discord.ts sends; nothing here touches the
// network or the database, so scripts/test-discord-logic.mjs reads it whole.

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

// A recap shows at most this many highlight rows: past it the card is a
// wall, and the story is in the description anyway.
export const RECAP_FIELDS = 8;

// Discord takes 10 MB a message from a webhook in a server without boosts.
// The server stays under it with room for the JSON beside the files.
export const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;

export const DISCORD_FOOTER = "Made with Open Game Master · opengamemaster.com";

// The table's gold, so a recap card looks like it came from the same place.
const EMBED_COLOR = 0xd4ab3a;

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
export type DiscordLink = { webhookUrl: string; lastPost?: DiscordLastPost };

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
  const record = value as { webhookUrl?: unknown; lastPost?: unknown };
  const parsed = parseWebhookUrl(record.webhookUrl);
  if (!parsed.ok) {
    return null;
  }
  const last = record.lastPost as Partial<DiscordLastPost> | undefined;
  const lastPost: DiscordLastPost | undefined =
    last && typeof last.at === "string" && typeof last.ok === "boolean" && (last.kind === "recap" || last.kind === "share" || last.kind === "test")
      ? { at: last.at, ok: last.ok, kind: last.kind, ...(typeof last.error === "string" && last.error ? { error: last.error.slice(0, 300) } : {}) }
      : undefined;
  return { webhookUrl: parsed.url, ...(lastPost ? { lastPost } : {}) };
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
  title?: string;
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

export type RecapHighlight = { name: string; lines: string[] };

// Lines under one heading, as many as fit Discord's field, then "and N more".
function fieldValue(lines: string[]): string {
  const kept: string[] = [];
  let used = 0;
  for (let at = 0; at < lines.length; at += 1) {
    const line = `• ${neutralizeMentions(lines[at]).replace(/\s+/g, " ").trim()}`.slice(0, 300);
    const rest = lines.length - at - 1;
    const tail = rest > 0 ? `\nand ${rest} more` : "";
    if (used + line.length + 1 + tail.length > DISCORD_LIMITS.fieldValue) {
      const left = lines.length - at;
      return `${kept.join("\n")}\nand ${left} more`.trim();
    }
    kept.push(line);
    used += line.length + 1;
  }
  return kept.join("\n");
}

export function recapPayload(input: {
  sessionNumber: number;
  campaignTitle: string;
  recap: string;
  highlights: RecapHighlight[];
  pictureNames: string[];
}): DiscordPayload {
  const title = cutAtSentence(neutralizeMentions(`Session ${input.sessionNumber} · ${input.campaignTitle}`), DISCORD_LIMITS.title);
  const recap = input.recap.trim();
  // The embed's parts together stay under Discord's 6000. The story keeps up
  // to 3000 of them; the highlight rows take what is left, in order, and the
  // story then takes back whatever the rows did not use.
  const fixed = title.length + DISCORD_FOOTER.length + 16;
  let fieldRoom = DISCORD_LIMITS.embedTotal - fixed - Math.min(recap.length, 3000);
  const fields: DiscordField[] = [];
  for (const highlight of input.highlights.filter((entry) => entry.lines.length).slice(0, RECAP_FIELDS)) {
    const field = {
      name: cutAtSentence(neutralizeMentions(highlight.name), DISCORD_LIMITS.fieldName),
      value: fieldValue(highlight.lines),
    };
    if (field.name.length + field.value.length > fieldRoom) {
      break;
    }
    fields.push(field);
    fieldRoom -= field.name.length + field.value.length;
  }
  const used = fields.reduce((sum, field) => sum + field.name.length + field.value.length, 0);
  const room = Math.min(DISCORD_LIMITS.description, DISCORD_LIMITS.embedTotal - fixed - used);
  const description = recap
    ? cutAtSentence(neutralizeMentions(recap), room)
    : fields.length
      ? ""
      : "The session has ended.";
  const pictures = input.pictureNames.slice(0, 10);
  const embed: DiscordEmbed = {
    title,
    ...(description ? { description } : {}),
    color: EMBED_COLOR,
    ...(fields.length ? { fields } : {}),
    ...(pictures.length ? { image: { url: `attachment://${pictures[0]}` } } : {}),
    footer: { text: DISCORD_FOOTER },
  };
  return {
    embeds: [embed],
    allowed_mentions: { parse: [] },
    ...(pictures.length ? { attachments: pictures.map((filename, id) => ({ id, filename })) } : {}),
  };
}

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

// ---- the recap's words ----

// What the model is asked for. The material it reads is the party's own
// (src/lib/discord/session-recap.ts), and this says the rest: it is read in
// a group chat by the players, between sessions.
export function recapInstruction(sessionNumber: number): string {
  return [
    `Write a recap of session ${sessionNumber} of a tabletop RPG campaign, for the players' group chat between sessions.`,
    "Two short paragraphs, past tense, second person plural: what the party did this session, in order, and where they stand now.",
    "Then one line that starts with \"Next time:\" and names the open hook the party left off on.",
    "Only what the players saw at the table: no secrets, no hidden plans, nothing the Game Master kept from them, and no dice rolls or game numbers.",
    "Plain prose, no headings, no lists. Output only the recap.",
  ].join(" ");
}

// The model's recap made safe to post: bracketed game markers and stray
// mentions out, blank runs closed up.
export function cleanRecap(text: string): string {
  return neutralizeMentions(
    text
      .replace(/\[\[[^\]]*\]\]/g, "")
      .replace(/\[(?:roll|dice|check|save|attack)[^\]]*\]/gi, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
  );
}

// When no model is set up or it failed: the chapters closed this session say
// what happened in the words the table already reads in its Story panel.
export function fallbackRecap(chapters: Array<{ title: string; summary: string }>): string {
  return chapters
    .filter((chapter) => chapter.summary.trim())
    .map((chapter) => (chapter.title.trim() ? `${chapter.title.trim()}: ${chapter.summary.trim()}` : chapter.summary.trim()))
    .join("\n\n");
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

// How long a 429 asks to wait, in ms, capped so a fire-and-forget post does
// not hold a request open: Discord sends retry_after in seconds, in the body
// or the Retry-After header.
export function retryAfterMs(bodyRetryAfter: unknown, header: string | null, capMs = 5_000): number {
  const fromBody = typeof bodyRetryAfter === "number" && Number.isFinite(bodyRetryAfter) ? bodyRetryAfter : NaN;
  const fromHeader = header ? Number(header) : NaN;
  const seconds = Number.isFinite(fromBody) ? fromBody : Number.isFinite(fromHeader) ? fromHeader : 1;
  return Math.min(capMs, Math.max(0, Math.round(seconds * 1000)));
}
