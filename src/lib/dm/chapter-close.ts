import { describeInstant } from "@/lib/dm/calendar";
import { listFactions } from "@/lib/db/factions";
import { recordFactionReview } from "@/lib/dm/faction-attention";
import { advanceFactionGoals } from "@/lib/dm/faction-logic";
import { shiftFactionPower } from "@/lib/dm/faction-tools";
import { campaignSeats, getCampaignById, latestSeq, allocateSeq, type Campaign } from "@/lib/db/campaigns";
import { closeChapterRow, ensureOpenChapter, type Chapter } from "@/lib/db/chapters";
import { insertCampaignMessage, listMessagesInSeqRange, listRecentMessages } from "@/lib/db/messages";
import { publishPersisted, publishWithSeq } from "@/lib/events";
import {
  beatCountsToward,
  closeHold,
  holdStands,
  newestRound,
  shouldCloseChapter,
  shouldJudgeBeat,
  type TableMoment,
} from "@/lib/dm/chapter-logic";
import { getActiveEncounter, getLastFightEndTime } from "@/lib/db/encounters";
import { listOpenPendingRolls } from "@/lib/db/dm-turns";
import { getClock } from "@/lib/db/clock";
import { sceneCutDue } from "@/lib/dm/party-split";
import { askEndingWhenDue } from "@/lib/dm/story-ending";
import { advanceNpcAgency } from "@/lib/dm/npc-agency";
import { advanceRelationships } from "@/lib/dm/relationship-tick";
import { captureBoundarySnapshot } from "@/lib/db/snapshots";
import { actRecapFor, actTitle, arcExhausted, currentAct, sagaIndexOf, storyComplete } from "@/lib/dm/arc-logic";
import { fallenPlannedBosses, planExhaustedArc, publishActEndCard } from "@/lib/dm/arc";
import { judgeBeatCompleted } from "@/lib/dm/beat-judge";
import { exchangesIn } from "@/lib/dm/story-evidence-logic";
import { awaitingAnswer } from "@/lib/dm/story-evidence";
import { currentCoordination } from "@/lib/dm/coordination";
import { moveAwaitsTurn, OOC_PREFIX } from "@/lib/dm/ooc-question";
import { holdsBack } from "@/lib/dm/story-words";
import { listRollsSince } from "@/lib/db/rolls";
import { rollSkill } from "@/lib/roll-parts";
import { activeBeat } from "@/lib/dm/waypoint-logic";
import { closeBeatsTickedOut, judgeWaypoints } from "@/lib/dm/waypoint-tick";
import { hasHumanDm, narratorIsAi } from "@/lib/dm/viewer";
import { chapterDivider, chapterPlay, publishChapterCard, startChapterUpkeep } from "@/lib/dm/chapter-upkeep";
import { listSheets } from "@/lib/db/sheets";
import { milestoneXp } from "@/lib/srd/encounter-math";
import { XP_THRESHOLDS } from "@/lib/srd";
import { applyDmMutation } from "@/lib/dm/mutations";
import { earnsExperience } from "@/lib/dm/story-xp-logic";

// Chapter-close milestone XP: each surviving character gains a slice of the
// XP gap toward their next level.
function awardChapterMilestoneXp(campaignId: string, chapterIndex: number) {
  const campaign = getCampaignById(campaignId);
  if (!campaign) {
    return;
  }
  const sheets = listSheets(campaignId).filter((sheet) => earnsExperience(sheet) && !sheet.deathSaves?.dead);
  if (!sheets.length) {
    return;
  }
  const sheetsById = new Map(sheets.map((sheet) => [sheet.id, sheet]));
  // Per-character amounts differ by level, so award one call per level tier.
  const byAmount = new Map<number, string[]>();
  for (const sheet of sheets) {
    const amount = milestoneXp(sheet.level, XP_THRESHOLDS);
    if (amount > 0) {
      byAmount.set(amount, [...(byAmount.get(amount) ?? []), sheet.id]);
    }
  }
  for (const [amount, characterIds] of byAmount) {
    applyDmMutation(
      campaign,
      "",
      "award_xp",
      JSON.stringify({
        characterIds,
        amount,
        reason: `chapter ${chapterIndex} milestone`,
      }),
      sheets,
      sheetsById,
    );
  }
}

// Chapter closing: when the DM reports a finished story-arc beat (the
// complete_beat tool) past a small floor, or at a hard size cap, the open
// chapter is sealed and the next chapter opens; its AI-written title,
// summary and highlights, and the arc's refresh, follow behind play
// (chapter-upkeep.ts). The rolling story_summary restarts at the
// boundary; closed history is owned by the chapter summaries injected into
// GAME STATE. Pacing therefore follows the story: exploration, shopping,
// and downtime can run as long as the table likes without spending a
// chapter, because none of it finishes a beat.

// Floor under the beat signal, not a target: a beat wrapped up in a few
// exchanges keeps the chapter open until there is enough to summarize.
// Sixteen lines is eight exchanges (playLength below: a round of four
// players and the reply to it is one), the least that reads as a chapter
// with a title card and three to six highlights; the old floor of eight
// let a chapter close on a single arrival scene (issue #31).
const CHAPTER_MIN = Number(process.env.DM_CHAPTER_MIN || 16);
// Completed beats required before a chapter may close (below the cap). Two
// by default, so a chapter reads as a real episode of the saga rather than
// one scene, and the campaign-spanning arc stretches across many chapters.
const CHAPTER_BEATS = Math.max(1, Number(process.env.DM_CHAPTER_BEATS || 2));
// Messages that must separate two beats for both to count toward the
// chapter (chapter-logic.ts beatCountsToward). Adjacent arc beats often
// share a place or a person, so without this the party's arrival somewhere
// landed two beats in two replies and the chapter closed on the spot.
const BEAT_SPACING = Math.max(0, Number(process.env.DM_BEAT_SPACING || 8));
// How many messages may pass between beat-judge checks. The judge only runs
// once a chapter is already past the floor (so it could actually close),
// which keeps it to roughly one small call every few turns.
const JUDGE_EVERY = Number(process.env.DM_BEAT_JUDGE_EVERY || 6);

// Per-campaign pacing memory for the open chapter. Finished beats are
// STICKY counts for the chapter they happened in: without this a beat
// completed below the floor (a beat the party wrapped up in three
// exchanges) would be thrown away as a close trigger and the chapter would
// wait for the NEXT beat, drifting the chapter index out of step with the
// story. lastBeatSeq is where the arc last advanced (tool or judge), so the
// spacing rule and the judge's reading window both start after it. In
// memory rather than columns: losing it to a restart only means the chapter
// closes on a later beat or the hard cap, never a wrong close. bossFell is
// set once a boss the plan was saving for a later act has died in this
// chapter (see maybeCloseChapter).
type ChapterPacing = { beats: number; lastBeatSeq: number | null; lastJudgedAt: number; bossFell: boolean };
declare global {
  var __odmChapterPacing: Map<string, ChapterPacing> | undefined;
}
const pacingByCampaign = (globalThis.__odmChapterPacing ??= new Map<string, ChapterPacing>());
function pacingFor(campaignId: string): ChapterPacing {
  let pacing = pacingByCampaign.get(campaignId);
  if (!pacing) {
    pacing = { beats: 0, lastBeatSeq: null, lastJudgedAt: 0, bossFell: false };
    pacingByCampaign.set(campaignId, pacing);
  }
  return pacing;
}

// The hard cap only bites on a table with no arc, or one whose beat the
// party walked away from; with waypoints gating beats (issue #31) it sits
// higher, since the refresh at that close already skips or rewrites the
// beat the story left behind.
const CHAPTER_MAX = Number(process.env.DM_CHAPTER_MAX || 120);
const MANUAL_MIN = 5;
// How far past the cap a running fight may hold a chapter open
// (chapter-logic.ts holdStands): half a chapter more, which no fight the
// engine has seen needs, and then the chapter closes whatever the board says.
const FIGHT_OVERRUN = Number(process.env.DM_CHAPTER_FIGHT_OVERRUN || 60);

// What the table is in the middle of right now, read from the state the
// engine keeps (chapter-logic.ts closeHold). A read that fails holds nothing:
// a chapter that closes a turn early is better than one that never does.
function tableMoment(campaign: Campaign): TableMoment {
  const campaignId = campaign.id;
  const read = (what: () => boolean): boolean => {
    try {
      return what();
    } catch (error) {
      console.error(`[chapter] campaign ${campaignId}: could not read the table's state before a close`, error);
      return false;
    }
  };
  return {
    fight: read(() => Boolean(getActiveEncounter(campaignId))),
    rollOwed: read(() => listOpenPendingRolls(campaignId).length > 0),
    postsOpen: narratorIsAi(campaign.gameSettings.dmMode) && !hasHumanDm(campaignSeats(campaign)) && read(() => moveAwaitsTurn(listRecentMessages(campaignId, 60))),
    ambush: read(() => lyingInWait(campaign)),
    questionOpen: campaign.floor.mode === "spotlight" || read(() => awaitingAnswer(campaign)),
    aftermath: read(() => fightJustEnded(campaign)),
    sceneCutDue: read(() => Boolean(sceneCutDue(campaign, listRecentMessages(campaignId, 400)))),
    restOpen: read(() => Boolean(getClock(campaignId).shortRest?.ids.length)),
  };
}

// The party is setting a trap, creeping up on somebody or waiting with an
// action in hand: a plan still being drafted, a Stealth check thrown for the
// newest round of posts, or a post in it that says so. A full campaign
// (2027-01-01) closed its first chapter as the party let itself down a rope into a
// guarded building, and its second on "handaxe ready, first one through", with boots
// already on the stair. The next round of posts that says nothing of the kind
// lets go.
function lyingInWait(campaign: Campaign): boolean {
  if (currentCoordination(campaign.id)) {
    return true;
  }
  const round = newestRound(listRecentMessages(campaign.id, 60).filter((message) => message.authorType !== "system" && !message.content.startsWith(OOC_PREFIX)));
  return (
    round.some((post) => holdsBack(post.content, campaign.gameSettings.tableLanguage)) ||
    (round.length > 0 && listRollsSince(campaign.id, round[0].createdAt).some((roll) => roll.characterId !== null && roll.kind === "skill_check" && Boolean(rollSkill(roll, ["stealth"]))))
  );
}

// A fight ended and the players have not posted since: what it came to is
// theirs to say first. The run's chapters closed on the very turn a fight
// ended, before anybody had looked at who was left standing. At a table a
// person runs the players talk out loud, so the GM's own next passage is it.
function fightJustEnded(campaign: Campaign): boolean {
  const ended = getLastFightEndTime(campaign.id);
  if (!ended) {
    return false;
  }
  const spoken = hasHumanDm(campaignSeats(campaign));
  const spoke = listRecentMessages(campaign.id, 60).filter((message) => message.authorType === "player" || (spoken && message.authorType === "dm")).at(-1);
  return !spoke || spoke.createdAt < ended;
}

// How long a stretch of play is, whatever the size of the party: a line for
// the table's posts and a line for the reply to them, and never more than
// the lines there are. Four players fill sixteen lines in three rounds, and
// chapters of a four-hero campaign closed on their second scene, or in the
// middle of their first (full campaign of 2026-12-28). The floor and the
// room between two beats are measured in this; the cap, which bounds what a
// summary has to read, stays a count of lines. Where the table plays out
// loud (a person in the GM seat, a session uploaded afterwards) hardly a
// player's post is written and each line is a piece of story by itself: read
// as exchanges it had no length, and no chapter closed before the cap.
function playLength(campaign: Campaign, seqFrom: number): number {
  const authors = listMessagesInSeqRange(campaign.id, seqFrom, latestSeq(campaign.id))
    .map((message) => message.authorType)
    .filter((author) => author !== "system");
  if (hasHumanDm(campaignSeats(campaign)) || !authors.includes("player")) {
    return authors.length;
  }
  return Math.min(authors.length, exchangesIn(authors) * 2 + (authors.at(-1) === "player" ? 1 : 0));
}

function countChapterMessages(campaignId: string, chapter: Chapter): number {
  return countPlayMessages(campaignId, chapter.seqStart);
}

// Non-system messages from seqFrom to the latest, inclusive.
function countPlayMessages(campaignId: string, seqFrom: number): number {
  return listMessagesInSeqRange(campaignId, seqFrom, latestSeq(campaignId)).filter(
    (message) => message.authorType !== "system",
  ).length;
}

// Runs after a DM turn (already serialized on the DM queue). `manual` is
// the party lead's explicit close, which skips the automatic thresholds.
export async function maybeCloseChapter(
  campaignId: string,
  signals: {
    beatCompleted: boolean;
    // The completed beat carried waypoints: it counts as a whole chapter.
    beatGated?: boolean;
    manual?: boolean;
  },
) {
  const campaign = getCampaignById(campaignId);
  if (!campaign) {
    return;
  }
  // Work a closed chapter still owes (a restart or a rewind left it) is taken
  // up again; a no-op while it is already running.
  startChapterUpkeep(campaignId);
  const chapter = ensureOpenChapter(campaignId);
  const messageCount = countChapterMessages(campaignId, chapter);
  const pacing = pacingFor(campaignId);
  // Play since the arc last advanced in this chapter; null before the
  // first beat (or after a restart, which only widens the window).
  const sinceLastBeat = (): number | null =>
    pacing.lastBeatSeq === null ? null : playLength(campaign, pacing.lastBeatSeq + 1);
  // A beat landing (tool or judge) restarts the spacing window and, when
  // it is far enough from the previous one, counts toward the chapter. A
  // beat that carried waypoints took a stretch of play to reach by
  // construction, so it counts as the whole quota (issue #31).
  const recordBeat = (gated: boolean) => {
    if (beatCountsToward(sinceLastBeat(), BEAT_SPACING)) {
      pacing.beats += gated ? CHAPTER_BEATS : 1;
    }
    pacing.lastBeatSeq = latestSeq(campaignId);
    pacing.lastJudgedAt = messageCount;
  };
  if (signals.beatCompleted) {
    recordBeat(Boolean(signals.beatGated));
  }
  // A beat whose steps are all ticked is done, [NOW] or ahead, and several
  // at once when play ran ahead of the plan (waypoint-logic.ts
  // closeTickedBeats). It used to wait for the GM's complete_beat or for a
  // yes/no judge that read the last eight messages: one beat stood [NOW] for
  // 330 messages with every step ticked (arc run of 2026-12-26). Here, at the
  // end of the turn, the reply's ticks have settled; and before the hold
  // below, so the arc keeps up through a fight with no model call.
  const landed = closeBeatsTickedOut(campaignId);
  for (let count = 0; count < landed; count += 1) {
    recordBeat(true);
  }
  // The party killed a boss the plan was saving for a later act, the saga's
  // villain perhaps. The [NOW] beat was not written for that and may never
  // land now, and a chapter that waited for it ran to the cap with the GM
  // steering at a plan the table had already ended. The death is this
  // chapter's turning point: it fills the beat quota, so the chapter closes
  // once it is long enough and the refresh re-plans from what happened.
  // Only where the engine keeps the plan: a person in the seat is never
  // re-planned for (arc.ts arcUpkeepSteps), so their chapter is not cut.
  if (
    !pacing.bossFell &&
    campaign.storyArc &&
    narratorIsAi(campaign.gameSettings.dmMode) &&
    !hasHumanDm(campaignSeats(campaign)) &&
    fallenPlannedBosses(campaignId, campaign.storyArc, chapter.createdAt).length
  ) {
    pacing.bossFell = true;
    pacing.beats = Math.max(pacing.beats, CHAPTER_BEATS);
  }
  // An automatic close, and the judging that leads to one, waits for the
  // fight, the roll, the question, the scene cut or the rest the table is in
  // the middle of. What the chapter earned above stays counted, so it closes
  // at the end of the turn that ends the moment. The lead's own Close chapter
  // is their call and is not held.
  const hold = closeHold(tableMoment(campaign));
  const limitsOfHold = { max: CHAPTER_MAX, fightOverrun: FIGHT_OVERRUN };
  // A story at its end asks its lead whether it stops here or goes on, once
  // the homecoming has had a few lines and never in the middle of a moment
  // (src/lib/dm/story-ending.ts).
  askEndingWhenDue(campaignId, hold !== null);
  if (!signals.manual) {
    if (holdStands(hold, messageCount, limitsOfHold)) {
      if (process.env.DM_DEBUG) {
        console.log(`[dm-debug] chapter ${chapter.index}: messages=${messageCount} beatsDone=${pacing.beats}/${CHAPTER_BEATS} held open (${hold})`);
      }
      return;
    }
  }
  const exhausted = campaign.storyArc ? arcExhausted(campaign.storyArc) : false;
  const limits = { min: CHAPTER_MIN, max: CHAPTER_MAX, beatsRequired: CHAPTER_BEATS };
  const length = playLength(campaign, chapter.seqStart);
  if (process.env.DM_DEBUG) {
    console.log(
      `[dm-debug] chapter ${chapter.index}: messages=${messageCount} length=${length} beatCompleted=${signals.beatCompleted} beatsDone=${pacing.beats}/${CHAPTER_BEATS} sinceBeat=${sinceLastBeat() ?? "-"} exhausted=${exhausted} manual=${Boolean(signals.manual)} floor=${CHAPTER_MIN} cap=${CHAPTER_MAX}`,
    );
  }
  if (signals.manual) {
    if (messageCount < MANUAL_MIN) {
      return;
    }
  } else if (!shouldCloseChapter(messageCount, pacing.beats, exhausted, { ...limits, length })) {
    if (exhausted && pacing.beats === 0 && !(campaign.storyArc && storyComplete(campaign.storyArc))) {
      // The chapter opened on an exhausted arc: the next act was not
      // planned at the last close (model timeout, bad JSON). Plan it here,
      // on the queue, instead of closing a stub chapter per attempt; the
      // judge cadence throttles the retries.
      if (messageCount - pacing.lastJudgedAt >= JUDGE_EVERY) {
        pacing.lastJudgedAt = messageCount;
        await planExhaustedArc(campaignId);
      }
      return;
    }
    // The DM narrates a beat landing far more reliably than it calls
    // complete_beat, so a chapter that is long enough to close but is still
    // short on beat signals gets a cheap check instead of drifting to the
    // cap. A gated beat gets its waypoints checked against play (the DM
    // claiming it earns the check at once); an ungated one gets the yes/no
    // beat judge.
    const due = shouldJudgeBeat({
      messageCount,
      beatsDone: pacing.beats,
      beatCompletedThisTurn: signals.beatCompleted,
      messagesSinceLastBeat: sinceLastBeat(),
      messagesSinceLastJudge: messageCount - pacing.lastJudgedAt,
      options: { ...limits, judgeEvery: JUDGE_EVERY, spacing: BEAT_SPACING },
    });
    // The arc as it stands after the beats closed above.
    const arcNow = getCampaignById(campaignId)?.storyArc ?? null;
    const current = arcNow ? activeBeat(arcNow) : null;
    if (!due || !current) {
      return;
    }
    pacing.lastJudgedAt = messageCount;
    if (current.beat.waypoints?.length) {
      // A beat written with steps: the judge reads the act's record for the
      // open steps of [NOW] and of the beats ahead, and whatever that
      // finishes closes by itself.
      await judgeWaypoints(campaignId);
      const judged = closeBeatsTickedOut(campaignId);
      if (!judged) {
        return;
      }
      for (let count = 0; count < judged; count += 1) {
        recordBeat(true);
      }
    } else {
      // A beat written without steps has only its sentence: the yes/no judge
      // reads this chapter's play after the last beat, so the scene that
      // landed the previous beat can never be credited twice.
      const judgeFrom = Math.max(chapter.seqStart, (pacing.lastBeatSeq ?? 0) + 1);
      if (!(await judgeBeatCompleted(campaignId, judgeFrom))) {
        return;
      }
      recordBeat(false);
    }
    // The judge advanced the arc, so recompute exhaustion before deciding.
    const refreshed = getCampaignById(campaignId);
    const nowExhausted = refreshed?.storyArc ? arcExhausted(refreshed.storyArc) : false;
    if (!shouldCloseChapter(messageCount, pacing.beats, nowExhausted, { ...limits, length })) {
      return;
    }
    // The judge took its time, and the table may have moved meanwhile.
    if (holdStands(closeHold(tableMoment(getCampaignById(campaignId) ?? campaign)), messageCount, limitsOfHold)) {
      return;
    }
  }

  const seqEnd = latestSeq(campaignId);
  // The whole chapter's play, for the passes that read it for names (NPC
  // agency, the factions, relationships).
  const transcript = chapterPlay(campaignId, chapter, seqEnd).lines.join("\n\n");
  // The act this chapter belongs to, read before the refresh moves the arc
  // on; stamped on the row so the story tab and exports can group by act.
  const arcAtClose = getCampaignById(campaignId)?.storyArc ?? null;
  const actAtClose = arcAtClose ? currentAct(arcAtClose) : null;
  const sagaAtClose = arcAtClose ? sagaIndexOf(arcAtClose) : null;
  // The arc is already exhausted at the close: the act has ended and the
  // table can hear it now, before the refresh spends its model calls on
  // the recap and the next act. The refresh announces every other case
  // (issue #31; arc.ts announceActs), and human-DM tables get no cards
  // since their arc is notes the engine never refreshes.
  const endsAct = Boolean(
    arcAtClose &&
      actAtClose !== null &&
      narratorIsAi(campaign.gameSettings.dmMode) &&
      arcExhausted(arcAtClose) &&
      !actRecapFor(arcAtClose, actAtClose, sagaAtClose ?? undefined),
  );

  // The chapter is sealed now, and that is all the table waits for. Its
  // summary, its facts, the arc's refresh, the next act and the quest check
  // are each written behind play, a step at a time on this same queue
  // (chapter-upkeep.ts), so the players' next posts are answered between
  // them instead of after the lot: one to two and a half minutes of "GM
  // writing the chapter" before, in a full campaign (arc run of 2026-12-26).
  // It closes under its stand-in title, which the summary's own replaces,
  // and a chapter without a summary yet is one the next turn simply still
  // reads the play of (context-budget.ts cutCoveredHistory).
  const result = closeChapterRow(chapter.id, {
    title: `Chapter ${chapter.index}`,
    summary: "",
    highlights: [],
    seqEnd,
    clockLabel: describeInstant(campaign.clock.calendar, campaign.clock.instant),
    clockInstant: campaign.clock.instant,
    act: actAtClose,
    saga: sagaAtClose,
    upkeep: "summary",
  });
  if (!result) {
    return;
  }

  pacingByCampaign.delete(campaignId);

  publishPersisted(campaignId, "chapter_closed", {
    chapter: result.closed,
    opened: result.opened,
  });
  // The new chapter's card on every screen (SceneTitle.tsx). At an act's
  // end the upkeep shows it once the act is told, so the cards read End of
  // Act, Act N, Chapter N rather than the chapter first.
  if (endsAct && arcAtClose && actAtClose !== null) {
    publishActEndCard(campaignId, actAtClose, actTitle(arcAtClose, actAtClose));
  } else {
    publishChapterCard(campaignId, result.opened);
  }
  const seq = allocateSeq(campaignId);
  const divider = insertCampaignMessage({
    campaignId,
    seq,
    authorType: "system",
    glyph: "cue-bell",
    content: chapterDivider(result.closed.index, ""),
  });
  publishWithSeq(campaignId, seq, "message_added", { message: divider });

  // Milestone XP: surviving a chapter advances everyone a little, so
  // roleplay-heavy campaigns level without the model remembering award_xp.
  // Idempotent because a chapter closes exactly once. A person in the seat
  // awards XP themselves (the console's Award XP): this backstop for a model
  // that forgets is not theirs, and a human table's chapter can close at the
  // message cap with nobody having earned anything.
  const closingCampaign = getCampaignById(campaignId);
  if (closingCampaign && !hasHumanDm(campaignSeats(closingCampaign))) {
    awardChapterMilestoneXp(campaignId, result.closed.index);
  }

  // NPC lives move on between chapters: pressure counters, background goal
  // dice, and goal collisions, all deterministic. Never blocks a close.
  try {
    advanceNpcAgency(campaignId, transcript);
  } catch (error) {
    console.error("[npc-agency] chapter pass failed", error);
  }
  // Factions move between chapters the way people do (docs/vtt-parity-
  // implementation-plan.md section 6): goal dice, power drift, a fact.
  try {
    for (const moved of advanceFactionGoals(listFactions(campaignId))) {
      shiftFactionPower(campaignId, moved.faction.id, moved.power, moved.fact);
    }
    // The factions this chapter dealt with whose standing never moved: the
    // next GM turn is asked to settle each once (issue 870).
    recordFactionReview(campaignId, transcript, chapter.createdAt, new Date().toISOString());
  } catch (error) {
    console.error("[factions] chapter pass failed", error);
  }

  // Relationships move with the chapter too: repeated-beat fatigue forgives
  // itself, and someone the party has not seen for chapters pulls at the
  // story.
  try {
    advanceRelationships(campaignId, transcript);
  } catch (error) {
    console.error("[relationships] chapter pass failed", error);
  }

  // Freeze the world as the new chapter's rewind point, here at the
  // boundary: taken any later it would hold play of the chapter it opens.
  // The upkeep takes it again once its work has landed, when nobody has
  // played on meanwhile. Never blocks a close.
  try {
    captureBoundarySnapshot(campaignId, result.opened.index, seqEnd);
  } catch (error) {
    console.error("[rollback] boundary snapshot failed", error);
  }

  startChapterUpkeep(campaignId, { chapterId: result.closed.id, endsAct });
}

// Chapter rewind (src/lib/dm/rollback.ts) clears the in-memory pacing
// record; stale counts would close the reopened chapter on beats from the
// timeline that no longer happened.
export function resetChapterMemory(campaignId: string) {
  pacingByCampaign.delete(campaignId);
}
