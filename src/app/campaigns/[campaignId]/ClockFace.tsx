"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import { prefersReducedMotion } from "@/lib/effects-mode";

// A progress clock drawn as a circle of wedges. A wedge that fills springs
// out from the centre and glows; one taken back sinks away; a clock that
// fills rings once. Motion is the Web Animations API on the wedges
// themselves, so nothing waits on React state and the browser scenario can
// see each move with getAnimations().

const SPRING = "cubic-bezier(0.34, 1.56, 0.64, 1)";

function wedgePath(index: number, segments: number, radius: number, centre: number): string {
  const gap = segments > 8 ? 0.035 : 0.05;
  const start = (index / segments) * Math.PI * 2 - Math.PI / 2 + gap;
  const end = ((index + 1) / segments) * Math.PI * 2 - Math.PI / 2 - gap;
  const point = (angle: number) => `${(centre + radius * Math.cos(angle)).toFixed(2)} ${(centre + radius * Math.sin(angle)).toFixed(2)}`;
  const large = end - start > Math.PI ? 1 : 0;
  return `M ${centre} ${centre} L ${point(start)} A ${radius} ${radius} 0 ${large} 1 ${point(end)} Z`;
}

export function ClockFace({
  segments,
  filled,
  size = 44,
  label,
  className,
}: {
  segments: number;
  filled: number;
  size?: number;
  // What a screen reader hears: the clock's name and how full it is.
  label: string;
  className?: string;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const before = useRef(filled);

  useEffect(() => {
    const was = before.current;
    before.current = filled;
    const root = svg.current;
    if (!root || was === filled || prefersReducedMotion()) return;
    const wedges = Array.from(root.querySelectorAll<SVGPathElement>("[data-wedge]"));
    if (filled > was) {
      wedges.slice(was, filled).forEach((wedge, order) => {
        wedge.animate(
          [
            { transform: "scale(0.2)", opacity: 0.2, filter: "brightness(1.8)" },
            { transform: "scale(1.08)", opacity: 1, filter: "brightness(1.4)", offset: 0.7 },
            { transform: "scale(1)", opacity: 1, filter: "brightness(1)" },
          ],
          { duration: 520, delay: order * 90, easing: SPRING, fill: "backwards" },
        );
      });
    } else {
      wedges.slice(filled, was).forEach((wedge) => {
        wedge.animate([{ opacity: 1, transform: "scale(1)" }, { opacity: 0.35, transform: "scale(0.85)" }, { opacity: 1, transform: "scale(1)" }], {
          duration: 380,
          easing: "ease-out",
        });
      });
    }
    if (filled >= segments && was < segments) {
      root.animate(
        [
          { transform: "rotate(0deg) scale(1)" },
          { transform: "rotate(-8deg) scale(1.12)" },
          { transform: "rotate(6deg) scale(1.08)" },
          { transform: "rotate(0deg) scale(1)" },
        ],
        { duration: 700, delay: Math.max(0, filled - was - 1) * 90 + 300, easing: "ease-in-out" },
      );
    }
  }, [filled, segments]);

  const centre = 50;
  const full = filled >= segments;
  return (
    <svg
      ref={svg}
      viewBox="0 0 100 100"
      width={size}
      height={size}
      role="img"
      aria-label={label}
      className={cn("shrink-0 overflow-visible", className)}
      data-clock-face=""
      data-filled={filled}
      data-segments={segments}
    >
      <circle cx={centre} cy={centre} r={47} className={cn("fill-stone-950/60 stroke-[3]", full ? "stroke-red-400/80" : "stroke-amber-500/40")} />
      {Array.from({ length: segments }, (_, index) => (
        <path
          key={index}
          data-wedge=""
          d={wedgePath(index, segments, 42, centre)}
          style={{ transformOrigin: "50px 50px", transformBox: "view-box" }}
          className={cn(
            "transition-[fill] duration-300",
            index < filled ? (full ? "fill-red-400/90" : "fill-amber-400/90") : "fill-stone-700/50",
          )}
        />
      ))}
    </svg>
  );
}
