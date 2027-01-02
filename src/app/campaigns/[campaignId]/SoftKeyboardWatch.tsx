"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { useSoftKeyboard } from "@/app/campaigns/[campaignId]/useSoftKeyboard";

// Marks the table while a phone's keyboard is up for any of its fields: a
// die's face, a note, a line being edited. The styles give it the tab bar's
// room (hand.css). Its own small component, so a keyboard opening does not
// draw the whole table again.
export function SoftKeyboardWatch() {
  const markRef = useRef<HTMLSpanElement>(null);
  const tableRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    tableRef.current = markRef.current?.closest("main") ?? null;
  }, []);
  const keyboardUp = useSoftKeyboard(tableRef, true);
  useEffect(() => {
    if (!keyboardUp) return;
    // The browser brought the field into view before the bars stood down.
    const frame = requestAnimationFrame(() => {
      const field = document.activeElement;
      if (!field || !tableRef.current?.contains(field)) return;
      // A roll's card whole where it fits, its Submit with it.
      field.closest(".check-card")?.scrollIntoView({ block: "nearest", behavior: "instant" });
      field.scrollIntoView({ block: "nearest", behavior: "instant" });
    });
    return () => cancelAnimationFrame(frame);
  }, [keyboardUp]);
  return <span ref={markRef} hidden data-soft-keyboard={keyboardUp ? "" : undefined} />;
}
