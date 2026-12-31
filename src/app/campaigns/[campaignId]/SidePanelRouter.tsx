"use client";

import type { TableTimer } from "@/lib/dm/table-timer-logic";
import { playingSheet, turnCharacterId, turnFromEncounter, turnHudBudget } from "@/lib/battlemap/hand-table";
import { initiativeCharacter } from "@/lib/player-characters";
import { BookMarked, BookOpen, CalendarClock, CalendarDays, Contact, Flag, Heart, History, KeyRound, ListChecks, Megaphone, Mic, Network, ScrollText, ShoppingBag, Timer, Users } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { askCodexEntry, askStoryChapter, codexAsked, keepWorldEntry, storyChapterAsked, useStoryChapterAsked } from "@/app/workshop/world/table-place";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { Suspense, useCallback, useMemo, useState, type ReactNode } from "react";
import type { CampaignMessage } from "@/lib/db/messages";
import type { DmBeat } from "@/lib/db/dm-beats";
import { ConsoleOutcomeBanner } from "@/app/campaigns/[campaignId]/ConsoleOutcomeBanner";
import type { FxEvent } from "@/lib/battlemap/fx-plan";
import type { CameraEvent, SceneState } from "@/lib/scene/state";
import type { MapLabel } from "@/lib/battlemap/scene";
import { EncounterPanel } from "@/app/campaigns/[campaignId]/EncounterPanel";
import type { DepartingSheet } from "@/app/campaigns/[campaignId]/departing";
import { PartyPanel } from "@/app/campaigns/[campaignId]/PartyPanel";
import { segmentsOf, speakersIn } from "@/lib/dm/speech";
import type { CastMember } from "@/lib/dm/cast";
import {
  SubTabs,
  type PanelTab,
  type PartySection,
  type StorySection,
  type SubTabDef,
} from "@/app/campaigns/[campaignId]/SessionTabs";
import type {
  AuditEntry,
  CampaignLocation,
  MediaStatus,
} from "@/app/campaigns/[campaignId]/useCampaignStream";
import type { CampaignMember } from "@/lib/campaign-types";
import type { PartyState } from "@/lib/dm/party-logic";
import { correctionPeople } from "@/app/campaigns/[campaignId]/place-correction-logic";
import { allDelegations, type DmCover } from "@/lib/dm/delegation";
import type { Floor } from "@/lib/db/campaigns";
import type { Chapter } from "@/lib/db/chapters";
import type { PublicEncounter } from "@/lib/db/encounter-view";
import type { CharacterEvent } from "@/lib/db/character-events";
import type { ClockTurn } from "@/lib/db/clock-moves";
import type { TurnChangeView } from "@/lib/db/turn-changes";
import type { Note } from "@/lib/db/notes";
import type { WorldFact } from "@/lib/db/facts";
import type { DmWhisper, InboxWhisper } from "@/lib/db/dm-whispers";
import type { SideThread } from "@/lib/db/side-chat";
import type { PlayerMapView } from "@/lib/battlemap/view";
import type { MapPing } from "@/lib/dm/board-logic";
import { companionSlotsFree, lastingCompanionBlock, resolveCompanionMode } from "@/lib/schemas/game-settings";
import { hasHumanDm, partySlotCount } from "@/lib/dm/viewer";
import { useT } from "@/lib/locale";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { MarketRequest } from "@/lib/dm/table-tabs";
import { readingKey } from "@/lib/language/understands-logic";
import type { LeadPanel as LeadPanelComponent } from "@/app/campaigns/[campaignId]/LeadPanel";
import type { SessionSettings as SessionSettingsComponent } from "@/app/campaigns/[campaignId]/SessionSettings";
import { PanelLoading, panels } from "@/app/campaigns/[campaignId]/side-panel-loaders";
import { mayWritePartyBackstory } from "@/lib/dm/party-story";
import { scaresOn } from "@/lib/dm/scare-logic";

// Every panel but the party roster (the tab a table opens on) is its own
// download, fetched when its tab is first opened or, sooner, when the
// browser is idle after the table is up (side-panel-loaders.ts). Each waits
// behind its own Suspense, so a section's tabs stay put while it arrives.
const {
  BattleMapPanel, BondsPanel, CodexPanel, ContextPanel, DmConsolePanel, DmInboxPanel, DmWhisperPanel, EventLog, FactionsPanel,
  FactsPanel, LeadPanel, LorePanel, MapPanel, MarketPanel, NotesPanel, OverworldPanel, PartyAtlasPanel, PartyWebPanel, PinsPanel, QuestsPanel,
  SessionSettings, SessionsPanel, SideChatPanel, StoryPanel, TimelinePanel, TranscriptPanel, WorldForgePanel, StoryCluesPanel, StoryClocksPanel, WorldNewsPanel,
} = panels;

// Everything the side panel's content needs. SidePanel adds the rail's own
// props (the tab list, badges, the mobile switch) on top of these.
export type SidePanelRouterProps = {
  campaignId: string;
  // A level-up the sheet's experience has earned while its dialog is not
  // open: the level it reaches, and how the party card opens it.
  levelUpLevel?: number | null;
  onLevelUp?: () => void;
  sheets: CharacterSheet[];
  members: CampaignMember[];
  cast: CastMember[];
  meUserId: string;
  // Runs the story: the party lead in an AI campaign, the DM in a human-run
  // one. Gates every panel that curates the world or fixes its numbers.
  steersStory: boolean;
  // Reads the GM's side (src/lib/dm/viewer.ts secretStory): everyone who
  // steers, less the lead of an AI-run table who plays unspoiled (issue
  // 1688). Gates every panel and tab whose routes answer the GM's side
  // alone, so that lead is offered no door that only ever answers 403.
  // Left out by a caller with no such seat, it follows steersStory.
  seesGmSide?: boolean;
  // Owns the table: invites and campaign info. Stays with the lead even when
  // a DM has taken the story, which is why these are two props and not one.
  isLead: boolean;
  // Holds the DM seat, so the console tab exists at all.
  adjudicates: boolean;
  // The owner or the DM proper, who may end the campaign (Setup tab).
  canEndCampaign?: boolean;
  // The chat, for the console's queue of unanswered player actions.
  messages: CampaignMessage[];
  dmIntents: Array<{ messageId: string; userId: string; characterId: string; seq: number }>;
  // Who may speak right now: the console's floor control reads the mode,
  // the lead's desk reads the whole thing (who is spotlit, who has answered).
  floor: Floor;
  // Story the DM has already written down, newest first.
  beats: DmBeat[];
  // The stream's director flag, for the armed banner on the lead's desk.
  directorArm?: Parameters<typeof LeadPanelComponent>[0]["directorArm"];
  // The party is coordinating a plan (issue 254).
  coordinating?: boolean;
  leadUserId: string;
  // The player who started the table, for who may leave it (issue 997).
  ownerUserId?: string;
  canTransferLead: boolean;
  spotlightUserIds: string[];
  // Who has the campaign open in a live tab (presence ephemeral), for the
  // party cards' online dots.
  onlineUserIds?: string[];
  auditLog: AuditEntry[];
  locations: CampaignLocation[];
  chapters: Chapter[];
  notes: Note[];
  facts: WorldFact[];
  characterEvents: CharacterEvent[];
  // The GM turns whose time the event log can still put back (issue #622).
  clockTurns?: ClockTurn[];
  // What else those turns kept for their revert (issue 685).
  turnChanges?: TurnChangeView[];
  refreshNotes: () => Promise<void>;
  refreshFacts: () => Promise<void>;
  // Bumped by SessionView on pin/unpin so the pins list refetches.
  pinsVersion: number;
  sideThreads: SideThread[];
  refreshSideChat: () => Promise<void>;
  whispers: DmWhisper[];
  whisperUnread: number;
  dmInbox: InboxWhisper[];
  refreshWhispers: () => Promise<void>;
  chatTarget: string | null;
  onChatTargetHandled: () => void;
  onMessageUser: (userId: string) => void;
  mediaStatus: Record<string, MediaStatus>;
  inviteCode?: string;
  midGameJoinOpen?: boolean;
  // The settings panel's shape plus the two DM seats, which the lead's desk
  // needs to keep them out of the "make lead" list.
  campaign?: Parameters<typeof SessionSettingsComponent>[0]["campaign"] & {
    dmUserId?: string | null;
    assistantDmUserId?: string | null;
    // The party record, for the travel formation (issue 230).
    party?: PartyState;
  };
  // Assisted mode: the stretch of answers the DM handed to the AI. Separate
  // from `campaign` because that shape carries only what the settings panel edits.
  dmCover?: DmCover | null;
  encounter?: PublicEncounter | null;
  battleMap?: PlayerMapView | null;
  mapPing?: MapPing | null;
  // Effects planned for the board and the DM's camera, with their
  // acknowledgements (useCampaignStream.ts).
  fx?: FxEvent[];
  onFxPlayed?: (ids: string[]) => void;
  camera?: CameraEvent | null;
  onCameraDone?: () => void;
  // Puts words in the composer: the board HUD's shortcut to an action.
  onCompose?: (text: string) => void;
  // The sky over the table, for the board and the scene art.
  scene?: SceneState | null;
  // Whether this seat may draw on the live board.
  canDraw?: boolean;
  // A pinned map label was tapped: open what it points at.
  onOpenLabel?: (label: MapLabel) => void;
  refreshBattleMap: () => Promise<void>;
  // The chronicle scroll for the enlarged board (CinematicParts.tsx).
  tabletopChronicle?: ReactNode;
  // The board is on the table (the fight stage), so the Battle tab shows
  // the party and the turn order instead of a second board.
  stageBoard?: boolean;
  // The GM's table timer and standby screen, for the board in the panel.
  tableTimer?: TableTimer | null;
  curtain?: boolean;
  tab: PanelTab;
  // Bumped by the relationships_updated ephemeral; the Bonds panel refetches
  // its own scoped view when it changes.
  relationshipsVersion: number;
  // Bumped by cast_updated; the GM console's people list reads again.
  castVersion?: number;
  // Lasting companions whose sheet just went (issue 503): the Party panel's
  // Gone list.
  departingSheets?: DepartingSheet[];
  factionsVersion?: number;
  // Bumped when the world changed (world_updated, records_changed), so the
  // World tab reads it again.
  worldVersion?: number;
  // Bumped on lore_updated, so the lore list reads itself again.
  loreVersion?: number;
  // Bumped when prep was brought in, so Setup's house rules read again.
  prepVersion?: number;
  // Bumped on transcript_updated, so Story > Transcript reads itself again.
  transcriptVersion?: number;
  // Bumped when a codex entry was pinned or hidden, or the people this seat
  // knows changed, so the Codex reads itself again (notes wave C1).
  codexVersion?: number;
  // Bumped on realms_updated, and per realm on region_updated (issue 1352):
  // the region map and the area list read their realms and maps again.
  realmsVersion?: number;
  regionVersions?: Record<string, number>;
  shopsVersion?: number;
  // A Browse wares pressed in the chat: open the Market on that shop.
  marketRequest?: MarketRequest | null;
  // The quest glance pressed (CinematicParts.tsx QuestGlance): when, so the
  // Story tab turns to its Quests once per press.
  questsRequest?: number;
  coins?: { characterId: string; direction: "in" | "out"; amountCp: number; at: number } | null;
  activeSheetId?: string;
  questsVersion: number;
  // Bumped when the GM's clues or clocks change (story_clues_updated,
  // story_clocks_updated), for the Secrets and Clocks sections.
  storyVersion?: number;
  // Bumped on places_updated, news_updated and facts_updated (the living
  // world): place states and the News read again.
  livingVersion?: number;
  // Gates the Bonds sub-tab. This used to withhold a top-level tab inside
  // buildPanelTabs; Bonds is a Party section now, so the flag has to reach
  // this component instead.
  relationshipsEnabled: boolean;
  // Whether the panel is on screen. Below lg the panel stays mounted behind
  // the chat, so the panels with animation loops (the region map's pulse,
  // the board's weather) rest on this rather than on document.hidden alone.
  visible?: boolean;
  // Where a phone's Battle tab holds the Hand, under the board (SessionView.tsx).
  handDock?: (element: HTMLDivElement | null) => void;
  // Switches the side panel to another tab (SidePanel's rail), for a panel
  // that points somewhere else: the Party panel's way to the Setup tab.
  onOpenTab?: (tab: PanelTab) => void;
};

// Which panel the active tab shows. Every PanelTab has an explicit branch;
// the guards on dm, lead, battle, world and context are belt and braces over
// buildPanelTabs, so a stale selection never lands a player on a panel whose
// route will only ever answer 403.
export function SidePanelRouter({
  campaignId,
  levelUpLevel = null,
  onLevelUp,
  sheets,
  members,
  cast,
  meUserId,
  steersStory,
  seesGmSide = steersStory,
  isLead,
  leadUserId,
  ownerUserId = "",
  canTransferLead,
  spotlightUserIds,
  onlineUserIds,
  auditLog,
  locations,
  chapters,
  notes,
  facts,
  characterEvents,
  clockTurns,
  turnChanges,
  refreshNotes,
  refreshFacts,
  pinsVersion,
  sideThreads,
  refreshSideChat,
  whispers,
  whisperUnread,
  dmInbox,
  refreshWhispers,
  chatTarget,
  onChatTargetHandled,
  onMessageUser,
  mediaStatus,
  inviteCode,
  midGameJoinOpen,
  campaign,
  dmCover,
  encounter,
  battleMap,
  mapPing,
  fx,
  onFxPlayed,
  camera,
  onCameraDone,
  onCompose,
  scene,
  canDraw,
  onOpenLabel,
  refreshBattleMap,
  tabletopChronicle,
  stageBoard = false,
  tableTimer = null,
  curtain = false,
  tab: rawTab,
  relationshipsVersion,
  castVersion = 0,
  departingSheets = [],
  factionsVersion = 0,
  worldVersion = 0,
  loreVersion = 0,
  prepVersion = 0,
  transcriptVersion = 0,
  codexVersion = 0,
  realmsVersion = 0,
  regionVersions,
  shopsVersion = 0,
  marketRequest = null,
  questsRequest = 0,
  coins = null,
  activeSheetId = "",
  questsVersion,
  storyVersion = 0,
  livingVersion = 0,
  relationshipsEnabled,
  visible = true,
  handDock,
  onOpenTab,
  adjudicates,
  canEndCampaign = false,
  messages,
  dmIntents,
  floor,
  beats,
  directorArm,
  coordinating = false,
}: SidePanelRouterProps) {
  const t = useT();
  const capabilities = useCapabilities();
  // Which section of Party and Story is showing. Local state: nothing outside
  // this panel reads or sets them.
  // A link may name the section to open on (?section=clocks); see
  // SessionTabs.tsx linkedPanel.
  const query = useSearchParams();
  const linkedSection = query?.get("section") ?? null;
  const [partySection, setPartySection] = useState<PartySection>(() => (linkedSection === "factions" ? "factions" : "party"));
  const [storySection, setStorySection] = useState<StorySection>(() =>
    // The World tab asked for a Codex entry (table-place.ts): open on it.
    // Or the Timeline asked for a chapter: open on the chapters.
    codexAsked(campaignId) ? "codex" : storyChapterAsked(campaignId) ? "story" : linkedSection === "quests" || linkedSection === "secrets" || linkedSection === "clocks" || linkedSection === "news" ? linkedSection : "story",
  );
  // A chapter asked for while the Story tab is on screen in a pane of its
  // own: it turns to the chapters, where StoryPanel takes the ask.
  useStoryChapterAsked(useCallback(() => setStorySection("story"), []));
  // The same link followed while this panel is mounted; see useSessionTabs.
  const linkKey = query?.toString() ?? "";
  const [seenLink, setSeenLink] = useState(linkKey);
  if (linkKey !== seenLink) {
    setSeenLink(linkKey);
    if (linkedSection === "factions") setPartySection("factions");
    else if (linkedSection === "quests" || linkedSection === "secrets" || linkedSection === "clocks" || linkedSection === "news") setStorySection(linkedSection);
  }
  // A Browse wares from the chat turns Party to its Market, once per press.
  // State-from-props during render, as useSessionTabs takes a chat target.
  const [seenMarketAt, setSeenMarketAt] = useState(0);
  if (marketRequest && marketRequest.at !== seenMarketAt) {
    setSeenMarketAt(marketRequest.at);
    setPartySection("market");
  }
  // The glance says it opens the quests, and it opened whichever section
  // was last up, the chapters as often as not (issue 581).
  // A press made long before this panel mounted (a pane opened later) is not
  // for it; one that mounted it is.
  const [seenQuestsAt, setSeenQuestsAt] = useState(() => (questsRequest && questsRequest < Date.now() - 2_000 ? questsRequest : 0));
  if (questsRequest && questsRequest !== seenQuestsAt) {
    setSeenQuestsAt(questsRequest);
    setStorySection("quests");
  }

  const partySubTabs: SubTabDef<PartySection>[] = [
    ["party", t("Roster", { context: "table.side.roster" }), Users],
    ...(relationshipsEnabled ? ([["bonds", t("Bonds"), Heart]] as SubTabDef<PartySection>[]) : []),
    ["factions", t("Factions"), Flag],
    ["market", t("Market"), ShoppingBag],
  ];
  // Secrets, clues and clocks are the story's own prep: only the seat that
  // steers it sees them, and only on a host that keeps them.
  const storyPrep = seesGmSide && hostOffers(capabilities, "storyPrep");
  const transcriptView = hostOffers(capabilities, "transcriptView");
  // The Codex sits beside the chapters (notes wave C1): who and where the
  // party has met is what a player who missed a session looks up first. An
  // older host has no codex route, so the section is left out there.
  const offersCodex = hostOffers(capabilities, "codex");
  const offersPartyWeb = hostOffers(capabilities, "partyWebView");
  // The lore entry the party's web asked the lore shelf to open.
  const [loreAsk, setLoreAsk] = useState<string | null>(null);
  const storySubTabs: SubTabDef<StorySection>[] = [
    ["story", t("Chapters"), BookOpen],
    // Every ended session and its recap (src/lib/dm/session-recap.ts).
    ...(hostOffers(capabilities, "sessionRecaps") ? ([["sessions", t("Sessions", { context: "table.side.sessions" }), CalendarDays]] as SubTabDef<StorySection>[]) : []),
    ...(offersCodex ? ([["codex", t("Codex"), Contact]] as SubTabDef<StorySection>[]) : []),
    // The web of what the party knows, for every seat (PartyWebPanel.tsx):
    // an older host has no such route.
    ...(offersPartyWeb ? ([["web", t("Web"), Network]] as SubTabDef<StorySection>[]) : []),
    ["quests", t("Quests"), ListChecks],
    // Word around town (the living world): every seat, on a host that keeps it.
    ...(hostOffers(capabilities, "livingWorld") ? ([["news", t("News", { context: "table.side.news" }), Megaphone]] as SubTabDef<StorySection>[]) : []),
    ...(storyPrep
      ? ([
          ["secrets", t("Secrets"), KeyRound],
          ["clocks", t("Clocks"), Timer],
        ] as SubTabDef<StorySection>[])
      : []),
    ["timeline", t("Timeline", { context: "table.side.timeline" }), History],
    ["facts", t("Facts"), BookMarked],
    ["log", t("Log"), ScrollText],
    // What was said aloud, for every seat: an older host has no such route.
    ...(transcriptView ? ([["transcript", t("Transcript", { context: "table.side.transcript" }), Mic]] as SubTabDef<StorySection>[]) : []),
  ];

  // Who is running the game, in the shape src/lib/dm/viewer.ts asks for. The
  // companion rules below are counted in party slots, not in people at the
  // table: a DM seat is not a player, so counting it used to drop a one-player
  // human-run table out of "auto" companions.
  const dmSeats = {
    dmMode: campaign?.gameSettings?.dmMode ?? "ai",
    humanDmUserId: campaign?.dmUserId ?? null,
    assistantDmUserId: campaign?.assistantDmUserId ?? null,
  };
  const humanDmTable = hasHumanDm(dmSeats);
  // Who may hand a player's character to another player for a while (issue
  // 997), on a host that takes it: an older one has no such route.
  const lendsCharacters = hostOffers(useCapabilities(), "lentCharacters");
  const seatMode = campaign?.gameSettings?.dmMode ?? "ai";
  const seatGm = campaign?.dmUserId ?? null;
  const seatCoGm = campaign?.assistantDmUserId ?? null;
  const lendSeats = useMemo(
    () => (lendsCharacters ? { dmMode: seatMode, humanDmUserId: seatGm, assistantDmUserId: seatCoGm, leadUserId } : undefined),
    [lendsCharacters, seatMode, seatGm, seatCoGm, leadUserId],
  );
  // Who may leave this table and who removes a player from it (issue 997),
  // on a host that takes it. The player who started the table is among the
  // seats: they are the one who cannot go yet.
  const leavesTable = hostOffers(useCapabilities(), "leaveTable");
  const leaveSeats = useMemo(
    () =>
      leavesTable && ownerUserId
        ? { ownerUserId, dmMode: seatMode, humanDmUserId: seatGm, assistantDmUserId: seatCoGm, leadUserId }
        : undefined,
    [leavesTable, ownerUserId, seatMode, seatGm, seatCoGm, leadUserId],
  );

  // Theatre inserts (docs/vtt-parity-implementation-plan.md 8.3): the
  // speakers of the latest DM passage, when the table asked for faces.
  const theatreInserts = useMemo(() => {
    if (campaign?.gameSettings?.presentation !== "theatre") {
      return null;
    }
    const latest = [...messages].reverse().find((message) => message.authorType === "dm");
    if (!latest) {
      return null;
    }
    const speakers = latest.speaker
      ? [latest.speaker]
      : speakersIn(segmentsOf(latest.content, latest.speech.filter((entry) => entry.speaker.kind === "npc")));
    return { speakers, cast, messageId: latest.id };
  }, [campaign?.gameSettings?.presentation, messages, cast]);
  // A page written in a language is read again when this player's hero
  // comes to read it, or no longer does.
  const reading = readingKey(sheets, meUserId);
  const partySize = partySlotCount(
    dmSeats,
    members.map((member) => member.userId),
  );

  const tab: PanelTab = stageBoard && rawTab === "battle" ? "party" : rawTab;
  if (tab === "dm" && adjudicates) {
    return (
      <Suspense fallback={<PanelLoading />}>
<DmConsolePanel
        campaignId={campaignId}
        sheets={sheets}
        encounter={encounter ?? null}
        messages={messages}
        intents={dmIntents}
        floorMode={floor.mode}
        beats={beats}
        delegations={allDelegations(
          campaign?.gameSettings?.dmMode,
          campaign?.gameSettings?.dmAssist,
        )}
        cover={dmCover ?? null}
        bondsKey={relationshipsVersion}
        castKey={castVersion}
        variantRules={{
          powerfulCritical: campaign?.gameSettings?.variantRules?.powerfulCritical ?? false,
          criticalDamageMods: campaign?.gameSettings?.variantRules?.criticalDamageMods ?? false,
          supplies: campaign?.gameSettings?.variantRules?.supplies ?? false,
          levelUp: campaign?.gameSettings?.levelUp ?? false,
          // Not a variant rule, but read like one by the console's forms: the
          // Illustrate form's scare fields only where a scare can land.
          popScares: campaign?.settings ? scaresOn(campaign.settings, campaign.gameSettings?.safety?.boundaries) : false,
        }}
      />
</Suspense>
    );
  }
  if (tab === "lead" && isLead && campaign) {
    // useSessionTabs falls off this tab when the seat moves, but a stale
    // selection must not show a player the invite code.
    return (
      <Suspense fallback={<PanelLoading />}>
<LeadPanel
        campaignId={campaignId}
        campaign={campaign}
        floor={floor}
        sheets={sheets}
        members={members}
        notes={notes}
        refreshNotes={refreshNotes}
        meUserId={meUserId}
        inviteCode={inviteCode}
        midGameJoinOpen={midGameJoinOpen ?? false}
        canTransferLead={canTransferLead}
        leadUserId={leadUserId}
        steersStory={steersStory}
        seesGmSide={seesGmSide}
        isLead={isLead}
        encounter={encounter}
        directorArm={directorArm}
        coordinating={coordinating}
      />
</Suspense>
    );
  }
  if (tab === "party") {
    return (
      <>
        {/* With the board on the stage the Battle tab shows the party: a
            fight the console just started leaves its result here. */}
        {rawTab === "battle" && adjudicates ? <ConsoleOutcomeBanner campaignId={campaignId} encounterId={encounter?.id ?? null} /> : null}
        {partySubTabs.length > 1 ? (
          <SubTabs tabs={partySubTabs} value={partySection} onChange={setPartySection} />
        ) : null}
        <div key={partySection} className="motion-tab">
          {partySection === "bonds" ? (
            <Suspense fallback={<PanelLoading />}>
              <BondsPanel campaignId={campaignId} refreshKey={relationshipsVersion} sheets={sheets} meUserId={meUserId} livingVersion={livingVersion} />
            </Suspense>
          ) : partySection === "factions" ? (
            <Suspense fallback={<PanelLoading />}>
              <FactionsPanel campaignId={campaignId} steersStory={seesGmSide} refreshKey={factionsVersion} storyVersion={storyVersion} />
            </Suspense>
          ) : partySection === "market" ? (
            <Suspense fallback={<PanelLoading />}>
            <MarketPanel
              campaignId={campaignId}
              steersStory={seesGmSide}
              isDm={adjudicates}
              mySheet={playingSheet(sheets, meUserId, activeSheetId)}

              refreshKey={shopsVersion}
              coins={coins}
              focus={marketRequest}
              onAskKeeper={onCompose}
            />
            </Suspense>
          ) : (
            <>
              {encounter ? (
                <div className="reveal mb-3">
                  <EncounterPanel
                    campaignId={campaignId}
                    encounter={encounter}
                    steersStory={steersStory}
                    canEditOrder={adjudicates}
                    embedded
                    genre={campaign?.gameSettings?.genre}
                    sheets={sheets}
                  />
                </div>
              ) : null}
              <PartyPanel
                sheets={sheets}
                meUserId={meUserId}
                departing={departingSheets}
                goneRefreshKey={relationshipsVersion}
                party={campaign?.party}
                arrangesFormation={isLead || adjudicates}
                runsTable={adjudicates}
                partyStory={
                  campaign?.gameSettings
                    ? {
                        canWrite: mayWritePartyBackstory({
                          isLead,
                          holdsDmSeat: meUserId === campaign.dmUserId || meUserId === campaign.assistantDmUserId,
                          hasCharacter: sheets.some((sheet) => sheet.userId === meUserId && !sheet.isCompanion),
                        }),
                      }
                    : undefined
                }
                spotlightUserIds={spotlightUserIds}
                onlineUserIds={onlineUserIds}
                steersStory={steersStory}
                lendSeats={lendSeats}
                leaveSeats={leaveSeats}
                leadUserId={leadUserId}
                canTransferLead={canTransferLead}
                notes={notes}
                members={members}
                refreshNotes={refreshNotes}
                onMessageUser={onMessageUser}
                realDiceAllowed={campaign?.gameSettings?.dicePolicy === "real_allowed"}
                encumbranceRule={Boolean(campaign?.gameSettings?.variantRules?.encumbrance)}
                inCombat={Boolean(encounter)}
                encounter={encounter ?? null}
                campaignId={campaignId}
                worldPack={campaign?.gameSettings?.worldPack ?? ""}
                lights={Object.fromEntries((battleMap?.tokens ?? []).filter((token) => token.kind === "pc" && token.light).map((token) => [token.refId, token.light!]))}
                activeSheetId={activeSheetId}
                multiCharacter={campaign?.gameSettings?.multiCharacter ?? "off"}
                levelUpLevel={levelUpLevel}
                onLevelUp={onLevelUp}
                companionsAvailable={
                  campaign?.gameSettings
                    ? companionSlotsFree(
                        campaign.gameSettings,
                        partySize,
                        sheets
                          .filter((sheet) => sheet.isCompanion)
                          .map((sheet) => (sheet.companionKind === "guest" ? "guest" : "party")),
                        humanDmTable,
                      )
                    : false
                }
                companionBuildAvailable={
                  campaign?.gameSettings
                    ? resolveCompanionMode(campaign.gameSettings, partySize, humanDmTable) === "full" &&
                      sheets.filter((sheet) => sheet.isCompanion && sheet.companionKind !== "guest")
                        .length < campaign.gameSettings.maxCompanions
                    : false
                }
                companionBlock={
                  campaign?.gameSettings
                    ? lastingCompanionBlock(
                        campaign.gameSettings,
                        partySize,
                        sheets.filter((sheet) => sheet.isCompanion && sheet.companionKind !== "guest").length,
                        humanDmTable,
                      )
                    : null
                }
                onOpenSettings={onOpenTab ? () => onOpenTab("settings") : undefined}
                humanDmTable={humanDmTable}
                romanceNotes={
                  humanDmTable &&
                  adjudicates &&
                  campaign?.gameSettings?.relationships !== "off" &&
                  campaign?.gameSettings?.romance !== "off"
                }
                companionGenre={campaign?.gameSettings?.genre}
                companionWorldPack={campaign?.gameSettings?.worldPack}
                companionLevel={(() => {
                  const levels = sheets
                    .filter((sheet) => !sheet.isCompanion)
                    .map((sheet) => sheet.level);
                  return levels.length
                    ? Math.max(1, Math.round(levels.reduce((sum, n) => sum + n, 0) / levels.length))
                    : (campaign?.startingLevel ?? 1);
                })()}
                embedded
              />
            </>
          )}
        </div>
      </>
    );
  }
  if (tab === "battle" && battleMap) {
    // The turn's character when it is this player's (their own, or a
    // companion they command), else the one being played.
    const playing = initiativeCharacter(sheets, meUserId, turnCharacterId(encounter)) ?? playingSheet(sheets, meUserId, activeSheetId);
    return (
      // board-dock: the side panel and the phone hold the board in a fixed
      // window too, so its header and footer stay on screen (issue 87).
      <div className="board-dock">
      {adjudicates ? <ConsoleOutcomeBanner campaignId={campaignId} encounterId={encounter?.id ?? null} /> : null}
      <Suspense fallback={<PanelLoading />}>
      <BattleMapPanel
        campaignId={campaignId}
        meUserId={meUserId}
        activeSheetId={activeSheetId}
        multiCharacter={campaign?.gameSettings?.multiCharacter ?? "off"}
        view={battleMap}

        intents={battleMap.intents}
        genre={campaign?.gameSettings?.genre ?? null}
        turnBudget={
          // The character being played, as the Hand reads it
          // (src/lib/battlemap/hand-table.ts): any owned sheet's turn put
          // the other character's budget on the board after Play as. The
          // count is the main board's (SessionView.tsx): drawn from the
          // turn's start, before anything is spent, with a spent reaction
          // from reactionsUsed and an action Haste or Action Surge leave.
          playing && encounter
            ? turnHudBudget(turnFromEncounter(encounter, playing, { myTurn: encounter.turn?.ownerId === playing.id }))
            : null
        }

        canDirect={adjudicates}
        tableTimer={tableTimer}
        curtain={curtain}
        canFocusPing={steersStory}
        ping={mapPing ?? null}
        fx={fx}
        onFxPlayed={onFxPlayed}
        camera={camera ?? null}
        onCameraDone={onCameraDone}
        onCompose={onCompose}
        sky={scene ?? null}
        canDraw={canDraw ?? true}
        onOpenLabel={onOpenLabel}
        encounter={encounter ?? null}
        sheets={sheets}
        refreshBattleMap={refreshBattleMap}
        chronicle={tabletopChronicle}
        visible={visible}
        handDock={handDock}
      />
      </Suspense>
      </div>
    );
  }
  if (tab === "map") {
    return (
      <Suspense fallback={<PanelLoading />}>
      <div className="space-y-3">
        <OverworldPanel
          campaignId={campaignId}
          genre={campaign?.gameSettings?.genre ?? "high_fantasy"}
          steersStory={seesGmSide}
          visible={visible}
          placesKey={locations
            .map((location) => `${location.id}:${location.name}:${location.parentName ?? "-"}:${location.realmId ?? ""}:${Number(location.isCurrent)}${Number(location.visited)}:${location.connections.length}`)
            .join("|")}
          realmsKey={realmsVersion}
          regionVersions={regionVersions}
          livingVersion={livingVersion}
        />
        <MapPanel
          campaignId={campaignId}
          locations={locations}
          steersStory={seesGmSide}
          correctsPlace={steersStory}
          splitPeople={correctionPeople(sheets, campaign?.party, campaign?.gameSettings?.multiCharacter, (userId) => members.find((member) => member.userId === userId)?.activeCharacterId)}
          mediaStatus={mediaStatus}
          genre={campaign?.gameSettings?.genre}
          scene={scene ?? null}
          inserts={theatreInserts}
          realmsKey={realmsVersion}
          livingVersion={livingVersion}
        />
        {/* The Atlas maps the DM has shown to the party (WorldForge). */}
        <PartyAtlasPanel campaignId={campaignId} refreshKey={worldVersion} />
      </div>
      </Suspense>
    );
  }
  if (tab === "story") {
    return (
      <>
        <SubTabs tabs={storySubTabs} value={storySection} onChange={setStorySection} />
        {storyPrep ? (
          <Link
            href={`/campaigns/${campaignId}/next-session`}
            className="mb-2 flex min-h-10 items-center gap-2 rounded-lg border border-amber-500/30 px-3 text-xs text-amber-100 hover:border-amber-400/60"
            data-next-session-link=""
          >
            <CalendarClock className="size-4 shrink-0" aria-hidden="true" />
            <span className="flex-1">{t("Prepare the next session")}</span>
            <span className="text-[11px] text-stone-400">{t("A sheet you can print")}</span>
          </Link>
        ) : null}
        <div key={storySection} className="motion-tab">
          <Suspense fallback={<PanelLoading />}>
          {storySection === "news" ? (
            <WorldNewsPanel campaignId={campaignId} refreshKey={livingVersion} />
          ) : storySection === "secrets" && storyPrep ? (
            <StoryCluesPanel campaignId={campaignId} refreshKey={storyVersion} />
          ) : storySection === "clocks" && storyPrep ? (
            <StoryClocksPanel campaignId={campaignId} refreshKey={storyVersion} />
          ) : storySection === "facts" ? (
            <div className="reveal space-y-3">
              <PinsPanel campaignId={campaignId} version={pinsVersion} />
              <FactsPanel
                campaignId={campaignId}
                facts={facts}
                steersStory={steersStory}
                seesGmSide={seesGmSide}
                refreshFacts={refreshFacts}
              />
              <LorePanel campaignId={campaignId} steersStory={seesGmSide} isDm={adjudicates} members={members} openId={loreAsk} refreshKey={`${loreVersion}:${reading}`} picturesOn={Boolean(campaign?.settings?.imageGenerationEnabled)} />
            </div>
          ) : storySection === "web" && offersPartyWeb ? (
            <PartyWebPanel
              campaignId={campaignId}
              // Whatever moves what the party knows: a tie marked, lore
              // shown, someone met, a faction heard of, a place reached.
              refreshKey={`${worldVersion}:${codexVersion}:${loreVersion}:${factionsVersion}:${locations.map((location) => `${location.id}${Number(location.visited)}`).join("")}`}
              codex={offersCodex}
              tabs={Boolean(onOpenTab)}
              onOpen={(target) => {
                if (target.to === "codex") {
                  askCodexEntry(campaignId, { kind: target.kind, id: target.id });
                  setStorySection("codex");
                } else if (target.to === "lore") {
                  setLoreAsk(target.id);
                  setStorySection("facts");
                } else if (target.to === "factions") {
                  setPartySection("factions");
                  onOpenTab?.("party");
                } else {
                  onOpenTab?.("map");
                }
              }}
            />
          ) : storySection === "codex" && offersCodex ? (
            <CodexPanel
              campaignId={campaignId}
              steersStory={seesGmSide}
              refreshKey={`${codexVersion}:${loreVersion}:${reading}:${relationshipsVersion}:${facts.length}:${chapters.length}:${locations.length}`}
              picturesOn={Boolean(campaign?.settings?.imageGenerationEnabled)}
              // The World tab is the story's seat alone, on a table whose
              // layout can turn to it.
              onOpenWorld={
                seesGmSide && onOpenTab
                  ? (ref) => {
                      keepWorldEntry(campaignId, ref);
                      onOpenTab("world");
                    }
                  : undefined
              }
            />
          ) : storySection === "sessions" ? (
            <SessionsPanel campaignId={campaignId} steersStory={steersStory} />
          ) : storySection === "quests" ? (
            <QuestsPanel campaignId={campaignId} steersStory={seesGmSide} refreshKey={questsVersion} storyVersion={storyVersion} />
          ) : storySection === "timeline" ? (
            <TimelinePanel campaignId={campaignId} refreshKey={`${chapters.length}:${facts.length}:${questsVersion}`} />
          ) : storySection === "transcript" ? (
            <TranscriptPanel campaignId={campaignId} steersStory={steersStory} refreshKey={transcriptVersion} />
          ) : storySection === "log" ? (
            <EventLog
              campaignId={campaignId}
              auditLog={auditLog}
              sheets={sheets}
              characterEvents={characterEvents}
              clockTurns={clockTurns}
              turnChanges={turnChanges}
              steersStory={steersStory}
            />
          ) : (
            <StoryPanel campaignId={campaignId} chapters={chapters} steersStory={steersStory} seesGmSide={seesGmSide} />
          )}
          </Suspense>
        </div>
      </>
    );
  }
  if (tab === "notes") {
    return (
      <Suspense fallback={<PanelLoading />}>
      <NotesPanel
        campaignId={campaignId}
        notes={notes}
        members={members}
        meUserId={meUserId}
        steersStory={steersStory}
        refreshNotes={refreshNotes}
      />
      </Suspense>
    );
  }
  if (tab === "chat") {
    return (
      <Suspense fallback={<PanelLoading />}>
      <div className="space-y-3">
        {adjudicates && humanDmTable ? (
          // The DM seat's side of the private line: what the players sent,
          // answered from here (the player's own card would whisper to
          // themselves).
          <DmInboxPanel campaignId={campaignId} inbox={dmInbox} refreshWhispers={refreshWhispers} />
        ) : (
          <DmWhisperPanel
            campaignId={campaignId}
            whispers={whispers}
            unread={whisperUnread}
            sheets={sheets}
            refreshWhispers={refreshWhispers}
          />
        )}
        <SideChatPanel
          campaignId={campaignId}
          members={members}
          meUserId={meUserId}
          threads={sideThreads}
          refreshSideChat={refreshSideChat}
          openThreadRequest={chatTarget}
          onOpenHandled={onChatTargetHandled}
        />
      </div>
      </Suspense>
    );
  }
  if (tab === "world" && seesGmSide) {
    // The campaign's own copy of its world (the records the import copied
    // from a workshop, or written here), through the routes that answer
    // only story authority. A faction entry's change arrives as
    // factions_updated, so that count refreshes it too.
    return (
      <Suspense fallback={<PanelLoading />}>
        <WorldForgePanel
          campaignId={campaignId}
          at="table"
          canShowHandouts={adjudicates}
          heroes={sheets.filter((sheet) => !sheet.isCompanion).map((sheet) => ({ id: sheet.id, name: sheet.name }))}
          refreshKey={worldVersion + factionsVersion}
          livingKey={livingVersion}
          chaptersKey={`${chapters.length}:${chapters.filter((chapter) => chapter.status === "closed" && chapter.summary).length}`}
          onOpenCodex={
            offersCodex && onOpenTab
              ? (ask) => {
                  askCodexEntry(campaignId, ask);
                  setStorySection("codex");
                  onOpenTab("story");
                }
              : undefined
          }
          onOpenChapter={
            onOpenTab
              ? (chapterId) => {
                  askStoryChapter(campaignId, chapterId);
                  onOpenTab("story");
                }
              : undefined
          }
        />
      </Suspense>
    );
  }
  if (tab === "context" && seesGmSide) {
    return (
      <Suspense fallback={<PanelLoading />}>
        <ContextPanel campaignId={campaignId} />
      </Suspense>
    );
  }
  if (tab === "settings" && campaign) {
    return (
      <Suspense fallback={<PanelLoading />}>
        <SessionSettings
          campaign={campaign}
          isLead={isLead}
          steersStory={steersStory}
          isDm={adjudicates}
          prepVersion={prepVersion}
          canEnd={canEndCampaign}
          lastingCompanions={
            campaign.gameSettings
              ? resolveCompanionMode(campaign.gameSettings, partySize, humanDmTable) === "full" ||
                sheets.some((sheet) => sheet.isCompanion && sheet.companionKind !== "guest" && !sheet.summon)
              : false
          }
        />
      </Suspense>
    );
  }
  // Only reached when a tab's guard fails: battle with no map, or context
  // for a non-lead. Both are prevented upstream (useSessionTabs resets off
  // battle when the map goes; buildPanelTabs withholds context from players).
  // This used to render the audit log, which meant those cases silently
  // showed the wrong panel.
  return null;
}
