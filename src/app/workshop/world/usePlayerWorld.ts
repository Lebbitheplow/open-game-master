"use client";

import { useEffect, useState } from "react";
import type { PlayerWorld } from "@/lib/worldforge/player-view-logic";
import { useT } from "@/lib/locale";

// The world as an ordinary player of this table receives it
// (/world/player-view, src/lib/worldforge/player-view-logic.ts), for the
// GM's two readings of it: "View as a player", and the web of what the
// party knows. `campaignId` null: not asked for yet.
export function usePlayerWorld(campaignId: string | null, refreshKey: number): { world: PlayerWorld | null; error: string } {
  const t = useT();
  const [world, setWorld] = useState<PlayerWorld | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!campaignId) return;
    let stopped = false;
    fetch(`/api/campaigns/${campaignId}/world/player-view`)
      .then(async (response) => {
        const payload = (await response.json().catch(() => ({}))) as PlayerWorld & { error?: string };
        if (stopped) return;
        if (!response.ok || !payload.lore) {
          setError(payload.error ?? t("The players' view could not be read."));
          return;
        }
        setError("");
        setWorld(payload);
      })
      .catch(() => !stopped && setError(t("Could not reach the server. Try again.")));
    return () => {
      stopped = true;
    };
  }, [campaignId, refreshKey, t]);
  return { world, error };
}
