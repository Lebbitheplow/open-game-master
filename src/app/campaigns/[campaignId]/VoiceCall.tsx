"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { CampaignState } from "@/app/campaigns/[campaignId]/useCampaignStream";
import { useVoiceRoom } from "@/app/campaigns/[campaignId]/useVoiceRoom";
import { transcribesVoice, useCapabilities } from "@/lib/use-capabilities";
import { mayTransmit, type TurnEnforcement, type VoiceFloorMode } from "@/lib/voice/turn-logic";
import type { VoiceRosterEntry } from "@/lib/voice/types";

// The table's voice call, one per campaign page (issue 1186). It used to be
// held by whichever component drew it, the lobby's panel or the table
// header's dock, and useVoiceRoom hangs up when its component unmounts. So
// every change of screen hung up on the rest of the table: opening the
// character builder (then a route of its own) and starting the adventure,
// which swapped the lobby's call for the table's. Held here, above the
// lobby, the table and the builder, the call lasts as long as the campaign
// page does, and leaving the campaign still leaves it. The panels only draw it.

const EMPTY_IDS: string[] = [];

// What the panels show about the table around the call.
export type VoiceTable = {
  campaignId: string;
  meUserId: string;
  roster: VoiceRosterEntry[] | null;
  floorMode: VoiceFloorMode;
  floorUserIds: string[];
  turnEnforcement: TurnEnforcement;
  adjudicates: boolean;
  // For the breakout-room controls, whose route asks for story authority
  // rather than the DM seat.
  steersStory: boolean;
  // Whether the whisper/shout selector means anything.
  sayRangeRule: boolean;
  // The table's transcription switch (13.3), on a host that can write it.
  transcribe: boolean;
  // A one-player table with no person in the GM seat: nobody to call, so
  // the lobby and the builder offer no call (the table still has its dock).
  solo: boolean;
};

type VoiceCallValue = { room: ReturnType<typeof useVoiceRoom>; table: VoiceTable };

const VoiceCallContext = createContext<VoiceCallValue | null>(null);

export function useVoiceCall(): VoiceCallValue {
  const call = useContext(VoiceCallContext);
  if (!call) {
    throw new Error("The voice call is held by the campaign page (VoiceCallProvider).");
  }
  return call;
}

export function VoiceCallProvider({ state, children }: { state: CampaignState; children: ReactNode }) {
  const { campaign, me, caps } = state;
  const capabilities = useCapabilities();
  const settings = campaign?.gameSettings?.voice;
  // Before the adventure there is no floor and no distance to speak across:
  // everyone can talk while the party is put together.
  const inPlay = campaign?.status !== "lobby";
  const floor = inPlay ? campaign?.floor : undefined;
  const floorMode: VoiceFloorMode = floor?.mode ?? "open";
  const floorUserIds = floor && (floor.mode === "spotlight" || floor.mode === "initiative") ? floor.userIds : EMPTY_IDS;
  const turnEnforcement = settings?.turnEnforcement ?? "soft";
  const sayRangeRule = inPlay && Boolean(settings?.rules?.sayRange);
  // Nothing records or announces a transcript the server cannot write.
  const transcribe = Boolean(settings?.transcribe) && transcribesVoice(capabilities);
  const adjudicates = Boolean(caps?.adjudicates);
  const steersStory = Boolean(caps?.steersStory);
  const meUserId = me?.id ?? "";
  const campaignId = campaign?.id ?? "";
  const solo = campaign?.maxPlayers === 1 && campaign?.gameSettings?.dmMode === "ai";

  // The same rule the server enforces: in mesh, where no server carries the
  // audio, a strict floor is kept by closing this browser's own track.
  const verdict = mayTransmit(floorMode, floorUserIds, { userId: meUserId, adjudicates }, turnEnforcement);
  const room = useVoiceRoom(campaignId, state.voiceRoster, meUserId, state.voiceAudibilityVersion, state.voiceMeshSignal, {
    transcribe,
    floorClosed: turnEnforcement === "strict" && !verdict.mayTransmit,
    tableVoiceOn: Boolean(settings?.enabled),
  });

  const table = useMemo<VoiceTable>(
    () => ({
      campaignId,
      meUserId,
      roster: state.voiceRoster,
      floorMode,
      floorUserIds,
      turnEnforcement,
      adjudicates,
      steersStory,
      sayRangeRule,
      transcribe,
      solo,
    }),
    [campaignId, meUserId, state.voiceRoster, floorMode, floorUserIds, turnEnforcement, adjudicates, steersStory, sayRangeRule, transcribe, solo],
  );
  const value = useMemo(() => ({ room, table }), [room, table]);
  return <VoiceCallContext.Provider value={value}>{children}</VoiceCallContext.Provider>;
}
