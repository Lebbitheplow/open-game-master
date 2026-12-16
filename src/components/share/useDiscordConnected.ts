"use client";

import { useEffect, useState } from "react";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";

// Whether the campaign has a Discord channel to post to: asked of the server
// when a share dialog opens for a campaign, and false on a host too old to
// post (no discordPosts feature) or when there is no campaign. The answer is
// kept with the campaign it was for, so another campaign's never shows.
export function useDiscordConnected(campaignId: string | undefined): boolean {
  const capabilities = useCapabilities();
  const offered = hostOffers(capabilities, "discordPosts");
  const [answer, setAnswer] = useState<{ campaignId: string; connected: boolean } | null>(null);
  useEffect(() => {
    if (!campaignId || !offered) return;
    let cancelled = false;
    fetch(`/api/campaigns/${campaignId}/discord`)
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { connected?: boolean } | null) => {
        if (!cancelled) setAnswer({ campaignId, connected: Boolean(body?.connected) });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [campaignId, offered]);
  return Boolean(offered && campaignId && answer?.campaignId === campaignId && answer.connected);
}
