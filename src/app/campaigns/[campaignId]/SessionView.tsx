"use client";

import { ShareCampaignProvider } from "@/components/share/share-context";
import { useShownMessages } from "@/app/campaigns/[campaignId]/translated-words";
import { romanceCueAllowed } from "@/lib/dm/director-logic";
import { readStored, writeStored } from "@/lib/safe-storage";
import { heldDraft, holdDraft } from "@/app/campaigns/[campaignId]/composer-draft";
import { borrowedCharacters, gmTurnCompanion, gmTurnDominated, initiativeCharacter, selectedCharacter, typedReactors as typedReactorsOf } from "@/lib/player-characters";
import { useTableThemeControl, useThemePrefs } from "@/lib/theme-mode";
import { readWrite } from "@/lib/load-state";
import { EquipmentArtProvider } from "@/components/ui/EquipmentArtProvider";
import { ThemeOrnaments } from "@/components/ThemeOrnaments";

import { LevelUpMoment, LootMoment, MomentVeil, RestMoment, TravelBanner } from "@/app/campaigns/[campaignId]/Moments";
import { CoordinationPanel } from "@/app/campaigns/[campaignId]/CoordinationPanel";
import { CorrectionReasonChips } from "@/components/CorrectionReasonChips";
import { haptic, useEffectsRoot, useTurnChime, prefersReducedMotion } from "@/lib/effects-mode";
import { levelForXp } from "@/lib/srd";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { fallenHero, heroJoinLevel } from "@/lib/characters/fallen-logic";
import { SceneTitle } from "@/components/SceneTitle";
import { askConcentrationSwap, isConcentrationQuestion } from "@/components/concentration-prompt";
import { HandoutStage } from "@/components/HandoutStage";
import { SafetyPause } from "@/app/campaigns/[campaignId]/SafetyPause";
import { TableBreakBanner, type TableBreakControl } from "@/app/campaigns/[campaignId]/TableBreakBanner";
import { RealmArrival } from "@/app/campaigns/[campaignId]/RealmArrival";
import { SessionHoldBanner, type SessionControl } from "@/app/campaigns/[campaignId]/SessionHoldBanner";
import { AddSessionHost, AddSessionLink } from "@/app/campaigns/[campaignId]/SessionUploadSurfaces";
import { openAddSession } from "@/app/campaigns/[campaignId]/session-upload-client";
import { SessionRecapHost } from "@/app/campaigns/[campaignId]/SessionRecapReader";
import { maySteerSessions } from "@/lib/dm/session-hold-logic";
import { appConfirmWithCheck } from "@/components/ui/ConfirmDialog";
import { isPrologue } from "@/lib/dm/ooc-question";
import { mayResumeBreak } from "@/lib/dm/table-break-logic";
import type { Speaker } from "@/lib/dm/speech";
import type { MapLabel } from "@/lib/battlemap/scene";

const NOOP = () => {};
const NOOP_IDS: (ids: string[]) => void = () => {};
const NOOP_ID: (id: string) => void = () => {};
const NOOP_CUE: (cue: string) => void = () => {};
// One shared empty list: a fresh [] per render would defeat the memo on
// every panel that takes it.
const EMPTY_IDS: string[] = [];
// The prep layer's fade out (src/app/styles/session-prep.css).
const PREP_FADE_MS = 240;

import {
  type FormEvent,
  type CSSProperties,
  type ReactNode,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { JOIN_NOTE_PREFIX, latestUnintroducedJoin } from "@/lib/campaign-types";
import { composerLimit, textLength } from "@/lib/text-limits";
import { useT } from "@/lib/locale";
import type { TourEnd } from "@/lib/tours/account-logic";
import { DM_TOUR, DM_TOUR_ID, FIRST_TURN_TOUR, PLAYER_TOUR, PLAYER_TOUR_ID } from "@/lib/tours/table";
import { finishTour, useTourFinished } from "@/lib/tours/tour-store";
import { Composer, type InputKind } from "@/app/campaigns/[campaignId]/Composer";
import { waitLine } from "@/app/campaigns/[campaignId]/OutOfFightHand";
import { attachWait, attachedPost, numberLeft, type AttachedCard } from "@/lib/battlemap/hand-out-of-fight-logic";
import { composerGate } from "@/app/campaigns/[campaignId]/composerGate";
import { ASIDE_MAX_CHARS } from "@/lib/dm/fight-aside-logic";
import { DiceOverlay, type OverlayRoll } from "@/app/campaigns/[campaignId]/DiceOverlay";
import { secretAudience } from "@/lib/dice/secret-audience";
import { diceChoiceLabel, dicePatchBody } from "@/lib/dice/dice-choice-words";
import { sameDiceForAll } from "@/lib/dice/held-rolls";
import { supportsShake, useShakeToRoll } from "@/lib/dice/shake-to-roll";
import type { CampaignMessage } from "@/lib/db/messages";
import {
  beatCadence,
  DEFAULT_BEAT_CADENCE,
  QUIET_BEAT_CADENCE,
  snoozeUntil,
} from "@/lib/dm/beat-cadence";
import {
  BottomTabBar,
  buildPanelTabs,
  useSessionTabs,
  type PanelTab,
} from "@/app/campaigns/[campaignId]/SessionTabs";
import { browseWares, type MarketRequest } from "@/lib/dm/table-tabs";
import { SessionChatColumn } from "@/app/campaigns/[campaignId]/SessionChatColumn";
import { SoftKeyboardWatch } from "@/app/campaigns/[campaignId]/SoftKeyboardWatch";
import { AddonViewSwitch, boardViewKey, useBoardView, useBoardViewOptions } from "@/app/campaigns/[campaignId]/AddonViewSwitch";
import { AddonBoardView } from "@/app/campaigns/[campaignId]/AddonBoardView";
import { SessionHeader } from "@/app/campaigns/[campaignId]/SessionHeader";
import { PrepLayer } from "@/app/campaigns/[campaignId]/CampaignPrep";
import { SessionBanner, StreamInterruptedNotice, bannerButtonClass } from "@/app/campaigns/[campaignId]/SessionBanner";
import { TestFightBanner } from "@/app/campaigns/[campaignId]/TestFightBanner";
import { workshopHref } from "@/lib/workshop/links";
import { aiRunsFoes as aiRunsFoesAt } from "@/lib/workshop/test-seats-logic";
import { isPrimaryDm, narratorIsAi } from "@/lib/dm/viewer";
import Link from "next/link";
import { SidePanel } from "@/app/campaigns/[campaignId]/SidePanel";
import { useChatChime } from "@/app/campaigns/[campaignId]/useChatChime";
import { useTableAudio } from "@/app/campaigns/[campaignId]/useTableAudio";
import { ScareFlash } from "@/components/ScareFlash";
import type { SoundSteering } from "@/app/campaigns/[campaignId]/SoundPanel";
import type { CampaignState } from "@/app/campaigns/[campaignId]/useCampaignStream";
import { GmDeskProvider, type GmDesk } from "@/app/campaigns/[campaignId]/GmDesk";
import { TurnAnsweringProvider, answeringCharacter } from "@/app/campaigns/[campaignId]/TurnAnswering";
import { scaresOn } from "@/lib/dm/scare-logic";
import { InitiativeRibbon, PartyRail, QuestGlance, RollToast, SceneBackdrop, TabletopChronicle } from "@/app/campaigns/[campaignId]/CinematicParts";
import { sceneWithWords } from "@/app/campaigns/[campaignId]/ElsewhereBadge";
import {
  NarrationFailureBanner,
  useNarrationReplay,
  useNarrationStatus,
} from "@/app/campaigns/[campaignId]/NarrationFailureBanner";
import { AudioWaitingBanner } from "@/app/campaigns/[campaignId]/AudioWaitingBanner";
import { EmbeddingLanguageBanner } from "@/app/campaigns/[campaignId]/EmbeddingLanguageBanner";
import { StoryEndingBanner } from "@/app/campaigns/[campaignId]/StoryEndingBanner";
import { revealSettingsRow } from "@/app/campaigns/[campaignId]/reveal-settings-row";
import { seesEmbeddingWarning } from "@/lib/embedding-language-logic";
import { readingKey } from "@/lib/language/understands-logic";
import { useEmbeddingWarning } from "@/lib/use-embedding-warning";
import { turnCharacterId, turnFromEncounter, turnHudBudget } from "@/lib/battlemap/hand-table";

import { TabPane } from "@/app/campaigns/[campaignId]/SidePanel";
import { useDocked, useHandOnBoardRoom } from "@/app/campaigns/[campaignId]/useDocked";
import type { SidePanelRouterProps } from "@/app/campaigns/[campaignId]/SidePanelRouter";
import { TableRow } from "@/app/campaigns/[campaignId]/TableLayout";
import { ChronicleSplitter } from "@/app/campaigns/[campaignId]/TableLayoutParts";
import { useWideTable } from "@/app/campaigns/[campaignId]/table-layout-context";
import { revealPane, useTableLayout, type LayoutSeat } from "@/app/campaigns/[campaignId]/table-layout-store";
import { poppedTabs, tabPane } from "@/lib/table-layout";
import { PanelLoading, panels, preloadSidePanels } from "@/app/campaigns/[campaignId]/side-panel-loaders";
import { preloadable } from "@/lib/preloadable";
import { floorExpectOf } from "@/lib/dm/floor-expect-logic";
import { ChronicleJumpProvider, useChronicleJumper } from "@/app/campaigns/[campaignId]/chronicle-jump";
import { MapToastStack, useMapToasts } from "@/app/campaigns/[campaignId]/MapToasts";

// The level-up dialog carries the class feature and resource tables of the
// whole SRD; it loads the first time a character actually levels rather
// than with the table.
const LevelUpDialog = lazy(() =>
  import("@/app/campaigns/[campaignId]/LevelUpDialog").then((module) => ({
    default: module.LevelUpDialog,
  })),
);

// What a table only needs when someone reaches for it: the dialogs, the
// tours, the character gate and the board. Each is its own download,
// fetched when the browser is idle after the table is up (with the side
// panels, side-panel-loaders.ts), so it is already here when it is opened.
// The dialogs that animate closed mount on first open and then stay
// mounted (useOpenedOnce), so their exit animation still plays.
const tablePieces = {
  HelpDialog: preloadable(() => import("@/components/HelpDialog").then((module) => module.HelpDialog)),
  GuidedTour: preloadable(() => import("@/components/ui/GuidedTour").then((module) => module.GuidedTour)),
  CharacterGate: preloadable(() => import("@/app/campaigns/[campaignId]/CharacterGate").then((module) => module.CharacterGate)),
  FallenHeroBanner: preloadable(() => import("@/app/campaigns/[campaignId]/CharacterGate").then((module) => module.FallenHeroBanner)),
  DiceLookDialog: preloadable(() => import("@/components/DiceLookEditor").then((module) => module.DiceLookDialog)),
  DiceTrayDialog: preloadable(() => import("@/app/campaigns/[campaignId]/DiceTrayDialog").then((module) => module.DiceTrayDialog)),
  MyDiceDialog: preloadable(() => import("@/app/campaigns/[campaignId]/MyDiceDialog").then((module) => module.MyDiceDialog)),
  LoreCheckDialog: preloadable(() => import("@/app/campaigns/[campaignId]/LoreCheckDialog").then((module) => module.LoreCheckDialog)),
  RenarrateDialog: preloadable(() => import("@/app/campaigns/[campaignId]/RenarrateDialog").then((module) => module.RenarrateDialog)),
  LabelSheet: preloadable(() => import("@/app/campaigns/[campaignId]/LabelSheet").then((module) => module.LabelSheet)),
  ReportProblemDialog: preloadable(() => import("@/components/ReportProblemDialog").then((module) => module.ReportProblemDialog)),
};
const { HelpDialog, GuidedTour, CharacterGate, FallenHeroBanner, DiceLookDialog, DiceTrayDialog, MyDiceDialog, LoreCheckDialog, RenarrateDialog, LabelSheet, ReportProblemDialog } = tablePieces;
const { BattleMapPanel } = panels;

// True from the first time `open` is true: a dialog mounts then and stays.
function useOpenedOnce(open: boolean): boolean {
  const [opened, setOpened] = useState(open);
  if (open && !opened) {
    setOpened(true);
  }
  return opened || open;
}

// Once the table is drawn and the browser has a moment, fetch what it may
// reach for next.
// `tabs` is the seat's rail: the panels of a tab this seat does not have are
// left alone (side-panel-loaders.tsx), and a tab that appears later (the
// seat was handed the lead) brings its panel then. The list is a new array
// on most renders, so the effect follows what it names, not which array.
function usePreloadTable(tabs: ReadonlyArray<PanelTab>) {
  const tabKey = tabs.join(",");
  const tabsRef = useRef(tabs);
  useEffect(() => {
    tabsRef.current = tabs;
  });
  useEffect(() => {
    const preload = () => {
      preloadSidePanels(tabsRef.current);
      for (const piece of Object.values(tablePieces)) {
        void piece.preload().catch(() => undefined);
      }
    };
    const idle = typeof window.requestIdleCallback === "function"
      ? window.requestIdleCallback(preload, { timeout: 3000 })
      : window.setTimeout(preload, 1500);
    return () => {
      if (typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(idle as number);
      window.clearTimeout(idle as number);
    };
  }, [tabKey]);
}

// The localStorage-backed preferences below are read as external stores.
// Each keeps its last answer and forgets it only when its own event says
// something changed, so a render never touches localStorage; the events
// subscribed to are the same ones as before, nothing more.
const DICE3D_EVENT = "odm-dice3d-pref";
let dice3dCache: boolean | null = null;

function readDice3d(): boolean {
  if (dice3dCache === null) {
    dice3dCache = readStored("odm:dice3d") !== "off";
  }
  return dice3dCache;
}

function subscribeDicePref(callback: () => void) {
  const listener = () => {
    dice3dCache = null;
    callback();
  };
  window.addEventListener(DICE3D_EVENT, listener);
  return () => window.removeEventListener(DICE3D_EVENT, listener);
}

// No reaction waits on the GM: the same empty list each render, so the Hand's
// memos that read it keep their cards.
const NO_SENT_REACTIONS: string[] = [];
// One empty list for everyone who holds nobody else's character, so the
// memos that read it do not see a new one on every delta.
const NO_BORROWED: ReturnType<typeof borrowedCharacters> = [];

// The play table. Header, the story column, the docked context column and
// the dialogs that float over all three. What lives here is the state the
// columns share: which tab is open, what the composer holds, who is blocked
// from sending and why, and the seat flags every panel reads.
export function SessionView({
  state,
  refreshNotes,
  refreshFacts,
  refreshSideChat,
  refreshWhispers,
  refreshAsks,
  refreshBattleMap,
  markFxPlayed = NOOP_IDS,
  markCameraDone = NOOP,
  markTitleCardShown = NOOP_ID,
  markScareDone = NOOP_ID,
  playSting = NOOP_CUE,
  addOlderMessages,
  prep,
}: {
  state: CampaignState;
  refreshNotes: () => Promise<void>;
  refreshFacts: () => Promise<void>;
  refreshSideChat: () => Promise<void>;
  refreshWhispers: () => Promise<void>;
  refreshAsks: () => Promise<void>;
  refreshBattleMap: () => Promise<void>;
  // The board reports effects it has played and camera moves it has obeyed
  // (useCampaignStream.ts), and this view may sound a local sting.
  markFxPlayed?: (ids: string[]) => void;
  markCameraDone?: () => void;
  markTitleCardShown?: (id: string) => void;
  markScareDone?: (id: string) => void;
  playSting?: (cue: string) => void;
  // Lines from before the snapshot, brought in for a jump into the story
  // from a pin or the transcript (chronicle-jump.tsx).
  addOlderMessages?: (messages: CampaignMessage[]) => void;
  // The campaign's prep while the adventure runs (issue 530, page.tsx): for
  // whoever steers the story, the header's way there and back, and the
  // lobby's panels laid over this table while it is open.
  prep?: { open: boolean; onToggle: () => void; screen: ReactNode };
}) {
  // The effects mode rides on <html data-effects> for CSS-only consumers.
  useEffectsRoot();
  const prepOpen = Boolean(prep?.open);
  const prepToggle = prep?.onToggle;
  // Stable for the memoized header.
  const headerPrep = useMemo(
    () => (prepToggle ? { open: prepOpen, onToggle: prepToggle } : undefined),
    [prepOpen, prepToggle],
  );
  // Leaving prep fades it out over the table, already live beneath it:
  // the layer stays for PREP_FADE_MS once closed (none under reduced motion).
  const [prepLeaving, setPrepLeaving] = useState(false);
  const [prepWasOpen, setPrepWasOpen] = useState(prepOpen);
  if (prepWasOpen !== prepOpen) {
    setPrepWasOpen(prepOpen);
    setPrepLeaving(!prepOpen && !prefersReducedMotion());
  }
  useEffect(() => {
    if (!prepLeaving) return;
    const timer = window.setTimeout(() => setPrepLeaving(false), PREP_FADE_MS);
    return () => window.clearTimeout(timer);
  }, [prepLeaving]);
  // Back from prep, the keyboard returns to the header's prep button.
  const wasPrepOpen = useRef(prepOpen);
  useEffect(() => {
    if (wasPrepOpen.current && !prepOpen) {
      // The header's button from sm up; on a phone, the table menu holding it.
      const shown = [...document.querySelectorAll<HTMLElement>("[data-campaign-prep], [data-tour='header-menu']")].find(
        (element) => element.offsetParent !== null,
      );
      shown?.focus({ preventScroll: true });
    }
    wasPrepOpen.current = prepOpen;
  }, [prepOpen]);
  const turnChime = useTurnChime();
  const { campaign, me, sheets, messages, pendingRolls, auditLog, levelUps, locations, dmStatus, caps } =
    state;
  // The hero whose own move the GM is still answering: their End turn waits
  // (TurnAnswering.tsx).
  const turnAnswering = useMemo(() => answeringCharacter(messages, dmStatus, state.encounter), [messages, dmStatus, state.encounter]);
  // The unsent line survives the builder opened over the table, which draws
  // in the table's place and unmounts it (composer-draft.ts).
  const [input, setInput] = useState(() => heldDraft(campaign?.id ?? "", me?.id ?? ""));
  const draftCampaignId = campaign?.id ?? "";
  const draftUserId = me?.id ?? "";
  // In the apps the account arrives after the table's first render, so the
  // box first reads no seat at all; once the seat is known an empty box takes
  // the line held for it, before the effect below would hold the empty box
  // in its place and lose it.
  const draftSeat = `${draftCampaignId}\n${draftUserId}`;
  const [readSeat, setReadSeat] = useState(draftSeat);
  if (readSeat !== draftSeat) {
    setReadSeat(draftSeat);
    if (!input) {
      setInput(heldDraft(draftCampaignId, draftUserId));
    }
  }
  useEffect(() => {
    holdDraft(draftCampaignId, draftUserId, input);
  }, [draftCampaignId, draftUserId, input]);
  const [kind, setKind] = useState<InputKind>("do");
  // The DM has no character, so "do" would be a mode they can never use.
  const [seenDmSeat, setSeenDmSeat] = useState(false);
  // Whether a lead direction is spoken to the table or only to the DM.
  // Defaults to off, so Direct keeps behaving as it always has unless the
  // lead deliberately hides one.
  const [leadPrivate, setLeadPrivate] = useState(false);
  // Who the DM seat is speaking as (docs/vtt-parity-implementation-plan.md
  // 8.1); null is the narrator.
  const [speaker, setSpeaker] = useState<Speaker | null>(null);

  // The Ask strip sits in the chat column and starts closed. It owns the rest
  // of the feature itself; all this view keeps is whether it is expanded.
  const [askOpen, setAskOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  // The card picked from the folded hand to go with the next message
  // (discussion 1762, OutOfFightHand.tsx), kept with the hero it was picked
  // for: it is nobody else's, and a fight puts it away.
  const [attachedCard, setAttachedCard] = useState<(AttachedCard & { forId: string }) | null>(null);
  // A pin or a fact saves into a panel that may be closed: a few seconds'
  // word above the composer says it took.
  const [confirmation, setConfirmation] = useState<{ glyph: string; text: string; at: number } | null>(null);
  const confirm = useCallback((next: { glyph: string; text: string }) => setConfirmation({ ...next, at: Date.now() }), []);
  useEffect(() => {
    if (!confirmation) {
      return;
    }
    const timer = window.setTimeout(() => setConfirmation(null), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmation]);
  const [dismissedLevelUp, setDismissedLevelUp] = useState("");
  // The party card's Level up button opened the dialog by hand.
  const [levelUpByHand, setLevelUpByHand] = useState(false);
  // The level-up flourish plays once per level, then hands over to the dialog.
  const [celebratedLevelUp, setCelebratedLevelUp] = useState("");
  const [dismissedJoinNotice, setDismissedJoinNotice] = useState("");
  // "Message" on a party card: SidePanel switches to the chat tab and opens
  // the 1:1 thread with this user.
  const [chatTarget, setChatTarget] = useState<string | null>(null);
  // Lore check: the flagged message plus whatever text was selected when
  // the flag was raised.
  const [loreCheck, setLoreCheck] = useState<{ message: CampaignMessage; selection: string } | null>(
    null,
  );
  // Narration reroll: the DM message whose prose the lead is rerolling.
  const [renarrate, setRenarrate] = useState<CampaignMessage | null>(null);
  // Bumped on pin/unpin so the pins panel refetches without a stream event.
  const [pinsVersion, setPinsVersion] = useState(0);
  // The guided tour on screen, if any: the player's or the DM's.
  // "first" is the short first-turn tour a player meets by itself; "player"
  // and "dm" are the full tours Help plays.
  const [tour, setTour] = useState<"first" | "player" | "dm" | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const dice3d = useSyncExternalStore(subscribeDicePref, readDice3d, () => true);
  // The roll the toast shows: handed over by the dice stage when its dice
  // land, or in its turn when it is not thrown (issue 843).
  const [stagedRoll, setStagedRoll] = useState<OverlayRoll | null>(null);
  const toggleDice3d = useCallback(() => {
    writeStored("odm:dice3d", dice3d ? "off" : "on");
    window.dispatchEvent(new Event(DICE3D_EVENT));
  }, [dice3d]);
  const [diceLookOpen, setDiceLookOpen] = useState(false);
  const openDiceLook = useCallback(() => setDiceLookOpen(true), []);
  const [diceTrayOpen, setDiceTrayOpen] = useState(false);
  const openDiceTray = useCallback(() => setDiceTrayOpen(true), []);
  const [myDiceOpen, setMyDiceOpen] = useState(false);
  const openMyDice = useCallback(() => setMyDiceOpen(true), []);
  const [helpOpen, setHelpOpen] = useState(false);
  const openHelp = useCallback(() => setHelpOpen(true), []);
  // "Report a problem" (issue #459) is opened from Help, by the server's
  // admin only; everyone else is told there to ask whoever runs the server.
  const [reportOpen, setReportOpen] = useState(false);
  const openReport = useCallback(() => setReportOpen(true), []);
  const isAdmin = Boolean(me?.isAdmin);
  const helpReport = useMemo(() => ({ onSave: isAdmin ? openReport : undefined }), [isAdmin, openReport]);
  const helpMounted = useOpenedOnce(helpOpen);
  const reportMounted = useOpenedOnce(reportOpen);
  const diceLookMounted = useOpenedOnce(diceLookOpen);
  const diceTrayMounted = useOpenedOnce(diceTrayOpen);
  const tourMounted = useOpenedOnce(tour !== null);

  // Who rolls this player's dice is their choice at this table (the dice
  // picker, src/lib/dice/held-rolls.ts). Shake to roll is a device
  // preference, and before there was a picker it was the way to ask for
  // rolls to wait: so a device with it on gives digital dice to a player who
  // has never chosen their dice here, as it always did. Asked on arrival and
  // when the switch moves, never on member updates, so two open devices
  // cannot chase each other, and never to undo a choice the player made.
  const shakeOn = useShakeToRoll();
  const [canShake] = useState(() => supportsShake());
  const myMember = state.members.find((member) => member.userId === me?.id) ?? null;
  const neverChoseDice = myMember ? !myMember.diceRolls && !myMember.holdRolls && !myMember.useRealDice : null;
  const neverChoseDiceRef = useRef<boolean | null>(null);
  useEffect(() => {
    neverChoseDiceRef.current = neverChoseDice;
  }, [neverChoseDice]);
  const campaignIdForShake = campaign?.id ?? null;
  useEffect(() => {
    if (!canShake || !shakeOn || !campaignIdForShake || neverChoseDiceRef.current !== true) {
      return;
    }
    void fetch(`/api/campaigns/${campaignIdForShake}/members/me`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(dicePatchBody(sameDiceForAll("digital"))),
    }).catch(() => undefined);
  }, [canShake, shakeOn, campaignIdForShake]);
  const myDiceMounted = useOpenedOnce(myDiceOpen);
  // A member with a character of their own has dice to choose.
  const rollsOwnDice = Boolean(myMember && state.sheets.some((sheet) => sheet.userId === myMember.userId && !sheet.isCompanion));

  const { narration, ambience } = useTableAudio(state);
  // Narration that was not read aloud, and the way to ask for it again
  // (issue 88): under the passage in the transcript, and above the composer
  // where a staged fight still shows it.
  const narrationStatus = useNarrationStatus(narration, state.narrationStatus);
  const replayNarration = useNarrationReplay(campaign?.id ?? "", narration, state.narrationAudio);
  const messageIds = useMemo(() => state.messages.map((message) => message.id), [state.messages]);
  // Sound the browser is holding until this tab is clicked, named above the
  // composer so a seat that only watches knows to click (AudioWaitingBanner).
  // A phone on another view has no composer on screen; it gets the same
  // banner over the bottom tabs.
  const ttsOn = Boolean(campaign?.gameSettings?.ttsEnabled);
  const narrationHeld = ttsOn && !narration.muted ? narration.held : 0;
  const { unlock: unlockNarration } = narration;
  const { unlock: unlockAmbience, waiting: ambienceWaiting } = ambience;
  const audioWaiting = useMemo(
    () => (
      <AudioWaitingBanner
        narrationHeld={narrationHeld}
        ambienceWaiting={ambienceWaiting}
        onListen={() => {
          unlockNarration();
          unlockAmbience();
        }}
      />
    ),
    [narrationHeld, ambienceWaiting, unlockNarration, unlockAmbience],
  );
  const narrationNotice = useMemo(
    () => (
      <>
        {audioWaiting}
        <NarrationFailureBanner messageIds={messageIds} status={narrationStatus} onRetry={replayNarration} />
        {confirmation ? (
          <SessionBanner key={confirmation.at} glyph={confirmation.glyph} tone="quiet">
            <span role="status" className="block">
              {confirmation.text}
            </span>
          </SessionBanner>
        ) : null}
      </>
    ),
    [audioWaiting, messageIds, narrationStatus, replayNarration, confirmation],
  );
  // A test fight is in no campaign list (issue 553): the header's way out,
  // the phone's back arrow included, leads to the workshop it tests.
  const testWorkshopId = state.testFight?.workshopId ?? "";
  // The screen's own sentences speak the interface's language.
  const t = useT();
  const myDiceLabel = diceChoiceLabel(t, myMember);
  const myDice = useMemo(() => (rollsOwnDice ? { label: myDiceLabel, onOpen: openMyDice } : null), [rollsOwnDice, myDiceLabel, openMyDice]);
  const headerExit = useMemo(
    () =>
      testWorkshopId
        ? { href: workshopHref(`/workshop/${testWorkshopId}`, { system: "encounters" }), label: t("Back to the workshop"), glyph: "system-encounters" }
        : undefined,
    [t, testWorkshopId],
  );
  // Chime on new private messages (side chats + DM whispers). The loaded
  // flags keep the page-load backlog silent.
  const chatUnreadTotal =
    state.sideThreads.reduce((sum, thread) => sum + thread.unread, 0) +
    state.whisperUnread +
    // A person in the DM seat: players' private messages still unanswered.
    state.dmInbox.filter((whisper) => !whisper.answered).length;
  useChatChime(chatUnreadTotal, state.sideChatLoaded && state.whispersLoaded);
  const pendingNoteCount = state.notes.filter((note) => note.status === "pending").length;
  // Two different authorities, deliberately separate. `isLead` owns the
  // table (campaign info, invites, who holds which seat). `caps` says who
  // owns the story, which is the lead in an AI campaign and the DM in a
  // human-run one; the server decided it, this only reads it. Computed up
  // here because the tab hook needs it to fall off the lead tab when the
  // seat moves.
  const isLead = Boolean(campaign && me && campaign.leadUserId === me.id);
  // The fight stage: while a board is on the table and the columns are
  // docked, the board takes the main column with the chronicle scroll
  // beside it, so a card is aimed at a board the size of the table rather
  // than a map in the side panel. The header switch shows the story there
  // instead; the choice is the reader's, kept per browser.
  const docked = useDocked();
  const handRoom = useHandOnBoardRoom();
  const [handSlot, setHandSlot] = useState<HTMLDivElement | null>(null);
  // What the Hand covers of its frame, for the board's own corner controls
  // to stand above (world.css reads --hand-foot).
  useEffect(() => {
    const frame = handSlot?.parentElement;
    if (!handSlot || !frame) return;
    const write = () => frame.style.setProperty("--hand-foot", `${handSlot.offsetHeight}px`);
    const observer = new ResizeObserver(write);
    observer.observe(handSlot);
    write();
    return () => {
      observer.disconnect();
      frame.style.removeProperty("--hand-foot");
    };
  }, [handSlot]);
  const { active: addonBoardView, views: addonViews, choose: chooseBoardView } = useBoardView(state.battleMap?.addonView?.addonId, state.encounter?.status === "active");
  const [addonOptions, setAddonOption] = useBoardViewOptions();
  const sessionLayout = docked && addonBoardView?.sessionLayout === "stage";
  const { mode: themeMode } = useThemePrefs();
  const sessionTheme = sessionLayout && themeMode === "dark" ? addonBoardView?.sessionTheme : undefined;
  const [addonStageView, setAddonStageView] = useState<"board" | "story">("board");
  const restoreNativeView = useCallback(() => chooseBoardView(""), [chooseBoardView]);
  const [stageView, setStageView] = useState<"board" | "story">(() =>
    readStored("odm:stage-view") === "story" ? "story" : "board",
  );
  const toggleStage = useCallback(() => {
    if (sessionLayout) {
      setAddonStageView((current) => current === "board" ? "story" : "board");
      return;
    }
    setStageView((current) => {
      const next = current === "board" ? "story" : "board";
      writeStored("odm:stage-view", next);
      return next;
    });
  }, [sessionLayout]);
  const shownStageView = sessionLayout ? addonStageView : stageView;
  const { panelTab, setPanelTab, mobileView, setMobileView } = useSessionTabs({
    chatTarget,
    battleMap: state.battleMap,
    isLead,
  });

  // Everything below runs on every dm_delta while the DM narrates, so the
  // values handed to the memoized panels are stabilized with useMemo and
  // useCallback. All hooks must stay above the null guard further down.
  // Three "my character"s for a player fielding several
  // (src/lib/player-characters.ts): the selected one (Play as, in the party
  // panel), the one whose turn it is, and the one that acts: the turn's
  // character while it lasts, else the selected one. The Hand, the HUD and
  // the composer follow actingSheet; OOC stays with the selected one.
  // A seat that only has companions falls back to any sheet of theirs.
  const mySheet = useMemo(
    () => selectedCharacter(sheets, me?.id ?? "", state.activeSheetId) ?? sheets.find((sheet) => sheet.userId === me?.id) ?? null,
    [sheets, me?.id, state.activeSheetId],
  );
  // In the GM seat, the turn of a companion nobody commands is the GM's to
  // play (player-characters.ts gmTurnCompanion), with its Hand and its Do,
  // on a host that takes them (capabilities.ts gmCompanionTurns).
  const capabilities = useCapabilities();
  // A table the AI GM runs with a person steering from the GM seat, live or
  // a test fight (src/lib/workshop/test-seats-logic.ts aiRunsFoes): the
  // enemies and the allies nobody commands are the AI's to play, not the
  // seat's, so it is shown neither's Hand.
  const aiRunsFoes = aiRunsFoesAt(campaign?.gameSettings?.dmMode);
  const gmCompanions = caps.role === "dm" && !aiRunsFoes && !state.encounter?.enemyTurns && hostOffers(capabilities, "gmCompanionTurns");
  // A hero the other side dominates is the GM's to play card by card too
  // (companion-command.ts gmCompanionTurn), on a host that takes its cards.
  const gmDominated = gmCompanions && hostOffers(capabilities, "gmDominatedTurns");
  const heldHero = gmDominated ? gmTurnDominated(sheets, turnCharacterId(state.encounter), state.encounter?.sides) : null;
  const turnSheet =
    initiativeCharacter(sheets, me?.id ?? "", turnCharacterId(state.encounter)) ??
    (gmCompanions ? gmTurnCompanion(sheets, turnCharacterId(state.encounter)) : null) ??
    heldHero;
  // Somebody else's character this player holds for a while (issue 997,
  // src/lib/lent-character-logic.ts). In a fight its turn is theirs like
  // any turn; outside one they say which of the two they are playing
  // (PlayAsPicker). Until they do, a spotlight that names the borrowed hero
  // and not their own already answers as the one it waits on.
  const borrowed = useMemo(
    () => (hostOffers(capabilities, "lentCharacters") ? borrowedCharacters(sheets, me?.id ?? "") : NO_BORROWED),
    [capabilities, sheets, me?.id],
  );
  const [playAsChoice, setPlayAsChoice] = useState<string | null>(null);
  const spotlitIds = campaign?.floor?.mode === "spotlight" ? campaign.floor.characterIds : undefined;
  const spotlitBorrowed =
    spotlitIds && !(mySheet && spotlitIds.includes(mySheet.id)) ? borrowed.find((sheet) => spotlitIds.includes(sheet.id)) : undefined;
  const playAsSheet = borrowed.find((sheet) => sheet.id === playAsChoice) ?? spotlitBorrowed ?? null;
  const actingSheet = turnSheet ?? playAsSheet ?? mySheet;
  const playAsPicker = useMemo(
    () =>
      // While a fight holds the floor the turn says who acts.
      borrowed.length && !turnSheet && campaign?.floor?.mode !== "initiative"
        ? {
            own: mySheet?.name ?? "",
            borrowed: borrowed.map((sheet) => ({
              id: sheet.id,
              name: sheet.name,
              owner: state.members.find((member) => member.userId === sheet.userId)?.username ?? "",
            })),
            value: playAsSheet?.id ?? null,
            onChange: setPlayAsChoice,
          }
        : undefined,
    [borrowed, turnSheet, campaign?.floor?.mode, mySheet?.name, state.members, playAsSheet?.id],
  );
  // Speaking as, for a reaction typed in the box (issue 685): the box speaks
  // for the hero whose turn it is, so words for another of the person's
  // heroes (or a companion they command) went out as the wrong one. Offered
  // while one of those has a hit still open on them and their reaction
  // unspent, on a host that takes the words as theirs; a choice that no
  // longer fits falls back to the hero whose turn it is. A choice holds for
  // the hits open when it was made: once they close, or another lands, the
  // box speaks for the hero whose turn it is again.
  const hitsKey = (state.encounter?.lastHits ?? []).map((hit) => hit.id ?? hit.characterId).join(",");
  const [reactChoice, setReactChoice] = useState<{ id: string; hits: string } | null>(null);
  const reactAs = reactChoice && reactChoice.hits === hitsKey ? reactChoice.id : null;
  const setReactAs = useCallback((id: string | null) => setReactChoice(id ? { id, hits: hitsKey } : null), [hitsKey]);
  // A reaction sent (typed here, or a card from the Hand) and not resolved
  // yet, by its hero: at a table a person runs it waits for the GM, and the
  // engine's count does not move until then, so the box and the cards held
  // that hero ready for a second. Held while the encounter's reactions,
  // round and turn stay as they were when it went.
  const reactionMoment = JSON.stringify([state.encounter?.id ?? "", state.encounter?.round ?? 0, state.encounter?.turnIndex ?? 0, state.encounter?.reactionsUsed ?? []]);
  const [sentReactions, setSentReactions] = useState<{ moment: string; ids: string[] }>({ moment: "", ids: [] });
  const reactionsSent = useMemo(() => (sentReactions.moment === reactionMoment ? sentReactions.ids : NO_SENT_REACTIONS), [sentReactions, reactionMoment]);
  const markReactionSent = useCallback(
    (id: string) => setSentReactions((current) => ({ moment: reactionMoment, ids: [...(current.moment === reactionMoment ? current.ids : []), id] })),
    [reactionMoment],
  );
  const typedReactors = useMemo(
    () =>
      hostOffers(capabilities, "typedReactions")
        ? typedReactorsOf(sheets, me?.id ?? "", turnSheet?.id, campaign?.gameSettings?.multiCharacter, state.encounter, reactAs).filter((entry) => !reactionsSent.includes(entry.id))
        : [],
    [capabilities, sheets, me?.id, turnSheet?.id, campaign?.gameSettings?.multiCharacter, state.encounter, reactAs, reactionsSent],
  );
  const speakingAs = typedReactors.find((entry) => entry.id === reactAs) ?? null;
  const reactAsPicker = useMemo(
    () => ({ acting: actingSheet?.name ?? "", reactors: typedReactors, value: speakingAs?.id ?? null, onChange: setReactAs }),
    [actingSheet?.name, typedReactors, speakingAs?.id, setReactAs],
  );
  // The GM seat holds a companion's or a dominated hero's turn the floor
  // names nobody at the table for.
  const gmPlaysTurn = Boolean(gmCompanions && (turnSheet?.isCompanion || (heldHero && turnSheet?.id === heldHero.id)));
  // The server's notice opens the level-up dialog once, when the experience
  // lands. Closing it only puts it off: the sheet's experience still earns
  // the level, so the party card offers a Level up button until it is done.
  const noticeLevel = mySheet
    ? (levelUps.find((notice) => notice.characterId === mySheet.id)?.level ?? 0)
    : 0;
  const earnedLevel = mySheet && !mySheet.isCompanion ? Math.min(20, levelForXp(mySheet.xp)) : 0;
  const noticeKey =
    mySheet && noticeLevel > mySheet.level ? `${mySheet.id}:${noticeLevel}` : "";
  // The experience earns the level (a DM's milestone is an experience award);
  // levels are taken one at a time, so the next one is what is offered.
  const myLevelUp =
    mySheet && earnedLevel > mySheet.level
      ? { characterId: mySheet.id, level: mySheet.level + 1 }
      : undefined;
  const levelUpShown =
    Boolean(myLevelUp) && (levelUpByHand || (Boolean(noticeKey) && dismissedLevelUp !== noticeKey));
  // Memoized so the open-floor fallback object keeps a stable identity and
  // does not invalidate the memos below on every render.
  const floor = useMemo(() => campaign?.floor ?? { mode: "open" as const }, [campaign?.floor]);
  const isDm = caps.role === "dm";
  const steersStory = caps.steersStory;
  // The fight tracker's view of the table (GmDesk.tsx), for the seat that
  // runs the fight only.
  const boardTokens = state.battleMap?.tokens;
  const gmDesk = useMemo<GmDesk | null>(
    () =>
      caps.adjudicates
        ? {
            sheets,
            variantRules: {
              supplies: campaign?.gameSettings?.variantRules?.supplies ?? false,
              levelUp: campaign?.gameSettings?.levelUp ?? false,
              popScares: campaign?.settings ? scaresOn(campaign.settings, campaign.gameSettings?.safety?.boundaries) : false,
            },
            tableTimer: state.tableTimer,
            curtain: state.curtain,
            onBoard: new Set((boardTokens ?? []).map((token) => token.refId)),
            genre: campaign?.gameSettings?.genre ?? null,
          }
        : null,
    [caps.adjudicates, sheets, campaign, state.tableTimer, state.curtain, boardTokens],
  );
  useTableThemeControl(campaign?.id ?? "", steersStory);
  // Who may change what the table hears, for the header's sound panel.
  const sound = useMemo<SoundSteering>(
    () => ({
      campaignId: campaign?.id ?? "",
      canSteer: steersStory,
      auto: Boolean(campaign?.gameSettings?.ambienceAuto),
      isAdmin,
    }),
    [campaign?.id, campaign?.gameSettings?.ambienceAuto, steersStory, isAdmin],
  );
  // A table break (TableBreakBanner.tsx): any seat may call one on a table
  // that is playing; the one who called it, the lead or the DM ends it.
  const tableBreak = state.tableBreak;
  const breakCampaignId = campaign?.id ?? "";
  const mayResumeTable = Boolean(tableBreak && me && mayResumeBreak(tableBreak, { userId: me.id, isLead, isDm }));
  const sendBreak = useCallback(
    async (method: "POST" | "DELETE") => {
      const response = await fetch(`/api/campaigns/${breakCampaignId}/table-break`, { method }).catch(() => null);
      if (!response?.ok) {
        const body = (await response?.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error || (method === "POST" ? t("Could not pause the table.") : t("Could not resume the table.")));
      }
    },
    [breakCampaignId, t],
  );
  const resumeTable = useCallback(() => sendBreak("DELETE"), [sendBreak]);
  // A break is for a table with someone else at it (another person or an
  // agent playing a seat); alone, closing the app is the pause. A muted seat
  // cannot call one (the route checks its voice), so it is not offered one.
  const breakMembers = state.members;
  const breakOffered = breakMembers.length > 1 && !breakMembers.some((member) => member.userId === me?.id && member.muted);
  // Between sessions play is already held (SessionHoldBanner.tsx): there is
  // no break to call until the next session starts.
  const betweenSessions = state.sessionHold !== null;
  const breakControl = useMemo<TableBreakControl | undefined>(
    () =>
      campaign?.status === "active" && !betweenSessions && (tableBreak !== null || breakOffered)
        ? {
            paused: tableBreak !== null,
            mayResume: mayResumeTable,
            onPause: () => void sendBreak("POST"),
            onResume: () => void sendBreak("DELETE"),
          }
        : undefined,
    [campaign?.status, betweenSessions, tableBreak, breakOffered, mayResumeTable, sendBreak],
  );
  if (isDm && !seenDmSeat) {
    setSeenDmSeat(true);
    setKind("narrate");
  }

  // The tour for this seat runs once per account, the first time the table
  // is sat at, after the layout has had a moment to settle; only a definite
  // "not finished" from the account opens it (issue #306). Help replays it.
  const tourId = isDm ? DM_TOUR_ID : PLAYER_TOUR_ID;
  const seatTourFinished = useTourFinished(tourId);
  // A phone starts the tour on the chat column: which steps apply is read
  // off the page before any step's prepare runs, and a fight with a map
  // opens the phone on the board, which would drop every composer step.
  const startTour = useCallback(
    (which: "first" | "player" | "dm") => {
      setMobileView("chat");
      setTour(which);
    },
    [setMobileView],
  );
  useEffect(() => {
    if (seatTourFinished !== false) return;
    const timer = window.setTimeout(() => startTour(isDm ? "dm" : "first"), 1200);
    return () => clearTimeout(timer);
  }, [seatTourFinished, isDm, startTour]);
  // The tour that was on screen is the one finished: Help can replay the
  // other seat's, and the seat can change while a tour is open.
  const closeTour = useCallback(
    (how: TourEnd) => {
      if (tour) finishTour(tour === "dm" ? DM_TOUR_ID : PLAYER_TOUR_ID, how);
      setTour(null);
    },
    [tour],
  );
  // The campaign's opening narration gets everyone's full attention: while
  // it plays for this user, do/say/lead input waits (OOC stays open).
  // The prologue before it counts as part of it.
  const openingPassages = messages.filter((message) => message.authorType === "dm");
  const openingNarrationPlaying =
    openingPassages.some((message) => message.id === narration.playingMessageId) &&
    openingPassages.filter((message) => !isPrologue(message)).length <= 1;
  const myName = actingSheet?.name ?? t("your character");
  const meId = me?.id ?? "";
  // Muted by the party lead: the server refuses the send, so the box says
  // so instead of letting the player type into a wall.
  const muted = Boolean(state.members.find((member) => member.userId === meId)?.muted);
  // An ended campaign refuses every new action (the actions route), so the
  // box says so the same way, and the story above it stays to be read.
  const ended = campaign?.status === "ended";
  const silenced = muted || ended;
  const silencedPlaceholder = ended ? t("This campaign has ended. The story stays here to read.") : t("The party lead has muted you at this table.");
  const enemyTurns = state.encounter?.enemyTurns === true;
  // A short line out of turn (fight-aside-logic.ts): from a host that takes
  // it, for a player whose own hero stands in the fight.
  const asideOffered =
    hostOffers(capabilities, "fightAside") &&
    Boolean(mySheet && mySheet.currentHp > 0 && state.encounter?.orderReady && state.encounter.order.some((entry) => entry.id === mySheet.id));
  const gate = useMemo(
    () =>
      composerGate(t, { floor, sheets, meUserId: meId, kind, myName, leadPrivate, openingNarrationPlaying, enemyTurns, playsTurn: gmPlaysTurn, actingId: actingSheet?.id, aside: asideOffered }),
    [t, floor, sheets, meId, kind, myName, leadPrivate, openingNarrationPlaying, enemyTurns, gmPlaysTurn, actingSheet?.id, asideOffered],
  );
  // What the box may hold now. A line said out of turn is a short one, and
  // the box says so before the send, as it says every mode's limit (issue
  // 207): the route's refusal came only after a long line was written.
  const lineLimit = gate.asideOpen ? Math.min(ASIDE_MAX_CHARS, composerLimit(kind, leadPrivate)) : composerLimit(kind, leadPrivate);
  // A mid-game joiner without a character is gated to creation first. The DM
  // runs no character, so the gate must never catch them.
  const needsCharacter = caps.needsCharacter && !mySheet && campaign?.status === "active";
  // Lead prompt: a newcomer's join note the DM has not narrated past yet.
  const joinNotice = latestUnintroducedJoin(messages);
  const showJoinBanner = steersStory && joinNotice !== null && dismissedJoinNotice !== joinNotice.id;
  const panelTabs = useMemo(
    () =>
      buildPanelTabs(t, {
        hasBattleMap: Boolean(state.battleMap),
        mapsEnabled: campaign?.gameSettings?.mapsEnabled ?? true,
        hasSettings: Boolean(campaign),
        secretStory: caps.secretStory,
        adjudicates: caps.adjudicates,
        isLead,
      }),
    [t, state.battleMap, campaign, caps.secretStory, caps.adjudicates, isLead],
  );
  const panelTabIds = useMemo(() => panelTabs.map(([id]) => id), [panelTabs]);
  usePreloadTable(panelTabIds);
  // The table's arrangement for this seat (client issue 46,
  // src/lib/table-layout.ts): which side-panel tabs have a pane of their
  // own, on a window wide enough for an arrangement at all. A tab with a
  // pane leaves the rail, so no panel is ever drawn twice; a phone keeps
  // every tab behind its bottom bar.
  const layoutSeat: LayoutSeat = isDm ? "dm" : "player";
  const tableLayout = useTableLayout(layoutSeat);
  const arranged = useWideTable();
  const popped = useMemo(() => (arranged ? poppedTabs(tableLayout) : []), [arranged, tableLayout]);
  const railTabs = useMemo(
    () => (popped.length ? panelTabs.filter(([id]) => !popped.includes(id)) : panelTabs),
    [panelTabs, popped],
  );
  const railTab = railTabs.some(([id]) => id === panelTab) ? panelTab : (railTabs[0]?.[0] ?? panelTab);
  // A Battle pane holds the board, so the fight stage leaves the table
  // column to the story and the header's switch has nothing to switch.
  const battlePane = popped.includes("battle");
  // Opens a tab wherever it lives: in the rail's panel, or in its own pane,
  // shown again and lit if it was set aside.
  const openTab = useCallback(
    (tab: PanelTab) => {
      if (popped.includes(tab)) {
        revealPane(layoutSeat, tabPane(tab));
      } else {
        setPanelTab(tab);
      }
    },
    [popped, layoutSeat, setPanelTab],
  );
  // A fight starting or a party card's Message picks a tab by itself
  // (useSessionTabs); when that tab has a pane, the pane is what is shown.
  const lastPanelTab = useRef(panelTab);
  useEffect(() => {
    if (lastPanelTab.current === panelTab) {
      return;
    }
    lastPanelTab.current = panelTab;
    if (popped.includes(panelTab)) {
      revealPane(layoutSeat, tabPane(panelTab));
    }
  }, [panelTab, popped, layoutSeat]);
  // Gates the Bonds sub-tab inside the Party panel.
  const relationshipsEnabled = campaign?.gameSettings?.relationships !== "off";

  const campaignId = campaign?.id;
  // A raise that did not reach the table must not look like one that did
  // (audit F8): the player believes the story has stopped. It says so in the
  // composer's error line, by the button.
  const raiseXCard = useCallback(() => {
    void readWrite(t, fetch(`/api/campaigns/${campaignId}/safety/x-card`, { method: "POST" }), t("The X-card was not raised.")).then((outcome) => {
      if (outcome.error !== null) {
        setError(outcome.error);
      }
    });
  }, [campaignId, t]);

  // End the session, or start the next (issue 586), for whoever steers the
  // story or the party lead, at a campaign in play on a host that has it.
  // A test fight is its author's prep, not a table that meets.
  const sessionHold = state.sessionHold;
  const sessionCampaignId = campaign?.id ?? "";
  const sendSession = useCallback(
    async (action: "end" | "start", discordRecap?: boolean) => {
      const response = await fetch(`/api/campaigns/${sessionCampaignId}/session`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(discordRecap === undefined ? { action } : { action, discordRecap }),
      }).catch(() => null);
      if (!response?.ok) {
        const body = (await response?.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error || (action === "end" ? t("Could not end the session.") : t("Could not start the session.")));
      }
    },
    [sessionCampaignId, t],
  );
  const discordOffered = capabilities !== null && hostOffers(capabilities, "discordPosts");
  const endSession = useCallback(async () => {
    // Asked only now, by whoever is ending the session: whether the campaign
    // has a Discord channel, so the confirm can say a recap goes there and
    // let this one session end without it (docs/sharing.md).
    const discord = discordOffered
      ? await fetch(`/api/campaigns/${sessionCampaignId}/discord`)
          .then((response) => (response.ok ? (response.json() as Promise<{ connected?: boolean }>) : null))
          .then((body) => Boolean(body?.connected))
          .catch(() => false)
      : false;
    const { ok, checked } = await appConfirmWithCheck(
      t("Play stops for everyone where it stands, and waits for the next session. Nothing is lost: the story, every sheet, the board and any fight under way stay exactly as they are, and table talk stays open. To finish the campaign for good, use End the campaign in the settings instead."),
      // Nothing is lost, so the action is gold, not the ember of End the campaign.
      {
        title: t("End the session", { context: "table.session.endTitle" }),
        actionLabel: t("End the session", { context: "table.session.endTitle" }),
        tone: "plain",
        ...(discord ? { check: { label: t("Post a recap of this session to our Discord"), checked: true } } : {}),
      },
    );
    if (ok) {
      await sendSession("end", discord ? checked : undefined);
    }
  }, [discordOffered, sendSession, sessionCampaignId, t]);
  const startSession = useCallback(() => sendSession("start"), [sendSession]);
  const maySteerSession = maySteerSessions({ steersStory, isLead });
  const offersSessions =
    campaign?.status === "active" &&
    !state.testFight &&
    maySteerSession &&
    // Only once the host has said it has sessions: an older one has no route.
    capabilities !== null &&
    hostOffers(capabilities, "sessions");
  // Add a session played elsewhere (src/lib/session-upload): whoever keeps
  // the story's record, the GM, or the lead where the AI runs the story.
  const mayAddSession =
    campaign?.status === "active" &&
    !state.testFight &&
    (caps.role === "dm" || caps.steersStory) &&
    capabilities !== null &&
    hostOffers(capabilities, "sessionUpload");
  const sessionControl = useMemo<SessionControl | undefined>(
    () =>
      offersSessions
        ? {
            held: sessionHold !== null,
            next: (sessionHold?.number ?? 0) + 1,
            onEnd: () => void endSession(),
            onStart: () => void startSession(),
            ...(mayAddSession ? { onAdd: () => openAddSession() } : {}),
          }
        : undefined,
    [offersSessions, sessionHold, endSession, startSession, mayAddSession],
  );
  // A campaign a person runs that has not played here yet: its chronicle
  // offers the first session instead of a page waiting for input.
  const firstSession: "add" | "wait" | null =
    capabilities !== null &&
    hostOffers(capabilities, "sessionUpload") &&
    // Never at a workshop's test fight: it has no sessions, and the card took
    // the chronicle's few lines on a phone.
    !state.testFight &&
    (campaign?.gameSettings?.dmMode === "human" || campaign?.gameSettings?.dmMode === "assisted") &&
    !state.messages.some((message) => message.authorType !== "system")
      ? mayAddSession
        ? "add"
        : "wait"
      : null;
  // What a move reads between sessions: only table talk goes through.
  const heldPlaceholder =
    sessionHold && kind !== "ooc" ? t("Session {number} is over: use OOC for table talk until the next one starts.", { number: sessionHold.number }) : null;
  // A player whose heroes have all fallen keeps the table and is offered a
  // new hero above the composer (src/lib/characters/fallen-logic.ts), once
  // the host has said its seat doors let them in; an older one refuses the seat.
  // The level here is the fallen hero's own; the banner asks the door for the
  // one the new hero joins at, which is the party's once it has passed that.
  const offersFallen = caps.needsCharacter && campaign?.status === "active" && capabilities !== null && hostOffers(capabilities, "fallenHeroes");
  const tableStartLevel = campaign?.startingLevel ?? 1;
  const fallen = useMemo(() => {
    if (!offersFallen) {
      return null;
    }
    const own = sheets.filter((sheet) => sheet.userId === meId);
    const hero = fallenHero(own);
    return hero ? { name: hero.name, level: heroJoinLevel(own, tableStartLevel) } : null;
  }, [offersFallen, sheets, meId, tableStartLevel]);
  // The fallen hero cannot act: the box says what it is for until the new one joins.
  const fallenPlaceholder = fallen && kind !== "ooc" ? t("{name} has fallen. Use OOC for table talk until your new hero joins.", { name: fallen.name }) : null;
  const releaseFloor = useCallback(async () => {
    // The floor this screen showed (floor-expect-logic.ts): a release that
    // lands after the floor moved would skip the next turn instead.
    await fetch(`/api/campaigns/${campaignId}/floor`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expect: floorExpectOf(floor) }),
    });
  }, [campaignId, floor]);

  const attached = attachedCard && !state.encounter && attachedCard.forId === actingSheet?.id ? attachedCard : null;
  const attachCard = useCallback(
    (next: AttachedCard | null) => {
      setAttachedCard(next && actingSheet ? { ...next, forId: actingSheet.id } : null);
      // A card goes with Do: picking one says so.
      if (next) setKind("do");
      setError("");
    },
    [actingSheet],
  );

  const submit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      const content = input.trim();
      // The card by the box rides with an action of the hero it was picked
      // for; a direction, a narration and a typed reaction carry none.
      const card = attached && kind !== "narrate" && kind !== "lead" && !speakingAs ? attached : null;
      // Over the mode's limit the box says so and keeps the draft (issue 207).
      // A card may go on its own, with no words beside it.
      if ((!content && !card) || sending || gate.inputBlocked || silenced || textLength(content) > lineLimit) {
        return;
      }
      if (card) {
        // Said here as the server would say it, before anything is sent.
        if (kind !== "do") {
          setError(t("A card goes with an action: send it with Do, or take the card off first."));
          return;
        }
        const left = actingSheet ? numberLeft(card.card, actingSheet) : null;
        const wait = attachWait(card, left);
        if (wait) {
          setError(waitLine(t, wait, left));
          return;
        }
      }
      setSending(true);
      setError("");
      try {
        // A lead direction goes one of two ways. Public is a visible note the
        // table can read and the DM answers now; private arms the same
        // one-turn steer the event presets use, so no character hears it and
        // it never enters the transcript.
        const [route, body] =
          kind === "narrate"
            ? ["dm/narrate", { content, speaker }]
            : kind === "lead"
              ? leadPrivate
                ? ["director", { oneShot: null, absoluteCommand: content }]
                : ["lead-note", { content }]
              : kind === "do" && speakingAs
                ? ["actions", { content, kind, characterId: speakingAs.id, reaction: true }]
                : card
                  ? ["actions", { ...attachedPost(card, content), kind, characterId: actingSheet?.id }]
                  : ["actions", { content, kind, characterId: (kind === "ooc" ? mySheet : actingSheet)?.id }];
        const send = (extra: Record<string, unknown> = {}) =>
          fetch(`/api/campaigns/${campaignId}/${route}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...body, ...extra }),
          });
        let response = await send();
        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          // A typed cast that ends the spell held now is asked about first
          // (issue 252); a no keeps the draft and spends nothing.
          if (route === "actions" && isConcentrationQuestion(response.status, data)) {
            const concentrationAck = await askConcentrationSwap(data);
            if (!concentrationAck) {
              return;
            }
            response = await send({ concentrationAck });
            if (!response.ok) {
              const again = await response.json().catch(() => ({}));
              setError(again.error || t("Could not send your action."));
              return;
            }
          } else {
            setError(data.error || t("Could not send your action."));
            return;
          }
        }
        setInput("");
        // The card went with it: the box holds none until another is picked.
        if (card) setAttachedCard(null);
        // One line for the hero answering a hit: the box speaks for the hero
        // whose turn it is again, and that hero's reaction waits on the GM.
        if (kind === "do" && speakingAs) markReactionSent(speakingAs.id);
        setReactAs(null);
      } catch {
        setError(t("Could not reach the server.", { context: "table.unreachable" }));
      } finally {
        setSending(false);
      }
    },
    [campaignId, input, sending, gate.inputBlocked, silenced, kind, leadPrivate, lineLimit, speaker, mySheet, actingSheet, speakingAs, setReactAs, markReactionSent, attached, t],
  );

  const clearChatTarget = useCallback(() => setChatTarget(null), []);
  // The board's HUD puts words in the composer and brings it forward.
  const [composerPulse, setComposerPulse] = useState(false);
  const composeFromBoard = useCallback(
    (text: string) => {
      setKind("do");
      setInput(text);
      setMobileView("chat");
      // Focus after the view switch has painted, and put the caret where
      // the blank is when the text leaves one ("I cast  at the goblin").
      window.setTimeout(() => {
        const area = composerRef.current;
        if (!area) {
          return;
        }
        area.focus();
        const gap = text.indexOf("  ");
        const at = gap >= 0 ? gap + 1 : text.length;
        area.setSelectionRange(at, at);
      }, 50);
    },
    [setMobileView],
  );
  // Your turn: one chime, one haptic, one gold pulse on the composer, when
  // the initiative lands on this player's figure. Opt-out in device settings.
  const turnTokenId = state.battleMap?.turn?.tokenId ?? null;
  const myTokenId = state.battleMap?.myTokenId ?? null;
  const turnRound = state.battleMap?.turn?.round ?? 0;
  const lastChimeRef = useRef("");
  useEffect(() => {
    if (!turnTokenId || !myTokenId || turnTokenId !== myTokenId) {
      return;
    }
    const key = `${turnTokenId}:${turnRound}`;
    if (lastChimeRef.current === key) {
      return;
    }
    lastChimeRef.current = key;
    if (!turnChime) {
      return;
    }
    playSting("turn");
    haptic("turn");
    // The pulse is a moment: on after this tick, off when the animation
    // has run (--dur-linger).
    const on = window.setTimeout(() => setComposerPulse(true), 0);
    const off = window.setTimeout(() => setComposerPulse(false), 1700);
    return () => {
      window.clearTimeout(on);
      window.clearTimeout(off);
    };
  }, [turnTokenId, myTokenId, turnRound, turnChime, playSting]);
  // A pinned label on the board opens what it points at in a sheet.
  const [openedLabel, setOpenedLabel] = useState<MapLabel | null>(null);
  const labelMounted = useOpenedOnce(openedLabel !== null);
  const openLabel = setOpenedLabel;
  const selectChatView = useCallback(() => setMobileView("chat"), [setMobileView]);
  const selectPanelView = useCallback(
    (tab: PanelTab) => {
      openTab(tab);
      setMobileView("panel");
    },
    [openTab, setMobileView],
  );
  // A table in a language this server's embedding model cannot read, said
  // above the composer to whoever can fix it (EmbeddingLanguageBanner), and
  // on a phone's other views as the sound banner is.
  const embeddingWarning = useEmbeddingWarning(
    campaign && seesEmbeddingWarning({ steersStory, isAdmin }) ? [campaign.gameSettings.tableLanguage] : [],
  );
  const embeddingBanner = useMemo(
    () =>
      embeddingWarning ? (
        <EmbeddingLanguageBanner
          warning={embeddingWarning}
          onChangeLanguage={
            steersStory
              ? () => {
                  selectPanelView("settings");
                  revealSettingsRow("table-language");
                }
              : undefined
          }
        />
      ) : null,
    [embeddingWarning, steersStory, selectPanelView],
  );
  // The story has reached its end: the lead is asked whether it stops here
  // or goes on (StoryEndingBanner.tsx). Theirs alone, on a host that asks,
  // and never over a campaign that has already ended.
  const storyEnding = isLead && campaign?.status === "active" && hostOffers(capabilities, "storyEnding") ? state.storyEnding : null;
  const tableNotice = useMemo(
    () => (
      <>
        {embeddingBanner}
        {narrationNotice}
        {campaign ? <StoryEndingBanner campaignId={campaign.id} title={campaign.title} ending={storyEnding} /> : null}
      </>
    ),
    [embeddingBanner, narrationNotice, campaign, storyEnding],
  );
  // A shop's Browse wares in the chat: the Market on that shop, in the side
  // panel at a desk and in place of the table on a phone.
  const [marketRequest, setMarketRequest] = useState<MarketRequest | null>(null);
  // The quest glance opens the Story tab on its Quests.
  const [questsRequest, setQuestsRequest] = useState(0);
  const openQuests = useCallback(() => {
    setQuestsRequest(Date.now());
    openTab("story");
  }, [openTab]);
  const browseShop = useCallback(
    (shopId: string) => {
      const target = browseWares(shopId, Date.now());
      setMarketRequest(target.request);
      openTab(target.tab);
      setMobileView(target.mobileView);
    },
    [openTab, setMobileView],
  );
  const bumpPins = useCallback(() => setPinsVersion((count) => count + 1), []);
  const openLoreCheck = useCallback(
    (message: CampaignMessage, selection: string) => setLoreCheck({ message, selection }),
    [],
  );

  // Story capture: how long the DM has been running the table without any of
  // it reaching the log. Recomputed from state the client already holds, so
  // it follows every message and every roll with no extra request
  // (src/lib/dm/beat-cadence.ts).
  const [beatSnoozedUntil, setBeatSnoozedUntil] = useState<string | null>(null);
  const beatThreshold = campaign?.gameSettings?.beatReminder ?? DEFAULT_BEAT_CADENCE;
  const storyCadence = useMemo(
    () =>
      caps.adjudicates
        ? beatCadence({
            messages: state.messages,
            rolls: state.rolls,
            threshold: beatThreshold,
            snoozedUntil: beatSnoozedUntil,
            now: new Date().toISOString(),
          })
        : QUIET_BEAT_CADENCE,
    [caps.adjudicates, state.messages, state.rolls, beatThreshold, beatSnoozedUntil],
  );
  const openStoryCapture = useCallback(() => selectPanelView("dm"), [selectPanelView]);
  // What a tour step needs on screen before it can point at anything: the
  // right side-panel tab, or on a phone the chat column. While the fight
  // stage holds the board, the Battle tab shows the party, so the maps
  // step opens the Map tab instead.
  const hasBattleMap = Boolean(state.battleMap);
  // Keep the native Story board under its existing side-panel owner.
  const boardInPanel = sessionLayout && stageView === "story" && hasBattleMap && !battlePane;
  const boardStaged = docked && (sessionLayout || stageView === "board") && hasBattleMap && !battlePane;
  const boardInTab = hasBattleMap && !boardStaged;
  // A jump into the story from a pin or a transcript line: the chronicle is
  // brought forward (the chat view on a phone, where the panel covers it;
  // the story in place of a staged board), then MessageList lands on the
  // line. Not kept as the stage's choice: the reader's toggle stays theirs.
  const { toasts: jumpToasts, push: pushJumpToast } = useMapToasts();
  const showChronicle = useCallback(() => {
    setMobileView("chat");
    if (sessionLayout) {
      setAddonStageView("story");
    } else if (boardStaged) {
      setStageView("story");
    }
  }, [setMobileView, sessionLayout, boardStaged]);
  const sayJump = useCallback((text: string) => pushJumpToast(text), [pushJumpToast]);
  const { value: chronicleJump, request: jumpRequest, missed: jumpMissed } = useChronicleJumper({
    campaignId: state.campaign?.id ?? "",
    messages: state.messages,
    addOlder: addOlderMessages,
    show: showChronicle,
    say: sayJump,
  });
  const prepareTourStep = useCallback(
    (name: string) => {
      switch (name) {
        case "show-chat":
          setMobileView("chat");
          break;
        case "open-dm":
          selectPanelView("dm");
          break;
        case "open-party":
          selectPanelView("party");
          break;
        case "open-story":
          selectPanelView("story");
          break;
        case "open-map":
          selectPanelView(boardInTab ? "battle" : "map");
          break;
        case "open-chat":
          selectPanelView("chat");
          break;
      }
    },
    [selectPanelView, setMobileView, boardInTab],
  );
  const snoozeStory = useCallback(() => setBeatSnoozedUntil(snoozeUntil(Date.now())), []);
  // The cadence memo above only reruns on new messages or rolls, so at a
  // quiet table a snooze would outlive its own expiry. Clearing it when the
  // clock passes it recomputes the reminder with a fresh now.
  useEffect(() => {
    if (!beatSnoozedUntil) {
      return;
    }
    const remaining = Date.parse(beatSnoozedUntil) - Date.now();
    const timer = window.setTimeout(() => setBeatSnoozedUntil(null), Math.max(0, remaining) + 50);
    return () => window.clearTimeout(timer);
  }, [beatSnoozedUntil]);

  const joinNoticeId = joinNotice?.id;
  const joinNoticeText = joinNotice?.content.slice(JOIN_NOTE_PREFIX.length);
  const joinBanner = useMemo(
    () =>
      showJoinBanner && joinNoticeId
        ? {
            text: joinNoticeText ?? "",
            onWriteIntro: () => {
              setKind("lead");
              composerRef.current?.focus();
            },
            onDismiss: () => setDismissedJoinNotice(joinNoticeId),
          }
        : null,
    [showJoinBanner, joinNoticeId, joinNoticeText],
  );

  // What the header, the side panel and the board are handed, kept the same
  // between the events that really change it. Every stream event renders
  // this component again (it reads the whole table state), and a fresh
  // object, element or function made here on each of those renders undid
  // the memo on SessionHeader and SidePanel and re-rendered the board: a
  // presence ping or a status change repainted about 900 components, the
  // header's every button and tooltip among them. Hooks, so above the early
  // return below.
  const stageSwitch = sessionLayout || (Boolean(state.battleMap) && docked && !battlePane);
  const headerStage = useMemo(
    () => (stageSwitch ? { on: shownStageView === "board", onToggle: toggleStage } : undefined),
    [stageSwitch, shownStageView, toggleStage],
  );
  const openPartyTab = useCallback(() => openTab("party"), [openTab]);
  const fightEncounter = state.encounter?.status === "active" ? state.encounter : null;
  const campaignGenre = campaign?.genre;
  const headerRibbon = useMemo(
    () =>
      fightEncounter ? (
        <InitiativeRibbon encounter={fightEncounter} sheets={sheets} genre={campaignGenre} onOpen={openPartyTab} />
      ) : null,
    [fightEncounter, sheets, campaignGenre, openPartyTab],
  );
  const raiseLevelUp = useCallback(() => setLevelUpByHand(true), []);
  const questLog = campaign?.questLog;
  const questGlance = useMemo(
    () =>
      campaignId ? (
        <QuestGlance campaignId={campaignId} refreshKey={state.questsVersion} initial={questLog ?? []} onOpen={openQuests} />
      ) : null,
    [campaignId, state.questsVersion, questLog, openQuests],
  );
  // The engine's count, the one the Hand reads (src/lib/battlemap/
  // hand-table.ts): a spent reaction lives in reactionsUsed, not the turn
  // budget. A companion only on its own turn, when this player commands it
  // (player-characters.ts).
  const stageEncounter = state.encounter;
  const stageTurnBudget = useMemo(
    () =>
      actingSheet && (!actingSheet.isCompanion || actingSheet.id === turnSheet?.id) && stageEncounter
        ? turnHudBudget(
            turnFromEncounter(stageEncounter, actingSheet, {
              myTurn: stageEncounter.turn?.ownerId === actingSheet.id,
            }),
          )
        : null,
    [actingSheet, turnSheet?.id, stageEncounter],
  );
  const dismissHandout = useCallback(
    async (id: string) => {
      await fetch(`/api/campaigns/${campaignId}/dm/invoke`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "dismiss_handout", args: { handoutId: id } }),
      });
    },
    [campaignId],
  );
  // Two copies of the scroll: the fight stage's has no composer (the desk
  // is right under the board); the enlarged board's keeps it (the dialog
  // covers the desk).
  const chronicleBlocked = gate.inputBlocked || silenced;
  const chroniclePlaceholder = silenced ? silencedPlaceholder : (heldPlaceholder ?? fallenPlaceholder ?? gate.placeholder);
  const chronicleLimit = lineLimit;
  const stateRolls = state.rolls;
  const stateMembers = state.members;
  const shownMessages = useShownMessages(messages);
  const [chronicle, chronicleDesk] = useMemo(() => {
    const chronicleFor = (composer: boolean) => needsCharacter ? null : (
      <TabletopChronicle
        messages={shownMessages}
        rolls={stateRolls}
        sheets={sheets}
        members={stateMembers}
        isDm={isDm}
        steersStory={steersStory}
        kind={kind}
        onKindChange={setKind}
        input={input}
        setInput={setInput}
        sending={sending}
        inputBlocked={chronicleBlocked}
        placeholder={chroniclePlaceholder}
        onSubmit={submit}
        maxChars={chronicleLimit}
        // The stage's copy opens the story for what its window leaves out;
        // the enlarged board's dialog covers the story, so it only says so.
        onShowStory={composer ? undefined : toggleStage}
        composer={composer}
        meUserId={meId}
      />
    );
    return [chronicleFor(false), chronicleFor(true)] as const;
  }, [needsCharacter, shownMessages, stateRolls, sheets, stateMembers, isDm, steersStory, kind, input, sending, chronicleBlocked, chroniclePlaceholder, submit, chronicleLimit, toggleStage, meId]);

  // Every share card at this table names the campaign it came from. Kept
  // while the campaign is the same one: every passage in the chronicle reads
  // this context, and a new object on each render of the table re-rendered
  // all two hundred of them past their memo, on every key typed below.
  const shareCampaignId = campaign?.id ?? "";
  const shareCampaignName = campaign?.title ?? "";
  const shareWhere = useMemo(() => ({ campaignId: shareCampaignId, campaignName: shareCampaignName }), [shareCampaignId, shareCampaignName]);

  if (!campaign || !me) {
    return null;
  }

  const storyDue = storyCadence.level !== "quiet";
  const fightStaged = boardStaged || sessionLayout;
  // The Hand lies on the staged board's lower edge (the slot below), and
  // the desk under it is the message box alone. An addon's own stage lays
  // its session out itself, and a very low window keeps the Hand's rail.
  const handOnBoard = boardStaged && !sessionLayout && handRoom;
  // On a phone the board is a tab of its own and the desk another, so a
  // player chose a card on one screen and its target on the next. While the
  // Battle tab is open the Hand is dealt under its board instead.
  const handInPanel = !docked && mobileView === "panel" && panelTab === "battle" && state.battleMap?.board === "fight";
  // Where the board and the Hand are on one screen, the board's own End turn
  // is the one End turn: the Hand's card and the banner's button said it a
  // second and a third time.
  const boardEndsTurn =
    (handOnBoard || handInPanel) && state.battleMap?.board === "fight" && Boolean(state.battleMap.turn && state.battleMap.myTokenId && state.battleMap.turn.tokenId === state.battleMap.myTokenId);

  // Everything a side-panel tab's content needs, shared by the side panel
  // and by any tab with a pane of its own (TabPane).
  const routerProps = {
    levelUpLevel: myLevelUp && !levelUpShown ? myLevelUp.level : null,
    onLevelUp: raiseLevelUp,
    pinsVersion: pinsVersion + state.pinsVersion,
    campaignId: campaign.id,
    sheets,
    members: state.members,
    meUserId: me.id,
    steersStory,
    seesGmSide: caps.secretStory,
    adjudicates: caps.adjudicates,
    dmCover: campaign.dmCover,
    messages: state.messages,
    dmIntents: state.dmIntents,
    floor,
    directorArm: state.directorArm,
    coordinating: Boolean(state.coordination),
    isLead,
    leadUserId: campaign.leadUserId,
    ownerUserId: campaign.ownerUserId,
    canTransferLead: isLead || campaign.ownerUserId === me.id,
    // The same pair the PATCH route lets end it: the owner, or the DM proper.
    canEndCampaign:
      campaign.ownerUserId === me.id ||
      isPrimaryDm(
        {
          dmMode: campaign.gameSettings?.dmMode ?? "ai",
          humanDmUserId: campaign.dmUserId,
          assistantDmUserId: campaign.assistantDmUserId,
        },
        me.id,
      ),
    spotlightUserIds: floor.mode === "spotlight" ? floor.userIds : EMPTY_IDS,
    onlineUserIds: state.online,
    auditLog,
    locations,
    chapters: state.chapters,
    notes: state.notes,
    facts: state.facts,
    characterEvents: state.characterEvents,
    clockTurns: state.clockTurns,
    turnChanges: state.turnChanges,
    refreshNotes,
    refreshFacts,
    sideThreads: state.sideThreads,
    refreshSideChat,
    whispers: state.whispers,
    whisperUnread: state.whisperUnread,
    dmInbox: state.dmInbox,
    refreshWhispers,
    chatTarget,
    onChatTargetHandled: clearChatTarget,
    onMessageUser: setChatTarget,
    mediaStatus: state.mediaStatus,
    inviteCode: campaign.inviteCode,
    midGameJoinOpen: campaign.gameSettings?.midGameJoinOpen ?? false,
    campaign,
    encounter: state.encounter,
    battleMap: state.battleMap,
    mapPing: state.mapPing,
    fx: state.fx,
    onFxPlayed: markFxPlayed,
    camera: state.camera,
    onCameraDone: markCameraDone,
    onCompose: composeFromBoard,
    scene: state.scene,
    canDraw: caps.adjudicates || campaign.gameSettings?.boardDrawing !== false,
    onOpenLabel: openLabel,
    refreshBattleMap,
    relationshipsVersion: state.relationshipsVersion,
    castVersion: state.castVersion,
    departingSheets: state.departingSheets,
    factionsVersion: state.factionsVersion,
    worldVersion: state.worldVersion,
    // Brought-in prep carries lore too, and no lore_updated of its own.
    loreVersion: state.loreVersion + state.prepVersion,
    prepVersion: state.prepVersion,
    transcriptVersion: state.transcriptVersion,
    codexVersion: state.codexVersion + state.castVersion,
    realmsVersion: state.realmsVersion,
    regionVersions: state.regionVersions,
    shopsVersion: state.shopsVersion,
    marketRequest,
    questsRequest,
    coins: state.coins,
    activeSheetId: state.activeSheetId,
    questsVersion: state.questsVersion,
    storyVersion: state.storyVersion,
    livingVersion: state.livingVersion,
    cast: state.cast,
    relationshipsEnabled,
    beats: state.beats,
    tabletopChronicle: chronicleDesk ?? undefined,
    stageBoard: fightStaged && !battlePane && !boardInPanel,
    tableTimer: state.tableTimer,
    curtain: Boolean(state.curtain),
  } satisfies Omit<SidePanelRouterProps, "tab" | "visible" | "onOpenTab">;

  return (
    <ShareCampaignProvider value={shareWhere}>
    <ChronicleJumpProvider value={chronicleJump}>
    <EquipmentArtProvider genre={campaign.genre}>
    <GmDeskProvider value={gmDesk}>
    <TurnAnsweringProvider value={turnAnswering}>
    {/* data-fight marks an initiative round: on a phone the styles then make room for the story. */}
    <main className="theme-table cine-stage flex h-dvh flex-col" data-session-view={sessionLayout ? shownStageView : undefined} data-side-board={boardInPanel ? "" : undefined}
      data-fight={floor.mode === "initiative" ? "" : undefined}
      data-prep={prepOpen ? "" : undefined}
      data-addon-theme={sessionTheme ? "" : undefined}
      style={sessionTheme ? { "--session-surface": sessionTheme.surface, "--session-accent": sessionTheme.accent } as CSSProperties : undefined}>
      <ThemeOrnaments surface="table" />
      <SoftKeyboardWatch />
      {/* The cinematic frame ("ODM World Concepts" 3b): the scene's painting
          behind everything, the party down the left, the turn order along
          the top, the last roll as a pill. CinematicParts.tsx. */}
      <SceneBackdrop
        messages={messages}
        cover={campaign.cover}
        genre={campaign.genre}
        seed={campaign.id}
        dark={state.scene?.isDark}
      />
      <CorrectionReasonChips campaignId={campaign.id} />
      <SessionHeader
        title={campaign.title}
        scene={sceneWithWords(campaign.scene, campaign.party, sheets)}
        clock={campaign.clock}
        user={me}
        dice3d={dice3d}
        onToggleDice3d={toggleDice3d}
        onCustomizeDice={openDiceLook}
        onRollDice={openDiceTray}
        myDice={myDice}
        ttsEnabled={Boolean(campaign.gameSettings?.ttsEnabled)}
        narration={narration}
        ambienceEnabled={Boolean(campaign.gameSettings?.ambienceEnabled)}
        ambience={ambience}
        sound={sound}
        onHelp={openHelp}
        stage={headerStage}
        layoutSeat={sessionLayout ? undefined : layoutSeat}
        tableBreak={breakControl}
        prep={headerPrep}
        session={sessionControl}
        exit={headerExit}
        ribbon={headerRibbon}
      />
      <StreamInterruptedNotice interrupted={state.streamInterrupted} className="px-3 py-1" />

      {/* The table itself. While prep is open it stays laid out under it,
          inert, so nothing in it is torn down or loses its place. */}
      <div className="contents" inert={prepOpen}>
      {docked && ((!state.battleMap && addonViews.some((view) => view.sessionLayout)) || (sessionLayout && shownStageView === "story")) ? (
        <div className="relative px-3 py-1">
          <AddonViewSwitch views={addonViews.filter((view) => state.battleMap || view.sessionLayout)} value={addonBoardView ? boardViewKey(addonBoardView) : ""} onChange={chooseBoardView} stored={addonOptions} onOption={setAddonOption} />
        </div>
      ) : null}

      <TableRow
        seat={layoutSeat}
        active={arranged && !sessionLayout}
        presentation={sessionLayout ? "stage" : undefined}
        tabs={panelTabs}
        panes={[
          {
            id: "rail",
            available: !fightStaged || sessionLayout,
            node: fightStaged && !sessionLayout ? null : (
              <PartyRail
                sheets={sheets}
                meUserId={me.id}
                encounter={state.encounter}
                genre={campaign.genre}
                away={campaign.party?.away}
                onOpen={() => openTab("party")}
              />
            ),
          },
          {
            id: "table",
            node: (
              <SessionChatColumn
                keepTranscript={sessionLayout}
                showTranscript={sessionLayout && shownStageView === "story"}
                stage={
                  fightStaged ? (
                    <div className="cine-fight">
                      {chronicle}
                      {chronicle ? <ChronicleSplitter /> : null}
                      <div className="cine-fight-board cine-board-frame" data-fit-stage="" data-hand-on-board={handOnBoard ? "" : undefined} hidden={sessionLayout && (shownStageView === "story" || battlePane || boardInPanel)}>
                        {state.battleMap && !battlePane && !boardInPanel ? (
                        <Suspense fallback={<PanelLoading />}>
                        <BattleMapPanel
                          campaignId={campaign.id}
                          meUserId={me.id}
                          activeSheetId={state.activeSheetId}
                          multiCharacter={campaign.gameSettings?.multiCharacter ?? "off"}
                          view={state.battleMap}

                          intents={state.battleMap.intents}
                          genre={campaign.gameSettings?.genre ?? null}
                          turnBudget={stageTurnBudget}
                          canDirect={caps.adjudicates}
                          canFocusPing={steersStory}
                          tableTimer={state.tableTimer}
                          curtain={Boolean(state.curtain)}
                          ping={state.mapPing ?? null}
                          fx={state.fx}
                          onFxPlayed={markFxPlayed}
                          camera={state.camera ?? null}
                          onCameraDone={markCameraDone}
                          onCompose={composeFromBoard}
                          sky={state.scene ?? null}
                          canDraw={caps.adjudicates || campaign.gameSettings?.boardDrawing !== false}
                          onOpenLabel={openLabel}
                          encounter={state.encounter ?? null}
                          sheets={sheets}
                          refreshBattleMap={refreshBattleMap}
                          chronicle={chronicleDesk}
                          visible
                        />
                        </Suspense>
                        ) : !state.battleMap && sessionLayout && addonBoardView ? (
                          <AddonBoardView
                            key={boardViewKey(addonBoardView)}
                            view={null}
                            boardView={addonBoardView}
                            canDirect={caps.adjudicates}
                            genre={campaign.gameSettings?.genre ?? null}
                            viewOptions={addonOptions[boardViewKey(addonBoardView)]}
                            onFailure={restoreNativeView}
                          />
                        ) : null}
                        {handOnBoard ? <div ref={setHandSlot} className="cine-fight-hand" data-fit-foot="" /> : null}
                      </div>
                    </div>
                  ) : undefined
                }
                state={state}
                campaignId={campaign.id}
                meUserId={me.id}
                steersStory={steersStory}
                narrationStatus={narrationStatus}
                onReplayAudio={replayNarration}
                visible={mobileView === "chat"}
                askOpen={askOpen}
                onAskOpenChange={setAskOpen}
                refreshAsks={refreshAsks}
                refreshFacts={refreshFacts}
                onError={setError}
                onLoreCheck={openLoreCheck}
                onRenarrate={setRenarrate}
                onBrowseShop={browseShop}
                onPinned={bumpPins}
                onConfirm={confirm}
                onTakenBack={setInput}
                sessionUploads={{ mayAdd: Boolean(mayAddSession), firstSession }}
                jumpTo={jumpRequest}
                onJumpMissed={jumpMissed}
              >
                {needsCharacter ? (
                  <Suspense fallback={<PanelLoading />}>
                    <CharacterGate campaignId={campaign.id} />
                  </Suspense>
                ) : (
                  <>
                  {state.testFight ? (
                    <TestFightBanner
                      campaignId={campaign.id}
                      source={state.testFight}
                      runsIt={aiRunsFoes ? "ai" : "person"}
                    />
                  ) : null}
                  {ended ? (
                    <SessionBanner
                      glyph="tab-campaigns"
                      tone="quiet"
                      className="campaign-ended-banner"
                      title={t("The campaign has ended")}
                      actions={
                        <Link href="/" className={bannerButtonClass(true)}>
                          {t("All campaigns")}
                        </Link>
                      }
                    >
                      {t("Characters from a library took their progress home with them. The story stays here to read.", { context: "table.session.endedBody" })}
                    </SessionBanner>
                  ) : null}
                  {fallen ? (
                    <Suspense fallback={null}>
                      <FallenHeroBanner campaignId={campaign.id} name={fallen.name} level={fallen.level} />
                    </Suspense>
                  ) : null}
                  {/* The plan the party is coordinating (issue 254), above the
                      box its players would otherwise type their moves into. */}
                  {state.coordination ? (
                    <CoordinationPanel campaignId={campaign.id} phase={state.coordination} meUserId={me.id} steersStory={steersStory} />
                  ) : null}
                  <Composer
                    handSlot={handOnBoard || handInPanel ? handSlot : null}
                    boardEndsTurn={boardEndsTurn}
                    sceneStamp={messages[messages.length - 1]?.id ?? ""}
                    campaignId={campaign.id}
                    genre={campaign.gameSettings?.genre ?? null}
                    trackAmmo={campaign.gameSettings?.variantRules?.ammunition ?? false}
                    multiCharacter={campaign.gameSettings?.multiCharacter}
                    romanceCue={romanceCueAllowed(campaign.gameSettings)}
                    edges={state.battleMap?.edges}
                    feet={state.battleMap?.feet}
                    unseen={state.battleMap?.unseen}
                    reactors={state.battleMap?.reactors}
                    drops={state.battleMap?.drops}
                    mounts={state.battleMap?.mounts}
                    board={state.battleMap?.self}
                    sight={state.battleMap?.sight}
                    sheets={sheets}
                    meUserId={me.id}
                    activeSheetId={state.activeSheetId}
                    steersStory={steersStory}
                    isDm={isDm}
                    aiRunsFoes={aiRunsFoes}
                    aiTurns={narratorIsAi(campaign.gameSettings?.dmMode ?? "ai")}
                    kind={kind}
                    onKindChange={setKind}
                    input={input}
                    setInput={setInput}
                    sending={sending}
                    error={error}
                    inputBlocked={gate.inputBlocked || silenced}
                    placeholder={chroniclePlaceholder}
                    placeholderExplains={chronicleBlocked || gate.asideOpen || Boolean(heldPlaceholder ?? fallenPlaceholder)}
                    maxChars={lineLimit}
                    dmStatus={dmStatus}
                    dmJob={state.dmJob}
                    pendingRolls={pendingRolls}
                    members={state.members}
                    floor={floor}
                    tableWait={state.tableWait}
                    spotlighted={gate.spotlighted}
                    heldSpotlightNames={gate.heldSpotlightNames}
                    encounter={state.encounter}
                    party={campaign.party}
                    onReleaseFloor={releaseFloor}
                    joinBanner={joinBanner}
                    notice={tableNotice}
                    composerRef={composerRef}
                    highlight={composerPulse}
                    directorArm={state.directorArm}
                    leadPrivate={leadPrivate}
                    onLeadPrivateChange={setLeadPrivate}
                    speaker={speaker}
                    onSpeakerChange={setSpeaker}
                    cast={state.cast}
                    places={state.locations}
                    onXCard={campaign.gameSettings?.safety?.xCard ? raiseXCard : undefined}
                    storyCadence={storyCadence}
                    onCaptureStory={openStoryCapture}
                    onSnoozeStory={snoozeStory}
                    onSubmit={submit}
                    attached={attached}
                    onAttach={attachCard}
                    attachSheet={actingSheet ?? undefined}
                    speakingAs={reactAsPicker}
                    playAs={playAsPicker}
                    reactionsSent={reactionsSent}
                    onReactionSent={markReactionSent}
                  />
                  </>
                )}
              </SessionChatColumn>
            ),
          },
          {
            id: "panel",
            node: (
              <SidePanel
                {...routerProps}
                boardOnStage={boardInPanel}
                preservePartyState={sessionLayout}
                tabs={railTabs}
                tab={railTab}
                onTabChange={openTab}
                pendingCount={pendingNoteCount}
                chatUnread={chatUnreadTotal}
                mobileVisible={mobileView === "panel"}
                handDock={handInPanel ? setHandSlot : undefined}
                storyDue={storyDue}
                glance={questGlance}
              />
            ),
          },
          ...popped.flatMap((tab) => {
            const def = panelTabs.find(([id]) => id === tab);
            return def
              ? [{ id: tabPane(tab), node: <TabPane {...routerProps} paneTab={tab} paneLabel={def[1]} onOpenTab={openTab} /> }]
              : [];
          }),
        ]}
      />

      <RollToast staged={stagedRoll} sheets={sheets} />
      {/* What a jump into the story could not show, said over whatever is open. */}
      <MapToastStack toasts={jumpToasts} className="fixed bottom-20 z-50 lg:bottom-6" />

      {mobileView !== "chat" && (embeddingBanner || narrationHeld > 0 || ambienceWaiting) ? (
        <div className="px-2 pb-1 lg:hidden">
          {embeddingBanner}
          {audioWaiting}
        </div>
      ) : null}
      <BottomTabBar
        tabs={panelTabs}
        mobileView={mobileView}
        panelTab={panelTab}
        onSelectChat={selectChatView}
        onSelectPanel={selectPanelView}
        chatUnread={chatUnreadTotal}
        pendingCount={pendingNoteCount}
        storyDue={storyDue}
        steersStory={steersStory}
      />
      </div>

      {prep && (prepOpen || prepLeaving) ? <PrepLayer leaving={!prepOpen}>{prep.screen}</PrepLayer> : null}

      <DiceOverlay rolls={state.recentRolls} enabled={dice3d} sounds={Boolean(campaign.gameSettings?.ambienceEnabled)} onStage={setStagedRoll} />
      <SceneTitle card={state.titleCard} onShown={markTitleCardShown} />
      <RealmArrival campaignId={campaign.id} locations={state.locations} realmsVersion={state.realmsVersion} />
      <ScareFlash scare={state.scare} onDone={markScareDone} onSting={playSting} blocked={state.safetyPause !== null} />
      <TableBreakBanner tableBreak={tableBreak} meUserId={me.id} mayResume={mayResumeTable} onResume={resumeTable} />
      <SessionHoldBanner
        hold={campaign.status === "active" ? sessionHold : null}
        campaignId={campaign.id}
        meUserId={me.id}
        isLead={isLead}
        members={state.members}
        scheduleVersion={state.scheduleVersion}
        mayStart={Boolean(sessionControl?.held)}
        onStart={startSession}
        onAddSession={mayAddSession ? () => openAddSession() : undefined}
        recaps={hostOffers(capabilities, "sessionRecaps")}
      />
      {mayAddSession ? <AddSessionHost campaignId={campaign.id} /> : null}
      {mayAddSession ? <AddSessionLink /> : null}
      {hostOffers(capabilities, "sessionRecaps") ? (
        <SessionRecapHost
          campaignId={campaign.id}
          steersStory={steersStory}
          onOpenDiscordSettings={() => {
            selectPanelView("settings");
            // The row appears once the settings have asked the server about
            // the channel, which can take longer than another row's 2 s.
            revealSettingsRow("discord", 160);
          }}
        />
      ) : null}
      <SafetyPause campaignId={campaign.id} paused={state.safetyPause !== null} steersStory={steersStory} />
      <HandoutStage
        campaignId={campaign.id}
        handout={state.handout}
        userId={me?.id ?? ""}
        steersStory={steersStory}
        canTakeDown={caps.adjudicates}
        reading={readingKey(state.sheets, me?.id ?? "")}
        onDismiss={dismissHandout}
      />
      <Suspense fallback={null}>
      {labelMounted ? (
        <LabelSheet campaignId={campaign.id} label={openedLabel} onClose={() => setOpenedLabel(null)} />
      ) : null}
      {diceLookMounted ? <DiceLookDialog open={diceLookOpen} onOpenChange={setDiceLookOpen} /> : null}
      {myDiceMounted && myMember ? (
        <MyDiceDialog
          open={myDiceOpen}
          onOpenChange={setMyDiceOpen}
          campaignId={campaign.id}
          member={myMember}
          realDiceAllowed={campaign.gameSettings?.dicePolicy === "real_allowed"}
        />
      ) : null}
      {diceTrayMounted ? (
      <DiceTrayDialog
        open={diceTrayOpen}
        onOpenChange={setDiceTrayOpen}
        campaignId={campaign.id}
        audience={secretAudience({
          dmSeat: caps.adjudicates,
          steersStory: caps.steersStory,
          leadReads: caps.secretStory || !campaign.gameSettings?.playUnspoiled,
          aiTable: campaign.gameSettings?.dmMode === "ai" || campaign.gameSettings?.dmMode === "steered",
        }, t)}
      />
      ) : null}

      {helpMounted ? (
      <HelpDialog
        open={helpOpen}
        onOpenChange={setHelpOpen}
        report={helpReport}
        tours={[
          {
            label: t("Tour the table"),
            detail: t("How a player takes a turn, asks the GM, and finds the party, the story and the maps."),
            onStart: () => startTour("player"),
          },
          ...(caps.adjudicates
            ? [
                {
                  label: t("Tour the GM console"),
                  detail: t("The floor, story beats, hand-over switches, the queue and the tools."),
                  onStart: () => startTour("dm"),
                },
              ]
            : []),
        ]}
      />
      ) : null}

      {reportMounted ? (
      <ReportProblemDialog open={reportOpen} onOpenChange={setReportOpen} endpoint={`/api/campaigns/${campaign.id}/report-bundle`} />
      ) : null}

      {tourMounted ? (
      <GuidedTour
        open={tour !== null}
        steps={tour === "dm" ? DM_TOUR : tour === "first" ? FIRST_TURN_TOUR : PLAYER_TOUR}
        onPrepare={prepareTourStep}
        onClose={closeTour}
      />
      ) : null}

      {loreCheck ? (
        <LoreCheckDialog
          campaignId={campaign.id}
          message={loreCheck.message}
          selection={loreCheck.selection}
          steersStory={steersStory}
          onClose={() => setLoreCheck(null)}
        />
      ) : null}

      {renarrate ? (
        <RenarrateDialog
          campaignId={campaign.id}
          message={
            // Track the live message so the take counter in the dialog
            // follows the variant the reroll just added.
            messages.find((entry) => entry.id === renarrate.id) ?? renarrate
          }
          onClose={() => setRenarrate(null)}
        />
      ) : null}
      </Suspense>

      <RestMoment auditLog={auditLog} sheets={sheets} />
      <LootMoment sheet={mySheet} />
      <TravelBanner locations={locations} />

      {myLevelUp && mySheet && levelUpShown ? (
        !levelUpByHand && celebratedLevelUp !== `${myLevelUp.characterId}:${myLevelUp.level}` ? (
          <LevelUpMoment
            sheet={mySheet}
            level={myLevelUp.level}
            onDone={() => setCelebratedLevelUp(`${myLevelUp.characterId}:${myLevelUp.level}`)}
          />
        ) : (
        <Suspense fallback={<MomentVeil />}>
          <LevelUpDialog
            campaignId={campaign.id}
            sheet={mySheet}
            targetLevel={myLevelUp.level}
            multiclassAllowed={campaign.gameSettings?.multiclassingEnabled ?? true}
            hpMethod={campaign.gameSettings?.hpMethod ?? "average"}
            genre={campaign.gameSettings?.genre}
            worldPack={campaign.gameSettings?.worldPack}
            onDone={() => {
              setDismissedLevelUp(noticeKey);
              setLevelUpByHand(false);
            }}
          />
        </Suspense>
        )
      ) : null}
    </main>
    </TurnAnsweringProvider>
    </GmDeskProvider>
    </EquipmentArtProvider>
    </ChronicleJumpProvider>
    </ShareCampaignProvider>
  );
}
