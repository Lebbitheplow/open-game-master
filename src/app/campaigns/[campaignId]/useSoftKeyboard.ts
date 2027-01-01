"use client";

import { useEffect, useState, type RefObject } from "react";
import { keyboardTookRoom, pageAtRest, type PageSize } from "@/app/campaigns/[campaignId]/soft-keyboard-logic";

// A tap takes the focus before it lands on its button, so the page must not
// move yet. A closing keyboard resizes the window before this; the late
// reading is for a window that lost its height some other way, where no
// resize comes and the bars would stay away.
const BLUR_READ_MS = 400;

// Any field counts here: another field's keyboard is still up when the writer
// comes to the box, and that short window is not the page.
const WRITING = "input, textarea, [contenteditable]";

// Whether a phone's keyboard is up for this field is read from the window's
// height. layout.tsx asks for "resizes-content", which Safari follows from
// 27.3 on (an older one keeps the page's height, so nothing changes there),
// and the Android app shrinks its page the same way. A keyboard up for
// another field is not this one's: the Ask field is among what steps aside
// for the composer. With `within`, `field` is what holds the fields, and any of
// them counts: the whole table's reading, for the tab bar, which would lie over
// a die's face being typed in as much as over a message.
export function useSoftKeyboard(field: RefObject<HTMLElement | null>, within = false): boolean {
  const [keyboardUp, setKeyboardUp] = useState(false);
  useEffect(() => {
    const element = field.current;
    let rest: PageSize = { width: window.innerWidth, height: window.innerHeight };
    let timer: number | null = null;
    const read = () => {
      const now = { width: window.innerWidth, height: window.innerHeight };
      const writing = Boolean(document.activeElement?.matches(WRITING));
      rest = pageAtRest(rest, now, writing);
      const mine = within ? writing && Boolean(element?.contains(document.activeElement)) : element === document.activeElement;
      setKeyboardUp(mine && keyboardTookRoom(rest, now.height));
    };
    const clearTimer = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = null;
    };
    const focused = () => {
      clearTimer();
      read();
    };
    const blurred = () => {
      clearTimer();
      timer = window.setTimeout(() => {
        timer = null;
        read();
      }, BLUR_READ_MS);
    };
    window.addEventListener("resize", read);
    element?.addEventListener("focusin", focused);
    element?.addEventListener("focusout", blurred);
    return () => {
      clearTimer();
      window.removeEventListener("resize", read);
      element?.removeEventListener("focusin", focused);
      element?.removeEventListener("focusout", blurred);
    };
  }, [field, within]);
  return keyboardUp;
}
