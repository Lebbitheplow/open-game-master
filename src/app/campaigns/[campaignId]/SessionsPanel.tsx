"use client";

import { ChevronRight, RotateCw, Square } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "@/components/EmptyState";
import { SectionHead } from "@/components/ui/SectionHead";
import { cn } from "@/lib/cn";
import { useLocale, useT } from "@/lib/locale";
import { sessionLength } from "@/lib/dm/session-recap-logic";
import { KitButton, LoadFailed } from "./PanelKit";
import { RecapProgressLine } from "./SessionRecapReader";
import { openSessionRecap, recapAction, sessionDate, useSessionRecaps, type SessionListEntry } from "./session-recaps-client";

// Story > Sessions: every session the table has ended, newest first, with
// its date, how long it ran, who was there and its recap. A row opens the
// recap; one still being written says how far along it is. Whoever steers
// the story writes a missing recap, stops one, or writes recaps for the
// sessions played before recaps were kept.
export function SessionsPanel({ campaignId, steersStory }: { campaignId: string; steersStory: boolean }) {
  const t = useT();
  const { sessions, missing, loaded, error, reload } = useSessionRecaps(campaignId);
  const [busy, setBusy] = useState<string>("");
  const [notice, setNotice] = useState("");

  async function backfill() {
    setBusy("backfill");
    const response = await fetch(`/api/campaigns/${campaignId}/session-recaps`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "backfill" }),
    }).catch(() => null);
    setBusy("");
    const data = await response?.json().catch(() => ({}));
    setNotice(response?.ok ? t("Writing {count} recaps in the background. Nobody gets a notification for these.", { count: Number(data?.queued) || 0 }) : t("That did not work. Try again."));
    reload();
  }

  async function act(number: number, action: "regenerate" | "cancel") {
    setBusy(`${action}:${number}`);
    const problem = await recapAction(campaignId, number, action);
    setBusy("");
    setNotice(problem);
    reload();
  }

  if (error) {
    return <LoadFailed error={error} onRetry={reload} />;
  }
  if (!loaded) {
    return (
      <div className="space-y-2" aria-busy="true">
        <span className="skeleton-block block h-14 w-full rounded-lg" />
        <span className="skeleton-block block h-14 w-full rounded-lg" />
      </div>
    );
  }
  if (!sessions.length) {
    return (
      <EmptyState
        art="scrolls"
        size="sm"
        title={t("No sessions yet")}
        hint={
          steersStory
            ? t("When you end a session with End the session at the top of the table, its recap is written here for everyone, and each player gets their own.")
            : t("When the GM ends a session, its recap is written here, with your own part in it.")
        }
      />
    );
  }

  return (
    <div className="space-y-2">
      <SectionHead title={t("Sessions")} glyph="tab-session" aside={sessions.length} />
      {steersStory && missing > 0 ? (
        <div className="reveal rounded-lg border border-amber-500/30 bg-amber-500/[0.05] p-2.5">
          <p className="text-xs text-stone-300">
            {missing === 1 ? t("One earlier session has no recap yet.") : t("{count} earlier sessions have no recap yet.", { count: missing })}
          </p>
          <KitButton tone="secondary" className="mt-2 w-full justify-center" busy={busy === "backfill"} disabled={busy !== ""} onClick={() => void backfill()}>
            {busy === "backfill" ? null : <RotateCw className="size-3.5" />} {missing === 1 ? t("Write its recap") : t("Write recaps for earlier sessions")}
          </KitButton>
        </div>
      ) : null}
      {notice ? (
        <p role="status" className="motion-pop text-xs text-amber-200/90">
          {notice}
        </p>
      ) : null}
      <ol className="stagger space-y-1.5">
        {sessions.map((session) => (
          <SessionRow key={session.number} session={session} steersStory={steersStory} busy={busy} onAct={act} />
        ))}
      </ol>
    </div>
  );
}

function SessionRow({
  session,
  steersStory,
  busy,
  onAct,
}: {
  session: SessionListEntry;
  steersStory: boolean;
  busy: string;
  onAct: (number: number, action: "regenerate" | "cancel") => void;
}) {
  const t = useT();
  const locale = useLocale();
  const writing = session.status === "writing" || session.status === "queued";
  const readable = session.status === "ready" || (writing && session.attendees.length > 0);
  const length = sessionLength(session.startedAt, session.endedAt);
  const there = session.attendees.length;
  const meta = [sessionDate(session.endedAt, locale), length, there ? t("{count} there", { count: there }) : ""].filter(Boolean).join(" · ");
  const badge =
    session.unread ? t("New") : session.status === "ready" ? "" : writing ? t("Writing") : session.status === "failed" ? t("Not written") : session.status === "cancelled" ? t("Stopped") : t("No recap");
  return (
    <li className="panel rounded-lg">
      <button
        type="button"
        disabled={!readable && !writing}
        onClick={() => openSessionRecap(session.number)}
        className={cn("pk-tap flex w-full items-center gap-2.5 rounded-lg p-2.5 text-left motion-press", (readable || writing) && "hover:bg-stone-800/40")}
        aria-label={t("Open the recap of session {n}", { n: session.number })}
        data-session-row={session.number}
      >
        <span className="font-display text-lg leading-none text-amber-200/90 tabular-nums" aria-hidden="true">
          {session.number}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm text-stone-100">{t("Session {n}", { n: session.number })}</span>
          <span className="block truncate text-[11px] text-stone-400">{meta}</span>
        </span>
        {badge ? (
          <span className={cn("motion-pop shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold", session.unread ? "bg-gradient-to-b from-amber-200 to-amber-400 text-stone-950" : "border border-stone-600/60 text-stone-300")}>
            {badge}
          </span>
        ) : null}
        {readable || writing ? <ChevronRight className="size-4 shrink-0 text-stone-500" aria-hidden="true" /> : null}
      </button>
      {writing ? (
        <div className="px-2.5 pb-2.5">
          <RecapProgressLine progress={session.progress} />
          {steersStory ? (
            <KitButton tone="link" className="mt-1" disabled={busy !== ""} onClick={() => onAct(session.number, "cancel")}>
              <Square className="size-3" /> {t("Stop writing")}
            </KitButton>
          ) : null}
        </div>
      ) : steersStory && session.status !== "ready" ? (
        <div className="px-2.5 pb-2.5">
          <KitButton busy={busy === `regenerate:${session.number}`} disabled={busy !== ""} onClick={() => onAct(session.number, "regenerate")}>
            {busy === `regenerate:${session.number}` ? null : <RotateCw className="size-3.5" />} {t("Write its recap")}
          </KitButton>
        </div>
      ) : null}
    </li>
  );
}
