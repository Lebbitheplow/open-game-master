"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Swords } from "lucide-react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { registerOutputContext } from "@/lib/audio-devices";
import { useChimeMuted } from "@/app/campaigns/[campaignId]/useChatChime";
import {
  formatTimer,
  readTimer,
  timerFace,
  timerShown,
  timerTurnOf,
  timerUrgent,
  type TableTimer,
  type TimerReading,
} from "@/lib/dm/table-timer-logic";

type TimedEncounter = Parameters<typeof timerTurnOf>[0];

// The time left on the GM's table timer, read again four times a second
// while it runs (table-timer-logic.ts). Each face reads its own clock, so a
// running timer repaints the face and nothing else on the table.
export function useTimerReading(timer: TableTimer | null, encounter: TimedEncounter): TimerReading | null {
  const turn = timerTurnOf(encounter);
  const [now, setNow] = useState(() => Date.now());
  const ticking = Boolean(timer) && timer?.pausedAt === null;
  // A held timer reads its own pausedAt, so the clock only has to move
  // while one runs.
  useEffect(() => {
    if (!ticking) {
      return;
    }
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [ticking, timer]);
  return readTimer(timer, now, turn);
}

// A small bell when the time runs out: three falling notes, synthesized so no
// audio ships, through the output picked in the device settings. It rings
// once per run on each screen that shows the timer, and is quiet where the
// player muted the table's chimes.
let bellContext: AudioContext | null = null;
function ringBell() {
  try {
    if (!bellContext) {
      bellContext = registerOutputContext(new AudioContext());
    }
    const ctx = bellContext;
    if (ctx.state === "suspended") {
      void ctx.resume();
    }
    const start = ctx.currentTime;
    for (const [index, frequency] of [1568, 1318.5, 1046.5].entries()) {
      const at = start + index * 0.16;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.16, at + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.6);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.65);
    }
  } catch {
    // No usable audio output; the face's own pulse still says it.
  }
}

export function useTimerBell(timer: TableTimer | null, reading: TimerReading | null) {
  const muted = useChimeMuted();
  const rungFor = useRef<string | null>(null);
  // A run is the timer and the moment it counts from: a turn passing or a
  // restart is a new run with a bell of its own.
  const run = timer ? `${timer.id}:${timer.from}:${reading?.totalMs ?? 0}` : null;
  const wasRunning = useRef(false);
  useEffect(() => {
    if (!reading || !run) {
      wasRunning.current = false;
      return;
    }
    if (reading.state === "running") {
      wasRunning.current = true;
      return;
    }
    // Only a timer seen running here rings: a screen opened on a timer that
    // ran out a minute ago does not.
    if (reading.state === "done" && wasRunning.current && rungFor.current !== run) {
      rungFor.current = run;
      wasRunning.current = false;
      if (!muted) {
        ringBell();
      }
    }
  }, [reading, run, muted]);
}

function stateWords(t: ReturnType<typeof useT>, reading: TimerReading): string {
  if (reading.state === "held") return t("Enemies' turn", { context: "timer.held" });
  if (reading.state === "paused") return t("On hold", { context: "timer.paused" });
  if (reading.state === "done") return t("Time!", { context: "timer.done" });
  return reading.kind === "turn" ? t("Turn timer") : reading.label ?? t("Countdown");
}

// A ring that empties as the time runs out, with the time beside it: the
// GM's tracker header and the players' boards wear this one.
export function TimerChip({ reading, className }: { reading: TimerReading; className?: string }) {
  const t = useT();
  const circumference = 2 * Math.PI * 9;
  const urgent = timerUrgent(reading);
  return (
    <span
      role="timer"
      aria-live="off"
      aria-label={`${stateWords(t, reading)}: ${formatTimer(reading.remainingMs)}`}
      data-timer-state={reading.state}
      className={cn(
        "timer-chip inline-flex min-h-9 items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-xs tabular-nums transition-colors duration-[260ms] ease-settle",
        reading.state === "done"
          ? "timer-done border-red-500/70 bg-red-950/60 text-red-100"
          : urgent
            ? "border-red-700/70 bg-red-950/40 text-red-200"
            : "border-amber-800/70 bg-stone-950/70 text-amber-100",
        className,
      )}
    >
      <svg viewBox="0 0 22 22" className="size-5 shrink-0 -rotate-90" aria-hidden="true">
        <circle cx="11" cy="11" r="9" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2.5" />
        <circle
          cx="11"
          cy="11"
          r="9"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - reading.fraction)}
          className="transition-[stroke-dashoffset] duration-300 ease-linear"
        />
      </svg>
      {reading.state === "held" ? (
        <Swords className="size-3.5 shrink-0" aria-hidden="true" />
      ) : reading.state === "paused" ? (
        <Pause className="size-3.5 shrink-0" aria-hidden="true" />
      ) : null}
      <span>{reading.state === "held" ? stateWords(t, reading) : formatTimer(reading.remainingMs)}</span>
      {reading.label && reading.state !== "held" ? (
        <span className="hidden max-w-[10rem] truncate font-sans text-[11px] text-stone-300 @md:inline">{reading.label}</span>
      ) : null}
    </span>
  );
}

// The players' boards: the chip when the GM's timer shows, nothing otherwise,
// and the bell when it runs out.
export function TableTimerBadge({ timer, encounter, className, quiet = false }: { timer: TableTimer | null; encounter: TimedEncounter; className?: string; quiet?: boolean }) {
  const reading = useTimerReading(timer, encounter);
  useTimerBell(quiet ? null : timer, reading);
  if (!timerShown(reading)) {
    return null;
  }
  return <TimerChip reading={reading} className={cn("motion-pop", className)} />;
}

// The TV's timer: big enough to read across the room, drawn as the
// setting's own clock (timerFace).
export function TableTimerTv({ timer, encounter, genre }: { timer: TableTimer | null; encounter: TimedEncounter; genre?: string | null }) {
  const t = useT();
  const reading = useTimerReading(timer, encounter);
  useTimerBell(timer, reading);
  if (!timerShown(reading)) {
    return null;
  }
  const face = timerFace(genre);
  const urgent = timerUrgent(reading);
  return (
    <div
      role="timer"
      aria-label={`${stateWords(t, reading)}: ${formatTimer(reading.remainingMs)}`}
      data-timer-state={reading.state}
      data-timer-face={face}
      className={cn("tv-timer animate-fade-up", urgent && "tv-timer-urgent", reading.state === "done" && "timer-done")}
    >
      {face === "candle" ? <CandleFace fraction={reading.fraction} lit={reading.state === "running"} /> : face === "ring" ? <RingFace fraction={reading.fraction} /> : <HourglassFace fraction={reading.fraction} running={reading.state === "running"} />}
      <div className="tv-timer-text">
        <span className="tv-timer-time">{reading.state === "held" ? "" : formatTimer(reading.remainingMs)}</span>
        <span className="tv-timer-label">{stateWords(t, reading)}</span>
      </div>
    </div>
  );
}

// Sand runs from the top bulb into the bottom one as the time goes.
function HourglassFace({ fraction, running }: { fraction: number; running: boolean }) {
  const top = Math.max(0, Math.min(1, fraction));
  return (
    <svg viewBox="0 0 100 160" className="tv-timer-art" aria-hidden="true">
      <defs>
        <clipPath id="tv-hourglass-top">
          <path d="M18 14 H82 C82 52 56 66 52 80 H48 C44 66 18 52 18 14 Z" />
        </clipPath>
        <clipPath id="tv-hourglass-bottom">
          <path d="M48 80 H52 C56 94 82 108 82 146 H18 C18 108 44 94 48 80 Z" />
        </clipPath>
      </defs>
      <rect x="10" y="4" width="80" height="10" rx="3" className="tv-hourglass-frame" />
      <rect x="10" y="146" width="80" height="10" rx="3" className="tv-hourglass-frame" />
      <path d="M18 14 C18 52 44 66 48 80 C44 94 18 108 18 146 M82 14 C82 52 56 66 52 80 C56 94 82 108 82 146" className="tv-hourglass-glass" />
      {/* The top sand sinks from its surface; the bottom heap rises. */}
      <g clipPath="url(#tv-hourglass-top)">
        <rect x="0" y={14 + 66 * (1 - top)} width="100" height={66 * top} className="tv-hourglass-sand" />
      </g>
      <g clipPath="url(#tv-hourglass-bottom)">
        <rect x="0" y={146 - 66 * (1 - top)} width="100" height={66 * (1 - top)} className="tv-hourglass-sand" />
      </g>
      {running && top > 0 ? <line x1="50" y1="78" x2="50" y2="146" className="tv-hourglass-stream" /> : null}
    </svg>
  );
}

// A candle that burns down: the wax shortens with the time left, and the
// flame gutters out when it is gone.
function CandleFace({ fraction, lit }: { fraction: number; lit: boolean }) {
  const left = Math.max(0, Math.min(1, fraction));
  const height = 18 + 100 * left;
  const top = 150 - height;
  return (
    <svg viewBox="0 0 100 160" className="tv-timer-art" aria-hidden="true">
      <ellipse cx="50" cy="152" rx="34" ry="6" className="tv-candle-dish" />
      <rect x="32" y={top} width="36" height={height} rx="4" className="tv-candle-wax" />
      <path d={`M36 ${top + 4} q2 10 0 16`} className="tv-candle-drip" />
      <line x1="50" y1={top} x2="50" y2={top - 6} className="tv-candle-wick" />
      {lit && left > 0 ? (
        <g className="tv-candle-flame" style={{ transformOrigin: `50px ${top - 6}px` }}>
          <path d={`M50 ${top - 30} C60 ${top - 16} 58 ${top - 6} 50 ${top - 5} C42 ${top - 6} 40 ${top - 16} 50 ${top - 30} Z`} />
        </g>
      ) : null}
    </svg>
  );
}

// A lit ring that drains, for a setting that runs on machines.
function RingFace({ fraction }: { fraction: number }) {
  const circumference = 2 * Math.PI * 42;
  return (
    <svg viewBox="0 0 100 100" className="tv-timer-art tv-timer-ring" aria-hidden="true">
      <circle cx="50" cy="50" r="42" className="tv-ring-track" />
      <circle
        cx="50"
        cy="50"
        r="42"
        className="tv-ring-fill"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - Math.max(0, Math.min(1, fraction)))}
      />
    </svg>
  );
}
