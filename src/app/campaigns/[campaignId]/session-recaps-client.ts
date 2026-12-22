"use client";

import { useCallback, useEffect, useState } from "react";
import type { RecapView, SessionListEntry } from "@/lib/dm/session-recap-view";

// The table's side of session recaps: the list every seat reads, kept fresh
// from the campaign stream (useCampaignStream re-announces the recap events
// here, as it does the GM's status), and the one door every control opens a
// recap through, so the card, the Sessions list, the bell's link and the
// home tile all land in the same reader.

export type { RecapView, SessionListEntry };

export const RECAPS_CHANGED_EVENT = "odm:session-recaps";
export const OPEN_RECAP_EVENT = "odm:open-recap";

type ChangedDetail = { campaignId: string; type: string; payload: { number?: number; status?: string; done?: number; total?: number; step?: string } };

export function announceRecapEvent(campaignId: string, type: string, payload: unknown): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<ChangedDetail>(RECAPS_CHANGED_EVENT, { detail: { campaignId, type, payload: (payload ?? {}) as ChangedDetail["payload"] } }));
}

export function openSessionRecap(number: number): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<{ number: number }>(OPEN_RECAP_EVENT, { detail: { number } }));
}

export function useSessionRecaps(campaignId: string, enabled = true) {
  const [sessions, setSessions] = useState<SessionListEntry[]>([]);
  const [missing, setMissing] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((current) => current + 1), []);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    fetch(`/api/campaigns/${campaignId}/session-recaps`)
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (cancelled) return;
        if (!response.ok) {
          setError(typeof data.error === "string" ? data.error : "The sessions could not be loaded.");
          setLoaded(true);
          return;
        }
        setError("");
        setSessions(Array.isArray(data.sessions) ? data.sessions : []);
        setMissing(Number(data.missing) || 0);
        setLoaded(true);
      })
      .catch(() => {
        if (cancelled) return;
        setError("The sessions could not be loaded. Check your connection.");
        setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [campaignId, enabled, version]);

  // Progress is patched in place (it comes every step); anything else reads
  // the list again, since what a seat may see is the server's to say.
  useEffect(() => {
    if (!enabled) return;
    const onChange = (event: Event) => {
      const { detail } = event as CustomEvent<ChangedDetail>;
      // A Discord post moving changes nothing the list shows.
      if (detail.campaignId !== campaignId || detail.type === "session_recap_discord") return;
      if (detail.type === "session_recap_progress" && typeof detail.payload.number === "number") {
        const { number, done = 0, total = 0, step = "" } = detail.payload;
        setSessions((current) =>
          current.map((session) => (session.number === number ? { ...session, status: "writing", progress: { done, total, step } } : session)),
        );
        return;
      }
      reload();
    };
    window.addEventListener(RECAPS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(RECAPS_CHANGED_EVENT, onChange);
  }, [campaignId, enabled, reload]);

  return { sessions, missing, loaded, error, reload };
}

export async function recapAction(campaignId: string, number: number, action: "read" | "regenerate" | "cancel"): Promise<string> {
  const response = await fetch(`/api/campaigns/${campaignId}/session-recaps/${number}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action }),
  }).catch(() => null);
  if (!response) return "Could not reach the server. Try again.";
  if (response.ok) return "";
  const data = await response.json().catch(() => ({}));
  return typeof data.error === "string" ? data.error : "That did not work. Try again.";
}

// Marks a recap read and tells every list on the page, so the card, the
// Sessions list's "New" and the banner all clear at once.
export async function markRecapRead(campaignId: string, number: number): Promise<void> {
  await recapAction(campaignId, number, "read");
  announceRecapEvent(campaignId, "read", { number });
}

// "Thu, Dec 18" in the reader's own locale and time zone.
export function sessionDate(iso: string, locale?: string): string {
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString(locale, { weekday: "short", month: "short", day: "numeric" }) : "";
}
