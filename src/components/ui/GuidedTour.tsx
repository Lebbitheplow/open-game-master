"use client";

import { ChevronRight, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { useLocale, useT } from "@/lib/locale";
import type { TourEnd } from "@/lib/tours/account-logic";
import { placeCard, resolveSteps, skipVanished, tourCopy, type ResolvedStep, type TourStep } from "@/lib/tours/logic";
import { ui } from "@/lib/ui";

// A spotlight walkthrough: dims the page, cuts a window around one control
// at a time, and explains it in a card beside it. Targets are elements
// carrying data-tour="name"; steps whose target is not on screen are
// skipped. The host decides when it opens (first visit, or Help) and does
// the side effects a step asks for (opening the right tab) through
// onPrepare. onClose says how it closed: "done" past the last step, "ended"
// for End the tour, Escape (which the apps' back gesture and a controller's
// B send) or a tap outside the card; the host records either on the account
// (src/lib/tours/tour-store.ts). The pure decisions live in
// src/lib/tours/logic.ts.

const SPOT_PAD = 6;

// The first laid-out element carrying the anchor. The same control can
// exist twice (the desktop rail and the phone tab bar), one of them
// display: none; the one with a box is the one to light.
function findAnchor(anchor: string): HTMLElement | null {
  for (const node of document.querySelectorAll<HTMLElement>(`[data-tour="${anchor}"]`)) {
    if (node.getClientRects().length > 0) return node;
  }
  return null;
}

type Box = { top: number; left: number; width: number; height: number };

export function GuidedTour({
  open,
  steps,
  onPrepare,
  onClose,
}: {
  open: boolean;
  steps: readonly TourStep[];
  onPrepare?: (name: string) => void;
  onClose: (how: TourEnd) => void;
}) {
  const [resolved, setResolved] = useState<ResolvedStep[] | null>(null);
  const [index, setIndex] = useState(0);
  const [spot, setSpot] = useState<Box | null>(null);
  const [card, setCard] = useState<{ top: number; left: number }>({ top: -9999, left: -9999 });
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const locale = useLocale();
  const t = useT();
  // Which way the reader last moved, so a step whose target has gone is
  // skipped onward rather than bouncing them back.
  const direction = useRef<1 | -1>(1);
  // The step whose target has been scrolled to, so one that comes late is
  // still brought into view and one already shown is not pulled back.
  const shown = useRef<ResolvedStep | null>(null);
  // Whether the step's prepare has had its moment to draw (80 ms in).
  const arrived = useRef(false);
  // What held the keyboard before the card took it, to have it back.
  const before = useRef<HTMLElement | null>(null);

  // The host's two callbacks, as it last gave them. A host that declares
  // them in its component body hands over new functions on every render (the
  // two workshop pages did), and an effect that listed them ran again each
  // time: the step's prepare was broadcast again, its target scrolled back
  // into view, the focus taken back to Next and the card laid again for 600
  // ms, whenever the page behind the tour drew itself. Read through a ref,
  // the latest function is the one called and no effect waits on which
  // function it is, so no host has to remember useCallback.
  const hostClose = useRef(onClose);
  const hostPrepare = useRef(onPrepare);
  useLayoutEffect(() => {
    hostClose.current = onClose;
    hostPrepare.current = onPrepare;
  });
  const close = useCallback((how: TourEnd) => hostClose.current(how), []);

  // Which steps apply is decided against the page a moment after the tour
  // opens, once the table has laid itself out; before that the page may
  // still be settling and every anchor would look absent. The state lands
  // inside the timeout, which is the shape the effect lint asks for.
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      setResolved(resolveSteps(steps, (anchor) => findAnchor(anchor) !== null));
      setIndex(0);
    }, 150);
    return () => {
      clearTimeout(timer);
      setResolved(null);
    };
  }, [open, steps]);

  const current = open && resolved ? resolved[index] : undefined;
  const total = resolved?.length ?? 0;
  const last = index >= total - 1;

  // Lays the spotlight over the step's target and the card beside it. The
  // first time the target is there it is scrolled into view: an editor a
  // step opens is its own download, and on a slow phone it comes after the
  // step's own measurements, off the screen with the light on nothing.
  const position = useCallback(() => {
    if (!current) return;
    const target = current.anchor ? findAnchor(current.anchor) : null;
    if (target && arrived.current && shown.current !== current) {
      shown.current = current;
      target.scrollIntoView({ block: "center", inline: "nearest" });
    }
    const rect = target?.getBoundingClientRect() ?? null;
    setSpot(
      rect
        ? {
            top: rect.top - SPOT_PAD,
            left: rect.left - SPOT_PAD,
            width: rect.width + SPOT_PAD * 2,
            height: rect.height + SPOT_PAD * 2,
          }
        : null,
    );
    const size = cardRef.current;
    const placed = placeCard(
      rect ? { top: rect.top, left: rect.left, width: rect.width, height: rect.height } : null,
      { width: size?.offsetWidth ?? 352, height: size?.offsetHeight ?? 200 },
      { width: window.innerWidth, height: window.innerHeight },
    );
    setCard({ top: placed.top, left: placed.left });
  }, [current]);

  // The step's side effect, then the target into view, then measure.
  // Positioning is asynchronous (a tab switch renders on the next frame,
  // a phone column may slide), so a few staggered measurements follow.
  // The steps were chosen when the tour opened; if the page has changed
  // since and the target is gone once the prepare has landed, the step is
  // skipped rather than shown pointing at nothing.
  useEffect(() => {
    if (!current) return;
    arrived.current = false;
    if (current.step.prepare) hostPrepare.current?.(current.step.prepare);
    const timers = [0, 80, 260, 600].map((delay) =>
      window.setTimeout(() => {
        if (delay === 260 && current.anchor && !current.step.lazy && !findAnchor(current.anchor)) {
          const next = skipVanished(index, direction.current, total);
          if (next < 0) close("done");
          else setIndex(next);
          return;
        }
        if (delay >= 80) {
          // The Help window the tour was started from hands the keyboard back
          // to its button as it finishes closing, which can be after the card
          // has taken it: the card takes it again.
          const held = document.activeElement;
          const outside = !cardRef.current?.contains(held);
          if (outside && held instanceof HTMLElement && held !== document.body) before.current = held;
          if (outside || delay === 80) nextRef.current?.focus({ preventScroll: true });
          arrived.current = true;
        }
        position();
      }, delay),
    );
    return () => timers.forEach((timer) => clearTimeout(timer));
  }, [current, position, index, total, close]);

  // The keyboard goes back to what held it (Help's button, the message box a
  // player was typing in when the tour opened by itself), unless the host or
  // the reader has already put it somewhere. Closing left it on the page's
  // body, and a keyboard or a screen reader started over from the top.
  useEffect(() => {
    if (!open) return;
    return () => {
      const back = before.current;
      before.current = null;
      if (back?.isConnected && (!document.activeElement || document.activeElement === document.body)) back.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    if (!current) return;
    const tick = () => position();
    const clock = window.setInterval(tick, 400);
    window.addEventListener("resize", tick);
    window.addEventListener("scroll", tick, true);
    return () => {
      clearInterval(clock);
      window.removeEventListener("resize", tick);
      window.removeEventListener("scroll", tick, true);
    };
  }, [current, position]);

  const step = useCallback(
    (delta: number) => {
      direction.current = delta < 0 ? -1 : 1;
      const next = index + delta;
      if (next >= total) {
        close("done");
        return;
      }
      setIndex(Math.max(0, next));
    },
    [index, total, close],
  );

  // Listening from a layout effect, so the keys are heard from the moment
  // the card is in the page: a passive effect runs after the paint, and an
  // Escape in between (a person quick on the key, the apps' back gesture)
  // was lost and the tour stayed open (tours-account on #799's run).
  useLayoutEffect(() => {
    if (!current) return;
    const onKey = (event: KeyboardEvent) => {
      // Enter on the card's own End the tour or Back is that button's press.
      const on = event.target instanceof Element ? event.target.closest("button") : null;
      if (event.key === "Enter" && on && on !== nextRef.current && cardRef.current?.contains(on)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        close("ended");
      } else if (event.key === "ArrowRight" || event.key === "Enter") {
        event.preventDefault();
        step(1);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        step(-1);
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [current, step, close]);

  if (!current) return null;
  const copy = tourCopy(current.step, locale, t);

  return (
    <>
      {/* data-guided-tour marks the tour's own surfaces so a modal sheet
          underneath (an editor a step opened) does not read a tap on the
          card as a tap outside itself and close. That sheet also sets
          pointer-events: none on the body while it is open, which these
          surfaces would inherit: a click on End the tour or Next then fell
          through to the editor behind the card, and the tour seemed to come
          back once the editor closed. So they take pointer events back. */}
      <div
        data-guided-tour
        className={cn("pointer-events-auto fixed inset-0 z-[80]", !spot && "bg-[#05030d]/75")}
        onClick={() => close("ended")}
        aria-hidden
      />
      {spot ? (
        <div
          aria-hidden
          data-tour-spot={current.anchor}
          className="pointer-events-none fixed z-[81] rounded-xl border border-amber-200/60 shadow-[0_0_0_9999px_rgba(5,3,13,0.76),0_0_24px_rgba(212,171,58,0.35)] transition-[top,left,width,height] duration-200 ease-snap motion-reduce:transition-none"
          style={{ top: spot.top, left: spot.left, width: spot.width, height: spot.height }}
        />
      ) : null}
      <div
        ref={cardRef}
        data-guided-tour
        role="dialog"
        aria-label={t("Guided tour")}
        // Which step is showing, for scripts/browser/scenarios that walk a
        // tour and check each step found its target.
        data-tour-step={current.step.id}
        className="panel ornate texture-noise pointer-events-auto fixed z-[82] w-[min(22rem,calc(100vw-1.5rem))] rounded-xl p-4 shadow-elev-2 transition-[top,left] duration-200 ease-snap motion-reduce:transition-none"
        style={{ top: card.top, left: card.left }}
      >
        <div className="flex items-center justify-between gap-2">
          <span className={ui.sectionEyebrow}>
            {t("{n} of {total}", { n: index + 1, total })}
          </span>
          <button
            type="button"
            onClick={() => close("ended")}
            aria-label={t("End the tour")}
            className="tap-reach rounded-md p-1 text-stone-500 transition-colors hover:bg-stone-800 hover:text-stone-200"
          >
            <X className="size-4" />
          </button>
        </div>
        <h3 className="mt-1.5 font-display text-base tracking-wide text-amber-50">
          {copy.title}
        </h3>
        <p className="mt-1.5 text-sm leading-relaxed text-stone-300">
          {copy.body}
        </p>
        <div className="mt-3 flex justify-end gap-2">
          {index > 0 ? (
            <button type="button" onClick={() => step(-1)} className={cn(ui.btnSmall, "pointer-coarse:min-h-10")}>
              {t("Back")}
            </button>
          ) : null}
          <button
            ref={nextRef}
            type="button"
            onClick={() => step(1)}
            className={cn(ui.btnPrimary, "h-9 px-3.5 pointer-coarse:h-10")}
          >
            {last ? t("Done", { context: "tour.done" }) : t("Next")}
            {last ? null : <ChevronRight className="size-4" />}
          </button>
        </div>
      </div>
    </>
  );
}
