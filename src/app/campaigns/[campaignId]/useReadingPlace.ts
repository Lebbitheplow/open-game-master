"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { onPassageRedraw } from "@/app/campaigns/[campaignId]/liveStore";
import { isLetter, samePlace } from "@/lib/reading-place-logic";

// Keeps the line a reader is on where it is while the passage around it is
// drawn anew: the streamed draft becoming its message, with dice cards above
// it and a speaker's card where the server read one the draft had not; a
// passage that finds a speaker or its translation later on. The whole of it
// used to jump under the reader, and the log then scrolled to its end over
// them (issue 1612). The browser's own scroll anchoring does not cover it: the
// element it held on to is gone, and Safari has none.

// How long the follow to the end stands down after a redraw: the redraw's own
// effects, which run after it is painted, are what asked for it.
const HOLD_MS = 120;

type Letters = { text: string; at: Array<{ node: Text; offset: number }> };
type Place = { row: string; top: number; words: { text: string; at: number; top: number } | null };

// The passage's words as drawn: only what is marked data-words, so a name
// over a card or a roll beside it is never taken for the story.
function lettersIn(row: Element): Letters {
  const letters: Letters = { text: "", at: [] };
  for (const block of row.querySelectorAll("[data-words]")) {
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      const { data } = node;
      for (let offset = 0; offset < data.length; offset += 1) {
        if (isLetter(data[offset])) {
          letters.text += data[offset];
          letters.at.push({ node, offset });
        }
      }
    }
  }
  return letters;
}

function boxOf({ node, offset }: Letters["at"][number]): DOMRect {
  const range = document.createRange();
  range.setStart(node, offset);
  range.setEnd(node, offset + 1);
  return range.getBoundingClientRect();
}

// The row across the middle of the pane, where the eye is likeliest to be, and
// in a passage the first letter of the line there. `landing` is the message
// the draft's row is about to become.
function placeIn(pane: HTMLElement, landing: string): Place | null {
  const box = pane.getBoundingClientRect();
  if (!box.height) {
    return null;
  }
  const middle = box.top + box.height / 2;
  const rows = Array.from(pane.querySelectorAll<HTMLElement>("[data-message-id], [data-draft]"));
  const row = rows.find((entry) => entry.getBoundingClientRect().bottom > middle) ?? rows.at(-1);
  const id = row?.dataset.messageId ?? landing;
  if (!row || !id) {
    return null;
  }
  const letters = lettersIn(row);
  let low = 0;
  let high = letters.at.length;
  while (low < high) {
    const half = (low + high) >> 1;
    if (boxOf(letters.at[half]).bottom > middle) {
      high = half;
    } else {
      low = half + 1;
    }
  }
  const at = Math.min(low, letters.at.length - 1);
  return {
    row: id,
    top: row.getBoundingClientRect().top,
    words: at >= 0 ? { text: letters.text, at, top: boxOf(letters.at[at]).top } : null,
  };
}

// How far the place has moved down the screen; null when it is gone.
function driftOf(pane: HTMLElement, place: Place): number | null {
  const row = Array.from(pane.querySelectorAll<HTMLElement>("[data-message-id]")).find((entry) => entry.dataset.messageId === place.row);
  if (!row) {
    return null;
  }
  if (!place.words) {
    return row.getBoundingClientRect().top - place.top;
  }
  const letters = lettersIn(row);
  const at = samePlace(place.words.text, place.words.at, letters.text);
  return at === null ? null : boxOf(letters.at[at]).top - place.words.top;
}

// Blank room at the list's foot. At the end of the log there is nothing left to
// scroll by, and the place would slip all the same: a phone's "GM narrating"
// row leaves over the input with the turn, and the whole pane came down by it.
type Room = { px: number; under: number };

function listOf(pane: HTMLElement): { foot: HTMLElement; height: number } | null {
  const foot = pane.querySelector<HTMLElement>("[data-foot]");
  const list = foot?.parentElement;
  return foot && list ? { foot, height: list.offsetHeight - foot.offsetHeight } : null;
}

function giveRoom(pane: HTMLElement, px: number): Room {
  const list = listOf(pane);
  if (!list) {
    return { px: 0, under: 0 };
  }
  list.foot.style.height = px > 0 ? `${px}px` : "";
  return { px, under: list.height };
}

// `drawn` changes with every redraw of the rows. `onHeld` hears that the pane
// was moved to keep the place. Returns whether the place is being kept now.
export function useReadingPlace(paneRef: RefObject<HTMLElement | null>, drawn: unknown, onHeld: () => void): () => boolean {
  const place = useRef<Place | null>(null);
  const heldAt = useRef(-Infinity);
  const room = useRef<Room>({ px: 0, under: 0 });
  const onHeldRef = useRef(onHeld);
  useEffect(() => {
    onHeldRef.current = onHeld;
  });
  useEffect(
    () =>
      onPassageRedraw((landing) => {
        // Two events before one drawing: the first saw the page as it is.
        place.current ??= paneRef.current ? placeIn(paneRef.current, landing) : null;
      }),
    [paneRef],
  );
  useLayoutEffect(() => {
    const kept = place.current;
    place.current = null;
    const settle = () => {
      const pane = paneRef.current;
      const drift = pane && kept ? driftOf(pane, kept) : null;
      if (!pane || drift === null) {
        return;
      }
      heldAt.current = performance.now();
      if (Math.abs(drift) >= 1) {
        const list = listOf(pane);
        const short = list ? pane.scrollTop + drift + pane.clientHeight - list.height - room.current.px : 0;
        if (short > 0) {
          room.current = giveRoom(pane, Math.ceil(room.current.px + short));
        }
        pane.scrollTo({ top: pane.scrollTop + drift, behavior: "instant" });
      }
      onHeldRef.current();
    };
    const pane = paneRef.current;
    if (pane && room.current.px) {
      // New lines take the room up; a passage drawn anew asks for its own.
      const list = listOf(pane);
      const left = kept || !list ? 0 : Math.max(0, room.current.under + room.current.px - list.height);
      room.current = giveRoom(pane, left);
    }
    if (!kept) {
      return;
    }
    settle();
    // Once more before the paint: a speaker's face is sized to the words
    // beside it after they are laid out (useFaceSize), and narrows them.
    const frame = requestAnimationFrame(settle);
    return () => cancelAnimationFrame(frame);
  }, [drawn, paneRef]);
  return useCallback(() => performance.now() - heldAt.current < HOLD_MS, []);
}
