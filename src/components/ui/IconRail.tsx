"use client";

import type { LucideIcon } from "lucide-react";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { useScrollEdges } from "@/lib/use-scroll-edges";
import { Tooltip } from "@/components/ui/Tooltip";

// Icon rail: a column (or a sideways-scrolling row) of icon-over-label cells.
// The active cell glows gold, or ember when the item carries the ember
// accent (the party lead). Items can show a count badge or a small dot.
//
//   <IconRail
//     items={[{ value: "chat", label: "Chat", icon: MessageSquare, badge: unread }]}
//     value={tab}
//     onChange={setTab}
//     tipSide="right"
//   />
//
// Tooltips only open for items with a tip. tipSide should point away from
// the edge the rail sits on; it defaults to right for a vertical rail and
// bottom for a horizontal one.
//
// A sideways rail scrolls with no scrollbar and fades at the edge more of it
// lies past (use-scroll-edges.ts). A finger scrolls it and a mouse
// does not: `wrap` folds it onto further rows from the sm width up, so a rail
// with more cells than fit shows every one (the workshop's tools, issue
// 1543). Below that it still scrolls, and any sideways rail brings its active
// cell into view.

export type IconRailItem<T extends string = string> = {
  value: T;
  label: ReactNode;
  icon: LucideIcon;
  tip?: ReactNode;
  badge?: number;
  dot?: "red" | "amber";
  accent?: "gold" | "ember";
  // A data-tour name so the guided tour can light this cell.
  tour?: string;
};

export function IconRail<T extends string>({
  items,
  value,
  onChange,
  orientation = "vertical",
  tipSide,
  wrap = false,
  className,
}: {
  items: IconRailItem<T>[];
  value: T;
  onChange: (value: T) => void;
  orientation?: "vertical" | "horizontal";
  tipSide?: "top" | "bottom" | "left" | "right";
  wrap?: boolean;
  className?: string;
}) {
  const vertical = orientation === "vertical";
  const side = tipSide ?? (vertical ? "right" : "bottom");
  // One indicator that travels to the active cell on the spring, instead of
  // a glow that blinks off one cell and on another. Measured from the DOM, so
  // it follows a scrolled or resized rail; written as CSS variables, so a tab
  // change costs no extra render.
  const navRef = useRef<HTMLElement | null>(null);
  const markRef = useRef<HTMLSpanElement | null>(null);
  useScrollEdges(navRef);
  useLayoutEffect(() => {
    const nav = navRef.current;
    const mark = markRef.current;
    if (!nav || !mark) return;
    const place = () => {
      const cell = nav.querySelector<HTMLElement>('[aria-current="page"]');
      if (!cell) {
        delete mark.dataset.on;
        return;
      }
      mark.dataset.on = "";
      mark.style.setProperty("--ix", `${cell.offsetLeft}px`);
      mark.style.setProperty("--iy", `${cell.offsetTop}px`);
      mark.style.setProperty("--iw", `${cell.offsetWidth}px`);
      mark.style.setProperty("--ih", `${cell.offsetHeight}px`);
      // A tool opened from the hub or the palette may sit past the edge of a
      // strip that scrolls: its own cell is brought into view. Only the strip
      // moves, never the page.
      if (!vertical && nav.scrollWidth > nav.clientWidth + 1) {
        const hidden = cell.offsetLeft < nav.scrollLeft || cell.offsetLeft + cell.offsetWidth > nav.scrollLeft + nav.clientWidth;
        if (hidden) nav.scrollLeft = cell.offsetLeft - (nav.clientWidth - cell.offsetWidth) / 2;
      }
    };
    place();
    // A wrapping rail moves its cells to other rows as the window changes
    // width, and the mark follows.
    if (!wrap || typeof ResizeObserver === "undefined") return;
    const watcher = new ResizeObserver(place);
    watcher.observe(nav);
    return () => watcher.disconnect();
  }, [value, items.length, vertical, wrap]);
  return (
    <nav
      ref={navRef}
      className={cn(
        "relative flex gap-1",
        vertical ? "flex-col" : "flex-row overflow-x-auto overflow-y-hidden overscroll-x-contain no-scrollbar",
        !vertical && wrap && "sm:flex-wrap sm:overflow-visible",
        className,
      )}
    >
      <span ref={markRef} aria-hidden="true" className={cn("rail-mark", vertical ? "rail-mark-v" : wrap ? "rail-mark-rows" : "rail-mark-h")} />
      {items.map((item) => {
        const Icon = item.icon;
        const active = item.value === value;
        const ember = item.accent === "ember";
        const cell = (
          <button
            key={item.value}
            type="button"
            onClick={() => onChange(item.value)}
            aria-current={active ? "page" : undefined}
            data-tour={item.tour}
            className={cn(
              ui.railCell,
              // A sideways rail scrolls; its cells keep the width their
              // label needs rather than being squeezed until the text
              // spills over its neighbours. Spare width is still shared.
              // On a wrapping rail the last row's cells keep their own
              // width instead of stretching across it.
              vertical ? "px-1" : wrap ? "shrink-0 grow basis-auto sm:grow-0" : "shrink-0 grow basis-auto",
              // A lead who is not the active tab still reads warm, so the
              // ember cell stands out from the rest of the rail at a glance.
              ember && !active && "rail-ember text-ember-400/70 hover:text-ember-300",
              active && (ember ? ui.railCellActiveEmber : ui.railCellActive),
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
            <span className={cn("eyebrow text-(length:--text-caps)", vertical ? "w-full whitespace-normal tracking-[0.02em] text-center leading-[1.15]" : "whitespace-nowrap leading-none")}>{item.label}</span>
            {item.dot ? (
              <span
                className={cn(
                  "dot-wiggle absolute left-1.5 top-1 size-1.5 rounded-full",
                  item.dot === "red" ? "bg-red-500" : "bg-amber-400",
                )}
                aria-hidden="true"
              />
            ) : null}
            {item.badge ? (
              <span
                // Keyed by the count so a new number lands with a pop.
                key={item.badge}
                className={cn(
                  "count-pop absolute right-1.5 top-1 rounded-full px-1 text-(length:--text-mark) font-semibold",
                  ember
                    ? "bg-gradient-to-b from-ember-300 to-ember-500 text-stone-950 shadow-glow-ember"
                    : "bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950 shadow-glow-gold",
                )}
              >
                {item.badge}
              </span>
            ) : null}
            {active ? (
              <span
                className={cn(
                  "absolute from-transparent to-transparent",
                  ember ? "via-ember-400/80" : "via-amber-400/80",
                  vertical
                    ? "-right-[5px] top-2 bottom-2 w-px bg-gradient-to-b"
                    : "-bottom-[5px] h-px w-8 bg-gradient-to-r",
                )}
                aria-hidden="true"
              />
            ) : null}
          </button>
        );
        return item.tip ? (
          <Tooltip key={item.value} content={item.tip} side={side}>
            {cell}
          </Tooltip>
        ) : (
          cell
        );
      })}
    </nav>
  );
}
