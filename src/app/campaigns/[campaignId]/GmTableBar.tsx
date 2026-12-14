"use client";

import { gmTableErrorDisplay } from "@/lib/i18n/gm-tracker-display-logic";

import { useState } from "react";
import { Eye, EyeOff, Hourglass, Monitor, Pause, Play, Plus, RotateCcw, Square } from "lucide-react";
import { shellHost } from "@/lib/shell-host";
import { navigateTo } from "@/lib/navigation";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { readStored, writeStored } from "@/lib/safe-storage";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useGmDesk } from "@/app/campaigns/[campaignId]/GmDesk";
import { TimerChip, useTimerBell, useTimerReading } from "@/app/campaigns/[campaignId]/TableTimerFace";
import {
  BONUS_SECONDS,
  COUNTDOWN_LENGTHS,
  DEFAULT_COUNTDOWN_SECONDS,
  DEFAULT_TURN_SECONDS,
  TIMER_LABEL_MAX,
  TURN_LENGTHS,
  timerTurnOf,
  type TimerKind,
} from "@/lib/dm/table-timer-logic";

type TimedEncounter = Parameters<typeof timerTurnOf>[0];

// The GM's two table controls that are not rulings: the timer and the
// standby screen. They sit at the top of the fight tracker and of the
// console, so the timer and the curtain are one reach away in a fight and
// out of one.
//
// Neither is a setting. The timer does nothing until the GM starts one; the
// curtain is up until they lower it. The length last picked is remembered on
// this device, so a table that always plays one-minute turns starts one with
// two taps.

const BUTTON =
  "inline-flex min-h-10 items-center gap-1.5 rounded-md border px-3 py-1 text-xs disabled:opacity-40 motion-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60";
const ICON =
  "inline-flex size-10 items-center justify-center rounded-md border border-stone-700 text-stone-300 hover:text-stone-100 disabled:opacity-40 motion-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60";

const LAST_KEY = "odm.gmTimer.last";

function lastPicked(): { kind: TimerKind; turn: number; countdown: number } {
  try {
    const raw = JSON.parse(readStored(LAST_KEY) ?? "null") as { kind?: string; turn?: number; countdown?: number } | null;
    return {
      kind: raw?.kind === "countdown" ? "countdown" : "turn",
      turn: Number.isFinite(raw?.turn) ? Number(raw?.turn) : DEFAULT_TURN_SECONDS,
      countdown: Number.isFinite(raw?.countdown) ? Number(raw?.countdown) : DEFAULT_COUNTDOWN_SECONDS,
    };
  } catch {
    return { kind: "turn", turn: DEFAULT_TURN_SECONDS, countdown: DEFAULT_COUNTDOWN_SECONDS };
  }
}

function lengthWords(t: ReturnType<typeof useT>, seconds: number): string {
  return seconds < 60 ? t("{n} sec", { n: seconds }) : seconds % 60 ? t("{m} min {s} sec", { m: Math.floor(seconds / 60), s: seconds % 60 }) : t("{n} min", { n: seconds / 60 });
}

export function GmTableBar({ campaignId, encounter }: { campaignId: string; encounter: TimedEncounter }) {
  const t = useT();
  const desk = useGmDesk();
  const capabilities = useCapabilities();
  const [setting, setSetting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pick, setPick] = useState(lastPicked);
  const [label, setLabel] = useState("");
  const timer = desk?.tableTimer ?? null;
  const reading = useTimerReading(timer, encounter);
  useTimerBell(timer, reading);
  // An older host has neither route: its GM sees the tracker without these.
  if (!desk || !hostOffers(capabilities, "gmTableTools")) {
    return null;
  }
  const inFight = timerTurnOf(encounter) !== null;
  // A turn timer needs a fight: out of one the picker starts on a countdown.
  const kind: TimerKind = inFight ? pick.kind : "countdown";
  const seconds = kind === "turn" ? pick.turn : pick.countdown;

  async function post(path: "timer" | "curtain", body: unknown) {
    if (busy) return false;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/dm/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(data.error ?? t("The timer would not take that."));
        return false;
      }
      return true;
    } catch {
      setError(t("Could not reach the table."));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function start() {
    const next = { ...pick, kind };
    writeStored(LAST_KEY, JSON.stringify(next));
    const ok = await post("timer", { op: "start", kind, seconds, ...(kind === "countdown" && label.trim() ? { label: label.trim() } : {}) });
    if (ok) {
      setSetting(false);
      setLabel("");
    }
  }

  const curtainDown = Boolean(desk.curtain);

  // The TV view (table/page.tsx): a second window on the desktop app's other
  // display, a new tab in a browser (dragged to the TV, or cast), and on a
  // phone the view itself, for a phone mirrored to the screen.
  async function openTv() {
    const path = `/campaigns/${campaignId}/table`;
    const shell = shellHost();
    if (shell?.openTableScreen && (await shell.openTableScreen(campaignId).catch(() => false))) {
      return;
    }
    if (shell?.navigation) {
      navigateTo(path);
      return;
    }
    window.open(path, "_blank", "noopener");
  }
  const lengths = kind === "turn" ? TURN_LENGTHS : COUNTDOWN_LENGTHS;

  return (
    <div className="space-y-1.5" data-gm-table-bar="">
      <div className="flex flex-wrap items-center gap-1.5">
        {reading ? (
          <>
            <TimerChip reading={reading} className="motion-pop" />
            <span role="group" aria-label={t("Timer controls")} className="flex items-center gap-1">
              {reading.state === "paused" ? (
                <button type="button" disabled={busy} onClick={() => void post("timer", { op: "resume" })} aria-label={t("Let the timer run")} title={t("Let the timer run")} className={ICON}>
                  <Play className="size-4" />
                </button>
              ) : (
                <button type="button" disabled={busy || reading.state === "held"} onClick={() => void post("timer", { op: "pause" })} aria-label={t("Hold the timer")} title={t("Hold the timer")} className={ICON}>
                  <Pause className="size-4" />
                </button>
              )}
              <button type="button" disabled={busy} onClick={() => void post("timer", { op: "add" })} aria-label={t("{n} seconds more", { n: BONUS_SECONDS })} title={t("{n} seconds more", { n: BONUS_SECONDS })} className={cn(ICON, "w-auto gap-0.5 px-2 text-xs")}>
                <Plus className="size-3.5" />
                {BONUS_SECONDS}
              </button>
              <button type="button" disabled={busy} onClick={() => void post("timer", { op: "restart" })} aria-label={t("Start the timer over")} title={t("Start the timer over")} className={ICON}>
                <RotateCcw className="size-4" />
              </button>
              <button type="button" disabled={busy} onClick={() => void post("timer", { op: "stop" })} aria-label={t("Put the timer away")} title={t("Put the timer away")} className={cn(ICON, "hover:text-red-300")}>
                <Square className="size-4" />
              </button>
            </span>
          </>
        ) : (
          <button
            type="button"
            aria-expanded={setting}
            onClick={() => setSetting((open) => !open)}
            className={cn(BUTTON, setting ? "border-amber-600 bg-amber-950/50 text-amber-100" : "border-stone-700 text-stone-300 hover:text-stone-100")}
          >
            <Hourglass className="size-4" />
            {t("Timer")}
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          aria-pressed={curtainDown}
          onClick={() => void post("curtain", { down: !curtainDown })}
          title={curtainDown ? t("Show the table again") : t("Hide the board and scene from the table while you set up")}
          className={cn(
            BUTTON,
            "ml-auto",
            curtainDown ? "border-violet-500 bg-violet-950/60 text-violet-100 shadow-glow-gold" : "border-stone-700 text-stone-300 hover:text-stone-100",
          )}
        >
          {curtainDown ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
          {curtainDown ? t("Show the table") : t("Standby screen")}
        </button>
        <button
          type="button"
          onClick={() => void openTv()}
          title={t("Open the table view for a TV: the board, the turn order and the timer, as the players see them")}
          className={cn(BUTTON, "border-stone-700 text-stone-300 hover:text-stone-100")}
        >
          <Monitor className="size-4" />
          {t("TV view")}
        </button>
      </div>
      {curtainDown ? (
        <p className="reveal text-[11px] text-violet-200/80">
          {t("The players and the TV see a standby screen in place of the board and the scene. Hidden creatures stay hidden either way.")}
        </p>
      ) : null}
      {setting && !reading ? (
        <div className="reveal space-y-2 rounded-md border border-stone-800 bg-stone-950/70 p-2" role="group" aria-label={t("Start a timer")}>
          {inFight ? (
            <SegmentedControl<TimerKind>
              size="sm"
              label={t("Kind of timer")}
              value={kind}
              onChange={(value) => setPick((current) => ({ ...current, kind: value }))}
              options={[
                { value: "turn", label: t("Each turn") },
                { value: "countdown", label: t("Countdown") },
              ]}
            />
          ) : null}
          <p className="text-[11px] leading-4 text-stone-500">
            {kind === "turn"
              ? t("Starts over each time the turn passes, and waits while the enemies act. When it runs out the table hears a bell; the turn is still yours to end.")
              : t("Runs once, for a scene: the ritual completes, the bridge burns through. Everyone sees it count down.")}
          </p>
          <div role="radiogroup" aria-label={t("How long")} className="flex flex-wrap gap-1">
            {lengths.map((length) => (
              <button
                key={length}
                type="button"
                role="radio"
                aria-checked={seconds === length}
                onClick={() => setPick((current) => ({ ...current, [kind]: length }))}
                className={cn(
                  "min-h-10 rounded-full border px-3 text-xs motion-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60",
                  seconds === length ? "border-amber-600 bg-amber-950/60 text-amber-100" : "border-stone-700 text-stone-400 hover:text-stone-200",
                )}
              >
                {lengthWords(t, length)}
              </button>
            ))}
          </div>
          {kind === "countdown" ? (
            <label className="block text-[11px] text-stone-400">
              {t("What it counts down to (shown with it)")}
              <input
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                maxLength={TIMER_LABEL_MAX}
                placeholder={t("The ritual completes")}
                className="mt-1 min-h-10 w-full rounded-md border border-stone-700 bg-stone-950 px-2 text-xs text-stone-200 placeholder:text-stone-600 motion-input"
              />
            </label>
          ) : null}
          <div className="flex gap-1.5">
            <button type="button" disabled={busy} onClick={() => void start()} className={cn(BUTTON, "border-amber-700 bg-amber-950/50 text-amber-100")}>
              <Play className="size-4" />
              {t("Start {length}", { length: lengthWords(t, seconds) })}
            </button>
            <button type="button" onClick={() => setSetting(false)} className={cn(BUTTON, "border-stone-700 text-stone-400 hover:text-stone-200")}>
              {t("Cancel")}
            </button>
          </div>
        </div>
      ) : null}
      {error ? <p role="alert" className="motion-shake text-[11px] text-red-400">{gmTableErrorDisplay(error, t.locale)}</p> : null}
    </div>
  );
}
