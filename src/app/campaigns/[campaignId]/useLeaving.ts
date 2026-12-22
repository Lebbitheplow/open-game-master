"use client";

import { useEffect, useRef, useState } from "react";

// A list whose rows leave with a beat instead of a blink: what is there now,
// and each row that has just gone, where it stood, for as long as its leaving
// takes to play. A timer and not animationend, because under reduced motion
// there is no animation to end.

export type Leaving<T> = { row: T; key: string; index: number; leaving: boolean };

type Gone<T> = { row: T; key: string; after: string | null };

export function useLeaving<T>(rows: readonly T[], keyOf: (row: T, index: number) => string, ms: number, scope = ""): Array<Leaving<T>> {
  const now = rows.map((row, index) => ({ row, key: keyOf(row, index), index, leaving: false }));
  // The scope is what the rows belong to (a map, a fight): another one's rows
  // are not leaving, they were never here.
  const [seen, setSeen] = useState<{ scope: string; rows: readonly T[]; keyed: typeof now; gone: Gone<T>[] }>({ scope, rows, keyed: now, gone: [] });
  let gone = seen.gone;
  if (seen.scope !== scope) {
    gone = [];
    setSeen({ scope, rows, keyed: now, gone });
  } else if (seen.rows !== rows) {
    const here = new Set(now.map((entry) => entry.key));
    gone = [
      ...seen.gone.filter((entry) => !here.has(entry.key)),
      ...seen.keyed.flatMap((entry, index) =>
        here.has(entry.key) ? [] : [{ row: entry.row, key: entry.key, after: seen.keyed.slice(0, index).findLast((other) => here.has(other.key))?.key ?? null }],
      ),
    ];
    setSeen({ scope, rows, keyed: now, gone });
  }

  // One clock to a row: a list that changes again while a row leaves neither
  // cuts its leaving short nor keeps it for good. It starts with the frame after
  // the one the leaving is first drawn in, once it is playing, or a page that
  // stalls there would drop the row unseen.
  const clocks = useRef(new Map<string, { frame: number; timer?: number }>());
  useEffect(() => {
    for (const { key } of gone) {
      if (clocks.current.has(key)) {
        continue;
      }
      const drop = () => {
        clocks.current.delete(key);
        setSeen((current) => ({ ...current, gone: current.gone.filter((entry) => entry.key !== key) }));
      };
      const clock: { frame: number; timer?: number } = {
        frame: window.requestAnimationFrame(() => {
          clock.frame = window.requestAnimationFrame(() => {
            clock.timer = window.setTimeout(drop, ms);
          });
        }),
      };
      clocks.current.set(key, clock);
    }
  }, [gone, ms]);
  useEffect(() => {
    const running = clocks.current;
    return () => {
      running.forEach(({ frame, timer }) => {
        window.cancelAnimationFrame(frame);
        window.clearTimeout(timer);
      });
      running.clear();
    };
  }, []);

  const left = (after: string | null) =>
    gone.filter((entry) => entry.after === after).map(({ row, key }) => ({ row, key, index: -1, leaving: true }));
  return [...left(null), ...now.flatMap((entry) => [entry, ...left(entry.key)])];
}
