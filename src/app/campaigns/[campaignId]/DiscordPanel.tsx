"use client";

import { AlertTriangle, Check, Loader2, Send, Trash2 } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { useT } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";

// The campaign's Discord channel, in its own settings (docs/sharing.md): the
// one setting the Discord posts need, and one with no default (only the GM
// has the channel). Whoever may change the campaign's settings pastes a
// channel webhook here; each session's recap goes there (on its own at a
// table the AI runs, from the recap's Post button at a table a person runs),
// and players can send their share cards to it. The address is write-only,
// as an API key is in Story AI: the field never shows it, and the server
// sends back only a mask (the last digits of its id) and the name Discord
// gives the webhook, so the GM can tell which channel it is.

export type DiscordLastPost = { at: string; ok: boolean; kind: "recap" | "share" | "test"; error?: string };
export type DiscordSettings = {
  connected: boolean;
  lastPost?: DiscordLastPost;
  masked?: string;
  name?: string;
  // Discord said the webhook no longer exists: nothing is posted until a new one is pasted.
  gone?: boolean;
  // A person runs this table: each recap waits for them to post it.
  reviewFirst?: boolean;
};

type DiscordAnswer = { connected?: boolean; canManage?: boolean; lastPost?: DiscordLastPost; masked?: string; name?: string; gone?: boolean; reviewFirst?: boolean };

function settingsFrom(body: DiscordAnswer, reviewFirst?: boolean): DiscordSettings {
  return {
    connected: Boolean(body.connected),
    ...(body.lastPost ? { lastPost: body.lastPost } : {}),
    ...(body.masked ? { masked: body.masked } : {}),
    ...(body.name ? { name: body.name } : {}),
    ...(body.gone ? { gone: true } : {}),
    ...(typeof body.reviewFirst === "boolean" ? { reviewFirst: body.reviewFirst } : reviewFirst !== undefined ? { reviewFirst } : {}),
  };
}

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
      .then((body: DiscordAnswer | null) => {
        if (!cancelled && body?.canManage) {
          setSettings(settingsFrom(body));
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
    onChange(settingsFrom(data as DiscordAnswer, settings.reviewFirst));
    setStatus({
      tone: "ok",
      text: settings.reviewFirst
        ? t("Connected. When a recap is written, post it from the recap.")
        : t("Connected. Each session's recap will be posted to this channel."),
    });
  }

  async function test() {
    setBusy("test");
    setStatus(null);
    const { ok, data } = await send("POST", { action: "test" });
    setBusy(null);
    const lastPost = data.lastPost as DiscordLastPost | undefined;
    if (lastPost) {
      onChange({ ...settings, lastPost, ...(data.gone ? { gone: true } : {}) });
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
    onChange({ connected: false, ...(settings.reviewFirst !== undefined ? { reviewFirst: settings.reviewFirst } : {}) });
    setStatus({ tone: "ok", text: t("Removed. Nothing more is posted to Discord.") });
  }

  const last = settings.lastPost;
  const when = last ? new Date(last.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "";
  const lastLine = !settings.connected || !last
    ? ""
    : last.ok
      ? t("Last post went through: {when}.", { when })
      : t("Last post did not go through ({when}): {error}", { when, error: t(last.error ?? "Discord did not take the post.") });
  const goneLine = settings.connected && settings.gone
    ? t("Discord says this webhook no longer exists (it was deleted, or its channel was). Nothing is posted until you paste a new one.")
    : "";
  const shown = status ?? (goneLine ? { tone: "error" as const, text: goneLine } : lastLine ? { tone: last?.ok ? ("ok" as const) : ("error" as const), text: lastLine } : null);

  return (
    <div data-settings-row="discord" className="reveal mt-3 rounded-lg border border-stone-800 bg-stone-950/40 p-3">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={inputId} className="text-xs font-medium text-stone-400">
          {t("Post recaps to Discord")}
        </label>
        {settings.connected && settings.gone ? (
          <span className="live-in inline-flex items-center gap-1 text-xs text-red-300">
            <AlertTriangle className="size-3.5" aria-hidden /> {t("Not working", { context: "table.settings.discord.gone" })}
          </span>
        ) : settings.connected ? (
          <span className="live-in inline-flex items-center gap-1 text-xs text-emerald-300">
            <Check className="size-3.5" aria-hidden /> {t("Connected", { context: "table.settings.discord.connected" })}
          </span>
        ) : null}
      </div>
      <div id={hintId} className="mb-2 space-y-1 text-xs text-stone-500">
        <p>
          {settings.reviewFirst
            ? t("When a session's recap is written, you read it over and post it from the recap: nothing reaches the channel until you do. Players can send their share cards there too.")
            : t("Each session's recap is posted there as soon as it is written: where you left off and the session in short. Players can send their share cards there too.")}
        </p>
        <p>
          {t("In Discord, open the channel's settings (the gear by its name), then Integrations, Webhooks, New Webhook, and Copy Webhook URL. Paste it here.")}
        </p>
      </div>
      {settings.connected && settings.masked ? (
        <p className="live-in mb-2 flex flex-wrap items-baseline gap-x-2 text-xs text-stone-300" data-discord-masked>
          {settings.name ? <span>{t("Posting as {name}", { name: settings.name })}</span> : null}
          <span className="font-mono text-[11px] text-stone-500">{settings.masked}</span>
        </p>
      ) : null}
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
