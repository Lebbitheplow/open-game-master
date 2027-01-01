import { currentScene } from "@/lib/dm/sky";
import { z } from "zod";
import { capsFor, isErrorResponse, isLead, requireMember } from "@/lib/campaign-api";
import { ADVENTURE_BEGINS_NOTE, CAMPAIGN_DESCRIPTION_MAX, CAMPAIGN_DIFFICULTIES } from "@/lib/campaign-types";
import { deleteCampaignWithFiles } from "@/lib/campaign-deletion";
import { requestT, storyReaderOf } from "@/lib/request-locale";
import { storyLocaleFor } from "@/lib/story-language-logic";
import { noteStoryReader, storyLanguages, storyTranslationOf, translateRecent, translationsUnderWay, withTranslations } from "@/lib/dm/story-translation";
import {
  allocateSeq,
  campaignSeats,
  latestSeq,
  listMembers,
  publicCampaign,
  setCampaignStatus,
  updateCampaignInfo,
} from "@/lib/db/campaigns";
import { ensureOpenChapter, listChaptersForSnapshot } from "@/lib/db/chapters";
import { castForSeat } from "@/lib/dm/cast";
import { currentCoordination } from "@/lib/dm/coordination";
import { currentTableWait } from "@/lib/dm/table-wait";
import { tableAmbience } from "@/lib/dm/ambience-tools";
import { captureBoundarySnapshot } from "@/lib/db/snapshots";
import { listRecentCampaignEvents } from "@/lib/db/character-events";
import { libraryRolesFor } from "@/lib/db/characters";
import { activePublicEncounter } from "@/lib/db/encounter-view";
import { listNotesVisibleTo } from "@/lib/db/notes";
import { listOpenPendingRolls, publicPendingRoll } from "@/lib/db/dm-turns";
import { listDmBeats } from "@/lib/db/dm-beats";
import { listOpenItemProposals } from "@/lib/db/item-proposals";
import { offerVisibleTo } from "@/lib/dm/proposal-view";
import { listOpenDisputes, publicDispute } from "@/lib/db/disputes";
import { publicItemProposal } from "@/lib/dm/proposal-intercept";
import { placesShownToPlayers } from "@/lib/overworld/place-visibility";
import { listLocations } from "@/lib/db/locations";
import { listRecentAuditChanges } from "@/lib/db/sheet-audit";
import { listLiveClockTurns } from "@/lib/db/clock-moves";
import { listTurnChangeViews } from "@/lib/db/turn-rows";
import { insertCampaignMessage, listRecentMessages } from "@/lib/db/messages";
import { listRollsVisibleTo } from "@/lib/db/rolls";
import { hiddenFromSeat, withHeard } from "@/lib/table-delivery";
import { getSheetForUser, listSheets } from "@/lib/db/sheets";
import { speciesAtTable } from "@/lib/characters/species-rules";
import { subclassExtrasAtTable } from "@/lib/db/subclass-extras";
import { packClassTables } from "@/lib/classes/pack-class-registry";
import { tableFeatsFrom } from "@/lib/db/table-feats";
import { tableFeatureActionsFrom, tableFeatureEffectsFrom } from "@/lib/db/table-uses";
import { getDatabase } from "@/lib/db/core";
import { campaignThemeLook } from "@/lib/db/custom-themes";
import { tellPrologue } from "@/lib/dm/prologue";
import { prepareSceneNotes } from "@/lib/dm/scene-notes";
import { requestDmTurn } from "@/lib/dm/loop";
import { openPreStoryTies } from "@/lib/dm/known-before";
import { hasHumanDm, isPrimaryDm, lobbyBlocker, narratorIsAi } from "@/lib/dm/viewer";
import { auditEntryForViewer, sheetForViewer } from "@/lib/dm/sheet-view";
import { enqueueDmJob, runningDmJob } from "@/lib/dm/queue";
import { runStorySetup } from "@/lib/dm/setup";
import { generateStoryArc } from "@/lib/dm/arc";
import { getDmStatus } from "@/lib/dm/status";
import { listUtilityCalls } from "@/lib/dm/call-tracker";
import { listBlockedUserIds } from "@/lib/db/moderation";
import { xCardRaised } from "@/lib/dm/safety";
import { tableBreakOn } from "@/lib/dm/table-break";
import { tableTimerOn } from "@/lib/dm/table-timer";
import { curtainOn } from "@/lib/dm/table-curtain";
import { sessionHoldOn } from "@/lib/dm/session-hold";
import { storyEndingOn } from "@/lib/dm/story-ending";
import { endCampaign } from "@/lib/dm/campaign-end";
import { latestEventOfType, publishPersisted, publishWithSeq } from "@/lib/events";
import type { HandoutShown, TitleCard } from "@/lib/scene/state";
import { narrationAudioFor } from "@/lib/tts";
import { tableAuthors, workshopClassesFor } from "@/lib/db/homebrew";
import { testFightSource } from "@/lib/db/test-fights";
import { isPlaytest } from "@/lib/workshop/kind";
import { translate } from "@/lib/messages-logic";
import { requestField, requestProblem } from "@/lib/schemas/request-problem-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The server's answers read in English, the dictionary's source: a request
// carries no locale, and the client shows these lines beside its own.
const en = (key: string, vars?: Record<string, string | number>) => translate("en", key, vars);

// The handout on the table right now: the newest one shown, unless a later
// dismissal named it (or "*", which takes down whatever is up). Both live
// only as persisted events (src/lib/dm/scene-state.ts), so the snapshot
// reads them back from the log rather than keeping a second copy.
function handoutOnTable(campaignId: string): HandoutShown | null {
  const shown = latestEventOfType(campaignId, ["handout_shown"]);
  if (!shown) {
    return null;
  }
  const handout = shown.payload as HandoutShown;
  const dismissed = latestEventOfType(campaignId, ["handout_dismissed"]);
  const dismissedId = (dismissed?.payload as { id?: string } | null)?.id;
  const takenDown =
    dismissed !== null &&
    dismissed.seq > shown.seq &&
    (dismissedId === "*" || dismissedId === handout.id);
  return takenDown ? null : handout;
}

// The X-card pause, if the table is under one. The DM queue's gate is the
// truth of whether play is paused; the event only supplies when it began.
function safetyPauseOnTable(campaignId: string): { at: number; reason: "x_card" } | null {
  if (!xCardRaised(campaignId)) {
    return null;
  }
  const raised = latestEventOfType(campaignId, ["x_card"]);
  const at = Number((raised?.payload as { at?: number } | null)?.at);
  return { at: Number.isFinite(at) ? at : Date.now(), reason: "x_card" };
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }

  const { campaign, user } = context;
  const caps = capsFor(context);
  const sheets = listSheets(campaignId);
  // Their own characters, for the rolls only they and the DM may read.
  const ownedCharacterIds = sheets
    .filter((sheet) => sheet.userId === user.id)
    .map((sheet) => sheet.id);
  // The role each seated copy's library row is filed under: a player sheet
  // whose row says companion came in through the wrong door (issue 192),
  // and the party panel offers whoever runs the story the repair for it.
  const libraryRoles = libraryRolesFor(sheets.map((sheet) => sheet.libraryCharacterId ?? ""));
  // The language this seat reads the story in, as the request itself says
  // it; remembered for the member, so what is told next is translated for
  // them as it comes (src/lib/dm/story-translation.ts). A request that says
  // nothing of it (a connected agent's) reads the table's words and leaves
  // what the player's own screen said alone.
  const reader = storyReaderOf(request);
  if (reader) {
    noteStoryReader(campaign, user.id, reader);
  }
  const storyLocale = storyLocaleFor(reader, campaign.gameSettings.tableLanguage);
  const translation = storyTranslationOf(campaign);
  if (storyLocale && translation.active) {
    translateRecent(campaignId, [storyLocale], user.id);
  }
  const messages = withTranslations(
    withHeard(campaignId, { sheetIds: ownedCharacterIds, every: caps.secretStory, fullMap: caps.fullMap }, listRecentMessages(campaignId, 100)),
    storyLocale,
  );
  // The table's record: the lists the stream sends an event at a time, in
  // which a creature the GM keeps off the board is "someone unseen"
  // (src/lib/table-delivery.ts NAMING_TYPES). They take the same replacement
  // here, at one place, or a reload names what the live table kept back. A
  // list that can name a creature in a fight joins them. The rest of the
  // snapshot does not pass through it: a sheet, a note and the campaign's
  // own words are a seat's to edit and send back, and must come as written.
  const record = hiddenFromSeat(campaignId, caps.fullMap, {
    messages,
    // Blind and DM-only rolls are redacted or dropped here, not in the UI;
    // a player's snapshot must never carry a number they are not meant to
    // have (src/lib/dm/viewer.ts).
    rolls: listRollsVisibleTo(campaignId, caps, ownedCharacterIds, 20),
    pendingRolls: listOpenPendingRolls(campaignId).map(publicPendingRoll),
    // A correction of someone's notes is listed without them, as their sheet
    // is (src/lib/dm/sheet-view.ts).
    // The newest fifty changes; the rounds' time-only ticks among them ride
    // along without taking a change's place (issue #622).
    auditLog: listRecentAuditChanges(campaignId, 50).map((entry) =>
      auditEntryForViewer(entry, campaignSeats(campaign), user.id, ownedCharacterIds),
    ),
    encounter: activePublicEncounter(campaignId, { enemyNumbers: caps.enemyNumbers }),
  });
  return Response.json({
    campaign: { ...publicCampaign(campaign), customTheme: campaignThemeLook(campaign) },
    // A test fight's workshop (issue 553), for its way back there; null at
    // every other table.
    testFight: isPlaytest(campaign) ? testFightSource(campaign.id) : null,
    // Whether the table already holds a story arc that AI Story Setup has
    // not yet built on (a Workshop Storyboard brought in before the start,
    // issue 249). Told to whoever steers the story, who is warned by it;
    // the arc itself never leaves the server.
    prepArc: caps.steersStory && campaign.status === "lobby" && Boolean(campaign.storyArc) && !campaign.dmOutline,
    // isAdmin: the server's admin is offered what only an admin can do at
    // the table (Report a problem in Help, installing the sound library).
    me: { id: user.id, username: user.username, avatar: user.avatar, isAdmin: Boolean(user.isAdmin) },
    // The plan the party is coordinating, when it is (issue 254).
    coordination: currentCoordination(campaignId),
    // Who the DM is waiting on before its next turn, at a table that waits
    // for everyone (src/lib/dm/table-wait.ts); null when it is not waiting.
    tableWait: currentTableWait(campaignId),
    members: listMembers(campaignId),
    // Names and faces of the cast, for the transcript's speech lines and
    // the composer's @ menu: the people the table knows, or the whole cast,
    // each marked, for the seats that read it in the GM's people panel
    // (src/lib/dm/cast.ts, issue 650).
    cast: castForSeat(campaignId, caps.secretStory),
    // Players this user has blocked; their table messages fold away.
    blockedUserIds: listBlockedUserIds(user.id),
    // A player's notes are theirs: every other seat but the DM's is sent
    // the sheet without them (src/lib/dm/sheet-view.ts).
    sheets: sheets.map((sheet) => ({
      ...sheetForViewer(sheet, campaignSeats(campaign), user.id),
      libraryRole: sheet.libraryCharacterId ? libraryRoles.get(sheet.libraryCharacterId) : undefined,
    })),
    // The pack and workshop species at the table, read by id in the browser
    // as on the server (size, Dwarven Toughness; src/lib/srd/race-id.ts).
    species: speciesAtTable(sheets.map((sheet) => sheet.race)),
    // The workshop and pack subclasses its sheets hold: their feature text
    // and always-prepared spells, read in the browser as on the server.
    subclasses: subclassExtrasAtTable(campaignId, sheets),
    // The table's workshop classes, read in the browser as on the server: a
    // sheet holding one, and the level-up dialog's multiclass list.
    classes: workshopClassesFor(tableAuthors(campaignId)),
    // The pack classes its sheets hold (a Mechanist): their features by
    // level and their words (src/lib/classes/pack-class-registry.ts).
    packClasses: packClassTables(sheets.flatMap((sheet) => [sheet.class, ...(sheet.classes ?? []).map((entry) => entry.id)])),
    // The table's workshop feats: what each runs as, and its text.
    feats: Object.fromEntries(tableFeatsFrom(getDatabase(), campaignId)),
    // And the standing effects of its workshop features and feats, so the
    // sheet's AC, saves and defences add up in the browser as on the server
    // (src/lib/srd/workshop-effects.ts).
    featureEffects: Object.fromEntries(tableFeatureEffectsFrom(getDatabase(), campaignId)),
    // And their actions, each a Hand card (src/lib/srd/workshop-actions.ts).
    featureActions: Object.fromEntries(tableFeatureActionsFrom(getDatabase(), campaignId)),
    // The character this user is playing when they have several (11.3).
    activeSheetId: getSheetForUser(campaignId, user.id)?.id ?? "",
    messages: record.messages,
    // What the transcript needs to show each message in this reader's
    // language, and, for whoever steers the story, the other languages read
    // at the table: what their switch for a paid model is shown for.
    storyLanguage: {
      reader,
      cost: translation.cost,
      underWay: translation.active ? translationsUnderWay(campaignId, storyLocale) : [],
      languages: caps.steersStory ? storyLanguages(campaignId, campaign.gameSettings.tableLanguage) : [],
    },
    rolls: record.rolls,
    pendingRolls: record.pendingRolls,
    auditLog: record.auditLog,
    // A place hidden until the party gets there is the story's alone
    // (src/lib/overworld/place-visibility.ts).
    locations: caps.secretStory ? listLocations(campaignId) : placesShownToPlayers(listLocations(campaignId)),
    chapters: listChaptersForSnapshot(campaignId),
    notes: listNotesVisibleTo(campaignId, user.id, caps.steersStory),
    characterEvents: listRecentCampaignEvents(campaignId, 30),
    // The turns whose time the event log can still put back (issue #622);
    // an app reading an older host gets none and keeps its old rule.
    clockTurns: listLiveClockTurns(campaignId),
    // What else those turns kept for their revert (issue 685): the fight and
    // the board, a prepared event, a test die, a card. An older host sends
    // none.
    turnChanges: listTurnChangeViews(campaignId),
    encounter: record.encounter,
    // An owner-only offer (a pact's approach, issue 503) only to its player
    // and the storyteller.
    itemProposals: listOpenItemProposals(campaignId)
      .filter((proposal) => offerVisibleTo(proposal, user.id, caps))
      .map(publicItemProposal),
    disputes: listOpenDisputes(campaignId).map(publicDispute),
    // Story the DM has written down. A DM tool, so only the DM seat is
    // served the list; the text itself is public either way, because a beat
    // is published as an ordinary DM passage (src/lib/dm/beats.ts).
    beats: caps.adjudicates ? listDmBeats(campaignId, 20) : [],
    latestSeq: latestSeq(campaignId),
    // Which messages already have narration on disk, so read-aloud plays them
    // straight from a fresh load instead of rendering a second take.
    narrationAudio: narrationAudioFor(campaignId, messages.map((message) => message.id)),
    // What is playing. The ambience_changed event keeps it live from here;
    // without the snapshot a reload mid-scene would sit in silence until the
    // next place or fight changed it.
    ambience: tableAmbience(campaign),
    // The sky over the table: hour and weather, so the board and the scene
    // art are lit right from a fresh load (src/lib/dm/sky.ts).
    scene: currentScene(campaign),
    // What a late joiner walks in on. These are persisted as events, but a
    // fresh load opens its stream at latestSeq, so nothing earlier is ever
    // replayed to it; the snapshot is the only way in. The title card
    // carries its own stamp and the overlay skips one older than a minute.
    handout: handoutOnTable(campaignId),
    safetyPause: safetyPauseOnTable(campaignId),
    // A table break: who paused and since when (src/lib/dm/table-break.ts).
    tableBreak: tableBreakOn(campaignId),
    // The GM's table timer and standby screen (src/lib/dm/table-timer.ts,
    // table-curtain.ts): published before this snapshot, so it is their way in.
    tableTimer: tableTimerOn(campaignId),
    curtain: curtainOn(campaignId),
    // Between sessions: which one ended, when and by whom
    // (src/lib/dm/session-hold.ts); null while the table plays.
    sessionHold: sessionHoldOn(campaignId),
    // The story has reached its end and its lead is asked whether it stops
    // here or goes on (src/lib/dm/story-ending.ts): the lead's alone.
    storyEnding: isLead(context) ? storyEndingOn(campaign) : null,
    titleCard: (latestEventOfType(campaignId, ["title_card"])?.payload as TitleCard | null) ?? null,
    // What this seat may see and do, so the client never re-derives it from
    // ids and never shows a control the server would refuse.
    caps,
    // In-memory status so a reload mid-turn still shows the DM at work.
    dmStatus: getDmStatus(campaignId),
    // And the step it is on, for the status line's stage and the lead's Stop.
    dmJob: runningDmJob(campaignId),
    // Same reason, for background work: utility_calls is ephemeral, so a
    // client that reloads mid-compaction would otherwise see an empty strip.
    utilityCalls: listUtilityCalls(campaignId),
  });
}

const patchSchema = z.object({
  status: z.enum(["active", "ended"]).optional(),
  title: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(CAMPAIGN_DESCRIPTION_MAX).optional(),
  theme: z.string().trim().max(120).optional(),
  maxPlayers: z.number().int().min(1).max(8).optional(),
  startingLevel: z.number().int().min(1).max(20).optional(),
  difficulty: z.enum(CAMPAIGN_DIFFICULTIES).optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  // The refusals read the asker's language; the settings page shows them raw.
  const t = requestT(request);
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }

  const { campaign, user } = context;

  const raw = await request.json().catch(() => ({}));
  const parsed = patchSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: requestProblem(parsed.error, raw, t, "Invalid update."), ...requestField(parsed.error) }, { status: 400 });
  }

  const { status: nextStatus, ...info } = parsed.data;
  const infoKeys = Object.keys(info) as Array<keyof typeof info>;

  // Campaign info edits: party lead only, any time before the campaign
  // ends. The DM prompt reads title/theme/difficulty/description fresh each
  // turn, so mid-game changes steer the very next narration; startingLevel
  // only seeds sheets for future joiners.
  if (infoKeys.length) {
    if (!isLead(context)) {
      return Response.json({ error: t("Only the party lead can edit the campaign.") }, { status: 403 });
    }
    if (campaign.status === "ended") {
      return Response.json({ error: "The campaign has ended." }, { status: 400 });
    }
    if (info.maxPlayers !== undefined && info.maxPlayers < listMembers(campaignId).length) {
      return Response.json(
        { error: "Max players cannot drop below the current party size." },
        { status: 400 },
      );
    }
    updateCampaignInfo(campaignId, info);
    publishPersisted(campaignId, "campaign_updated", info);
    if (!nextStatus) {
      return Response.json({ ok: true, ...info });
    }
  }

  if (!nextStatus) {
    return Response.json({ error: "Invalid update." }, { status: 400 });
  }
  // The owner, or the person in the DM seat: a DM who was handed a table they
  // do not own still has to be able to open it (the lobby's Begin button asks
  // the same two, LobbyActions.tsx).
  const seats = campaignSeats(campaign);
  if (campaign.ownerUserId !== user.id && !isPrimaryDm(seats, user.id)) {
    return Response.json({ error: "Only the campaign owner or the GM can do that." }, { status: 403 });
  }
  if (nextStatus === "active") {
    if (campaign.status !== "lobby") {
      return Response.json({ error: "Campaign has already started." }, { status: 400 });
    }
    // One rule, shared with the lobby's Begin button (lobbyBlocker in
    // src/lib/dm/viewer.ts), so this route never refuses a start the UI just
    // offered. Asking seat by seat also closes a hole the old sheet count
    // had: a companion's sheet made up the numbers for a player who had none.
    const lobbySheets = listSheets(campaignId);
    const blocker = lobbyBlocker(
      en,
      seats,
      listMembers(campaignId).map((member) => ({
        userId: member.userId,
        ready: member.ready,
        hasSheet: lobbySheets.some((sheet) => sheet.userId === member.userId),
      })),
    );
    if (blocker) {
      return Response.json({ error: blocker }, { status: 400 });
    }
  }

  // Campaign over: every seat flips to ended and each sheet's progress goes
  // home to its library character (src/lib/dm/campaign-end.ts).
  if (nextStatus === "ended") {
    endCampaign(campaignId);
  } else {
    setCampaignStatus(campaignId, nextStatus);
    publishPersisted(campaignId, "campaign_updated", { status: nextStatus });
  }

  // Kick off the adventure: a table note the DM answers with the opening
  // scene, introducing the party and the premise. When AI story setup is on,
  // the setup pass runs first on the same queue (it writes the premise and
  // the DM's secret outline before the kickoff narration reads them).
  if (nextStatus === "active") {
    // With a person in the DM seat there is nothing to prompt: the kickoff
    // note is addressed to the table, and the opening scene is theirs to
    // write. The AI's premise pass and story-arc planner are skipped too,
    // because a human DM's plan lives in their own notes, not in an outline
    // the server invented.
    const humanDm = hasHumanDm(campaignSeats(campaign));
    // The people the party already knows (issue 731) are met and open their
    // bonds now, before the opening narration reads them and before chapter
    // 1's rewind point is taken.
    openPreStoryTies(campaign);
    const seq = allocateSeq(campaignId);
    const message = insertCampaignMessage({
      campaignId,
      seq,
      authorType: "system",
      glyph: "cue-bell",
      // The AI's instruction for the opening is the prompt's, not the
      // table's (OPENING_SCENE_CUE in src/lib/dm/prompt.ts).
      content: humanDm ? `${ADVENTURE_BEGINS_NOTE} The Game Master opens the scene.` : ADVENTURE_BEGINS_NOTE,
    });
    publishWithSeq(campaignId, seq, "message_added", { message });
    // An assisted table asked for this in the wizard ("the AI fills this in
    // if left blank"), so the premise pass runs for it as well; only a fully
    // human table never gets one. The arc below stays the AI table's alone.
    const seed = { premise: "" };
    if (narratorIsAi(campaign.gameSettings.dmMode) && campaign.gameSettings.aiStorySetup) {
      enqueueDmJob(campaignId, async () => {
        seed.premise = await runStorySetup(campaignId);
      });
    }
    // Every AI-run campaign gets a structured story arc built from the
    // premise (whether the table wrote it or the setup pass just did); the
    // kickoff narration behind it on the queue already steers by the arc.
    if (!humanDm) {
      // Read while the story is planned, which takes minutes.
      enqueueDmJob(campaignId, () => tellPrologue(campaignId, seed));
      enqueueDmJob(campaignId, () => generateStoryArc(campaignId));
      // The opening is the one scene no turn comes before.
      enqueueDmJob(campaignId, () => prepareSceneNotes(campaignId));
    }
    // Chapter 1's rewind point: the settled pre-adventure world (setup and
    // arc done, opening narration not yet written).
    enqueueDmJob(campaignId, async () => {
      ensureOpenChapter(campaignId);
      captureBoundarySnapshot(campaignId, 1, latestSeq(campaignId));
    });
    // requestDmTurn guards human-DM tables itself (src/lib/dm/loop.ts), so
    // the kickoff request is unconditional here like everywhere else.
    requestDmTurn(campaignId);
  }

  return Response.json({ ok: true, status: nextStatus });
}

// Deletes the campaign and everything under it. Rows cascade via foreign
// keys; the pictures only this table used and its narration audio go with
// them (src/lib/campaign-deletion.ts).
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }

  const { campaign, user } = context;
  if (campaign.ownerUserId !== user.id) {
    return Response.json({ error: "Only the campaign owner can delete it." }, { status: 403 });
  }

  deleteCampaignWithFiles(campaignId);
  return Response.json({ ok: true });
}
