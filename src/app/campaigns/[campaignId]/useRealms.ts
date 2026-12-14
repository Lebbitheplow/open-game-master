"use client";

import { useEffect, useState } from "react";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import type { CrossingKind } from "@/lib/realms/realm-logic";
import type { RealmEntry } from "@/lib/realms/realm-screen-logic";

// The table's realms and the crossings between them (issue 1352), as GET
// /realms shows this seat: a player the discovered realms and the ways they
// know, whoever steers the story all of it. Read again whenever `version`
// moves (realms_updated). Nothing is asked of a host from before realms, so
// an app talking to an older server shows the map as it always was.

export type CrossingEntry = {
  id: string;
  kind: CrossingKind;
  fromRealm: string;
  toRealm: string;
  fromPlace: string;
  toPlace: string;
  miles: number;
  requirement?: string;
  known: boolean;
};

export type RealmsView = { realms: RealmEntry[]; crossings: CrossingEntry[]; partyRealm: string | null };

export function useRealms(campaignId: string, version = 0): RealmsView | null {
  const offered = hostOffers(useCapabilities(), "realms");
  const [view, setView] = useState<RealmsView | null>(null);
  useEffect(() => {
    if (!offered) {
      return;
    }
    let cancelled = false;
    fetch(`/api/campaigns/${campaignId}/realms`)
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: RealmsView | null) => {
        if (!cancelled && payload && Array.isArray(payload.realms)) {
          setView({ realms: payload.realms, crossings: payload.crossings ?? [], partyRealm: payload.partyRealm ?? null });
        }
      })
      .catch(() => {
        // transient: the next realms_updated asks again
      });
    return () => {
      cancelled = true;
    };
  }, [campaignId, offered, version]);
  return offered ? view : null;
}

// One request to the realms routes: the answer, or what went wrong in plain
// words.
export async function realmRequest(url: string, method: "POST" | "PATCH" | "DELETE", body?: unknown): Promise<{ data: Record<string, unknown> } | { error: string }> {
  try {
    const response = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    return response.ok ? { data } : { error: typeof data.error === "string" ? data.error : "That did not work." };
  } catch {
    return { error: "Could not reach the server." };
  }
}

// The home realm is "home" in a route's path: an empty segment is no path.
export function realmPath(campaignId: string, realmId: string): string {
  return `/api/campaigns/${campaignId}/realms/${realmId === "" ? "home" : encodeURIComponent(realmId)}`;
}
