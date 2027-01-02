"use client";

import { useEffect, useRef, useState } from "react";
import { ScheduleSection } from "@/components/ScheduleSection";
import { Dialog } from "@/components/ui/Dialog";
import { GameIcon } from "@/components/ui/GameIcon";
import { Tooltip } from "@/components/ui/Tooltip";
import { SessionBanner, bannerButtonClass } from "@/app/campaigns/[campaignId]/SessionBanner";
import { useLocale, useT } from "@/lib/locale";
import {
  nextSessionWordsT,
  pickNextSession,
  sessionWhenLocal,
  type NextSession,
  type SessionHold,
} from "@/lib/dm/session-hold-logic";
import type { ScheduledSession } from "@/lib/db/scheduling";
import { RecapProgressLine } from "@/app/campaigns/[campaignId]/SessionRecapReader";
import { markRecapRead, openSessionRecap, useSessionRecaps } from "@/app/campaigns/[campaignId]/session-recaps-client";

// End the session or start the next (issue 586): the header carries it from
// sm up, the phone's table menu below. Only whoever steers the story or the
// party lead is handed one (src/lib/dm/session-hold-logic.ts).
export type SessionControl = {
  // Between sessions: the button starts the next one.
  held: boolean;
  // The session it would start.
  next: number;
  onEnd: () => void;
  onStart: () => void;
  // Add a session played elsewhere (src/lib/session-upload), for whoever
  // keeps the story's record; absent for everyone else.
  onAdd?: () => void;
};

// Between sessions, shown to every seat (src/lib/dm/session-hold.ts). It
// floats under the header, as a break's banner does, so a phone on the
// party or map tab sees it too, and it carries what the table needs until
// it meets again: when that is, the RSVP (the lobby's schedule, which the
// table had no way back to once play began), and for whoever may, Start.
// The story, the sheets and table talk stay open underneath. The button to
// the schedule wears the name of what it opens: it said "Next session", and a
// table read that as the way to begin one, which is Start's. A finger has
// only the label to go by; a mouse and the keyboard also get a line on each
// button, in the header's own words where the header has the same one
// (SessionHeader.tsx).
export function SessionHoldBanner({
  hold,
  campaignId,
  meUserId,
  isLead,
  members,
  scheduleVersion,
  mayStart,
  onStart,
  onAddSession,
  recaps = false,
}: {
  hold: SessionHold | null;
  campaignId: string;
  meUserId: string;
  isLead: boolean;
  members: Array<{ userId: string; username: string; avatar?: { url?: string } | null }>;
  scheduleVersion: number;
  mayStart: boolean;
  onStart: () => Promise<void>;
  // A table that played elsewhere brings that session in from here, where
  // it waits between sessions.
  onAddSession?: () => void;
  // The host keeps session recaps (SERVER_FEATURES.sessionRecaps).
  recaps?: boolean;
}) {
  const [top, setTop] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [next, setNext] = useState<NextSession | null | undefined>(undefined);
  const t = useT();
  const locale = useLocale();
  const held = hold !== null;
  // The session that just ended: its recap, written in the background.
  const { sessions } = useSessionRecaps(campaignId, held && recaps);
  const last = hold ? sessions.find((session) => session.number === hold.number) : undefined;
  const lastReady = last?.status === "ready";
  // Under the session header, whatever its height (TableBreakBanner.tsx).
  useEffect(() => {
    if (!held) {
      return;
    }
    const header = document.querySelector<HTMLElement>(".session-header");
    if (!header) {
      return;
    }
    const place = () => setTop(Math.round(header.getBoundingClientRect().bottom) + 6);
    place();
    const observer = new ResizeObserver(place);
    observer.observe(header);
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [held]);
  // Floating over the top of the side panel, the banner hid its tabs on a
  // phone (Story > Sessions among them, wanted most between sessions), so
  // the panel leaves room under it wherever the two overlap
  // (--session-hold-clear in session.css). The chronicle does the same
  // (--session-hold-clear-story): a short one, a table's first session
  // brought in from elsewhere above all, lay wholly under the banner and
  // its Last session card, with nothing to scroll into the clear.
  const floatRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = document.documentElement;
    const float = floatRef.current;
    if (!held || !float) {
      root.style.removeProperty("--session-hold-clear");
      root.style.removeProperty("--session-hold-clear-story");
      return;
    }
    const measure = () => {
      const box = float.firstElementChild?.getBoundingClientRect();
      const panel = [...document.querySelectorAll<HTMLElement>(".side-panel-body")].find((element) => element.getBoundingClientRect().width > 0);
      const area = panel?.getBoundingClientRect();
      const overlaps = Boolean(box && area && box.right > area.left && box.left < area.right && box.bottom > area.top);
      root.style.setProperty("--session-hold-clear", overlaps && box && area ? `${Math.max(0, Math.round(box.bottom - area.top) + 8)}px` : "0px");
      const story = [...document.querySelectorAll<HTMLElement>(".session-transcript")].find((element) => element.getBoundingClientRect().width > 0)?.getBoundingClientRect();
      const covers = Boolean(box && story && box.right > story.left && box.left < story.right && box.bottom > story.top);
      root.style.setProperty("--session-hold-clear-story", covers && box && story ? `${Math.max(0, Math.round(box.bottom - story.top) + 8)}px` : "0px");
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(float);
    window.addEventListener("resize", measure);
    // The panel column comes and goes on a phone (Table and the panel tabs).
    const timer = window.setInterval(measure, 1_000);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      window.clearInterval(timer);
      root.style.removeProperty("--session-hold-clear");
      root.style.removeProperty("--session-hold-clear-story");
    };
  }, [held]);
  // The next meeting, read again whenever the schedule changes.
  useEffect(() => {
    if (!held) {
      return;
    }
    let cancelled = false;
    fetch(`/api/campaigns/${campaignId}/schedule`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { sessions?: ScheduledSession[] } | null) => {
        if (!cancelled) setNext(pickNextSession(data?.sessions ?? [], Date.now()));
      })
      .catch(() => {
        if (!cancelled) setNext(null);
      });
    return () => {
      cancelled = true;
    };
  }, [held, campaignId, scheduleVersion]);
  if (!hold) {
    return null;
  }
  async function start() {
    setBusy(true);
    try {
      await onStart();
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div
        ref={floatRef}
        className="pointer-events-none fixed inset-x-0 top-[calc(4.25rem+env(safe-area-inset-top))] z-[51] flex justify-center px-3"
        style={top === null ? undefined : { top }}
      >
        <SessionBanner
          glyph="rest-long"
          title={t("Session {n} is over", { n: hold.number })}
          className="session-hold-banner pointer-events-auto w-full max-w-xl shadow-elev-2"
          actions={
            <>
              {lastReady && !last?.unread ? (
                <button type="button" onClick={() => openSessionRecap(hold.number)} className={bannerButtonClass(false)} data-session-recap-open="">
                  {t("Recap", { context: "session.hold.recap" })}
                </button>
              ) : null}
              <Tooltip content={t("When the table meets next, and whether everyone can make it.")} side="bottom">
                <button
                  type="button"
                  onClick={() => setScheduleOpen(true)}
                  className={bannerButtonClass(!mayStart)}
                  data-session-schedule=""
                >
                  {t("The schedule")}
                </button>
              </Tooltip>
              {onAddSession ? (
                <Tooltip content={t("Bring in a session played somewhere else: record it here, upload a recording, or paste a transcript or notes.")} side="bottom">
                  <button type="button" onClick={onAddSession} className={bannerButtonClass(false)} data-session-add="">
                    {t("Add a session")}
                  </button>
                </Tooltip>
              ) : null}
              {mayStart ? (
                <Tooltip content={t("Pick the story up where it stopped. Everyone at the table is back in play.")} side="bottom">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void start()}
                    className={bannerButtonClass(true)}
                    data-session-start=""
                  >
                    {t("Start session {n}", { n: hold.number + 1 })}
                  </button>
                </Tooltip>
              ) : null}
            </>
          }
        >
          <span role="status" className="block text-sm text-stone-300" data-session-next="">
            {next === undefined ? " " : nextSessionWordsT(t, next, next ? sessionWhenLocal(next.startsAt, locale) : "")}
          </span>
          <span className="block text-xs text-stone-400">
            {t("The story waits where it stopped. Sheets, the chronicle and OOC table talk stay open.")}
          </span>
          {last && (last.status === "writing" || last.status === "queued") ? (
            <span className="mt-2 block">
              <RecapProgressLine progress={last.progress} />
            </span>
          ) : null}
          {last && lastReady && last.unread ? (
            <LastSessionCard
              number={hold.number}
              leftOff={last.leftOff}
              onDismiss={() => void markRecapRead(campaignId, hold.number)}
            />
          ) : null}
        </SessionBanner>
      </div>
      <Dialog
        open={scheduleOpen}
        onOpenChange={setScheduleOpen}
        title={t("The schedule")}
        icon={<GameIcon icon={{ kind: "glyph", key: "tab-session" }} size="size-6" />}
      >
        <ScheduleSection
          campaignId={campaignId}
          meUserId={meUserId}
          isLead={isLead}
          usernames={Object.fromEntries(members.map((member) => [member.userId, member.username]))}
          avatars={Object.fromEntries(members.map((member) => [member.userId, member.avatar?.url]))}
          version={scheduleVersion}
        />
      </Dialog>
    </>
  );
}

// "Last session": offered to each seat between sessions until they read it.
// Read the recap opens the whole thing; Not now marks it read, and the
// banner's Recap button (and Story > Sessions) open it again any time.
function LastSessionCard({ number, leftOff, onDismiss }: { number: number; leftOff: string; onDismiss: () => void }) {
  const t = useT();
  return (
    <span className="reveal mt-2 block rounded-lg border border-amber-500/35 bg-amber-500/[0.07] p-2.5" data-last-session="">
      <span className="eyebrow block text-[10px] text-amber-300/90">{t("Last session: the recap is ready")}</span>
      {leftOff ? <span className="session-recap-text mt-1 line-clamp-3 text-sm">{leftOff}</span> : null}
      <span className="mt-2 flex flex-wrap gap-1.5">
        <button type="button" onClick={() => openSessionRecap(number)} className={bannerButtonClass(true)} data-last-session-read="">
          {t("Read the recap")}
        </button>
        <button type="button" onClick={onDismiss} className={bannerButtonClass(false)} data-last-session-dismiss="">
          {t("Not now")}
        </button>
      </span>
    </span>
  );
}
