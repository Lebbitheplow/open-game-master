import { redactSecrets } from "@/lib/redact-secrets";
import {
  MAX_ATTACHMENT_BYTES,
  discordErrorWords,
  parseWebhookUrl,
  retryAfterMs,
  type DiscordPayload,
} from "@/lib/discord/discord-logic";

// Sending to a campaign's Discord channel. Every request goes to an address
// parseWebhookUrl rebuilt on discord.com, follows no redirect (a redirect is
// the one way a guarded URL could still lead somewhere else), and gives up
// after ten seconds. The address and its token never reach a log line or an
// error a person reads: they are a password to the channel.

export type DiscordFile = { name: string; bytes: Uint8Array; mime: string };
export type DiscordResult = { ok: true } | { ok: false; error: string };

const TIMEOUT_MS = 10_000;
const UNREACHABLE = "Discord could not be reached. Try again later.";

function quiet(text: string, url: string): string {
  const token = url.split("/").pop() ?? "";
  return redactSecrets(text, [url, token].filter(Boolean));
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Posts one message with its files (multipart: payload_json, then files[n]).
// A 429 is waited out once, as long as Discord asks up to a few seconds.
export async function postToDiscord(webhookUrl: string, payload: DiscordPayload, files: DiscordFile[] = []): Promise<DiscordResult> {
  const parsed = parseWebhookUrl(webhookUrl);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }
  const total = files.reduce((sum, file) => sum + file.bytes.byteLength, 0);
  if (total > MAX_ATTACHMENT_BYTES) {
    return { ok: false, error: "That is too large to post to Discord: 8 MB at most." };
  }
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const form = new FormData();
    form.set("payload_json", JSON.stringify(payload));
    files.forEach((file, index) => {
      form.set(`files[${index}]`, new Blob([new Uint8Array(file.bytes)], { type: file.mime }), file.name);
    });
    let response: Response;
    try {
      response = await fetch(parsed.url, { method: "POST", body: form, redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
      console.warn(`[discord] post failed: ${quiet(error instanceof Error ? error.message : String(error), parsed.url)}`);
      return { ok: false, error: UNREACHABLE };
    }
    if (response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return { ok: true };
    }
    if (response.status === 429 && attempt === 0) {
      const body = (await response.json().catch(() => null)) as { retry_after?: unknown } | null;
      await wait(retryAfterMs(body?.retry_after, response.headers.get("retry-after")));
      continue;
    }
    await response.body?.cancel().catch(() => undefined);
    console.warn(`[discord] post refused with status ${response.status}`);
    return { ok: false, error: discordErrorWords(response.status) };
  }
  return { ok: false, error: discordErrorWords(429) };
}

// Asks Discord whether the webhook exists before it is saved, so a typo or a
// deleted webhook is caught while the GM is still in the settings, not at the
// end of the next session.
export async function checkWebhook(webhookUrl: string): Promise<DiscordResult> {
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
  await response.body?.cancel().catch(() => undefined);
  if (response.ok) {
    return { ok: true };
  }
  if (response.status === 401 || response.status === 403 || response.status === 404) {
    return { ok: false, error: "Discord does not know that webhook. Copy it again from the channel's settings, under Integrations, Webhooks." };
  }
  return { ok: false, error: discordErrorWords(response.status) };
}
