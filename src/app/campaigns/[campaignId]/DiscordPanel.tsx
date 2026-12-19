"use client";

import { Check, Loader2, Send, Trash2 } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { useT } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";

// The campaign's Discord channel, in its own settings (docs/sharing.md): the
// one setting the Discord posts need. Whoever may change the campaign's
// settings pastes a channel webhook here; the server posts each session's
// recap there and players can send their share cards to it. The address is
// write-only, as an API key is in Story AI: the field never shows it, and
// the server never sends it back.

export type DiscordLastPost = { at: string; ok: boolean; kind: "recap" | "share" | "test"; error?: string };
export type DiscordSettings = { connected: boolean; lastPost?: DiscordLastPost };

// Asked once when the settings open, only on a host that posts to Discord
// and only for whoever steers the story. Null hides the row: an older host,
// a player, a workshop or a test fight.
export function useDiscordSettings(campaignId: string, steersStory: boolean) {
  const capabilities = useCapabilities();
  const offered = capabilities !== null && hostOffers(capabilities, "discordPosts");
  const [settings, setSettings] = useState<DiscordSettings | null>(null);
  useEffect(() => {
    if (!offered || !steersStory) {
      return;
    }
    let cancelled = false;
    fetch(`/api/campaigns/${campaignId}/discord`)
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { connected?: boolean; canManage?: boolean; lastPost?: DiscordLastPost } | null) => {
        if (!cancelled && body?.canManage) {
          setSettings({ connected: Boolean(body.connected), ...(body.lastPost ? { lastPost: body.lastPost } : {}) });
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [campaignId, offered, steersStory]);
  return { settings: offered && steersStory ? settings : null, setSettings };
}

type Status = { tone: "ok" | "error"; text: string } | null;

export function DiscordPanel({
  campaignId,
  settings,
  onChange,
}: {
  campaignId: string;
  settings: DiscordSettings;
  onChange: (next: DiscordSettings) => void;
}) {
  const t = useT();
  const inputId = useId();
  const hintId = useId();
  const statusId = useId();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<"save" | "test" | "remove" | null>(null);
  const [status, setStatus] = useState<Status>(null);

  async function send(method: "PUT" | "POST", body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/discord`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = ((await response.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
      return { ok: response.ok, data };
    } catch {
      return { ok: false, data: { error: t("Could not reach the server.", { context: "table.errors.unreachable" }) } };
    }
  }

  async function save() {
    const webhookUrl = draft.trim();
    if (!webhookUrl) {
      return;
    }
    setBusy("save");
    setStatus(null);
    const { ok, data } = await send("PUT", { webhookUrl });
    setBusy(null);
    if (!ok) {
      setStatus({ tone: "error", text: typeof data.error === "string" ? t(data.error) : t("Could not save the channel.") });
      return;
    }
    setDraft("");
    onChange({ connected: true });
    setStatus({ tone: "ok", text: t("Connected. Session recaps will be posted to this channel.") });
  }

  async function test() {
    setBusy("test");
    setStatus(null);
    const { ok, data } = await send("POST", { action: "test" });
    setBusy(null);
    const lastPost = data.lastPost as DiscordLastPost | undefined;
    if (lastPost) {
      onChange({ connected: true, lastPost });
    }
    setStatus(
      ok
        ? { tone: "ok", text: t("Sent a test post. Look for it in the channel.") }
        : { tone: "error", text: typeof data.error === "string" ? t(data.error) : t("The test post did not go through.") },
    );
  }

  async function remove() {
    setBusy("remove");
    setStatus(null);
    const { ok, data } = await send("PUT", { webhookUrl: null });
    setBusy(null);
    if (!ok) {
      setStatus({ tone: "error", text: typeof data.error === "string" ? t(data.error) : t("Could not remove the channel.") });
      return;
    }
    onChange({ connected: false });
    setStatus({ tone: "ok", text: t("Removed. Nothing more is posted to Discord.") });
  }

  const last = settings.lastPost;
  const when = last ? new Date(last.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "";
  const lastLine = !settings.connected || !last
    ? ""
    : last.ok
      ? t("Last post went through: {when}.", { when })
      : t("Last post did not go through ({when}): {error}", { when, error: t(last.error ?? "Discord did not take the post.") });
  const shown = status ?? (lastLine ? { tone: last?.ok ? ("ok" as const) : ("error" as const), text: lastLine } : null);

  return (
    <div className="reveal mt-3 rounded-lg border border-stone-800 bg-stone-950/40 p-3">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={inputId} className="text-xs font-medium text-stone-400">
          {t("Discord channel")}
        </label>
        {settings.connected ? (
          <span className="live-in inline-flex items-center gap-1 text-xs text-emerald-300">
            <Check className="size-3.5" aria-hidden /> {t("Connected", { context: "table.settings.discord.connected" })}
          </span>
        ) : null}
      </div>
      <p id={hintId} className="mb-2 text-xs text-stone-500">
        {t("Paste a channel webhook: in Discord, open the channel's settings, Integrations, Webhooks, New Webhook, Copy Webhook URL. Session recaps are posted there when a session ends, and players can send their share cards to it.")}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={inputId}
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void save();
            }
          }}
          placeholder={settings.connected ? t("Paste a new webhook to replace it") : t("Paste the webhook address")}
          aria-describedby={`${hintId} ${statusId}`}
          className={cn(ui.input, "min-h-10 min-w-0 flex-1 basis-52")}
        />
        <button
          type="button"
          onClick={() => void save()}
          disabled={!draft.trim() || busy !== null}
          aria-busy={busy === "save"}
          className={cn(ui.btnSmall, "min-h-10")}
        >
          {busy === "save" ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : null}
          {t("Save")}
        </button>
      </div>
      {settings.connected ? (
        <div className="live-in mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void test()}
            disabled={busy !== null}
            aria-busy={busy === "test"}
            className={cn(ui.btnSmall, "min-h-10")}
          >
            {busy === "test" ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Send className="size-3.5" aria-hidden />}
            {t("Send a test post")}
          </button>
          <button
            type="button"
            onClick={() => void remove()}
            disabled={busy !== null}
            aria-busy={busy === "remove"}
            className={cn(ui.btnSmall, "min-h-10 text-red-300")}
          >
            {busy === "remove" ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Trash2 className="size-3.5" aria-hidden />}
            {t("Remove", { context: "table.settings.discord.remove" })}
          </button>
        </div>
      ) : null}
      <p
        id={statusId}
        role="status"
        aria-live="polite"
        className={cn("mt-2 min-h-4 text-xs", shown?.tone === "error" ? "text-red-300" : "text-stone-400", status ? "live-in" : "")}
      >
        {shown?.text ?? ""}
      </p>
    </div>
  );
}
