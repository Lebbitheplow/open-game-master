import { redactSecrets } from "@/lib/redact-secrets";
import {
  MAX_ATTACHMENT_BYTES,
  classifyFailure,
  discordErrorWords,
  parseWebhookUrl,
  retryAfterMs,
  webhookName,
  type DiscordPayload,
} from "@/lib/discord/discord-logic";

// Sending to a campaign's Discord channel. Every request goes to an address
// parseWebhookUrl rebuilt on discord.com, follows no redirect (a redirect is
// the one way a guarded URL could still lead somewhere else), and gives up
// after ten seconds. The address and its token never reach a log line or an
// error a person reads: they are a password to the channel.

export type DiscordFile = { name: string; bytes: Uint8Array; mime: string };
// A refusal says what it means for what comes next (classifyFailure): `gone`
// for a webhook Discord no longer knows, `unknownMessage` for a post deleted
// in the channel, and `retryAfterMs` when Discord said how long to wait.
export type DiscordResult =
  | { ok: true; messageId: string }
  | { ok: false; error: string; gone: boolean; unknownMessage: boolean; retryable: boolean; retryAfterMs: number | null };

const TIMEOUT_MS = 10_000;
const UNREACHABLE = "Discord could not be reached. Try again later.";
// A 429 shorter than this is waited out where it came; a longer one is
// handed back for the caller to try later, so no request is held open.
const WAIT_HERE_MS = 5_000;
const MESSAGE_ID = /^\d{15,22}$/;

function quiet(text: string, url: string): string {
  const token = url.split("/").pop() ?? "";
  return redactSecrets(text, [url, token].filter(Boolean));
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function refused(status: number, code: unknown, retryAfter: number | null = null): DiscordResult {
  const failure = classifyFailure(status, code);
  return {
    ok: false,
    error: status === 0 ? UNREACHABLE : discordErrorWords(status),
    ...failure,
    retryAfterMs: retryAfter,
  };
}

// Posts one message with its files (multipart: payload_json, then files[n]),
// or with `messageId` edits that message in place (its files replaced by
// the ones sent). A new post asks Discord to answer with the message, so it
// can be edited later.
export async function postToDiscord(
  webhookUrl: string,
  payload: DiscordPayload,
  files: DiscordFile[] = [],
  options: { messageId?: string } = {},
): Promise<DiscordResult> {
  const parsed = parseWebhookUrl(webhookUrl);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error, gone: false, unknownMessage: false, retryable: false, retryAfterMs: null };
  }
  const total = files.reduce((sum, file) => sum + file.bytes.byteLength, 0);
  if (total > MAX_ATTACHMENT_BYTES) {
    return { ok: false, error: "That is too large to post to Discord: 8 MB at most.", gone: false, unknownMessage: false, retryable: false, retryAfterMs: null };
  }
  const editing = options.messageId && MESSAGE_ID.test(options.messageId) ? options.messageId : "";
  const target = editing ? `${parsed.url}/messages/${editing}` : `${parsed.url}?wait=true`;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const form = new FormData();
    form.set("payload_json", JSON.stringify(payload));
    files.forEach((file, index) => {
      form.set(`files[${index}]`, new Blob([new Uint8Array(file.bytes)], { type: file.mime }), file.name);
    });
    let response: Response;
    try {
      response = await fetch(target, { method: editing ? "PATCH" : "POST", body: form, redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
      console.warn(`[discord] post failed: ${quiet(error instanceof Error ? error.message : String(error), parsed.url)}`);
      return refused(0, null);
    }
    const body = (await response.json().catch(() => null)) as { id?: unknown; code?: unknown; retry_after?: unknown } | null;
    if (response.ok) {
      return { ok: true, messageId: typeof body?.id === "string" && MESSAGE_ID.test(body.id) ? body.id : editing };
    }
    if (response.status === 429) {
      const ms = retryAfterMs(body?.retry_after, response.headers.get("retry-after"));
      if (attempt === 0 && ms <= WAIT_HERE_MS) {
        await wait(ms);
        continue;
      }
      console.warn("[discord] post refused with status 429");
      return refused(429, body?.code, ms);
    }
    console.warn(`[discord] post refused with status ${response.status}`);
    return refused(response.status, body?.code);
  }
  return refused(429, null, WAIT_HERE_MS);
}

// Asks Discord whether the webhook exists before it is saved, so a typo or a
// deleted webhook is caught while the GM is still in the settings, not at the
// end of the next session. Answers the webhook's name, which the settings
// show so the GM can tell which channel it posts to.
export async function checkWebhook(webhookUrl: string): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  const parsed = parseWebhookUrl(webhookUrl);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }
  let response: Response;
  try {
    response = await fetch(parsed.url, { method: "GET", redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    console.warn(`[discord] webhook check failed: ${quiet(error instanceof Error ? error.message : String(error), parsed.url)}`);
    return { ok: false, error: UNREACHABLE };
  }
  const body = (await response.json().catch(() => null)) as { name?: unknown } | null;
  if (response.ok) {
    return { ok: true, name: webhookName(body?.name) };
  }
  if (response.status === 401 || response.status === 403 || response.status === 404) {
    return { ok: false, error: "Discord does not know that webhook. Copy it again from the channel's settings, under Integrations, Webhooks." };
  }
  return { ok: false, error: discordErrorWords(response.status) };
}
