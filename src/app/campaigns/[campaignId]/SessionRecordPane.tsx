"use client";

import { Mic, Pause, Play, Square, Trash2 } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { ui } from "@/lib/ui";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import type { UploadView } from "@/lib/session-upload/service";
import { timerWords } from "@/lib/session-upload/upload-logic";
import {
  discardRecording,
  pauseRecording,
  resumeRecording,
  startRecording,
  stopRecording,
  useRecording,
} from "@/app/campaigns/[campaignId]/session-recorder";

// "Record here": a big clock, a level meter that shows the microphone
// hears the table, pause, and stop. Pieces reach the server as it records,
// and the recording carries on when this dialog is closed.

export function SessionRecordPane({
  campaignId,
  attendees,
  onAdded,
  onBack,
}: {
  campaignId: string;
  attendees: string[];
  onAdded: (upload: UploadView) => void;
  onBack: () => void;
}) {
  const t = useT();
  const recording = useRecording();
  const [error, setError] = useState("");
  const state = recording?.state ?? { status: "idle" as const, seconds: 0, level: 0, unsent: 0, error: "" };

  async function start() {
    setError("");
    try {
      await startRecording(campaignId, attendees);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  }

  async function stop() {
    setError("");
    try {
      onAdded(await stopRecording());
    } catch (failure) {
      setError(failure instanceof Error && failure.message !== "unsent" ? failure.message : "");
    }
  }

  async function discard() {
    const sure = await appConfirm(t("Throw this recording away? Nothing of it is kept."), {
      title: t("Discard the recording?"),
      actionLabel: t("Discard"),
      tone: "danger",
    });
    if (!sure) return;
    await discardRecording();
    onBack();
  }

  const live = state.status === "recording" || state.status === "paused" || state.status === "stopping";
  const levelWidth = Math.round(Math.min(1, state.level) * 100);
  const words =
    state.status === "idle"
      ? t("One microphone in the middle of the table hears everyone. You can close this window while you play; the recording carries on as long as this page stays open.")
      : state.status === "starting"
        ? t("Opening the microphone...")
        : state.status === "recording"
          ? t("Recording. The screen stays on, and the recording reaches the server every few seconds.")
          : state.status === "paused"
            ? t("Paused. Nothing is recorded until you carry on.")
            : state.status === "stopping"
              ? t("Sending the last of the recording...")
              : state.error || t("Stopped.");

  return (
    <div className="reveal space-y-4" data-session-recorder={state.status}>
      <div className="flex flex-col items-center gap-3 rounded-xl border border-stone-700/60 bg-stone-900/40 px-4 py-6 text-center">
        <span
          className={cn(
            "flex size-14 items-center justify-center rounded-full border",
            state.status === "recording" ? "breathe border-red-400/60 bg-red-950/50 text-red-200" : "border-amber-400/40 bg-stone-950 text-amber-200",
          )}
          aria-hidden="true"
        >
          <Mic className="size-6" />
        </span>
        <p className="font-display text-4xl tabular-nums tracking-wider text-amber-50">{timerWords(state.seconds)}</p>
        <div className="h-2 w-full max-w-xs overflow-hidden rounded-full bg-stone-800" aria-hidden="true">
          <div
            className={cn("h-full rounded-full transition-[width] duration-100", state.status === "recording" ? "bg-emerald-400/80" : "bg-stone-600")}
            style={{ width: `${live ? Math.max(2, levelWidth) : 0}%` }}
          />
        </div>
        <p key={state.status} role="status" className="live-in text-sm leading-6 text-stone-300">
          {words}
        </p>
        {state.unsent > 15 ? (
          <p role="alert" className="text-xs text-amber-300">
            {t("{seconds} seconds are waiting to reach the server. The connection seems slow; they go as soon as it can.", { seconds: Math.round(state.unsent) })}
          </p>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="text-sm text-red-300">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {!recording || (state.status === "error" && state.error.startsWith("The microphone")) ? (
          <button type="button" onClick={() => void start()} className={ui.btnPrimary}>
            <Mic aria-hidden="true" className="size-4" /> {t("Start recording")}
          </button>
        ) : null}
        {state.status === "recording" ? (
          <button type="button" onClick={pauseRecording} className={ui.btnSecondary}>
            <Pause aria-hidden="true" className="size-4" /> {t("Pause")}
          </button>
        ) : null}
        {state.status === "paused" ? (
          <button type="button" onClick={resumeRecording} className={ui.btnSecondary}>
            <Play aria-hidden="true" className="size-4" /> {t("Carry on")}
          </button>
        ) : null}
        {live || (state.status === "error" && !state.error.startsWith("The microphone")) ? (
          <button type="button" disabled={state.status === "stopping"} onClick={() => void stop()} className={ui.btnPrimary}>
            <Square aria-hidden="true" className="size-4" /> {t("Stop and add to the story")}
          </button>
        ) : null}
        {live ? (
          <button type="button" onClick={() => void discard()} className={cn(ui.btnSmall, "h-10")}>
            <Trash2 aria-hidden="true" className="size-4" /> {t("Discard")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
