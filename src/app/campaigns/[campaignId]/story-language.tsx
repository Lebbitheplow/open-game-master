"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { Locale } from "@/lib/i18n/translate";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { storyLocaleOf, type CampaignState } from "@/app/campaigns/[campaignId]/useCampaignStream";

// Who reads the story in which language here (src/lib/dm/story-translation.ts).
// Provided once for the lobby and the table (page.tsx), and kept apart from
// what a row does with it (translated-words.tsx), which the page's first load
// has no use for.

type Seat = {
  campaignId: string;
  userId: string;
  // Null when this seat reads the table's language, as at most tables.
  locale: Locale | null;
  // Whether a message without a translation can be asked for one.
  active: boolean;
  // For whoever steers the story: the other languages read at the table,
  // and whether translating into them bills the host.
  languages: readonly Locale[];
  paid: boolean;
};

const NOBODY: Seat = { campaignId: "", userId: "", locale: null, active: false, languages: [], paid: false };
const SeatContext = createContext<Seat>(NOBODY);
// Apart from the seat, since it moves with every message told: only the
// notes under the messages read it, never the rows.
const TranslatingContext = createContext<CampaignState["translating"]>({});

export function StoryLanguageProvider({ state, children }: { state: CampaignState; children: ReactNode }) {
  const offered = hostOffers(useCapabilities(), "storyTranslation");
  const { cost, languages } = state.storyLanguage;
  const campaignId = state.campaign?.id ?? "";
  const userId = state.me?.id ?? "";
  const locale = storyLocaleOf(state);
  const active = offered && (cost === "free" || (cost === "paid" && Boolean(state.campaign?.gameSettings.storyTranslation)));
  const seat = useMemo(
    () => ({ campaignId, userId, locale, active, languages, paid: offered && cost === "paid" }),
    [campaignId, userId, locale, active, languages, offered, cost],
  );
  return (
    <SeatContext.Provider value={seat}>
      <TranslatingContext.Provider value={state.translating}>{children}</TranslatingContext.Provider>
    </SeatContext.Provider>
  );
}

export function useStorySeat(): Seat {
  return useContext(SeatContext);
}

// How the translation of one message stands, for the note under it.
export function useTranslationStage(messageId: string): "working" | "failed" | undefined {
  return useContext(TranslatingContext)[messageId];
}
