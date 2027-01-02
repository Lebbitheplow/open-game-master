"use client";

import { withSting, type Sting } from "@/lib/ambience/sting-queue-logic";
import type { ThrownRoll } from "@/lib/dm/after-roll-logic";
import type { WatchPower } from "@/lib/dm/after-roll-table";
import type { WatchSay } from "@/lib/dm/watch-line";
import type { OpportunityAsk } from "@/lib/dm/opportunity-ask-logic";
import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import { isHaltedTurnNotice, type CampaignMember, type SessionUser } from "@/lib/campaign-types";
import type { CoordinationPhase } from "@/lib/dm/coordination-logic";
import type { TableWaitView } from "@/lib/dm/table-wait-logic";
import { coalesceRefresh } from "@/app/campaigns/[campaignId]/coalesce";
import { createStreamNotice, createStreamWatchdog } from "@/app/campaigns/[campaignId]/streamWatchdog";
import {
  appendDmDraft,
  announcePassageRedraw,
  landDmDraft,
  replaceDmDraft,
  setDmDraftSeq,
  resetLiveStores,
} from "@/app/campaigns/[campaignId]/liveStore";
import type { CastMember } from "@/lib/dm/cast";
import type { EncounterSummary } from "@/lib/dm/encounter-summary";
import type { OneShotEventId } from "@/lib/dm/director-logic";
import { sortCalls, type UtilityCall } from "@/lib/dm/call-tracker-logic";
import type { Campaign } from "@/lib/db/campaigns";
import type { Chapter } from "@/lib/db/chapters";
import type { CharacterEvent } from "@/lib/db/character-events";
import type { ClockTurn } from "@/lib/db/clock-moves";
import type { CampaignClock } from "@/lib/dm/calendar";
import type { TurnChangeView } from "@/lib/db/turn-changes";
import { changesWindow } from "@/lib/sheet-audit-logic";
import type { PublicEncounter } from "@/lib/db/encounter-view";
import type { CampaignMessage } from "@/lib/db/messages";
import type { DmBeat } from "@/lib/db/dm-beats";
import type { Note } from "@/lib/db/notes";
import type { StoredRoll } from "@/lib/db/rolls";
import type { RollParts } from "@/lib/roll-parts";
import type { CardLine } from "@/lib/roll-words";
import type { DmWhisper, InboxWhisper } from "@/lib/db/dm-whispers";
import { odmLocaleHeaders } from "@/lib/locale";
import type { Locale } from "@/lib/i18n/translate";
import { storyLocaleFor, type MessageTranslation, type StoryReader } from "@/lib/story-language-logic";
import { queuedIntents } from "@/lib/dm/intent-queue";
import type { CampaignAsk } from "@/lib/db/asks";
import type { WorldFact } from "@/lib/db/facts";
import type { SideThread } from "@/lib/db/side-chat";
import { EMPTY_AMBIENCE, type AmbienceState } from "@/lib/ambience/logic";
import type { PlayerMapView } from "@/lib/battlemap/view";
import { boardArrives, farewellWait, type HeldBoard } from "@/lib/battlemap/board-farewell-logic";
import { redactFx, type FxEvent } from "@/lib/battlemap/fx-plan";
import type { CameraEvent, HandoutShown, ScareEvent, SceneState, TitleCard } from "@/lib/scene/state";
import type { MapPing } from "@/lib/dm/board-logic";
import { capsForRole, type ViewerCaps } from "@/lib/dm/viewer";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { DEPARTING_KEPT_MS, type DepartingSheet } from "@/app/campaigns/[campaignId]/departing";
import type { DmJobView } from "@/lib/dm/job-stage-logic";
import type { VoiceRosterEntry } from "@/lib/voice/types";
import { navigateTo } from "@/lib/navigation";
import { announceRecapEvent } from "@/app/campaigns/[campaignId]/session-recaps-client";
import { announceDmStatus } from "@/lib/dm-status-event";
import { registerBrowserSpecies } from "@/lib/srd/race-id";
import { registerBrowserSubclassExtras, type SubclassExtras } from "@/lib/srd/subclass-tables";
import { registerBrowserTableFeats } from "@/lib/srd/feat-effects";
import { registerBrowserFeatureEffects } from "@/lib/srd/workshop-effects";
import { registerBrowserFeatureActions } from "@/lib/srd/workshop-actions-registry";
import type { TableBreak } from "@/lib/dm/table-break-logic";
import { timerFrom, type TableTimer } from "@/lib/dm/table-timer-logic";
import { curtainFrom, type TableCurtain } from "@/lib/dm/table-curtain-logic";
import { sessionHoldFrom, type SessionHold } from "@/lib/dm/session-hold-logic";
import type { StoryEnding } from "@/lib/dm/story-ending-logic";
import { registerWorkshopClasses } from "@/lib/classes/workshop-registry";
import { registerPackClasses, type PackClassTable } from "@/lib/classes/pack-class-registry";
import { revealIsNews, STAGE_HEARD_MAX } from "@/lib/dice/roll-stage-logic";
import type { WorkshopClass } from "@/lib/homebrew/class-data";
import { useCampaignAppearance } from "@/lib/theme-mode";
import { mergeOlder } from "@/lib/chronicle-jump-logic";
import { volumeLocked } from "@/lib/media-level";

export type DmStatus =
  | "idle"
  | "thinking"
  | "rolling"
  | "narrating"
  | "awaiting_rolls"
  | "writing_chapter"
  | "plotting_arc";

export type MediaStatus = {
  kind: "image" | "map" | "tts";
  state: "queued" | "generating" | "failed";
  startedAt: string;
  // Why a picture or map failed, for the line under its placeholder.
  reason?: string;
};

// Narration on its way for a message, or why it never arrived. Kept apart
// from mediaStatus: both are keyed by message id, and a passage can be
// waiting on its picture and its voice at once (issue 88).
export type NarrationStatus = {
  state: "queued" | "generating" | "failed" | "skipped";
  reason?: string;
};

export type PendingRoll = {
  id: string;
  parkedFor?: string | null;
  status?: string;
  // A watch stop (src/lib/dm/foresight.ts): what it waits on, which feature
  // it is for, and whose roll it may answer when there is more than one
  // (`when`: the words a Chronal Shift waits for, "if it succeeds").
  // `say`: the line's template and names, worded in the reader's language
  // (src/lib/dm/watch-line.ts); absent, the card shows the English line.
  watch?: { line: string; say?: WatchSay; deadline: string; power?: WatchPower; choices?: Array<{ name: string; when: string }> } | null;
  // What the roll carries that its card reads: the before-the-roll features
  // already used on it (src/lib/dm/before-roll-logic.ts).
  // `ask`: the question before an opportunity attack (src/lib/dm/opportunity-ask-logic.ts).
  // `line`: the card's own line under its title, in fields (src/lib/roll-words.ts cardLine).
  carry?: { before?: Array<"cosmic_omen" | "restore_balance">; ask?: OpportunityAsk; line?: CardLine } | null;
  userId: string;
  characterId: string | null;
  kind: string;
  detail: string;
  // The fields that make the card's words, where its site wrote no sentence
  // (src/lib/roll-words.ts): the card reads in the reader's language.
  parts?: RollParts | null;
  expression: string;
  advantage: string;
  dc: number | null;
  reason: string;
  // The dice already thrown, waiting on the roller's after-the-roll choice.
  thrown?: ThrownRoll | null;
  createdAt: string;
};

export type AuditEntry = {
  id: string;
  characterId: string;
  characterName?: string;
  actor?: string;
  turnId?: string | null;
  kind: string;
  delta: Record<string, unknown>;
  reason: string;
  seq: number;
  createdAt: string;
  // Whether the party lead can undo this entry (a pre-image was recorded).
  undoable?: boolean;
  revertedAt?: string | null;
};

export type LevelUpNotice = {
  characterId: string;
  characterName: string;
  level: number;
};

// A DM item/gold offer awaiting the owning player (inventoryApprovals).
export type ItemProposal = {
  id: string;
  characterId: string;
  userId: string;
  toolName: string;
  summary: string;
  reason: string;
  status: string;
  createdAt: string;
  // How settling it went (issue 239): what applying it did, or why not.
  outcome?: string;
  // A trade's other side and its offer (11.2).
  toCharacterId?: string;
  offer?: { toCharacterId: string; give: Array<{ name: string; qty: number }>; giveCp: number; want: Array<{ name: string; qty: number }>; wantCp: number } | null;
  // An NPC's romantic advance (issue 501): who makes it, and their face.
  // look.plate: an NPC's stand-in face, kept through a rename (absent from an older server).
  advance?: { suitor: string; portraitUrl: string; look: { gender: string; race: string; class: string; role: string; plate?: string } };
  // Only its own player is sent it and answers it (issue 503: a pact's
  // approach); the apps notify on it.
  ownerOnly?: boolean;
  // A pact's approach: the answers it offers, and who makes it.
  choices?: Array<{ id: string; label: string; hint: string }>;
  from?: { name: string; portraitUrl: string; look: { gender: string; race: string; class: string } };
};

// A disputed ruling (src/lib/dm/dispute-logic.ts), open or under vote.
export type RulingDispute = {
  id: string;
  messageId: string;
  raisedByUserId: string;
  reason: string;
  status: "open" | "voting" | "upheld" | "overruled" | "withdrawn";
  votes: Record<string, "uphold" | "overrule">;
  voterIds: string[];
  decidedByUserId: string | null;
  createdAt: string;
};

export type CampaignLocation = {
  id: string;
  name: string;
  layoutDescription: string;
  connections: string[];
  visited: boolean;
  isCurrent: boolean;
  mapImage: { url: string } | null;
  // Why its last map render failed, while it has none, and whether one is
  // on its way (src/lib/db/locations.ts).
  mapFailed?: string | null;
  mapPending?: boolean;
  // The place's ambience bed and music, which name its kind of scene.
  ambience: { bed: string; music: string } | null;
  // The bigger place it is part of (src/lib/db/locations.ts); absent from
  // an older server.
  parentName?: string | null;
  // The realm it lies in (issue 1352), "" for the campaign's home realm;
  // absent from a server from before realms.
  realmId?: string;
  updatedAt: string;
};

// The language this seat reads the story in and what translating it costs
// the host (src/lib/dm/story-translation.ts).
export type StoryLanguage = {
  // What the page load said of its reader; null from an older host, and
  // then everyone reads the table's own words.
  reader: StoryReader | null;
  // "paid" is translated once the host has turned it on; "none" when no
  // model would answer.
  cost: "none" | "free" | "paid";
  // The other languages read at the table: only for whoever steers the
  // story, whose switch is shown by them.
  languages: Locale[];
};

// The seat's own story language, or null when it reads the table's.
export function storyLocaleOf(state: Pick<CampaignState, "storyLanguage" | "campaign">): Locale | null {
  return state.campaign ? storyLocaleFor(state.storyLanguage.reader, state.campaign.gameSettings.tableLanguage) : null;
}

export type CampaignState = {
  storyLanguage: StoryLanguage;
  // Translations on their way to this seat, and ones that failed, by
  // message.
  translating: Record<string, "working" | "failed">;
  streamInterrupted: boolean;
  loading: boolean;
  error: string;
  // Which address answered the snapshot. The apps draw these screens over
  // another host's API, and a device world serving them through the portal
  // can answer for itself, so a table that cannot be found says who was
  // asked rather than leaving the player to guess which world replied.
  answeredBy: string;
  campaign: Campaign | null;
  // The plan the party is coordinating, while it drafts (issue 254).
  coordination: CoordinationPhase | null;
  // Who the DM is waiting on before its next turn, at a table that waits
  // for everyone (src/lib/dm/table-wait.ts); null when it is not waiting.
  tableWait: TableWaitView | null;
    // The table holds a story arc AI Story Setup has not built on yet (the
  // lobby's warning, issue 249); false for anyone who does not steer.
  prepArc: boolean;
  // A test fight's workshop (issue 553, src/lib/workshop/test-fight.ts), for
  // the table's way back; null at every other table.
  // `creature`: a test of one bestiary creature (src/lib/db/test-fights.ts).
  testFight: { workshopId: string; title: string; creature?: boolean } | null;
  // What this seat may see and do, decided by the server
  // (src/lib/dm/viewer.ts). The client never re-derives it from ids, so a
  // control the server would refuse is never rendered in the first place.
  caps: ViewerCaps;
  me: SessionUser | null;
  members: CampaignMember[];
  // Names and faces of the cast, for speech lines and theatre inserts.
  cast: CastMember[];
  // Players this user has blocked (server-wide); see /api/profile/blocks.
  blockedUserIds: string[];
  sheets: CharacterSheet[];
  // The character this user is playing when they have several (11.3).
  activeSheetId: string;
  messages: CampaignMessage[];
  rolls: StoredRoll[];
  pendingRolls: PendingRoll[];
  auditLog: AuditEntry[];
  // The GM turns whose time the event log can still put back (issue #622).
  clockTurns: ClockTurn[];
  // What else those turns kept for their revert: a prepared event, a test
  // die, a card resolved as played (issue 685).
  turnChanges: TurnChangeView[];
  levelUps: LevelUpNotice[];
  locations: CampaignLocation[];
  chapters: Chapter[];
  notes: Note[];
  sideThreads: SideThread[];
  // True once the first side-chat fetch landed; the chime baseline waits
  // for it so a page load with backlog stays silent.
  sideChatLoaded: boolean;
  whispers: DmWhisper[];
  whisperUnread: number;
  whispersLoaded: boolean;
  // A person in the DM seat: the players' private messages to them.
  dmInbox: InboxWhisper[];
  // Ask: the caller's own questions plus every table-visible one.
  asks: CampaignAsk[];
  asksLoaded: boolean;
  // World-state facts visible to this member (facts_updated is contentless;
  // each member pulls their own scoped view).
  facts: WorldFact[];
  // Bumped by the contentless relationships_updated ephemeral; the Bonds
  // panel fetches its own tier-scoped view when this changes.
  relationshipsVersion: number;
  // Bumped by each cast_updated: the GM console's people list reads its
  // full records again, so a person the story adds or renames shows there
  // without leaving the tab (issue 733).
  castVersion: number;
  // Lasting companions whose sheet just went with sheet_deleted's
  // `departed` (issue 503): the Party panel dims each card and moves it to
  // its Gone list (PartyGone.tsx). Kept briefly, never persisted.
  departingSheets: DepartingSheet[];
  // Bumped on quests_updated so the quest log refetches.
  questsVersion: number;
  // Bumped on pins_updated, so another seat's pin or unpin reaches this
  // one's Pins list and its budget gauge, not only the pinner's own tab.
  pinsVersion: number;
  // Bumped on factions_updated so the Factions panel refetches.
  factionsVersion: number;
  // Bumped on story_clues_updated and story_clocks_updated (GM seats only),
  // so the Clues and Clocks panels, and the clocks shown on factions and
  // quests, read again.
  storyVersion: number;
  // A clock that filled while this GM seat watched or was away
  // (story_clock_filled, persisted): shown until dismissed.
  clockNotices: Array<{ clockId: string; name: string; fills: string }>;
  // Bumped on places_updated, news_updated and facts_updated (the living
  // world): what has happened to places and the news view read again, each
  // seat its own scoped view (src/lib/world).
  livingVersion: number;
  // Bumped when the campaign's world or a record it describes changed
  // (world_updated, records_changed: both reach only the seats holding the
  // story's secrets), so the World tab reads it again.
  worldVersion: number;
  // Bumped on lore_updated (a secret revealed to the party, WF-10), so the
  // lore list reads itself again for this seat.
  loreVersion: number;
  // Bumped on prep_imported. The snapshot is read again for what it carries;
  // the panels that fetch their own (house rules, lore) read again by this
  // (issue 1543: brought-in house rules showed only after the screen was
  // left and opened again).
  prepVersion: number;
  // Bumped on transcript_updated (a line heard, corrected or removed), so an
  // open Story > Transcript reads its session again.
  transcriptVersion: number;
  // Bumped on codex_updated (a GM pinned or hid an entry), so the Codex
  // reads itself again (notes wave C1).
  codexVersion: number;
  // Bumped on realms_updated (issue 1352): a realm or a crossing was made,
  // changed or removed, so the map's switcher and the area list read again.
  realmsVersion: number;
  // Bumped per realm on region_updated: someone painted, pinned or moved the
  // party on that realm's map, so a seat viewing it reads it again.
  regionVersions: Record<string, number>;
  // Bumped on shops_updated so the market refetches (11.1).
  shopsVersion: number;
  // The last coin movement, for the purse FX.
  coins: { characterId: string; direction: "in" | "out"; amountCp: number; at: number } | null;
  // The last fight's card (docs/vtt-parity-implementation-plan.md 4.2), and
  // the encounter it sums up: a different fight on the board takes it down.
  fightSummary: EncounterSummary | null;
  fightSummaryEncounterId: string;
  characterEvents: CharacterEvent[];
  encounter: PublicEncounter | null;
  // Open DM item/gold offers (inventoryApprovals).
  itemProposals: ItemProposal[];
  // Open disputed rulings, settled ones gone (RulingBar.tsx).
  disputes: RulingDispute[];
  // The caller's fogged battle-map projection; null outside combat.
  battleMap: PlayerMapView | null;
  // What replaces a finished fight's board once its last effects have played
  // (board-farewell-logic.ts); null while the board on screen is the current one.
  heldBoard: HeldBoard | null;
  // The last person to point at the board. Ephemeral by nature: a ping is
  // only true while somebody is making it, so it is never replayed and the
  // panel drops it after its animation (src/lib/dm/board.ts).
  mapPing: MapPing | null;
  // What the table is hearing: the ambience bed and music cue the DM, the
  // model or the engine last set (src/lib/ambience/logic.ts). Persisted, so
  // a player who reloads mid-scene lands back in the same room rather than
  // in silence until something changes.
  ambience: AmbienceState;
  // The last one-shot sting. Ephemeral by nature, like a map ping: a sting
  // is only true while it is happening, so it is never replayed and the
  // player hook drops it once it has sounded.
  ambienceStings: Sting[];
  // Effects the board has yet to play, newest last. Ephemeral like a ping:
  // planned on the server from a resolved outcome (src/lib/battlemap/
  // fx-plan.ts), never replayed, dropped by the renderer once played.
  fx: FxEvent[];
  // The sky over the table: hour, weather and the line the prompt reads.
  // Persisted so a late joiner sees the same weather.
  scene: SceneState | null;
  // A chapter, encounter or DM title card. Persisted so it lands in the
  // log; the overlay shows each once, in order.
  titleCard: TitleCard | null;
  // A pop scare's picture, just painted (src/lib/dm/scare.ts). Ephemeral
  // like a sting: never replayed, dropped once the overlay has played it.
  scare: ScareEvent | null;
  // Cards that arrived while one was playing (an act's end, the new act,
  // then the chapter, all from one close): shown one after another rather
  // than the newest replacing the rest mid-flight.
  titleCardQueue: TitleCard[];
  // The DM steering the board. Ephemeral, like a ping.
  camera: CameraEvent | null;
  // The handout the DM put in front of everyone. Persisted so a late joiner
  // sees it; `dismissed` closes it for all.
  handout: HandoutShown | null;
  // Someone raised the X-card and the table is paused; nobody is named.
  safetyPause: { at: number; reason: "x_card" } | null;
  // A table break: who paused and since when (src/lib/dm/table-break.ts).
  tableBreak: TableBreak | null;
  // The GM's table timer (src/lib/dm/table-timer-logic.ts) and standby
  // screen (src/lib/dm/table-curtain.ts); null when there is none.
  tableTimer: TableTimer | null;
  curtain: TableCurtain | null;
  // Between sessions: which one ended, when and by whom
  // (src/lib/dm/session-hold.ts); null while the table plays.
  sessionHold: SessionHold | null;
  // The story has reached its end and its lead is asked whether it stops
  // here or goes on (src/lib/dm/story-ending.ts); null otherwise.
  storyEnding: StoryEnding | null;
  narrationAudio: Record<string, string>;
  // `live` marks a passage offered while it is still being rendered
  // (tts_stream): heard now, by whoever is at the table now.
  latestTts: { messageId: string; url: string; seq: number; live?: boolean } | null;
  // The last few rolls, oldest first, for the dice stage (the 3D dice and the
  // roll toast): two rolls handled in one render (an enemy's attack and its
  // damage) used to animate only the second (issue 668), and a burst of more
  // than six lost its oldest before the stage heard it (issue 843).
  recentRolls: { roll: StoredRoll; source: string; seq: number }[];
  lastSeq: number;
  dmStatus: DmStatus;
  // The DM's job in flight: the step it is on and since when, for the
  // status line and the lead's Stop (issue #383).
  dmJob: DmJobView | null;
  // Background utility work in flight (compaction, chapter seal, world tick,
  // lore check, Ask). Separate from dmStatus, which describes the TURN: these
  // run outside one, several can overlap, and each carries its own label.
  utilityCalls: UtilityCall[];
  // The streaming draft itself lives in liveStore.ts (useDmDraft), read by
  // the draft bubble alone, so a narration flush never repaints the table.
  // The one-turn director steer the party lead has armed, if any. Null until
  // the first director_armed event or the panel's own fetch lands.
  directorArm: {
    armed: boolean;
    oneShot: OneShotEventId | null;
    absoluteCommand: string;
  } | null;
  // Ephemeral progress per media target (message/location id).
  mediaStatus: Record<string, MediaStatus>;
  narrationStatus: Record<string, NarrationStatus>;
  // Human-DM mode: story the DM has written down, newest first. Only the DM
  // seat is served these; every other seat gets an empty list, because the
  // beats panel is a DM tool (the text itself is public, in the transcript).
  beats: DmBeat[];
  // Human-DM mode: player actions the DM has not answered yet, oldest first.
  // Cleared when the DM narrates, which is what "answered" means until the
  // console can resolve them one at a time.
  dmIntents: Array<{ messageId: string; userId: string; characterId: string; seq: number }>;
  // Who is on the voice call. Null until the first roster event, so the voice
  // hook can tell "nobody has joined" from "we have not heard yet" and only
  // re-subscribes once it has real data. Unlike most per-seat state this rides
  // the stream directly: the roster is small, identical for every seat, and
  // contains nothing private.
  voiceRoster: VoiceRosterEntry[] | null;
  // Who is talking is heard in this browser (speaking-meter.ts) and rides
  // liveStore.ts: it ticks constantly and only the voice dock cares.
  // Bumped by the contentless voice_audibility_changed ephemeral. Gains are
  // per-listener, so like the fogged battle map each client fetches its own
  // row rather than the stream carrying everyone's.
  voiceAudibilityVersion: number;
  // Mesh voice signaling nudge: `to` names whose mailbox has mail; the
  // payload itself waits server-side for that user's authenticated drain.
  voiceMeshSignal: { to: string; version: number };
  // Bumped by the contentless schedule_updated ephemeral; the schedule
  // section refetches its list.
  scheduleVersion: number;
  // Who has the campaign open in a live tab right now. Rides the stream
  // directly for the same reason the voice roster does: small, identical
  // for every seat, and nothing private.
  online: string[];
};

const initialState: CampaignState = {
  storyLanguage: { reader: null, cost: "none", languages: [] },
  translating: {},
  streamInterrupted: false,
  loading: true,
  error: "",
  answeredBy: "",
  campaign: null,
  prepArc: false,
  testFight: null,
  coordination: null,
  tableWait: null,
  // A plain player until the snapshot says otherwise: the safe default is
  // the one that shows the fewest controls and no secrets.
  caps: capsForRole("player", "ai"),
  me: null,
  members: [],
  blockedUserIds: [],
  cast: [],
  sheets: [],
  activeSheetId: "",
  messages: [],
  rolls: [],
  pendingRolls: [],
  auditLog: [],
  clockTurns: [],
  turnChanges: [],
  levelUps: [],
  locations: [],
  chapters: [],
  notes: [],
  sideThreads: [],
  sideChatLoaded: false,
  whispers: [],
  whisperUnread: 0,
  whispersLoaded: false,
  dmInbox: [],
  asks: [],
  asksLoaded: false,
  facts: [],
  relationshipsVersion: 0,
  castVersion: 0,
  departingSheets: [],
  factionsVersion: 0,
  storyVersion: 0,
  clockNotices: [],
  livingVersion: 0,
  worldVersion: 0,
  loreVersion: 0,
  prepVersion: 0,
  transcriptVersion: 0,
  codexVersion: 0,
  realmsVersion: 0,
  regionVersions: {},
  shopsVersion: 0,
  coins: null,
  questsVersion: 0,
  pinsVersion: 0,
  fightSummary: null,
  fightSummaryEncounterId: "",
  characterEvents: [],
  encounter: null,
  itemProposals: [],
  disputes: [],
  battleMap: null,
  heldBoard: null,
  mapPing: null,
  ambience: EMPTY_AMBIENCE,
  ambienceStings: [],
  fx: [],
  scene: null,
  titleCard: null,
  scare: null,
  titleCardQueue: [],
  camera: null,
  handout: null,
  safetyPause: null,
  tableBreak: null,
  tableTimer: null,
  curtain: null,
  sessionHold: null,
  storyEnding: null,
  narrationAudio: {},
  latestTts: null,
  recentRolls: [],
  lastSeq: 0,
  dmStatus: "idle",
  dmJob: null,
  utilityCalls: [],
  directorArm: null,
  mediaStatus: {},
  narrationStatus: {},
  beats: [],
  dmIntents: [],
  voiceRoster: null,
  voiceAudibilityVersion: 0,
  voiceMeshSignal: { to: "", version: 0 },
  online: [],
  scheduleVersion: 0,
};

type Action =
  | { type: "streamInterrupted"; interrupted: boolean }
  | { type: "snapshot"; payload: Partial<CampaignState> & { lastSeq: number } }
  | { type: "notes"; notes: Note[] }
  | { type: "sideThreads"; sideThreads: SideThread[] }
  | { type: "whispers"; whispers: DmWhisper[]; unread: number; inbox: InboxWhisper[] }
  | { type: "asks"; asks: CampaignAsk[] }
  | { type: "facts"; facts: WorldFact[] }
  | { type: "battleMap"; view: PlayerMapView | null }
  | { type: "boardReleased" }
  | { type: "mapPing"; ping: MapPing }
  | { type: "fxPlayed"; ids: string[] }
  | { type: "sting"; cue: string }
  | { type: "titleCardShown"; id: string }
  | { type: "scareDone"; id: string }
  | { type: "clockNoticeDone"; clockId: string }
  | { type: "cameraDone" }
  | { type: "encounter"; encounter: PublicEncounter | null }
  | { type: "rolls"; rolls: StoredRoll[] }
  | { type: "olderMessages"; messages: CampaignMessage[] }
  | { type: "error"; error: string; answeredBy?: string }
  | { type: "event"; eventType: string; seq: number | null; payload: Record<string, unknown> };

function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!key || !(key in record)) {
    return record;
  }
  const next = { ...record };
  delete next[key];
  return next;
}

function upsertBy<T>(list: T[], item: T, key: (entry: T) => string): T[] {
  const index = list.findIndex((entry) => key(entry) === key(item));
  if (index < 0) {
    return [...list, item];
  }
  const next = [...list];
  next[index] = item;
  return next;
}

// A message sent again for something other than its words (a picture landed,
// a card was given back) keeps the translation this seat holds; one whose
// words changed waits for its own. What it hears of a line in another
// language is on every message it is sent (src/lib/table-delivery.ts).
function withHeldTranslation(updated: CampaignMessage, held: CampaignMessage): CampaignMessage {
  const translation: MessageTranslation | undefined = updated.translation ?? (updated.content === held.content ? held.translation : undefined);
  return translation ? { ...updated, translation } : updated;
}

// Messages arrive in seq order but for one case: a DM narration written into
// the slot a mid-stream reply made it claim (src/lib/dm/narration-slot.ts)
// arrives after that reply. Already ordered, the list is returned as is.
function placeBySeq<T extends { seq: number }>(list: T[]): T[] {
  for (let index = 1; index < list.length; index += 1) {
    if (list[index - 1].seq > list[index].seq) {
      return [...list].sort((a, b) => a.seq - b.seq);
    }
  }
  return list;
}

// The last fight's card stays until it is dismissed or another fight is on
// the board. It used to wait for the next fight's own card, so "Party
// Defeated" sat over the whole of the next encounter (0.31.1 playtest).
function summaryAfter(
  state: CampaignState,
  encounter: { id: string } | null,
): Pick<CampaignState, "fightSummary" | "fightSummaryEncounterId"> | Record<string, never> {
  return state.fightSummary && encounter && encounter.id !== state.fightSummaryEncounterId
    ? { fightSummary: null, fightSummaryEncounterId: "" }
    : {};
}

// Exported for the reducer tests (scripts/test-campaign-reducer.mjs); the
// page only ever reaches it through useCampaignStream.
export function campaignReducer(state: CampaignState, action: Action): CampaignState {
  switch (action.type) {
    case "streamInterrupted":
      return state.streamInterrupted === action.interrupted ? state : { ...state, streamInterrupted: action.interrupted };
    case "snapshot":
      return { ...state, ...action.payload, loading: false, error: "" };
    case "notes":
      return { ...state, notes: action.notes };
    case "sideThreads":
      return { ...state, sideThreads: action.sideThreads, sideChatLoaded: true };
    case "encounter":
      return { ...state, encounter: action.encounter, ...summaryAfter(state, action.encounter) };
    // The seat-visible list, whole, so a wholesale replace is right.
    case "olderMessages":
      // Lines from before the snapshot's hundred, brought in so a jump from
      // a pin or the transcript can land on one (chronicle-jump.tsx).
      return action.messages.length ? { ...state, messages: mergeOlder(state.messages, action.messages) } : state;
    case "rolls":
      return { ...state, rolls: action.rolls };
    case "asks":
      return { ...state, asks: action.asks, asksLoaded: true };
    case "whispers":
      return {
        ...state,
        whispers: action.whispers,
        whisperUnread: action.unread,
        whispersLoaded: true,
        dmInbox: action.inbox,
      };
    case "facts":
      return { ...state, facts: action.facts };
    case "battleMap":
      return { ...state, ...boardArrives(state, action.view) };
    case "boardReleased":
      return state.heldBoard ? { ...state, battleMap: state.heldBoard.next, heldBoard: null } : state;
    case "mapPing":
      return { ...state, mapPing: action.ping };
    case "sting":
      return { ...state, ambienceStings: withSting(state.ambienceStings, { cue: action.cue, at: Date.now(), own: true }) };
    case "fxPlayed": {
      const played = new Set(action.ids);
      return { ...state, fx: state.fx.filter((entry) => !played.has(entry.id)) };
    }
    case "scareDone":
      return state.scare?.id === action.id ? { ...state, scare: null } : state;
    case "clockNoticeDone":
      return { ...state, clockNotices: state.clockNotices.filter((entry) => entry.clockId !== action.clockId) };
    case "titleCardShown": {
      if (state.titleCard?.id !== action.id) {
        return state;
      }
      const [following, ...rest] = state.titleCardQueue;
      return { ...state, titleCard: following ?? null, titleCardQueue: rest };
    }
    case "cameraDone":
      return state.camera ? { ...state, camera: null } : state;
    case "error":
      return { ...state, loading: false, error: action.error, answeredBy: action.answeredBy ?? "" };
    case "event": {
      // Persisted events are idempotent by seq; ephemeral ones (seq null)
      // always apply.
      if (action.seq !== null && action.seq <= state.lastSeq) {
        return state;
      }
      // The text itself went to the draft store before this dispatch; the
      // table only learns that the turn is narrating, once. Every later
      // delta returns the same state and nothing re-renders.
      if (action.eventType === "dm_delta") {
        return state.dmStatus === "narrating" ? state : { ...state, dmStatus: "narrating" };
      }
      const next = action.seq !== null ? { ...state, lastSeq: action.seq } : { ...state };
      const payload = action.payload;

      switch (action.eventType) {
        case "message_added": {
          const message = payload.message as CampaignMessage;
          // Long sessions accumulate thousands of messages otherwise; cap
          // like rolls/auditLog so render cost stays flat (the snapshot
          // reload window is 100, so 200 keeps scrollback beyond it).
          // In seq order, not arrival order: a narration a player answered
          // mid-stream arrives after that reply but sits before it (issue 68).
          // Older lines a jump brought in (olderMessages) stay while the
          // reader is among them: the window is as long as what is held.
          next.messages = placeBySeq(upsertBy(state.messages, message, (entry) => entry.id)).slice(-Math.max(200, state.messages.length));
          // A halted-turn notice (system, linked to its dm_turns row) ends the
          // turn just like narration does. The stream handler clears the
          // draft store on the same event (endsDmTurn), so an abandoned
          // partial draft never stays on screen for a retry to stream over.
          if (endsDmTurn(message)) {
            next.dmStatus = "idle";
            // A narration answers everything the party had said up to it, so
            // the queue clears with the same event that clears the draft.
            // Actions that land mid-narration keep their own later seq and
            // are re-queued by their own event.
            //
            // A beat is the exception. It arrives as a DM passage too, but it
            // records play that already happened rather than answering the
            // party, so it must not tick off actions still waiting on a
            // ruling (src/lib/dm/beats.ts).
            if (!payload.beat) {
              next.dmIntents = state.dmIntents.filter((intent) => intent.seq > message.seq);
            }
          }
          return next;
        }
        case "roll_result": {
          const roll = payload.roll as StoredRoll;
          const held = state.rolls.find((entry) => entry.id === roll.id) as (StoredRoll & { hidden?: boolean }) | undefined;
          // A hidden roll revealed (issue 503) arrives again under its own id:
          // it replaces the copy its player had, rather than doubling it.
          next.rolls = [...state.rolls.filter((entry) => entry.id !== roll.id).slice(-30), roll];
          // The stage throws and toasts it only where it is news: the roller
          // and the GM watched it land the first time (issue 843).
          if (!payload.revealed || revealIsNews(held)) {
            next.recentRolls = [
              ...state.recentRolls.slice(-(STAGE_HEARD_MAX - 1)),
              { roll, source: String(payload.source ?? "digital"), seq: action.seq ?? 0 },
            ];
          }
          if (payload.pendingRollId) {
            next.pendingRolls = state.pendingRolls.filter(
              (pending) => pending.id !== payload.pendingRollId,
            );
          }
          return next;
        }
        case "beat_recorded": {
          const beat = payload.beat as DmBeat | undefined;
          // Only the DM seat is given a beat list to append to; for everyone
          // else this stays empty and the beat is simply the DM passage they
          // already saw arrive.
          if (beat && state.caps.adjudicates) {
            next.beats = [beat, ...state.beats].slice(0, 20);
          }
          return next;
        }
        case "roll_pending": {
          const pending = payload.pendingRoll as PendingRoll | undefined;
          if (pending) {
            // A watch stop closes with no roll to say so.
            next.pendingRolls = pending.status && pending.status !== "pending"
              ? state.pendingRolls.filter((entry) => entry.id !== pending.id)
              : upsertBy(state.pendingRolls, pending, (entry) => entry.id);
          }
          return next;
        }
        case "sheet_audit": {
          const entry = payload.entry as AuditEntry | undefined;
          if (entry) {
            // The same row again is the row as it now reads: a turn that took
            // in what its job wrote before the turn existed (issue #622).
            // The window keeps eighty real changes; the rounds' time-only
            // ticks among them do not count toward it (issue #622).
            next.auditLog = changesWindow(
              upsertBy(state.auditLog, { ...entry, characterName: payload.characterName as string | undefined }, (row) => row.id),
              80,
            );
          }
          return next;
        }
        case "level_up_available": {
          const notice = payload as unknown as LevelUpNotice;
          if (notice.characterId) {
            next.levelUps = upsertBy(state.levelUps, notice, (entry) => entry.characterId);
          }
          return next;
        }
        case "location_updated": {
          const location = payload.location as CampaignLocation | undefined;
          if (location) {
            next.locations = upsertBy(
              location.isCurrent
                ? state.locations.map((entry) => ({ ...entry, isCurrent: false }))
                : state.locations,
              location,
              (entry) => entry.id,
            );
          }
          return next;
        }
        // A place removed in the World tab leaves every seat's map.
        case "location_removed":
          next.locations = state.locations.filter((location) => location.id !== String(payload.locationId ?? ""));
          return next;
        case "tts_ready": {
          const messageId = String(payload.messageId ?? "");
          const url = String(payload.url ?? "");
          if (messageId && url) {
            next.narrationAudio = { ...state.narrationAudio, [messageId]: url };
            next.latestTts = { messageId, url, seq: action.seq ?? 0 };
            next.narrationStatus = withoutKey(state.narrationStatus, messageId);
          }
          return next;
        }
        case "tts_stream": {
          // The passage's first words exist and the rest are on their way:
          // start listening now. tts_ready follows with the finished file,
          // which is what makes it replayable.
          const messageId = String(payload.messageId ?? "");
          const url = String(payload.url ?? "");
          // A device that takes its level through a gain cannot do that with
          // a file still being written (media-level.ts): it waits for
          // tts_ready, so the narration volume holds.
          if (messageId && url && !volumeLocked()) {
            next.latestTts = { messageId, url, seq: 0, live: true };
          }
          return next;
        }
        case "ambience_changed":
        case "ambience_song":
          next.ambience = payload.ambience as AmbienceState;
          return next;
        case "ambience_sting":
          next.ambienceStings = withSting(state.ambienceStings, {
            cue: String(payload.cue ?? ""),
            at: Number(payload.at ?? Date.now()),
          });
          return next;
        case "fx": {
          const raw = payload as unknown as FxEvent;
          if (!raw || typeof raw.id !== "string" || typeof raw.kind !== "string") {
            return next;
          }
          // Numbers on an enemy ride only to seats allowed real numbers;
          // everyone else sees the ring change and the health word.
          const fx = raw.numbers === "dm" && !state.caps.enemyNumbers ? redactFx(raw) : raw;
          // A bounded queue: an effect that waited through twelve others is
          // no longer a moment, so it is dropped rather than replayed late.
          next.fx = [...state.fx.slice(-11), fx];
          if (fx.sting) {
            next.ambienceStings = withSting(state.ambienceStings, { cue: fx.sting, at: fx.at });
          }
          return next;
        }
        case "scene_state":
          next.scene = payload as unknown as SceneState;
          return next;
        case "title_card": {
          const card = payload as unknown as TitleCard;
          if (next.titleCard && next.titleCard.id !== card.id) {
            if (!next.titleCardQueue.some((queued) => queued.id === card.id)) {
              next.titleCardQueue = [...next.titleCardQueue, card];
            }
          } else {
            next.titleCard = card;
          }
          if (card.sting) {
            next.ambienceStings = withSting(state.ambienceStings, { cue: card.sting, at: card.at });
          }
          return next;
        }
        case "scare": {
          const url = typeof payload.url === "string" ? payload.url : "";
          if (url) {
            next.scare = {
              id: String(payload.id ?? url),
              url,
              ...(typeof payload.from === "string" && payload.from ? { from: payload.from } : {}),
              ...(typeof payload.sting === "string" && payload.sting ? { sting: payload.sting } : {}),
              at: Number(payload.at ?? Date.now()),
            };
          }
          return next;
        }
        case "camera":
          next.camera = payload as unknown as CameraEvent;
          return next;
        case "handout_shown":
          next.handout = payload as unknown as HandoutShown;
          return next;
        case "handout_dismissed":
          // "*" takes down whatever is up.
          next.handout =
            state.handout && (payload.id === "*" || state.handout.id === payload.id)
              ? { ...state.handout, dismissed: true }
              : state.handout;
          return next;
        // Contentless: the log refetches its own filtered view.
        case "quests_updated":
          next.questsVersion = state.questsVersion + 1;
          return next;
        case "story_clues_updated":
        case "story_clocks_updated":
          next.storyVersion = state.storyVersion + 1;
          return next;
        case "places_updated":
        case "news_updated":
        case "facts_updated":
          next.livingVersion = state.livingVersion + 1;
          return next;
        case "story_clock_filled": {
          const notice = payload as { clockId?: unknown; name?: unknown; fills?: unknown };
          if (typeof notice.clockId === "string" && typeof notice.name === "string") {
            next.clockNotices = [
              ...state.clockNotices.filter((entry) => entry.clockId !== notice.clockId),
              { clockId: notice.clockId, name: notice.name, fills: typeof notice.fills === "string" ? notice.fills : "" },
            ].slice(-4);
          }
          next.storyVersion = state.storyVersion + 1;
          return next;
        }
        case "pins_updated":
          next.pinsVersion = state.pinsVersion + 1;
          return next;
        case "encounter_summary":
          next.fightSummary = (payload.summary as EncounterSummary | undefined) ?? null;
          next.fightSummaryEncounterId = typeof payload.encounterId === "string" ? payload.encounterId : "";
          return next;
        case "fight_summary_dismissed":
          next.fightSummary = null;
          next.fightSummaryEncounterId = "";
          return next;
        case "x_card":
          next.safetyPause = { at: Number(payload.at ?? Date.now()), reason: "x_card" };
          return next;
        case "safety_resumed":
          next.safetyPause = null;
          return next;
        case "table_paused":
          next.tableBreak = {
            at: Number(payload.at ?? Date.now()),
            userId: String(payload.userId ?? ""),
            name: String(payload.name ?? "Someone"),
          };
          return next;
        case "table_resumed":
          next.tableBreak = null;
          return next;
        case "table_timer":
          next.tableTimer = timerFrom(payload);
          return next;
        case "table_curtain":
          next.curtain = curtainFrom(payload);
          return next;
        case "session_ended":
          next.sessionHold = sessionHoldFrom(payload);
          return next;
        case "session_started":
          next.sessionHold = null;
          return next;
        case "story_ending": {
          // Asked, or settled by the lead's answer (which carries none).
          const asked = payload.storyEnding as StoryEnding | null | undefined;
          next.storyEnding = asked && typeof asked.saga === "string" ? { saga: asked.saga, sagaIndex: Number(asked.sagaIndex) || 1 } : null;
          return next;
        }
        case "location_map_ready":
          next.locations = state.locations.map((location) =>
            location.id === payload.locationId
              ? { ...location, mapImage: payload.image as CampaignLocation["mapImage"], mapFailed: null, mapPending: false }
              : location,
          );
          next.mediaStatus = withoutKey(state.mediaStatus, String(payload.locationId ?? ""));
          return next;
        // Contentless: standing is scoped per member (players see tier
        // words, the lead sees numbers), so the panel refetches its own view.
        case "relationships_updated":
          next.relationshipsVersion = state.relationshipsVersion + 1;
          return next;
        case "factions_updated":
          next.factionsVersion = state.factionsVersion + 1;
          return next;
        case "world_updated":
        case "records_changed":
        case "party_atlas_updated":
        case "party_web_updated":
          next.worldVersion = state.worldVersion + 1;
          return next;
        case "lore_updated":
          next.loreVersion = state.loreVersion + 1;
          return next;
        case "prep_imported":
          next.prepVersion = state.prepVersion + 1;
          return next;
        case "transcript_updated":
          next.transcriptVersion = state.transcriptVersion + 1;
          return next;
        case "codex_updated":
          next.codexVersion = state.codexVersion + 1;
          return next;
        case "realms_updated":
          next.realmsVersion = state.realmsVersion + 1;
          return next;
        case "region_updated": {
          const realmId = typeof payload.realmId === "string" ? payload.realmId : "";
          next.regionVersions = { ...state.regionVersions, [realmId]: (state.regionVersions[realmId] ?? 0) + 1 };
          return next;
        }
        case "calendar_updated":
          next.questsVersion = state.questsVersion + 1;
          return next;
        case "roster_updated":
          next.members = state.members.map((member) => member.userId === payload.userId ? { ...member, activeCharacterId: String(payload.activeSheetId ?? "") } : member);
          if (String(payload.userId ?? "") === state.me?.id) {
            next.activeSheetId = String(payload.activeSheetId ?? "");
          }
          return next;
        case "shops_updated":
          next.shopsVersion = state.shopsVersion + 1;
          return next;
        case "coins":
          next.coins = { characterId: String(payload.characterId ?? ""), direction: payload.direction === "in" ? "in" : "out", amountCp: Number(payload.amountCp) || 0, at: Number(payload.at) || Date.now() };
          return next;
        case "media_status": {
          const targetId = String(payload.targetId ?? "");
          if (targetId && payload.kind === "tts") {
            next.narrationStatus = {
              ...state.narrationStatus,
              [targetId]: {
                state: payload.state as NarrationStatus["state"],
                ...(typeof payload.reason === "string" && payload.reason ? { reason: payload.reason } : {}),
              },
            };
          } else if (targetId) {
            next.mediaStatus = {
              ...state.mediaStatus,
              [targetId]: {
                kind: payload.kind as MediaStatus["kind"],
                state: payload.state as MediaStatus["state"],
                startedAt: String(payload.startedAt ?? new Date().toISOString()),
                ...(typeof payload.reason === "string" && payload.reason ? { reason: payload.reason } : {}),
              },
            };
          }
          return next;
        }
        case "cast_updated":
          next.cast = Array.isArray(payload.cast) ? (payload.cast as CastMember[]) : state.cast;
          next.castVersion = state.castVersion + 1;
          return next;
        // An older host's painted face; a newer one sends it in the cast.
        case "npc_updated":
          next.cast = state.cast.map((member) =>
            member.id === payload.npcId && typeof payload.portraitUrl === "string"
              ? { ...member, portraitUrl: payload.portraitUrl }
              : member,
          );
          return next;
        case "member_joined": {
          const member: CampaignMember = {
            userId: String(payload.userId),
            username: String(payload.username),
            role: "player",
            ready: false,
            useRealDice: false,
            holdRolls: false,
            muted: false,
            activeCharacterId: "",
            partyOrder: [],
            joinedAt: new Date().toISOString(),
          };
          next.members = upsertBy(state.members, member, (entry) => entry.userId);
          return next;
        }
        // A player left the table or was removed (issue 997), or a removed
        // one may use the invite code again (mayRejoin): the Gone list reads
        // itself again either way. Their cards go with sheet_deleted.
        case "member_left":
          if (!payload.mayRejoin) {
            next.members = state.members.filter((member) => member.userId !== payload.userId);
          }
          next.relationshipsVersion = state.relationshipsVersion + 1;
          return next;
        case "member_updated": {
          const member = payload.member as CampaignMember | undefined;
          if (member) {
            next.members = upsertBy(state.members, member, (entry) => entry.userId);
          }
          return next;
        }
        case "member_ready":
          next.members = state.members.map((member) =>
            member.userId === payload.userId ? { ...member, ready: Boolean(payload.ready) } : member,
          );
          return next;
        case "sheet_updated": {
          const sheet = payload.sheet as CharacterSheet;
          // By id and nothing else. A table that allows several characters
          // each has one player owning two sheets, and an update to one used
          // to drop the other from this list until the next snapshot (issue
          // 193). A sheet leaves only on sheet_deleted, which every
          // replacement path publishes before its sheet_updated.
          next.sheets = upsertBy(state.sheets, sheet, (entry) => entry.id);
          // A completed level-up clears its notice.
          next.levelUps = state.levelUps.filter(
            (notice) => !(notice.characterId === sheet.id && sheet.level >= notice.level),
          );
          return next;
        }
        case "sheet_deleted": {
          next.sheets = state.sheets.filter((entry) => entry.id !== payload.sheetId);
          // A lasting companion leaving (issue 503): the card it had is kept
          // a moment for the Party panel to dim and file under Gone.
          const departed = payload.departed as { how?: unknown } | undefined;
          const leaving = departed ? state.sheets.find((entry) => entry.id === payload.sheetId) : undefined;
          if (leaving) {
            const now = Date.now();
            next.departingSheets = [
              ...state.departingSheets.filter((entry) => now - entry.at < DEPARTING_KEPT_MS && entry.sheet.id !== leaving.id),
              { sheet: leaving, how: typeof departed?.how === "string" ? departed.how : "", at: now },
            ];
          }
          return next;
        }
        case "chapter_closed": {
          const closed = payload.chapter as Chapter | undefined;
          const opened = payload.opened as Chapter | undefined;
          let chapters = state.chapters;
          if (closed) {
            chapters = upsertBy(chapters, closed, (entry) => entry.id);
          }
          if (opened) {
            chapters = upsertBy(chapters, opened, (entry) => entry.id);
          }
          next.chapters = [...chapters].sort((a, b) => a.index - b.index);
          return next;
        }
        case "chapter_updated": {
          const chapter = payload.chapter as Chapter | undefined;
          if (chapter) {
            next.chapters = upsertBy(state.chapters, chapter, (entry) => entry.id);
          }
          return next;
        }
        case "note_updated": {
          const note = payload.note as Note | undefined;
          if (note) {
            next.notes = upsertBy(state.notes, note, (entry) => entry.id);
          }
          return next;
        }
        case "note_deleted":
          next.notes = state.notes.filter((note) => note.id !== payload.noteId);
          return next;
        case "character_event": {
          const event = payload.event as CharacterEvent | undefined;
          if (event) {
            next.characterEvents = upsertBy(
              state.characterEvents.slice(-60),
              event,
              (entry) => entry.id,
            );
          }
          return next;
        }
        // A GM turn moved the clock, or a revert put its time back: the event
        // log offers the turn's revert while its time is out (issue #622).
        case "clock_changed": {
          const move = payload.move as ClockTurn | null | undefined;
          // The header reads the time off the campaign (issue 1607), so it
          // follows the clock without another snapshot.
          const clock = payload.clock as CampaignClock | null | undefined;
          if (state.campaign && clock?.calendar && typeof clock.instant === "number") {
            next.campaign = { ...state.campaign, clock };
          }
          if (move?.turnId) {
            next.clockTurns = upsertBy(state.clockTurns.slice(-50), move, (entry) => entry.turnId);
          }
          if (typeof payload.reverted === "string") {
            next.clockTurns = state.clockTurns.filter((entry) => entry.turnId !== payload.reverted);
          }
          return next;
        }
        // A turn kept something for its revert, or a revert took it back
        // (issue 685): the event log offers the turn's revert while it stands.
        case "turn_changed": {
          const change = payload.change as TurnChangeView | null | undefined;
          if (change?.id) {
            next.turnChanges = upsertBy(state.turnChanges.slice(-50), change, (entry) => entry.id);
          }
          if (typeof payload.reverted === "string") {
            next.turnChanges = state.turnChanges.filter((entry) => entry.turnId !== payload.reverted);
          }
          // One change a revert of an earlier turn wrote over (turn-rows.ts
          // supersedeLaterRows): its turn stops offering the fight's revert.
          if (typeof payload.removed === "string") {
            next.turnChanges = state.turnChanges.filter((entry) => entry.id !== payload.removed);
          }
          return next;
        }
        case "audit_reverted":
          next.auditLog = state.auditLog.map((entry) =>
            entry.id === payload.entryId
              ? { ...entry, revertedAt: String(payload.revertedAt ?? "") }
              : entry,
          );
          return next;
        case "campaign_updated":
          next.campaign = state.campaign
            ? { ...state.campaign, ...(payload as Partial<Campaign>) }
            : state.campaign;
          return next;
        // The party record (purse, pack, travel formation): live for every
        // seat, not only after a reload (issue 230).
        case "party_updated":
          next.campaign =
            state.campaign && payload.party
              ? { ...state.campaign, party: payload.party as Campaign["party"] }
              : state.campaign;
          return next;
        case "item_proposal_added": {
          const proposal = payload.proposal as ItemProposal | undefined;
          if (proposal) {
            next.itemProposals = upsertBy(state.itemProposals, proposal, (entry) => entry.id);
          }
          return next;
        }
        case "item_proposal_resolved": {
          const proposal = payload.proposal as ItemProposal | undefined;
          if (proposal) {
            next.itemProposals = state.itemProposals.filter((entry) => entry.id !== proposal.id);
          }
          return next;
        }
        case "ruling_disputed": {
          const dispute = payload.dispute as RulingDispute | undefined;
          if (dispute) {
            next.disputes = upsertBy(state.disputes, dispute, (entry) => entry.id);
          }
          return next;
        }
        case "ruling_resolved": {
          const dispute = payload.dispute as RulingDispute | undefined;
          if (dispute) {
            next.disputes = state.disputes.filter((entry) => entry.id !== dispute.id);
          }
          return next;
        }
        case "encounter_updated": {
          const shared = (payload.encounter as PublicEncounter | null) ?? null;
          // The stream carries the player-safe projection. A DM sees real hit
          // points, so taking this payload would silently downgrade their view
          // mid-fight; they keep what they have until their own fetch lands.
          // The fight ending is not a downgrade, so null always applies.
          next.encounter = state.caps.enemyNumbers && shared ? state.encounter : shared;
          Object.assign(next, summaryAfter(state, shared));
          return next;
        }
        case "dm_intent_queued":
          next.dmIntents = [
            ...state.dmIntents,
            {
              messageId: String(payload.messageId ?? ""),
              userId: String(payload.userId ?? ""),
              characterId: String(payload.characterId ?? ""),
              seq: Number(payload.seq ?? 0),
            },
          ];
          return next;
        case "coordination_updated":
          next.coordination = (payload.phase as CoordinationPhase | null) ?? null;
          return next;
        case "table_wait":
          next.tableWait = (payload.wait as TableWaitView | null) ?? null;
          return next;
        case "floor_changed":
          next.campaign = state.campaign
            ? { ...state.campaign, floor: payload.floor as Campaign["floor"] }
            : state.campaign;
          return next;
        // Assisted mode: the DM stepped away, came back, or the AI spent one
        // of the answers they handed over. Rides on the campaign for the same
        // reason the floor does: every seat renders it and none should be
        // reading a second copy.
        case "dm_cover_changed":
          next.campaign = state.campaign
            ? { ...state.campaign, dmCover: (payload.cover as Campaign["dmCover"]) ?? null }
            : state.campaign;
          return next;
        case "message_updated": {
          const updated = payload.message as CampaignMessage | undefined;
          if (updated) {
            next.messages = state.messages.map((message) =>
              message.id === updated.id ? withHeldTranslation(updated, message) : message,
            );
          }
          return next;
        }
        // A message in this seat's language (src/lib/dm/story-translation.ts).
        // Every language at the table rides the stream; a seat keeps its own.
        case "message_translated": {
          const { messageId, locale, content } = payload as { messageId: string; locale: Locale; content: string };
          if (locale !== storyLocaleOf(state)) {
            return next;
          }
          next.messages = state.messages.map((message) => (message.id === messageId ? { ...message, translation: { locale, content } } : message));
          next.translating = withoutKey(state.translating, messageId);
          return next;
        }
        case "message_translating": {
          const { messageId, locale, state: stage } = payload as { messageId: string; locale: Locale; state: "working" | "failed" };
          if (locale === storyLocaleOf(state)) {
            next.translating = { ...state.translating, [messageId]: stage };
          }
          return next;
        }
        case "story_languages":
          next.storyLanguage = { ...state.storyLanguage, languages: (payload.languages as Locale[]) ?? [] };
          return next;
        case "image_ready":
          next.messages = state.messages.map((message) =>
            message.id === payload.messageId
              ? { ...message, generatedImage: payload.image as CampaignMessage["generatedImage"] }
              : message,
          );
          next.mediaStatus = withoutKey(state.mediaStatus, String(payload.messageId ?? ""));
          return next;
        case "dm_status":
          next.dmStatus = payload.state as DmStatus;
          return next;
        case "dm_job":
          next.dmJob = (payload.job as DmJobView | null) ?? null;
          return next;
        case "utility_calls":
          // The server sends the whole in-flight set each time, so a dropped
          // event self-heals on the next one rather than leaving a stuck chip.
          next.utilityCalls = sortCalls((payload.calls as UtilityCall[]) ?? []);
          return next;
        case "director_armed":
          next.directorArm = {
            armed: Boolean(payload.armed),
            oneShot: (payload.oneShot as OneShotEventId | null) ?? null,
            absoluteCommand: String(payload.absoluteCommand ?? ""),
          };
          return next;
        // The whole roster each time, so a dropped event self-heals on the
        // next one rather than leaving a ghost on the call.
        case "voice_roster":
          next.voiceRoster = (payload.peers as VoiceRosterEntry[]) ?? [];
          return next;
        // The whole online set each time, like the voice roster, so a
        // dropped event self-heals on the next join or leave.
        case "presence":
          next.online = (payload.online as string[]) ?? [];
          return next;
        case "voice_audibility_changed":
          next.voiceAudibilityVersion = state.voiceAudibilityVersion + 1;
          return next;
        case "voice_mesh_signal":
          next.voiceMeshSignal = {
            to: String(payload.to ?? ""),
            version: state.voiceMeshSignal.version + 1,
          };
          return next;
        case "schedule_updated":
          next.scheduleVersion = state.scheduleVersion + 1;
          return next;
        default:
          // An event the reducer has no hand in (a contentless ping whose
          // refetch the handler runs) changes nothing; returning the same
          // state lets React skip the render. A persisted one still has to record its seq.
          return action.seq === null ? state : next;
      }
    }
    default:
      return state;
  }
}

// A DM passage, or the system notice that a turn was halted, ends the turn
// and with it the streaming draft. A lair action the turn's tool posts is
// linked to the turn as well, and the turn runs on past it.
function endsDmTurn(message: CampaignMessage): boolean {
  return message.authorType === "dm" || isHaltedTurnNotice(message);
}

const PERSISTED_EVENTS = [
  "message_added",
  "message_translated",
  "story_clock_filled",
  "coordination_updated",
  "message_updated",
  "roll_result",
  "roll_pending",
  "member_joined",
  "member_left",
  "member_ready",
  "member_updated",
  "sheet_updated",
  "sheet_deleted",
  "sheet_audit",
  "level_up_available",
  "campaign_updated",
  "chapter_closed",
  "chapter_updated",
  "note_updated",
  "note_deleted",
  "note_suggested",
  // A session recap's state (src/lib/dm/session-recap.ts); its text is read
  // per seat through the route, never from the stream.
  "session_recap_updated",
  "character_event",
  "audit_reverted",
  "encounter_updated",
  "floor_changed",
  "image_ready",
  "location_updated",
  "location_removed",
  "location_map_ready",
  "pins_updated",
  "tts_ready",
  "ambience_changed",
  "campaign_rewound",
  "item_proposal_added",
  "item_proposal_resolved",
  "ruling_disputed",
  "ruling_resolved",
  // A player acted at a human-DM table: the message already arrived through
  // message_added, so this only tells the DM's console there is something
  // waiting. Persisted so a DM who reconnects still sees the backlog.
  "dm_intent_queued",
  // The AI is standing in for the human DM, or has stopped. Persisted so a
  // player joining mid-stretch is told, rather than quietly talking to a
  // stand-in they cannot see.
  "dm_cover_changed",
  // A DM or co-DM seat filled or emptied, or the game handed to or from the
  // AI (the dm/seat and settings routes). What a seat may see and do follows
  // the seats, so the stream reads the snapshot again (reloadsSnapshot).
  "dm_seat_changed",
  // The sky over the table, a title card, a handout on the table, and the
  // X-card pause. Persisted so a late joiner lands in the same scene.
  "scene_state",
  "encounter_summary",
  "title_card",
  "handout_shown",
  "handout_dismissed",
  "x_card",
  "safety_resumed",
  "table_paused",
  "table_resumed",
  // The GM's table timer and standby screen.
  "table_timer",
  "table_curtain",
  "session_ended",
  "session_started",
  "story_ending",
  // Each of these has a case above and was published for the table, but was
  // never listened for, so it only showed after a reload: the party record
  // (purse, pack, travel formation), a painted NPC portrait, the Director's
  // arm (cleared when a turn spends the one-shot), and the DM's beat list.
  "party_updated",
  "npc_updated",
  "director_armed",
  "beat_recorded",
  // The clock moved or was put back; the event log reads the GM turn it
  // names (issue #622).
  "clock_changed",
  // What a turn kept for its revert, or the revert that took it back (issue
  // 685).
  "turn_changed",
];
const EPHEMERAL_EVENTS = [
  "message_translating",
  "story_languages",
  // A visual effect planned from a resolved outcome. Worthless after the
  // moment, like a sting, so never replayed.
  "fx",
  // The DM steering everyone's board. Only true while they are doing it.
  "camera",
  "quests_updated",
  "story_clues_updated",
  "story_clocks_updated",
  "places_updated",
  "news_updated",
  "cast_updated",
  "tts_stream",
  "dm_status",
  // Who the DM waits on before its next turn (src/lib/dm/table-wait.ts).
  // The whole view each time, and the snapshot carries it for a reload.
  "table_wait",
  "dm_job",
  "utility_calls",
  "dm_delta",
  // The turn withheld text it had streamed: the draft shows what it kept.
  "dm_draft_reset",
  // A player answered the streaming passage: where it will be written.
  "dm_draft_seq",
  "media_status",
  "side_activity",
  "whisper_activity",
  // How far along a session recap is, in words.
  "session_recap_progress",
  // A session recap's Discord post moved (the GM's post box).
  "session_recap_discord",
  "ask_activity",
  "facts_updated",
  "relationships_updated",
  "factions_updated",
  "calendar_updated",
  "roster_updated",
  "shops_updated",
  "coins",
  "battle_map_updated",
  "map_ping",
  // One sound, once. Worthless after the fact, so never replayed.
  "ambience_sting",
  // The table's next song. A device that missed one asks at its own song's
  // end (useAmbienceAudio.ts).
  "ambience_song",
  // A pop scare is a moment: late is worse than never.
  "scare",
  // Who is on the call right now. Worthless after the fact, so it is never
  // replayed to a reconnecting client.
  "voice_roster",
  // Who is talking. Even more so.
  // Contentless: each listener pulls their own gains.
  "voice_audibility_changed",
  // Mesh signaling nudge; the payload stays in a per-user server mailbox.
  "voice_mesh_signal",
  // Contentless: the schedule section refetches.
  "schedule_updated",
  // Who has the campaign open right now. Worthless after the fact, like the
  // voice roster, so it is never replayed.
  "presence",
  // Prep came in from a workshop mid-campaign. Contentless: the handler
  // reloads the snapshot, and a reconnect resyncs anyway.
  "prep_imported",
  // The campaign's world or a record it describes changed. Contentless, and
  // sent only to the seats holding the story's secrets: the World tab reads
  // the world again.
  "world_updated",
  "records_changed",
  // The maps shown to the party changed. Contentless, to every seat: the
  // party's Atlas in the Map tab asks for its own view.
  "party_atlas_updated",
  "party_web_updated",
  // Lore the table reads changed (a secret revealed to the party).
  // Contentless, to every seat: each lore list asks for its own view.
  "lore_updated",
  // The voice transcript changed: a ring was heard, or a line corrected or
  // removed. Contentless, to every seat: an open transcript reads again.
  "transcript_updated",
  // A GM pinned or hid a codex entry (notes wave C1). Contentless: each seat
  // reads its own codex.
  "codex_updated",
  // A rename everywhere rewrote the record (src/lib/codex/rename.ts): the
  // snapshot is read again (reloadsSnapshot).
  "names_rewritten",
  // A realm's region map changed ({ realmId }), or the realms and crossings
  // did (issue 1352). Contentless: each seat reads its own view of the map.
  "region_updated",
  "realms_updated",
];
const EPHEMERAL_EVENT_SET = new Set(EPHEMERAL_EVENTS);
// Every type the stream listens for; an event outside it never reaches the
// reducer, whatever case it has (scripts/test-campaign-reducer.mjs).
export const STREAMED_EVENTS: readonly string[] = [...PERSISTED_EVENTS, ...EPHEMERAL_EVENTS];

// The origin a reply really came from. Patched fetch inside the apps sends
// root-relative calls to the host, so this is the world that answered, not
// the page's own address.
function answeringOrigin(url: string): string {
  try {
    return new URL(url, window.location.href).origin;
  } catch {
    return "";
  }
}

// The raw body of a per-seat fetch, or null when the server refused it.
// Raw rather than parsed so the coalescer can compare answers by text.
async function fetchBody(url: string): Promise<string | null> {
  const response = await fetch(url);
  return response.ok ? response.text() : null;
}

// How long a dropped stream may stay down before the table asks the
// snapshot route whether it is still welcome. A transient drop reconnects
// well inside this; a stream refused for good (signed out, removed from
// the table, campaign deleted) never reopens, and the snapshot's own error
// is what the page then shows instead of a table frozen at its last event.
const STREAM_PROBE_MS = 8_000;

export const INITIAL_CAMPAIGN_STATE: CampaignState = initialState;

// The events after which this seat fetches its fogged board again.
// encounter_updated too: the map exists the moment start_encounter lands,
// before any battle_map_updated ping. floor_changed as well: the reachable
// tiles and "your turn" on the board follow the floor, and went stale
// without this. roster_updated: Play as changes whose token is "mine", whose
// reach the board draws and whose turn it shows; the projection is built per
// active character on the server (view.ts). sheet_updated while a board is
// up: the reach is the sheet's speed, which a dropped pack, a condition or
// exhaustion changes, and the board kept the old reach until a reload
// (issue #214). With no board there is nothing to redraw.
export function refreshesBattleMap(eventType: string, boardUp: boolean): boolean {
  return (
    eventType === "battle_map_updated" ||
    eventType === "encounter_updated" ||
    eventType === "floor_changed" ||
    eventType === "roster_updated" ||
    (eventType === "sheet_updated" && boardUp)
  );
}

// Events after which a seat pulls the encounter projection again, coalesced.
// - encounter_updated: only the seats allowed real numbers need their own
//   projection; for everyone else the stream payload already applied.
// - roll_result: an attack roll is when a reaction becomes possible (the
//   engine's last-hit record) and when a turn's count moves, and an enemy's
//   attack publishes no encounter_updated. Every seat pulls it, the GM's too:
//   a GM who plays heroes at a table they run (a workshop test fight) is
//   offered a hit hero's reaction under the monsters' hand, and without the
//   pull it showed only after a reload.
export function refreshesEncounter(eventType: string, enemyNumbers: boolean): boolean {
  return eventType === "roll_result" || (eventType === "encounter_updated" && enemyNumbers);
}

// Events the stream cannot apply by itself, after which the snapshot is read
// again. A rewind and imported prep change more rows than an event carries.
// A rename everywhere rewrote past messages, chapters and places in place.
// A seat change and a new party lead change what each seat may see and do:
// the caps come from the seats (src/lib/dm/viewer.ts viewerCaps) and only
// the snapshot route works them out per seat, so the seat that gains the
// DM's tools and the seat that loses them both read it again (audit WA-11).
// So does the lead of an AI-run table whose "play unspoiled" switch moved
// (issue 1688): the settings ride campaign_updated to every seat, and the
// lead's caps, cast, places and rolls are a different answer on each side
// of it. Told by the seat's own caps, so no other seat reloads.
export function reloadsSnapshot(eventType: string, payload: unknown, caps?: Pick<ViewerCaps, "role" | "steersStory" | "secretStory">): boolean {
  if (eventType === "campaign_rewound" || eventType === "prep_imported" || eventType === "dm_seat_changed" || eventType === "names_rewritten") {
    return true;
  }
  if (eventType !== "campaign_updated") {
    return false;
  }
  const sent = payload as { leadUserId?: unknown; gameSettings?: { playUnspoiled?: unknown } } | null;
  if (typeof sent?.leadUserId === "string") {
    return true;
  }
  const unspoiled = sent?.gameSettings?.playUnspoiled;
  return typeof unspoiled === "boolean" && caps?.role === "lead" && caps.steersStory && caps.secretStory === unspoiled;
}

// `tableView`: the TV's board (table/page.tsx), the table's view whoever's
// seat opened it (battle-map/route.ts `?table=1`).
export function useCampaignStream(campaignId: string, options: { tableView?: boolean } = {}) {
  const boardQuery = options.tableView ? "?table=1" : "";
  const [state, dispatch] = useReducer(campaignReducer, initialState);
  useCampaignAppearance(state.error ? null : state.campaign?.gameSettings, state.campaign?.customTheme);
  // The SSE handlers are registered once, so they cannot close over `state`.
  // Caps are set by the snapshot and never change for a mounted session, but
  // the handlers still need to read them after that first load.
  const capsRef = useRef(state.caps);
  useEffect(() => {
    capsRef.current = state.caps;
  }, [state.caps]);
  // Where a stream the watchdog reopens picks up: the newest persisted event
  // this tab has applied, so the replay hands over exactly what it missed.
  const lastSeqRef = useRef(state.lastSeq);
  useEffect(() => {
    lastSeqRef.current = state.lastSeq;
  }, [state.lastSeq]);
  // Whether a board is up, for the handlers (refreshesBattleMap).
  const boardUpRef = useRef(Boolean(state.battleMap));
  useEffect(() => {
    boardUpRef.current = Boolean(state.battleMap);
  }, [state.battleMap]);

  // Whether a snapshot has been shown, so a later unreachable refresh keeps it.
  const shownRef = useRef(false);
  // Loads the snapshot and returns its latestSeq so the event stream can
  // start exactly where the snapshot left off. `quiet` is the stream probe:
  // a server that cannot be reached is left alone (the stream is still
  // retrying and the table keeps what it has), while a refusal still shows.
  const loadSnapshot = useCallback(async (quiet: boolean): Promise<number> => {
    try {
      const response = await fetch(`/api/campaigns/${campaignId}`, { headers: odmLocaleHeaders() });
      const answeredBy = answeringOrigin(response.url);
      if (response.status === 401) {
        navigateTo("/");
        return 0;
      }
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        dispatch({
          type: "error",
          error: data.error || "Could not load the campaign.",
          answeredBy,
        });
        return 0;
      }
      const data = await response.json();
      const lastSeq = data.latestSeq ?? 0;
      registerBrowserSpecies(data.species);
      // The workshop and pack subclasses the table's sheets hold: their
      // feature text and always-prepared spells (src/lib/srd/features.ts).
      for (const [classId, tables] of Object.entries((data.subclasses ?? {}) as SubclassExtras)) {
        registerBrowserSubclassExtras(classId, tables);
      }
      // The table's workshop classes (src/lib/classes/workshop-registry.ts).
      registerWorkshopClasses((data.classes ?? []) as WorkshopClass[]);
      // And the pack classes its sheets hold (src/lib/classes/pack-class-registry.ts).
      registerPackClasses((data.packClasses ?? []) as PackClassTable[]);
      // The table's whole list: a feat its DM forgot leaves with it.
      registerBrowserTableFeats(data.feats ?? {}, campaignId, { replace: true });
      // And the standing effects of its workshop features (an older host sends none).
      registerBrowserFeatureEffects(data.featureEffects, campaignId);
      // And their actions, each a card (an older host sends none).
      registerBrowserFeatureActions(data.featureActions, campaignId);
      dispatch({
        type: "snapshot",
        payload: {
          answeredBy,
          campaign: data.campaign,
          prepArc: Boolean(data.prepArc),
          testFight: (data.testFight as CampaignState["testFight"]) ?? null,
          coordination: (data.coordination as CoordinationPhase | null) ?? null,
          tableWait: (data.tableWait as TableWaitView | null) ?? null,
          caps: data.caps ?? capsForRole("player", "ai"),
          me: data.me,
          members: data.members,
          blockedUserIds: data.blockedUserIds ?? [],
          cast: data.cast ?? [],
          sheets: data.sheets,
          messages: data.messages,
          // An older host says nothing of it: everyone reads the table's words.
          storyLanguage: data.storyLanguage ?? { reader: null, cost: "none", languages: [] },
          translating: Object.fromEntries(((data.storyLanguage?.underWay as string[] | undefined) ?? []).map((id) => [id, "working" as const])),
          rolls: data.rolls,
          pendingRolls: data.pendingRolls ?? [],
          auditLog: data.auditLog ?? [],
          clockTurns: data.clockTurns ?? [],
          turnChanges: data.turnChanges ?? [],
          locations: data.locations ?? [],
          chapters: data.chapters ?? [],
          notes: data.notes ?? [],
          characterEvents: data.characterEvents ?? [],
          encounter: data.encounter ?? null,
          itemProposals: data.itemProposals ?? [],
          disputes: data.disputes ?? [],
          beats: data.beats ?? [],
          // The DM's "waiting on you" queue, rebuilt from the transcript: the
          // live events that fed it are never replayed after a reload.
          dmIntents: data.caps?.adjudicates
            ? queuedIntents(data.messages ?? [], (data.beats ?? []).map((beat: { messageId: string }) => beat.messageId))
            : [],
          dmStatus: data.dmStatus ?? "idle",
          dmJob: data.dmJob ?? null,
          utilityCalls: sortCalls(data.utilityCalls ?? []),
          narrationAudio: data.narrationAudio ?? {},
          ambience: data.ambience ?? EMPTY_AMBIENCE,
          // The sky, the character in play, and what a late joiner walks in
          // on: the handout on the table, the X-card pause, the title card.
          // Their events were published before this snapshot, so the stream
          // never replays them; the snapshot is the only way in.
          scene: data.scene ?? null,
          activeSheetId: data.activeSheetId ?? "",
          handout: data.handout ?? null,
          safetyPause: data.safetyPause ?? null,
          tableBreak: data.tableBreak ?? null,
          tableTimer: timerFrom({ timer: data.tableTimer ?? null }),
          curtain: data.curtain ? curtainFrom({ ...data.curtain, down: true }) : null,
          sessionHold: data.sessionHold ?? null,
          storyEnding: data.storyEnding ?? null,
          titleCard: data.titleCard ?? null,
          titleCardQueue: [],
          lastSeq,
        },
      });
      shownRef.current = true;
      return lastSeq;
    } catch {
      // Only a page with nothing to show says the server is out of reach. A
      // refresh after an action that hits a blip keeps the table, as the
      // stream's own probe does: the error page in its place unmounted the
      // lobby or the table, and the voice call with them (issue 1186).
      if (!quiet && !shownRef.current) {
        dispatch({ type: "error", error: "Could not reach the server." });
      }
      return 0;
    }
  }, [campaignId]);
  const refresh = useCallback(() => loadSnapshot(false), [loadSnapshot]);

  // Re-fetches just the caller's visible notes. Suggestion events carry no
  // content (privacy), so clients pull their own filtered list instead.
  const refreshNotes = useMemo(
    () =>
      coalesceRefresh(
        () => fetchBody(`/api/campaigns/${campaignId}/notes`),
        (body) => {
          const data = JSON.parse(body);
          dispatch({ type: "notes", notes: data.notes ?? [] });
        },
        { skipSame: false },
      ),
    [campaignId],
  );

  // Side-chat threads follow the same privacy pattern, one step stricter:
  // the side_activity event is ephemeral and empty, and each member pulls
  // only their own threads.
  const refreshSideChat = useMemo(
    () =>
      coalesceRefresh(
        () => fetchBody(`/api/campaigns/${campaignId}/side-chat`),
        (body) => {
          const data = JSON.parse(body);
          dispatch({ type: "sideThreads", sideThreads: data.threads ?? [] });
        },
        { skipSame: false },
      ),
    [campaignId],
  );

  // The battle map is per-character fogged, so even token positions never
  // ride the shared stream; the ping-and-self-fetch pattern applies. Pings
  // come in bursts (every move, every reveal), so the fetch is coalesced:
  // one in flight, one waiting, and an answer identical to the last one is
  // dropped so the board keeps its view object (coalesce.ts).
  const refreshBattleMap = useMemo(
    () =>
      coalesceRefresh(
        () => fetchBody(`/api/campaigns/${campaignId}/battle-map${boardQuery}`),
        (body) => dispatch({ type: "battleMap", view: JSON.parse(body).view ?? null }),
      ),
    [campaignId, boardQuery],
  );

  // Same pattern for the DM's encounter view: the shared stream is
  // player-safe, so the seat allowed real numbers pulls its own projection.
  const refreshEncounter = useMemo(
    () =>
      coalesceRefresh(
        () => fetchBody(`/api/campaigns/${campaignId}/encounter`),
        (body) => dispatch({ type: "encounter", encounter: JSON.parse(body).encounter ?? null }),
      ),
    [campaignId],
  );

  // A blind or DM-only roll reaches the shared stream with its number
  // stripped, because the stream is one payload for every seat. Whoever is
  // allowed to read it pulls their own copy, the same way the DM pulls their
  // own enemy numbers.
  const refreshRolls = useMemo(
    () =>
      coalesceRefresh(
        () => fetchBody(`/api/campaigns/${campaignId}/rolls`),
        (body) => {
          const data = JSON.parse(body);
          dispatch({ type: "rolls", rolls: data.rolls ?? [] });
        },
        { skipSame: false },
      ),
    [campaignId],
  );

  // DM whispers follow the side-chat privacy pattern: the whisper_activity
  // event is ephemeral and empty; each member pulls only their own rows.
  const refreshWhispers = useMemo(
    () =>
      coalesceRefresh(
        () => fetchBody(`/api/campaigns/${campaignId}/whispers`),
        (body) => {
          const data = JSON.parse(body);
          dispatch({ type: "whispers", whispers: data.whispers ?? [], unread: data.unread ?? 0, inbox: data.inbox ?? [] });
        },
        { skipSame: false },
      ),
    [campaignId],
  );

  // Ask uses the same privacy pattern: ask_activity is contentless and
  // fires only for table-visible asks; each member pulls the rows they may
  // read (their own, plus anything shared with the table).
  const refreshAsks = useMemo(
    () =>
      coalesceRefresh(
        () => fetchBody(`/api/campaigns/${campaignId}/ask`),
        (body) => {
          const data = JSON.parse(body);
          dispatch({ type: "asks", asks: data.asks ?? [] });
        },
        { skipSame: false },
      ),
    [campaignId],
  );

  // World facts follow the same privacy pattern: facts_updated is
  // contentless and each member fetches their own known_by-scoped view.
  const refreshFacts = useMemo(
    () =>
      coalesceRefresh(
        () => fetchBody(`/api/campaigns/${campaignId}/facts`),
        (body) => {
          const data = JSON.parse(body);
          dispatch({ type: "facts", facts: data.facts ?? [] });
        },
        { skipSame: false },
      ),
    [campaignId],
  );

  useEffect(() => {
    let source: EventSource | null = null;
    let cancelled = false;
    let probe: ReturnType<typeof setTimeout> | null = null;
    // True from the first drop until the stream comes back, so the open
    // that follows is known to be a reconnect.
    let dropped = false;
    // A fresh table never inherits the last one's half-streamed draft.
    resetLiveStores();
    dispatch({ type: "streamInterrupted", interrupted: false });
    // The notice that the live connection is interrupted (SessionBanner's
    // StreamInterruptedNotice): told once the stream has stayed down, never
    // for a reconnect that lands in a moment (streamWatchdog.ts).
    const notice = createStreamNotice((interrupted) => dispatch({ type: "streamInterrupted", interrupted }));

    // Everything the stream cannot express or replay: the snapshot, the
    // per-seat pulls, and the fogged map. Used after a rewind and after a
    // reconnect, since the replay caps out and ephemeral pings are gone.
    const resync = () => {
      void refresh();
      void refreshNotes();
      void refreshSideChat();
      void refreshWhispers();
      void refreshAsks();
      void refreshFacts();
      void refreshBattleMap();
    };

    // Asks the snapshot route whether this seat is still welcome: a refused
    // seat shows the page's error state, a network blip keeps the table as
    // it is and lets the stream keep retrying, and a reachable server's
    // snapshot is applied, which keeps the table current while the stream
    // is still on its way back.
    const probeStream = () => {
      if (!cancelled) {
        notice.confirm();
        void loadSnapshot(true);
      }
    };

    // A stream that went quiet without closing is dropped and opened again
    // from the last event this tab applied; the open that follows resyncs
    // like any reconnect (streamWatchdog.ts, issue 73).
    const reopen = () => {
      if (cancelled || !source) {
        return;
      }
      source.close();
      dropped = true;
      openStream(lastSeqRef.current);
    };
    const watchdog = createStreamWatchdog(() => {
      if (!cancelled) {
        reopen();
        notice.suspect();
      }
    });

    const openStream = (fromSeq: number) => {
      const openedSource = new EventSource(`/api/campaigns/${campaignId}/events?lastSeq=${fromSeq}`);
      source = openedSource;
      source.addEventListener("ping", () => watchdog.pinged());
      // Both the browser's EventSource and the apps' fetch-backed one
      // (client src/renderer/game/runtime.ts) dispatch open and error.
      // Set when this open already reloaded everything, so the server's
      // resync that may follow it does not reload it a second time.
      let resyncedOnOpen = false;
      source.addEventListener("open", () => {
        if (cancelled || source !== openedSource) return;
        watchdog.heard();
        if (probe !== null) {
          clearTimeout(probe);
          probe = null;
        }
        if (dropped) {
          dropped = false;
          notice.restored();
          resyncedOnOpen = true;
          resync();
        }
      });
      // The server skipped the replay (this tab was too far behind, or its
      // cursor was no cursor) and the snapshot is the way back in.
      source.addEventListener("resync", () => {
        watchdog.heard();
        if (resyncedOnOpen) {
          resyncedOnOpen = false;
          return;
        }
        resync();
      });
      source.addEventListener("error", () => {
        if (cancelled || source !== openedSource) return;
        dropped = true;
        // CLOSED means the browser gave up for good (a 401, 403 or 404, or
        // a reply that was not an event stream) and will not retry. The
        // apps' stream never reports CLOSED and backs off forever instead,
        // so one still down after a while is probed the same way.
        if (source?.readyState === EventSource.CLOSED) {
          probeStream();
          return;
        }
        if (probe === null) {
          probe = setTimeout(() => {
            probe = null;
            if (source?.readyState !== EventSource.OPEN) {
              probeStream();
            }
          }, STREAM_PROBE_MS);
        }
      });
      const handle = (eventType: string) => (event: MessageEvent) => {
        watchdog.heard();
        try {
          const payload = JSON.parse(event.data);
          // Ephemeral events carry no SSE id, but the browser's lastEventId
          // persists from the previous id-bearing event, so trusting it here
          // would make the seq guard drop every ephemeral event.
          const seq =
            EPHEMERAL_EVENT_SET.has(eventType) || !event.lastEventId
              ? null
              : Number(event.lastEventId);
          // The two values that tick fastest go to the live store, read by
          // the draft bubble and the voice dock alone (liveStore.ts).
          if (eventType === "dm_delta") {
            appendDmDraft(String(payload.text ?? ""), payload.lines, payload.rolls);
          } else if (eventType === "dm_draft_reset") {
            replaceDmDraft(String(payload.text ?? ""));
          } else if (eventType === "dm_draft_seq") {
            setDmDraftSeq(typeof payload.seq === "number" ? payload.seq : null);
          } else if (eventType === "message_added" && endsDmTurn(payload.message as CampaignMessage)) {
            landDmDraft((payload.message as CampaignMessage).id);
          } else if (eventType === "message_updated" || eventType === "message_translated") {
            announcePassageRedraw();
          }
          dispatch({ type: "event", eventType, seq, payload });
          // A control outside this state that follows the GM's turns (the
          // test fight's turn trace) hears them here.
          if (eventType === "dm_status") {
            announceDmStatus(campaignId, payload.state);
          }
          if (eventType === "note_suggested") {
            void refreshNotes();
          }
          // The recap reader, the Sessions list and the between-sessions
          // card hear their own events (session-recaps-client.ts).
          if (eventType === "session_recap_updated" || eventType === "session_recap_progress" || eventType === "session_recap_discord") {
            announceRecapEvent(campaignId, eventType, payload);
            if (eventType === "session_recap_updated") void refreshNotes();
          }
          // A rewind, imported prep (a dozen tables at once), or a change in
          // who holds authority: everything again from the snapshot endpoint.
          if (reloadsSnapshot(eventType, payload, capsRef.current)) {
            resync();
          }
          if (eventType === "side_activity") {
            void refreshSideChat();
          }
          if (eventType === "whisper_activity") {
            void refreshWhispers();
          }
          if (eventType === "ask_activity") {
            void refreshAsks();
          }
          if (eventType === "facts_updated") {
            void refreshFacts();
          }
          if (refreshesBattleMap(eventType, boardUpRef.current)) {
            void refreshBattleMap();
          }

          if (eventType === "map_ping") {
            const ping = payload as unknown as MapPing;
            if (typeof ping?.x === "number" && typeof ping?.y === "number") {
              dispatch({ type: "mapPing", ping });
            }
          }
          if (refreshesEncounter(eventType, capsRef.current.enemyNumbers)) {
            void refreshEncounter();
          }
          if (
            eventType === "roll_result" &&
            (payload.roll as { hidden?: boolean } | undefined)?.hidden &&
            (capsRef.current.adjudicates || capsRef.current.steersStory)
          ) {
            void refreshRolls();
          }
        } catch {
          // malformed event; ignore
        }
      };
      for (const type of [...PERSISTED_EVENTS, ...EPHEMERAL_EVENTS]) {
        source.addEventListener(type, handle(type));
      }
    };

    refresh().then((lastSeq) => {
      if (cancelled) {
        return;
      }
      void refreshSideChat();
      void refreshWhispers();
      void refreshAsks();
      void refreshFacts();
      void refreshBattleMap();
      openStream(lastSeq);
    });

    // Checked on a timer, and at once when the page comes back to the front
    // or back online: a laptop that slept is the commonest dead stream, and a
    // background tab's timer may only fire once a minute.
    const checkStream = () =>
      watchdog.check(source !== null && source.readyState !== EventSource.CLOSED);
    const onVisible = () => {
      if (!document.hidden) {
        checkStream();
      }
    };
    // A page restored from the back-forward cache had its stream closed
    // under it, with no error to say so.
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        reopen();
      }
    };
    const watch = setInterval(checkStream, 10_000);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", checkStream);
    window.addEventListener("pageshow", onPageShow);

    return () => {
      cancelled = true;
      notice.cancel();
      if (probe !== null) {
        clearTimeout(probe);
      }
      clearInterval(watch);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", checkStream);
      window.removeEventListener("pageshow", onPageShow);
      source?.close();
    };
  }, [
    campaignId,
    loadSnapshot,
    refresh,
    refreshNotes,
    refreshSideChat,
    refreshWhispers,
    refreshAsks,
    refreshFacts,
    refreshBattleMap,
    refreshEncounter,
    refreshRolls,
  ]);

  // A finished fight's board goes once its effects have played.
  const boardHeld = Boolean(state.heldBoard);
  const fxLeft = state.fx.length;
  useEffect(() => {
    if (!boardHeld) {
      return;
    }
    const timer = setTimeout(() => dispatch({ type: "boardReleased" }), farewellWait(fxLeft));
    return () => clearTimeout(timer);
  }, [boardHeld, fxLeft]);

  const markFxPlayed = useCallback((ids: string[]) => dispatch({ type: "fxPlayed", ids }), []);
  const markTitleCardShown = useCallback(
    (id: string) => dispatch({ type: "titleCardShown", id }),
    [],
  );
  const markScareDone = useCallback((id: string) => dispatch({ type: "scareDone", id }), []);
  const markCameraDone = useCallback(() => dispatch({ type: "cameraDone" }), []);
  const dismissClockNotice = useCallback((clockId: string) => dispatch({ type: "clockNoticeDone", clockId }), []);
  const addOlderMessages = useCallback((messages: CampaignMessage[]) => dispatch({ type: "olderMessages", messages }), []);
  // A sting this client decided to play (your-turn chime); goes through the
  // same channel as the server's so volume and muting apply.
  const playSting = useCallback((cue: string) => dispatch({ type: "sting", cue }), []);

  return {
    state,
    markFxPlayed,
    markTitleCardShown,
    markScareDone,
    markCameraDone,
    dismissClockNotice,
    addOlderMessages,
    playSting,
    refresh,
    refreshNotes,
    refreshSideChat,
    refreshWhispers,
    refreshAsks,
    refreshFacts,
    refreshBattleMap,
    refreshEncounter,
  };
}
