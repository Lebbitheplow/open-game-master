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
// Any key or a tap takes it down at once.

const HOLD_MS = 1900;
const OUT_MS = 450;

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
  const [shown, setShown] = useState<{ id: string; url: string; leaving: boolean } | null>(null);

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
    const picture = new Image();
    picture.onload = () => {
      if (cancelled) {
        return;
      }
      if (!scareFresh(at, Date.now()) || stopped.current) {
        done.current(id);
        return;
      }
      setShown({ id, url, leaving: false });
      if (cue) {
        sting.current(cue);
      }
      timers.push(window.setTimeout(() => setShown((now) => (now?.id === id ? { ...now, leaving: true } : now)), HOLD_MS));
      timers.push(window.setTimeout(finish, HOLD_MS + OUT_MS));
    };
    picture.onerror = () => {
      if (!cancelled) {
        done.current(id);
      }
    };
    picture.src = url;
    const dismiss = () => finish();
    window.addEventListener("keydown", dismiss);
    return () => {
      cancelled = true;
      window.removeEventListener("keydown", dismiss);
      for (const timer of timers) {
        window.clearTimeout(timer);
      }
    };
  }, [id, url, at, cue]);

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
      <img src={shown.url} alt="" className="scare-picture h-full w-full object-contain" draggable={false} />
    </button>
  );
}
