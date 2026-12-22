"use client";

import { useEffect } from "react";

// How a tour reaches into a panel it does not own. The page that runs a
// workshop tour knows nothing about the tables panel's editor sheet; the
// panel does. So the page broadcasts the step's prepare name on the window,
// and any panel that can answer it (open its editor, unfold its card)
// listens. Names are plain strings agreed between src/lib/tours/workshop.ts
// and the panels; a name nobody answers is harmless.
//
// A panel's handler returns true when the name was its own and it answered
// (its editor is open now), and the request returns whether any panel did,
// so a caller that asks again later (Create, while a lazy panel loads) can
// stop once one has: an editor the author has since closed stays closed.

const EVENT = "odm-tour-prepare";

export function requestTourPrepare(name: string): boolean {
  const event = new CustomEvent<string>(EVENT, { detail: name, cancelable: true });
  return !window.dispatchEvent(event);
}

export function useTourPrepare(handler: (name: string) => boolean | void): void {
  useEffect(() => {
    const listen = (event: Event) => {
      if (handler((event as CustomEvent<string>).detail) === true) event.preventDefault();
    };
    window.addEventListener(EVENT, listen);
    return () => window.removeEventListener(EVENT, listen);
  }, [handler]);
}

// A panel asking the workshop to open another tool and pass it a prepare
// name (a pasted creature made in the Bestiary from Homebrew's paste). The
// workshop page answers it with its own Create step (createIn); outside a
// workshop nothing listens, and the request answers false.
const TOOL_EVENT = "odm-workshop-tool";

export function requestToolOpen(system: string, prepare: string): boolean {
  const event = new CustomEvent<{ system: string; prepare: string }>(TOOL_EVENT, { detail: { system, prepare }, cancelable: true });
  return !window.dispatchEvent(event);
}

export function useToolOpenRequests(handler: (system: string, prepare: string) => void): void {
  useEffect(() => {
    const listen = (event: Event) => {
      const { system, prepare } = (event as CustomEvent<{ system: string; prepare: string }>).detail;
      handler(system, prepare);
      event.preventDefault();
    };
    window.addEventListener(TOOL_EVENT, listen);
    return () => window.removeEventListener(TOOL_EVENT, listen);
  }, [handler]);
}
