"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// One ask of the table's Suggest route (issue 1410) and its answer, for the
// Hand's moves and the composer's scene ideas alike.
//
// An answer speaks for one moment: the `stamp` it was asked under (a turn's
// state in a fight, the chronicle's last line out of one). Like a notice in
// the Hand (hand-table.ts liveNotice) it is kept with that stamp and shown
// only while the stamp still holds, so a suggestion never outlives the
// moment it was for. An ask still under way when the moment passes, or when
// the player acts without waiting for it, is ended: the server stops the
// model call with the request, so no turn waits behind a suggestion nobody
// will read.
type Entry<T> = { stamp: string; asking: boolean; value: T | null };

export function useSuggest<T>(campaignId: string, stamp: string, read: (data: unknown) => T | null, onRefused: (error: string | null) => void) {
  const [entry, setEntry] = useState<Entry<T> | null>(null);
  const request = useRef<AbortController | null>(null);
  const live = entry && entry.stamp === stamp ? entry : null;

  const letGo = useCallback(() => {
    request.current?.abort();
    request.current = null;
  }, []);
  // The moment passed (or the screen closed) with an ask still out.
  useEffect(() => letGo, [stamp, letGo]);

  const ask = useCallback(
    async (body: unknown) => {
      letGo();
      const controller = new AbortController();
      request.current = controller;
      setEntry({ stamp, asking: true, value: null });
      try {
        const response = await fetch(`/api/campaigns/${campaignId}/suggest`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        const data = (await response.json().catch(() => ({}))) as { error?: unknown };
        if (controller.signal.aborted) return;
        const value = response.ok ? read(data) : null;
        setEntry(value ? { stamp, asking: false, value } : null);
        if (!value) onRefused(typeof data.error === "string" && data.error ? data.error : null);
      } catch {
        // Let go on purpose: nothing to say. Anything else could not be sent.
        if (controller.signal.aborted) return;
        setEntry(null);
        onRefused(null);
      } finally {
        if (request.current === controller) request.current = null;
      }
    },
    [campaignId, stamp, read, onRefused, letGo],
  );

  const clear = useCallback(() => {
    letGo();
    setEntry(null);
  }, [letGo]);

  return { asking: live?.asking === true, value: live?.value ?? null, ask, clear };
}
