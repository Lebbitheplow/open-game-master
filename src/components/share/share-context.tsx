"use client";

import { createContext, useContext, type ReactNode } from "react";

// The campaign a share card comes from, for its footer and for "Send to our
// Discord". The table provides it once (SessionView.tsx), so every Share
// button inside it knows where it is without a prop through every layer.
export type ShareWhere = { campaignId: string; campaignName: string };

const ShareContext = createContext<ShareWhere | null>(null);

export function ShareCampaignProvider({ value, children }: { value: ShareWhere | null; children: ReactNode }) {
  return <ShareContext.Provider value={value}>{children}</ShareContext.Provider>;
}

export function useShareCampaign(): ShareWhere | null {
  return useContext(ShareContext);
}
