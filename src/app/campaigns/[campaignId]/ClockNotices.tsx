"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useT } from "@/lib/locale";
import { overlayRoot } from "@/lib/overlay-root";
import { ClockFace } from "./ClockFace";

// The GM's notice that a progress clock has filled (story_clock_filled, sent
// only to the seats that hold the story's secrets). It stays until the GM
// dismisses it: the moment it promised is now on the storyteller's arc, and
// whoever runs the table should know before the storyteller plays it.

export function ClockNotices({
  campaignId,
  notices,
  onDismiss,
}: {
  campaignId: string;
  notices: Array<{ clockId: string; name: string; fills: string }>;
  onDismiss: (clockId: string) => void;
}) {
  const t = useT();
  // A notice only ever arrives over the live stream, in the browser, so the
  // overlay root is there to portal into whenever there is one to show.
  if (!notices.length || typeof document === "undefined") return null;
  return createPortal(
    <div className="pointer-events-none fixed inset-x-2 top-16 z-[60] flex flex-col items-end gap-2 sm:inset-x-auto sm:right-4" aria-live="polite" data-clock-notices="">
      {notices.map((notice) => (
        <div
          key={notice.clockId}
          role="status"
          className="live-in pointer-events-auto flex w-full max-w-sm items-start gap-2.5 rounded-xl border border-red-400/50 bg-stone-950/95 p-3 shadow-xl"
          data-clock-notice={notice.clockId}
        >
          <ClockFace segments={1} filled={1} size={32} label={t("A clock has filled")} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-red-200">{t("\"{name}\" has filled", { name: notice.name })}</p>
            {notice.fills ? <p className="text-xs leading-snug text-stone-300">{notice.fills}</p> : null}
            {/* &clock= makes the address this notice's own, so the table
                switches even when it was opened on the clocks already; the
                notice has done its job once followed. */}
            <Link
              href={`/campaigns/${campaignId}?panel=story&section=clocks&clock=${encodeURIComponent(notice.clockId)}`}
              onClick={() => onDismiss(notice.clockId)}
              className="mt-1 inline-flex min-h-10 items-center text-[11px] text-amber-200 underline"
            >
              {t("Open the clocks")}
            </Link>
          </div>
          <button
            type="button"
            onClick={() => onDismiss(notice.clockId)}
            aria-label={t("Dismiss the notice about \"{name}\"", { name: notice.name })}
            className="grid size-10 shrink-0 place-items-center rounded-md text-stone-400 hover:text-stone-100"
          >
            <X className="size-4" />
          </button>
        </div>
      ))}
    </div>,
    overlayRoot(),
  );
}
