"use client";

import { useEffect, type RefObject } from "react";

// A strip that scrolls sideways with no scrollbar says there is more by
// fading at the edge the rest lies past (kit.css, [data-more-start] and
// [data-more-end]). Written on the element, not into state: a scroll event
// must not render the strip again.
export function useScrollEdges(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const strip = ref.current;
    if (!strip) return;
    const mark = () => {
      // Right-to-left pages count scrollLeft down from 0.
      const from = Math.abs(strip.scrollLeft);
      // A pixel of slack: a zoomed page scrolls to a fraction short of the end.
      const past = strip.scrollWidth - strip.clientWidth - from;
      strip.toggleAttribute("data-more-start", from > 1);
      strip.toggleAttribute("data-more-end", past > 1);
    };
    // The cells are watched too: a label that widens (the display face
    // landing, a badge) changes what the strip holds and not its own box.
    const sizes = new ResizeObserver(mark);
    const watch = () => {
      sizes.disconnect();
      sizes.observe(strip);
      for (const cell of strip.children) sizes.observe(cell);
    };
    watch();
    const cells = new MutationObserver(watch);
    cells.observe(strip, { childList: true });
    strip.addEventListener("scroll", mark, { passive: true });
    return () => {
      sizes.disconnect();
      cells.disconnect();
      strip.removeEventListener("scroll", mark);
    };
  }, [ref]);
}
