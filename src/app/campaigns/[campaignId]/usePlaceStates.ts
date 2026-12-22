"use client";

import { useEffect, useState } from "react";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import type { PlaceHistoryEntry, PlaceState } from "@/lib/world/place-state-logic";

// What has happened to the places (src/lib/world/place-state-logic.ts), as
// this seat may see it, read from /api/campaigns/[id]/places and again
// whenever `refreshKey` moves (places_updated, news_updated, facts_updated).
// Null while it loads, on an older host, or when the read failed: every
// surface that shows a place's state shows nothing then, as it did before.

export type SeatPlace = { locationId: string; name: string; state: PlaceState | null; history: PlaceHistoryEntry[] };
export type SeatFaction = { id: string; name: string; hue: number };
// The characters "who did it" may name: sent to whoever may change a place,
// by a host that keeps causes (capabilities placeCredit).
export type SeatCharacter = { id: string; name: string };
export type PlaceStates = { places: SeatPlace[]; factions: SeatFaction[]; characters?: SeatCharacter[]; canChange: boolean };

export function usePlaceStates(campaignId: string, refreshKey: number): PlaceStates | null {
  const offered = hostOffers(useCapabilities(), "livingWorld");
  const [states, setStates] = useState<PlaceStates | null>(null);
  useEffect(() => {
    if (!offered) return;
    let cancelled = false;
    void fetch(`/api/campaigns/${campaignId}/places`)
      .then((response) => (response.ok ? (response.json() as Promise<PlaceStates>) : null))
      .then((payload) => {
        if (!cancelled && payload && Array.isArray(payload.places)) setStates(payload);
      })
      .catch(() => {
        // Nothing to show is what an older host shows: the places as they were.
      });
    return () => {
      cancelled = true;
    };
  }, [campaignId, refreshKey, offered]);
  return offered ? states : null;
}

export function placeStateOf(states: PlaceStates | null, locationId: string): SeatPlace | null {
  return states?.places.find((place) => place.locationId === locationId) ?? null;
}
