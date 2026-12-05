"use client";

import { useEffect, useRef, useState, type DragEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { GameIcon } from "@/components/ui/GameIcon";
import type { DollPlaceId } from "@/components/sheet/paperdoll-logic";
import type { IconRef } from "@/lib/icons";
import { overlayRoot } from "@/lib/overlay-root";

// Dragging a carried item's chip onto its place on the paperdoll puts it on:
// the same change the place's own row makes with a press, which stays the
// way a keyboard, a screen reader and a finger do it. Built on pointer
// events, as the Party panel's handles are (PartyOrder.tsx), and not on the
// browser's drag and drop, which never fires for a finger: a phone can be
// let in later by lifting the one check below, with a long press to start
// and the sheet's scrolling held while it lasts.
//
// The way back is the same drag turned round: what is worn is picked up
// from its place (or from its row in the open place, where a place holds
// several) and dropped on the list to take it off.

// What is being dragged and where it may land.
export type DollDrag = {
  name: string;
  place: DollPlaceId;
  // Picked up from the doll to be taken off, not from the list to be put on.
  off: boolean;
  // The pointer is over where it may land now (its place, or the list for
  // one being taken off), so letting go makes the change.
  over: boolean;
};

type Held = { name: string; place: DollPlaceId; off: boolean; pointerId: number; x: number; y: number; moved: boolean };

// A press that moves less than this is a press, not a drag.
const SLOP = 6;

function placeAt(x: number, y: number): string | null {
  for (const element of document.elementsFromPoint(x, y)) {
    const tile = (element as HTMLElement).closest?.("[data-doll-place]") as HTMLElement | null;
    if (tile) {
      return tile.dataset.dollPlace ?? null;
    }
  }
  return null;
}

// Whether the pointer is over the list of what is carried.
function overPack(x: number, y: number): boolean {
  return document.elementsFromPoint(x, y).some((element) => (element as HTMLElement).closest?.("[data-doll-pack]"));
}

export function useDollDrag({
  placeOf,
  onDrop,
  liftOf,
  onLift,
}: {
  // The place a chip's item may be dropped on, or null for one that cannot
  // be dragged (paperdoll-logic.ts dollDropPlace).
  placeOf: (name: string) => DollPlaceId | null;
  onDrop: (name: string) => void;
  // The place a worn row may be picked up from, or null for one that cannot
  // be (paperdoll-logic.ts dollLiftPlace).
  liftOf: (name: string) => DollPlaceId | null;
  onLift: (name: string) => void;
}) {
  const held = useRef<Held | null>(null);
  const [drag, setDrag] = useState<(DollDrag & { x: number; y: number }) | null>(null);
  const dragging = drag !== null;

  // Escape puts the item back, and must not also shut the sheet under it.
  useEffect(() => {
    if (!dragging) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        held.current = null;
        setDrag(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [dragging]);

  function onPointerDown(event: PointerEvent<HTMLElement>) {
    // A mouse or a pen only: a finger on the chips is scrolling the sheet.
    if (event.pointerType === "touch" || event.button !== 0) {
      return;
    }
    const target = event.target as HTMLElement;
    // The chip's own ⓘ stays a button.
    if (target.closest("button, a")) {
      return;
    }
    const name = (target.closest("[data-chip]") as HTMLElement | null)?.dataset.chip;
    const place = name ? placeOf(name) : null;
    if (!name || !place) {
      return;
    }
    // No text is selected as the pointer leaves the chip.
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    held.current = { name, place, off: false, pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
  }

  // On the doll: a place holding one worn thing, or a worn thing's row in
  // the open place. The place is a button, so nothing is taken from the
  // press here: the pointer is captured only once it has moved, and a press
  // that stays put still opens the place.
  function onDollPointerDown(event: PointerEvent<HTMLElement>) {
    if (event.pointerType === "touch" || event.button !== 0) {
      return;
    }
    const target = event.target as HTMLElement;
    const from = target.closest("[data-doll-carry]") as HTMLElement | null;
    const button = target.closest("button, a");
    // A row's own buttons (wear, attune) stay buttons.
    if (!from || (button && button !== from && from.contains(button))) {
      return;
    }
    const name = from.dataset.dollCarry;
    const place = name ? liftOf(name) : null;
    if (!name || !place) {
      return;
    }
    held.current = { name, place, off: true, pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
  }

  function onPointerMove(event: PointerEvent<HTMLElement>) {
    const now = held.current;
    if (!now || now.pointerId !== event.pointerId) {
      return;
    }
    // The button came up somewhere this element never heard of it (a press
    // on a place that slid off the doll before it had moved far enough to be
    // captured): that press is over.
    if (event.buttons === 0) {
      held.current = null;
      setDrag(null);
      return;
    }
    if (!now.moved && Math.hypot(event.clientX - now.x, event.clientY - now.y) < SLOP) {
      return;
    }
    if (!now.moved && !event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    now.moved = true;
    const over = now.off ? overPack(event.clientX, event.clientY) : placeAt(event.clientX, event.clientY) === now.place;
    setDrag({ name: now.name, place: now.place, off: now.off, x: event.clientX, y: event.clientY, over });
  }

  function end(event: PointerEvent<HTMLElement>, drop: boolean) {
    const now = held.current;
    if (!now || now.pointerId !== event.pointerId) {
      return;
    }
    held.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setDrag(null);
    if (!drop || !now.moved) {
      return;
    }
    if (now.off) {
      if (overPack(event.clientX, event.clientY)) onLift(now.name);
    } else if (placeAt(event.clientX, event.clientY) === now.place) {
      onDrop(now.name);
    }
  }

  const rest = {
    onPointerMove,
      onPointerUp: (event: PointerEvent<HTMLElement>) => end(event, true),
      onPointerCancel: (event: PointerEvent<HTMLElement>) => end(event, false),
      // Capture can be lost with no pointerup (the window loses focus mid
      // drag): the item would stay stuck to the pointer until Escape. After a
      // real pointerup `end` has already cleared the drag, so this does nothing.
      onLostPointerCapture: (event: PointerEvent<HTMLElement>) => end(event, false),
  };
  return {
    drag,
    // Spread on the element that holds the chips.
    source: { onPointerDown, ...rest },
    // Spread on the doll. A place and a worn row both show the item's
    // picture, an <img>, and the press on the doll is left to the browser
    // so a place still opens: grabbed by its picture, the browser began
    // dragging the image itself and cancelled the pointer, so the item
    // dropped before it had moved. Refused here, the pointer stays ours.
    dollSource: {
      onPointerDown: onDollPointerDown,
      onDragStart: (event: DragEvent<HTMLElement>) => {
        if (held.current) event.preventDefault();
      },
      ...rest,
    },
  };
}

// The item under the pointer while it is carried. On the page's own body, so
// the sheet's scrolling and its opening motion cannot move or clip it, and
// never in the pointer's way: the place under it is what the drag reads. In
// the apps that is the element the game is drawn into (overlay-root.ts):
// on the body itself it had none of the game's styles there, so it sat
// unplaced at the foot of the page instead of following the pointer.
export function DollDragGhost({ x, y, label, icon, over }: { x: number; y: number; label: string; icon: IconRef; over: boolean }) {
  if (typeof document === "undefined") {
    return null;
  }
  return createPortal(
    <div
      aria-hidden="true"
      data-doll-ghost
      data-over={over ? "" : undefined}
      style={{ left: x + 10, top: y + 10 }}
      className={
        "pointer-events-none fixed z-[1000] flex max-w-[14rem] items-center gap-1.5 rounded border bg-stone-900 px-2 py-1 text-xs text-stone-100 shadow-lg " +
        (over ? "border-amber-400" : "border-stone-500")
      }
    >
      <GameIcon icon={icon} size="size-6" />
      <span className="truncate">{label}</span>
    </div>,
    overlayRoot(),
  );
}
