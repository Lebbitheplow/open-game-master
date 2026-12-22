"use client";

import { RefreshCw, Send, Settings } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { SocialMark } from "@/components/share/SocialMark";
import { cn } from "@/lib/cn";
import { useLocale, useT } from "@/lib/locale";
import type { RecapPostAction, RecapPostState } from "@/lib/discord/recap-post-logic";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { KitButton } from "./PanelKit";
import { RECAPS_CHANGED_EVENT } from "./session-recaps-client";

// The recap's way into the campaign's Discord channel, in the reader of
// whoever runs the story (src/lib/discord/recap-post.ts). At a table a
// person runs, nothing is posted until they press Post; at a table the AI
// runs it went on its own, and this says so. One button, by where the post
// stands: Post to Discord, Update the post (the recap changed since), Post
// again, or Try again. With no channel yet, one quiet line says where to
// add it.

type PostView = {
  connected: boolean;
  gone: boolean;
  channel: string;
  reviewFirst: boolean;
  state: RecapPostState | null;
  postedAt: string | null;
  retryAt: string | null;
  error: string;
  changedSincePost: boolean;
  action: RecapPostAction;
};

const ACTION_LABELS: Record<Exclude<RecapPostAction, null>, string> = {
  post: "Post to Discord",
  update: "Update the post",
  again: "Post again",
  retry: "Try again",
};

function DiscordBadge() {
  return (
    <span aria-hidden="true" className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-[#5865F2]">
      <SocialMark id="discord" className="size-3.5" />
    </span>
  );
}

export function DiscordRecapPost({ campaignId, number, onOpenSettings }: { campaignId: string; number: number; onOpenSettings?: () => void }) {
  const t = useT();
  const locale = useLocale();
  const capabilities = useCapabilities();
  const offered = capabilities !== null && hostOffers(capabilities, "discordRecaps");
  const [post, setPost] = useState<PostView | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!offered) return;
    let cancelled = false;
    fetch(`/api/campaigns/${campaignId}/session-recaps/${number}/discord`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { post?: PostView | null } | null) => {
        if (!cancelled) setPost(data?.post ?? null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [campaignId, number, offered, version]);

  // The post moved on the server (sent on its own, waited out, refused), or
  // the recap changed: read again.
  useEffect(() => {
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<{ campaignId: string; type: string; payload: { number?: number } }>).detail;
      if (detail.campaignId !== campaignId || detail.payload.number !== number) return;
      if (detail.type === "session_recap_discord" || detail.type === "session_recap_updated") setVersion((current) => current + 1);
    };
    window.addEventListener(RECAPS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(RECAPS_CHANGED_EVENT, onChange);
  }, [campaignId, number]);

  const press = useCallback(async () => {
    setBusy(true);
    setNotice(null);
    const response = await fetch(`/api/campaigns/${campaignId}/session-recaps/${number}/discord`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "post" }),
    }).catch(() => null);
    const data = ((await response?.json().catch(() => null)) ?? {}) as { mode?: string; error?: string; post?: PostView };
    setBusy(false);
    if (data.post) setPost(data.post);
    if (!response) {
      setNotice({ tone: "error", text: t("Could not reach the server.", { context: "table.errors.unreachable" }) });
    } else if (response.ok) {
      setNotice({ tone: "ok", text: data.mode === "updated" ? t("The post in Discord now shows this recap.") : t("Posted to Discord.") });
    } else {
      setNotice({ tone: "error", text: typeof data.error === "string" ? t(data.error) : t("The post did not go through. Try again.") });
    }
  }, [campaignId, number, t]);

  if (!offered || !post) return null;

  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }) : "");

  if (!post.connected) {
    return (
      <p className="reveal flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-stone-400" data-discord-recap="none">
        <DiscordBadge />
        <span className="min-w-0 flex-1">{t("Want recaps in your group's Discord? Add the channel once and each recap can go there.")}</span>
        {onOpenSettings ? (
          <KitButton className="min-h-10" onClick={onOpenSettings}>
            <Settings className="size-3.5" aria-hidden="true" /> {t("Add a Discord channel")}
          </KitButton>
        ) : null}
      </p>
    );
  }

  let line: string;
  let tone: "calm" | "warn" = "calm";
  if (post.gone) {
    line = t("Discord says the channel's webhook no longer exists, so this recap was not posted. Paste a new one in the settings.");
    tone = "warn";
  } else if (post.state === "queued") {
    line = post.retryAt
      ? t("Not posted yet: {error} It is tried again at {when}.", { error: t(post.error || "Discord did not take the post."), when: when(post.retryAt) })
      : t("Posting to Discord…");
  } else if (post.state === "posted") {
    line = post.changedSincePost
      ? t("Posted {when}. The recap has changed since: update the post so the channel reads the new words.", { when: when(post.postedAt) })
      : post.channel
        ? t("Posted as {name}, {when}.", { name: post.channel, when: when(post.postedAt) })
        : t("Posted to Discord, {when}.", { when: when(post.postedAt) });
  } else if (post.state === "failed") {
    line = t("The post did not go through: {error}", { error: t(post.error || "Discord did not take the post.") });
    tone = "warn";
  } else if (post.state === "skipped") {
    line = t("This session ended without a Discord post. You can still post it.");
  } else if (post.reviewFirst) {
    line = t("Nothing reaches your players' channel until you send it. Read the recap over, edit anything, then post it.");
  } else {
    line = t("Post where we left off and the session in short to your Discord channel.");
  }

  return (
    <section
      aria-labelledby={`discord-recap-${number}`}
      data-discord-recap={post.gone ? "gone" : (post.state ?? "ready")}
      className={cn(
        "reveal rounded-lg border p-3",
        tone === "warn" ? "border-red-400/40 bg-red-500/[0.06]" : "border-[#5865F2]/40 bg-[#5865F2]/[0.07]",
      )}
    >
      <div className="flex items-center gap-2">
        <DiscordBadge />
        <h3 id={`discord-recap-${number}`} className="eyebrow text-[10px] text-stone-200">
          {t("Discord")}
        </h3>
      </div>
      <p className="mt-1.5 text-sm text-stone-200">{line}</p>
      {post.action === "post" && !post.gone ? (
        <p className="mt-1 text-xs text-stone-400">
          {t("The post carries where we left off and the session in short, never the GM's notes or a player's own recap.")}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className={cn("motion-pop mt-1.5 text-xs", notice.tone === "error" ? "text-red-300" : "text-emerald-300")}>
          {notice.text}
        </p>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-1.5">
        {post.action ? (
          <KitButton
            tone={post.action === "again" ? "small" : "primary"}
            busy={busy}
            disabled={busy}
            onClick={() => void press()}
            data-discord-action={post.action}
            className="min-h-10"
          >
            {busy ? null : post.action === "post" ? <Send className="size-3.5" aria-hidden="true" /> : <RefreshCw className="size-3.5" aria-hidden="true" />}
            {t(ACTION_LABELS[post.action])}
          </KitButton>
        ) : null}
        {post.gone && onOpenSettings ? (
          <KitButton tone="primary" className="min-h-10" onClick={onOpenSettings}>
            <Settings className="size-3.5" aria-hidden="true" /> {t("Open Discord settings")}
          </KitButton>
        ) : null}
      </div>
    </section>
  );
}
