"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { prefersStillMotion } from "@/lib/effects-mode";
import { scareFresh } from "@/lib/dm/scare-logic";
import { useT } from "@/lib/locale";
import type { ScareEvent } from "@/lib/scene/state";

// The pop scare (src/lib/dm/scare-logic.ts): a picture the Game Master
// asked to land on every screen at once. It cuts in whole, lunges and
// shudders once, holds, and fades; its sound plays as it lands. The motion
// is one cut and one move (src/app/styles/motion-app.css): nothing flashes
// or repeats, which is what makes a sudden picture a seizure risk.
//
// A device that asks for less motion (the system's setting, or this app's
// low effects) plays none of it, and no sound: the picture is under its
// passage like any other, and that seat reads it there. So does a seat it
// reaches late, or one whose tab is in the background.
//
// One that changes (two stills) cuts first to the calm picture the table
// already has under the passage, full size and still, and a beat later that
// picture turns into the frightening one. The sound waits for the turn.
//
// Any key or a tap takes it down at once.

const HOLD_MS = 1900;
const OUT_MS = 450;
// A scare that changes holds on its calm picture this long before it turns:
// long enough to be recognised as the picture already under the passage.
const CALM_MS = 900;

export function ScareFlash({
  scare,
  onDone,
  onSting,
  blocked = false,
}: {
  scare: ScareEvent | null;
  onDone: (id: string) => void;
  onSting: (cue: string) => void;
  // The table is stopped (the X-card): a scare that arrives then is dropped,
  // not kept for when play resumes.
  blocked?: boolean;
}) {
  const t = useT();
  const [shown, setShown] = useState<{ id: string; url: string; stage: "calm" | "turn" | "one"; leaving: boolean } | null>(null);

  // The latest callbacks, without making them a reason to restart.
  const done = useRef(onDone);
  const sting = useRef(onSting);
  const stopped = useRef(blocked);
  useEffect(() => {
    done.current = onDone;
    sting.current = onSting;
    stopped.current = blocked;
  }, [onDone, onSting, blocked]);

  const id = scare?.id ?? null;
  const url = scare?.url ?? "";
  const at = scare?.at ?? 0;
  const cue = scare?.sting ?? "";
  const from = scare?.from ?? "";
  useEffect(() => {
    if (!id || !url) {
      return;
    }
    if (prefersStillMotion() || document.hidden || stopped.current) {
      done.current(id);
      return;
    }
    const timers: number[] = [];
    let cancelled = false;
    const finish = () => {
      setShown(null);
      done.current(id);
    };
    // Nothing shows until the picture can: a black screen waiting on a slow
    // download is a warning, and the lunge would play on nothing.
    // Both pictures of one that changes are in hand before either shows.
    const sources = from ? [from, url] : [url];
    let waiting = sources.length;
    const land = (stage: "turn" | "one") => {
      setShown({ id, url, stage, leaving: false });
      if (cue) {
        sting.current(cue);
      }
      timers.push(window.setTimeout(() => setShown((now) => (now?.id === id ? { ...now, leaving: true } : now)), HOLD_MS));
      timers.push(window.setTimeout(finish, HOLD_MS + OUT_MS));
    };
    const ready = () => {
      waiting -= 1;
      if (cancelled || waiting > 0) {
        return;
      }
      if (!scareFresh(at, Date.now()) || stopped.current) {
        done.current(id);
        return;
      }
      if (!from) {
        land("one");
        return;
      }
      setShown({ id, url: from, stage: "calm", leaving: false });
      timers.push(window.setTimeout(() => land("turn"), CALM_MS));
    };
    let failed = false;
    for (const source of sources) {
      const picture = new Image();
      picture.onload = ready;
      picture.onerror = () => {
        if (!cancelled && !failed) {
          failed = true;
          cancelled = true;
          done.current(id);
        }
      };
      picture.src = source;
    }
    const dismiss = () => finish();
    window.addEventListener("keydown", dismiss);
    return () => {
      cancelled = true;
      window.removeEventListener("keydown", dismiss);
      for (const timer of timers) {
        window.clearTimeout(timer);
      }
    };
  }, [id, url, at, cue, from]);

  if (!shown) {
    return null;
  }

  return (
    <button
      type="button"
      aria-label={t("Close the picture")}
      onClick={() => {
        setShown(null);
        done.current(shown.id);
      }}
      className={cn(
        "scare-stage fixed inset-0 z-[80] flex cursor-default items-center justify-center overflow-hidden bg-black",
        shown.leaving && "scare-stage-out",
      )}
      style={{ transitionDuration: `${OUT_MS}ms` }}
    >
      {/* The picture is under its passage with its description; here it is the moment only. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        key={shown.stage}
        src={shown.url}
        alt=""
        className={cn(
          "scare-picture h-full w-full object-contain",
          shown.stage === "calm" && "scare-picture-calm",
          shown.stage === "turn" && "scare-picture-turn",
        )}
        draggable={false}
      />
    </button>
  );
}
