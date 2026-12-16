"use client";

// The die on a digital-dice roll card, which the player can pick up and
// throw: drag it and let go (a flick, or carried off and released) and the
// roll is released, as the Roll button and a shake release it. The server
// draws the number either way (src/lib/dice/throw-logic.ts).
//
// The die in the well stays where it is; what follows the pointer is a copy
// laid over the page, so no card or panel clips it on the way. The copy goes
// where the game's own overlays go (overlay-root.ts): in the apps the
// stylesheet reaches nothing outside the game's root.
//
// A pointer's affordance only. The card's Roll button is the control for a
// keyboard and a screen reader, so the die is hidden from both.

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CheckDie } from "@/app/campaigns/[campaignId]/SkillCheckCard";
import { cn } from "@/lib/cn";
import { judgeRelease, throwFlight, THROW_SLOP, type ThrowSample } from "@/lib/dice/throw-logic";
import { useT } from "@/lib/locale";
import { overlayRoot } from "@/lib/overlay-root";
import { prefersReducedMotion } from "@/lib/effects-mode";

// The card's own colours, which the copy needs once it leaves the card.
const CARRIED = ["--check-well", "--check-die", "--check-die-edge", "--check-face"];
const BACK_MS = 240;
const SNAP = "cubic-bezier(0.2, 0.9, 0.3, 1.2)";
const FLIGHT = "cubic-bezier(0.15, 0.6, 0.3, 1)";

function reducedMotion(): boolean {
  return typeof window !== "undefined" && prefersReducedMotion();
}

type Carry = {
  pointerId: number;
  ghost: HTMLElement | null;
  // Where the well sits on the page, and where in it the pointer took hold.
  left: number;
  top: number;
  startX: number;
  startY: number;
  samples: ThrowSample[];
};

export function ThrowDie({
  sides,
  busy,
  disabled = false,
  onThrow,
}: {
  sides: number;
  // The roll is on its way to the server.
  busy: boolean;
  disabled?: boolean;
  onThrow: () => void;
}) {
  const t = useT();
  const wellRef = useRef<HTMLSpanElement | null>(null);
  const carryRef = useRef<Carry | null>(null);
  // The die has left the well: thrown, and not yet answered.
  const [away, setAway] = useState(false);
  const [carried, setCarried] = useState(false);
  const sentRef = useRef(false);

  // A throw the server refused (the card is still here and no longer busy)
  // puts the die back in its well.
  useEffect(() => {
    if (busy) {
      sentRef.current = true;
      return;
    }
    if (sentRef.current) {
      sentRef.current = false;
      setAway(false);
    }
  }, [busy]);

  const dropGhost = useCallback(() => {
    carryRef.current?.ghost?.remove();
    carryRef.current = null;
    setCarried(false);
  }, []);
  useEffect(() => dropGhost, [dropGhost]);

  const lift = (carry: Carry) => {
    const well = wellRef.current;
    if (!well || carry.ghost) {
      return;
    }
    const ghost = well.cloneNode(true) as HTMLElement;
    const colours = getComputedStyle(well);
    for (const name of CARRIED) {
      ghost.style.setProperty(name, colours.getPropertyValue(name));
    }
    // The die alone is carried: its well and the glow around it stay put.
    ghost.querySelector(".check-halo")?.remove();
    ghost.querySelector<HTMLElement>(".check-well")?.style.setProperty("background", "transparent");
    ghost.removeAttribute("title");
    // A picture of the die, not a second die: nothing of the well's own
    // state or its pointer's cursor rides along.
    ghost.removeAttribute("data-throw-die");
    ghost.classList.remove("throw-die-idle");
    ghost.dataset.throwGhost = "";
    ghost.setAttribute("aria-hidden", "true");
    Object.assign(ghost.style, {
      position: "fixed",
      left: `${carry.left}px`,
      top: `${carry.top}px`,
      width: `${well.offsetWidth}px`,
      height: `${well.offsetHeight}px`,
      margin: "0",
      zIndex: "70",
      pointerEvents: "none",
      willChange: "transform",
      filter: "drop-shadow(0 10px 14px rgba(0, 0, 0, 0.45))",
    });
    overlayRoot(well).appendChild(ghost);
    carry.ghost = ghost;
    setCarried(true);
  };

  const place = (carry: Carry, x: number, y: number) => {
    const dx = x - carry.startX;
    const dy = y - carry.startY;
    // The die rolls in the hand as it is carried: a turn every 240px.
    carry.ghost?.style.setProperty("transform", `translate(${dx}px, ${dy}px) rotate(${(dx / 240) * 360}deg) scale(1.12)`);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLSpanElement>) => {
    if (disabled || busy || away || carryRef.current || (event.pointerType === "mouse" && event.button !== 0)) {
      return;
    }
    const well = wellRef.current;
    if (!well) {
      return;
    }
    const box = well.getBoundingClientRect();
    carryRef.current = {
      pointerId: event.pointerId,
      ghost: null,
      left: box.left,
      top: box.top,
      startX: event.clientX,
      startY: event.clientY,
      samples: [{ x: event.clientX, y: event.clientY, at: event.timeStamp }],
    };
    try {
      well.setPointerCapture(event.pointerId);
    } catch {
      // A pointer already gone: the release below never comes, and the next
      // press starts over.
      carryRef.current = null;
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLSpanElement>) => {
    const carry = carryRef.current;
    if (!carry || carry.pointerId !== event.pointerId) {
      return;
    }
    carry.samples.push({ x: event.clientX, y: event.clientY, at: event.timeStamp });
    if (carry.samples.length > 24) {
      // The first sample is where it was picked up, and stays.
      carry.samples.splice(1, carry.samples.length - 24);
    }
    if (!carry.ghost && Math.hypot(event.clientX - carry.startX, event.clientY - carry.startY) >= THROW_SLOP) {
      lift(carry);
    }
    place(carry, event.clientX, event.clientY);
  };

  const release = (event: ReactPointerEvent<HTMLSpanElement>, cancelled: boolean) => {
    const carry = carryRef.current;
    if (!carry || carry.pointerId !== event.pointerId) {
      return;
    }
    const well = wellRef.current;
    carry.samples.push({ x: event.clientX, y: event.clientY, at: event.timeStamp });
    const judged = judgeRelease(carry.samples);
    const ghost = carry.ghost;
    if (!ghost) {
      // Pressed and let go without moving: the die answers with a rock in
      // its well, which says it can be picked up.
      carryRef.current = null;
      if (!cancelled && !reducedMotion()) {
        well?.animate([{ rotate: "0deg" }, { rotate: "-14deg" }, { rotate: "10deg" }, { rotate: "0deg" }], { duration: 320, easing: SNAP });
      }
      return;
    }
    const from = ghost.style.transform;
    if (cancelled || !judged.thrown) {
      // Set down: back to the well.
      carryRef.current = null;
      const back = reducedMotion() ? null : ghost.animate([{ transform: from }, { transform: "translate(0px, 0px) rotate(0deg) scale(1)" }], { duration: BACK_MS, easing: SNAP, fill: "forwards" });
      const done = () => {
        ghost.remove();
        setCarried(false);
      };
      if (back) back.finished.then(done, done);
      else done();
      return;
    }
    carryRef.current = null;
    setAway(true);
    setCarried(false);
    const flight = throwFlight(judged);
    const dx = event.clientX - carry.startX + flight.dx;
    const dy = event.clientY - carry.startY + flight.dy;
    const flown = reducedMotion()
      ? null
      : ghost.animate(
          [
            { transform: from, opacity: 1 },
            { transform: `translate(${dx}px, ${dy}px) rotate(${flight.turns * 360}deg) scale(0.6)`, opacity: 0 },
          ],
          { duration: flight.ms, easing: FLIGHT, fill: "forwards" },
        );
    const gone = () => ghost.remove();
    if (flown) flown.finished.then(gone, gone);
    else gone();
    onThrow();
  };

  const idle = !busy && !away && !disabled;
  return (
    <span
      ref={wellRef}
      aria-hidden="true"
      data-throw-die={away ? "away" : carried ? "carried" : busy ? "busy" : "idle"}
      title={idle ? t("Drag the die and let go to throw it") : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => release(event, false)}
      onPointerCancel={(event) => release(event, true)}
      className={cn("throw-die relative inline-flex shrink-0 select-none", idle && "throw-die-idle")}
      style={{ touchAction: idle ? "none" : undefined }}
    >
      <span className={cn("inline-flex", (away || carried) && "throw-die-out")}>
        <CheckDie state={busy && !away ? "waiting" : "idle"} sides={sides} halo={idle && !carried} />
      </span>
    </span>
  );
}
