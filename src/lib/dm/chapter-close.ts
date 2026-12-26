import { withLanguage } from "@/lib/dm/table-language-logic";
import { publishTitleCard } from "@/lib/dm/scene-state";
import { listTranscriptSince } from "@/lib/db/voice-transcript";
import { renderTranscript } from "@/lib/voice/transcript";
import { describeInstant } from "@/lib/dm/calendar";
import { listFactions } from "@/lib/db/factions";
import { recordFactionReview } from "@/lib/dm/faction-attention";
import { advanceFactionGoals } from "@/lib/dm/faction-logic";
import { shiftFactionPower } from "@/lib/dm/faction-tools";
import {
  campaignSeats,
  getCampaignById,
  getCampaignSummaryState,
  latestSeq,
  setCampaignSummaryState,
  allocateSeq,
  type Campaign,
} from "@/lib/db/campaigns";
import {
  closeChapterRow,
  ensureOpenChapter,
  listChapters,
  setChapterAct,
  type Chapter,
} from "@/lib/db/chapters";
import {
  countMessagesUpToSeq,
  insertCampaignMessage,
  listMessagesInSeqRange,
  listMessagesPage,
  listRecentMessages,
} from "@/lib/db/messages";
import { publishEphemeral, publishPersisted, publishWithSeq } from "@/lib/events";
import {
  beatCountsToward,
  closeHold,
  holdStands,
  parseChapterJson,
  shouldCloseChapter,
  shouldJudgeBeat,
  type TableMoment,
} from "@/lib/dm/chapter-logic";
import { getActiveEncounter } from "@/lib/db/encounters";
import { listOpenPendingRolls } from "@/lib/db/dm-turns";
import { getClock } from "@/lib/db/clock";
import { sceneCutDue } from "@/lib/dm/party-split";
import { askEndingWhenDue } from "@/lib/dm/story-ending";
import { checkQuests } from "@/lib/dm/quest-check";
import { recordExtractedFacts, retireFacts } from "@/lib/db/facts";
import { listNpcs } from "@/lib/db/npcs";
import { detectWitnesses } from "@/lib/dm/witness-logic";
import type { FactCandidate } from "@/lib/dm/fact-logic";
import { CONSOLIDATION_INSTRUCTIONS, consolidationRetirements } from "@/lib/dm/fact-consolidation-logic";
import { factsOnFileFor } from "@/lib/dm/fact-consolidation";
import { advanceNpcAgency } from "@/lib/dm/npc-agency";
import { advanceRelationships } from "@/lib/dm/relationship-tick";
import { captureBoundarySnapshot } from "@/lib/db/snapshots";
import { indexChapter } from "@/lib/dm/memory-index";
import { actRecapFor, actTitle, arcExhausted, currentAct, sagaComplete, sagaIndexOf } from "@/lib/dm/arc-logic";
import {
  fallenPlannedBosses,
  judgeBeatCompleted,
  planExhaustedArc,
  publishActEndCard,
  refreshStoryArc,
} from "@/lib/dm/arc";
import { activeBeat } from "@/lib/dm/waypoint-logic";
import { closeBeatsTickedOut, judgeWaypoints } from "@/lib/dm/waypoint-tick";
import { hasHumanDm, narratorIsAi } from "@/lib/dm/viewer";
import { arcTextTimeoutMs, utilityContextTokens } from "@/lib/model-client";
import { estimateTokens } from "@/lib/dm/context-budget";
import {
  CHAPTER_REPLY_TOKENS,
  CHAPTER_SYSTEM,
  chunkLines,
  extractiveChapterSummary,
  SPAN_REPLY_TOKENS,
  SPAN_SYSTEM,
  spanTokensFor,
  transcriptBudgetTokens,
} from "@/lib/dm/chapter-summary-logic";
import { protectedMoments, stripMilestoneBlock } from "@/lib/dm/compaction";
import { extractStoryText } from "@/lib/story-prompt";
import { requestUtilityMessage } from "@/lib/dm/model";
import { trackUtilityCall } from "@/lib/dm/call-tracker";
import { isStageEnabled } from "@/lib/dm/stages";
import { setDmStatus } from "@/lib/dm/status";
import { listSheets, sheetNamesById } from "@/lib/db/sheets";
import { transcriptLine } from "@/lib/dm/scene-logic";
import { chapterDeedInstructions } from "@/lib/dm/deed-claims";
import { milestoneXp } from "@/lib/srd/encounter-math";
import { XP_THRESHOLDS } from "@/lib/srd";
import { applyDmMutation } from "@/lib/dm/mutations";

// Chapter-close milestone XP: each surviving character gains a slice of the
// XP gap toward their next level.
function awardChapterMilestoneXp(campaignId: string, chapterIndex: number) {
  const campaign = getCampaignById(campaignId);
  if (!campaign) {
    return;
  }
  const sheets = listSheets(campaignId).filter((sheet) => !sheet.deathSaves?.dead);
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
// chapter is sealed with an AI-written title, summary, and highlights, and
// the next chapter opens. The rolling story_summary restarts at the
// boundary; closed history is owned by the chapter summaries injected into
// GAME STATE. Pacing therefore follows the story: exploration, shopping,
// and downtime can run as long as the table likes without spending a
// chapter, because none of it finishes a beat.

// Floor under the beat signal, not a target: a beat wrapped up in a few
// exchanges keeps the chapter open until there is enough to summarize.
// Sixteen messages is eight exchanges, the least that reads as a chapter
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
    questionOpen: campaign.floor.mode === "spotlight",
    sceneCutDue: read(() => Boolean(sceneCutDue(campaign, listRecentMessages(campaignId, 400)))),
    restOpen: read(() => Boolean(getClock(campaignId).shortRest?.ids.length)),
  };
}
// The chapter's play, one line per message, with what was said aloud at a
// transcribed table (docs/vtt-parity-implementation-plan.md 13.3), so a
// chapter the DM narrated out loud still closes with a summary of what
// happened.
function chapterPlay(campaignId: string, chapter: Chapter, seqEnd: number, fromSeq = chapter.seqStart) {
  const messages = listMessagesInSeqRange(campaignId, chapter.seqStart, seqEnd).filter(
    (message) => message.authorType !== "system",
  );
  // Each line under the character it was written as (scene-logic.ts).
  const names = sheetNamesById(campaignId);
  const lines = messages
    .filter((message) => message.seq >= fromSeq)
    .map((message) => transcriptLine(message, names));
  const openedAt = messages[0]?.createdAt ?? "";
  const spoken = openedAt ? renderTranscript(listTranscriptSince(campaignId, openedAt, 400), 12_000) : "";
  if (spoken) {
    lines.push(`Said aloud at the table:\n${spoken}`);
  }
  return { messages, lines };
}

// The closing chapter's summary, written against the utility model's window
// (chapter-summary-logic.ts): the running summary stands in for the play it
// already covers, a chapter longer than one call can read is condensed span
// by span first, and the closing call reads the condensed spans and the end
// of the chapter whole. Null reply when the model gave nothing usable.
async function writeChapterSummary(
  campaign: NonNullable<ReturnType<typeof getCampaignById>>,
  chapter: Chapter,
  seqEnd: number,
  previous: string,
  onFile: { text: string; shown: unknown[] },
): Promise<{ reply: string; parsed: ReturnType<typeof parseChapterJson> }> {
  const campaignId = campaign.id;
  const language = campaign.gameSettings.tableLanguage;
  // A table whose outcome check is off reads no turn's prose for deeds, so
  // the close lists them among its facts (issue 503).
  const deeds = chapterDeedInstructions(campaign, listSheets(campaignId));
  const system = withLanguage(
    CHAPTER_SYSTEM + (onFile.shown.length ? ` ${CONSOLIDATION_INSTRUCTIONS}` : "") + (deeds ? ` ${deeds}` : ""),
    language,
  );
  const { summary: runningRaw, coveredCount } = getCampaignSummaryState(campaignId);
  const coveredSeq = coveredCount ? (listMessagesPage(campaignId, coveredCount - 1, 1)[0]?.seq ?? 0) : 0;
  // The running summary covers this chapter's start only when its mark is
  // inside the chapter; otherwise the whole chapter is read as play.
  const running = runningRaw && coveredSeq >= chapter.seqStart ? runningRaw : "";
  const play = chapterPlay(campaignId, chapter, seqEnd, running ? coveredSeq + 1 : chapter.seqStart);
  const context = [
    previous ? `Previous chapters for continuity:\n${previous}` : "",
    onFile.text ? `Facts already on file:\n${onFile.text}` : "",
    running ? `What came before in this chapter (the running summary):\n${running}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const window = await utilityContextTokens(campaign.settings);
  const budget = transcriptBudgetTokens(window, estimateTokens(system) + estimateTokens(context) + 64, CHAPTER_REPLY_TOKENS);
  const total = play.lines.reduce((sum, line) => sum + estimateTokens(line) + 1, 0);
  const spans = chunkLines(play.lines, spanTokensFor(total, budget));
  const earlier = spans.slice(0, -1);
  const last = spans.at(-1) ?? [];
  const condensed: string[] = [];
  for (const [index, span] of earlier.entries()) {
    const { message, error } = await requestUtilityMessage(
      campaign.settings,
      [
        { role: "system", content: withLanguage(SPAN_SYSTEM, language) },
        { role: "user", content: span.join("\n\n") },
      ],
      { timeoutMs: arcTextTimeoutMs(), thinking: false, maxOutputTokens: SPAN_REPLY_TOKENS, meta: { task: "chapter_span" } },
    );
    const text = error ? "" : extractStoryText(message?.content).trim();
    condensed.push(text ? `${index + 1}. ${text}` : `${index + 1}. (This part could not be condensed.)`);
  }
  const { message, error } = await requestUtilityMessage(
    campaign.settings,
    [
      { role: "system", content: system },
      {
        role: "user",
        content: [
          context,
          condensed.length ? `Earlier in this chapter, condensed in order:\n${condensed.join("\n")}` : "",
          `Transcript of ${condensed.length || running ? "the rest of " : ""}the closing chapter:\n${last.join("\n\n") || "(quiet chapter with no recorded scenes)"}`,
        ]
          .filter(Boolean)
          .join("\n\n"),
      },
    ],
    { timeoutMs: arcTextTimeoutMs(), meta: { task: "chapter_summary" } },
  );
  const reply = error ? "" : String(message?.content ?? "");
  return { reply, parsed: reply ? parseChapterJson(reply, chapter.index) : { title: `Chapter ${chapter.index}`, summary: "", highlights: [], facts: [] } };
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
  const chapter = ensureOpenChapter(campaignId);
  const messageCount = countChapterMessages(campaignId, chapter);
  const pacing = pacingFor(campaignId);
  // Play since the arc last advanced in this chapter; null before the
  // first beat (or after a restart, which only widens the window).
  const sinceLastBeat = (): number | null =>
    pacing.lastBeatSeq === null ? null : countPlayMessages(campaignId, pacing.lastBeatSeq + 1);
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
  // re-planned for (arc.ts refreshStoryArc), so their chapter is not cut.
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
  // A story at its end asks its lead whether it stops here or goes on, once
  // the homecoming has had a few lines and never in the middle of a moment
  // (src/lib/dm/story-ending.ts).
  askEndingWhenDue(campaignId, hold !== null);
  if (!signals.manual) {
    if (holdStands(hold, messageCount, { max: CHAPTER_MAX, fightOverrun: FIGHT_OVERRUN })) {
      if (process.env.DM_DEBUG) {
        console.log(`[dm-debug] chapter ${chapter.index}: messages=${messageCount} beatsDone=${pacing.beats}/${CHAPTER_BEATS} held open (${hold})`);
      }
      return;
    }
  }
  const exhausted = campaign.storyArc ? arcExhausted(campaign.storyArc) : false;
  const limits = { min: CHAPTER_MIN, max: CHAPTER_MAX, beatsRequired: CHAPTER_BEATS };
  if (process.env.DM_DEBUG) {
    console.log(
      `[dm-debug] chapter ${chapter.index}: messages=${messageCount} beatCompleted=${signals.beatCompleted} beatsDone=${pacing.beats}/${CHAPTER_BEATS} sinceBeat=${sinceLastBeat() ?? "-"} exhausted=${exhausted} manual=${Boolean(signals.manual)} floor=${CHAPTER_MIN} cap=${CHAPTER_MAX}`,
    );
  }
  if (signals.manual) {
    if (messageCount < MANUAL_MIN) {
      return;
    }
  } else if (!shouldCloseChapter(messageCount, pacing.beats, exhausted, limits)) {
    if (exhausted && pacing.beats === 0 && !(campaign.storyArc && sagaComplete(campaign.storyArc))) {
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
    if (!shouldCloseChapter(messageCount, pacing.beats, nowExhausted, limits)) {
      return;
    }
  }

  const seqEnd = latestSeq(campaignId);
  // The whole chapter's play, for the passes that read it for names (the
  // witnesses, NPC agency, relationships); the summary is written from
  // budgeted spans of it below.
  const transcript = chapterPlay(campaignId, chapter, seqEnd).lines.join("\n\n");
  const previous = previousChapterLines(campaignId, chapter.index);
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
  setDmStatus(campaignId, "writing_chapter");

  const summariesOn = isStageEnabled(campaign.gameSettings.stages, "chapterSummary");
  // The facts already on file only sharpen the summary; a failure reading
  // them closes the chapter without them rather than leaving the table on
  // "writing the chapter" (issue #383).
  const onFile = summariesOn
    ? await factsOnFileFor(
        campaignId,
        listMessagesInSeqRange(campaignId, chapter.seqStart, seqEnd).filter((message) => message.authorType !== "system"),
      ).catch((error: unknown) => {
        console.error(`[chapter] campaign ${campaignId}: could not read the facts on file; the summary is written without them`, error);
        return { text: "", shown: [] };
      })
    : { text: "", shown: [] };
  let reply = "";
  let parsed = {
    title: `Chapter ${chapter.index}`,
    summary: "",
    highlights: [] as string[],
    facts: [] as FactCandidate[],
  };
  try {
    // Skipped when the table turned chapter summaries off; the chapter still
    // closes, it just carries no summary (src/lib/dm/stages.ts).
    if (summariesOn) {
      ({ reply, parsed } = await trackUtilityCall(campaign.id, "chapter", () =>
        writeChapterSummary(campaign, chapter, seqEnd, previous, onFile),
      ));
    }
  } catch {
    // Model unavailable; close with the fallback title so the campaign
    // never wedges on a chapter boundary.
  }
  // A summary is what lets the turn leave this chapter's transcript out
  // (context-budget.ts cutCoveredHistory). Without one the chapter still
  // closes, but the running summary and its mark stay as they are, so the
  // next turn still reads the chapter's play (and the running summary of
  // its start); a failed summary also keeps a bounded record of the chapter
  // from what the server holds, never an empty one.
  const summarized = Boolean(parsed.summary.trim());
  if (!summarized && summariesOn) {
    const { summary: running } = getCampaignSummaryState(campaignId);
    const lastNarration =
      [...listMessagesInSeqRange(campaignId, chapter.seqStart, seqEnd)].reverse().find((message) => message.authorType === "dm")?.content ?? "";
    parsed = {
      ...parsed,
      summary: extractiveChapterSummary({
        running: stripMilestoneBlock(running),
        milestones: protectedMoments(campaignId, chapter.seqStart, seqEnd, 8).map((line) => line.replace(/^- /, "")),
        lastNarration,
      }),
    };
    console.warn(
      `[chapter] campaign ${campaignId}: chapter ${chapter.index} closed without a model summary; it keeps a record from the server's own, and the running summary and its coverage are left in place`,
    );
  }

  const result = closeChapterRow(chapter.id, {
    title: parsed.title,
    summary: parsed.summary,
    highlights: parsed.highlights,
    seqEnd,
    clockLabel: describeInstant(campaign.clock.calendar, campaign.clock.instant),
    act: actAtClose,
    saga: sagaAtClose,
  });
  if (!result) {
    setDmStatus(campaignId, "idle");
    return;
  }

  // Fold the chapter's durable facts into the world-state sheet (deduped;
  // same-subject facts supersede what was on file). Never blocks a close.
  if (parsed.facts.length) {
    try {
      // Stamp who was on screen during the chapter, so an NPC can later be
      // held to what they could plausibly have witnessed. Chapter-level
      // rather than per-fact: the extraction gives no per-fact provenance,
      // and over-crediting a witness is the safe direction to err (the
      // prompt treats witness data as evidence of knowledge, never as proof
      // of ignorance).
      const witnessedBy = detectWitnesses(
        transcript,
        listNpcs(campaignId).map((npc) => ({ name: npc.name, aliases: npc.aliases })),
      );
      const inserted = recordExtractedFacts(campaignId, parsed.facts, "chapter", {
        sourceSeq: seqEnd,
        witnessedBy,
        shownIds: onFile.shown.map((fact) => fact.id),
      });
      if (inserted.length) {
        publishEphemeral(campaignId, "facts_updated", {});
      }
    } catch (error) {
      console.error("[facts] chapter extraction failed", error);
    }
  }

  // The facts on file the summary call said this chapter repeats, updates or
  // proved false. Never blocks a close.
  try {
    if (retireFacts(campaignId, consolidationRetirements(reply, onFile.shown))) {
      publishEphemeral(campaignId, "facts_updated", {});
    }
  } catch (error) {
    console.error("[facts] chapter consolidation failed", error);
  }

  pacingByCampaign.delete(campaignId);

  // The rolling summary now only covers the new open chapter, once the
  // closed one has a summary that stands for it (see above).
  if (summarized) {
    setCampaignSummaryState(campaignId, "", countMessagesUpToSeq(campaignId, seqEnd));
  }

  publishPersisted(campaignId, "chapter_closed", {
    chapter: result.closed,
    opened: result.opened,
  });
  // The new chapter's card on every screen (SceneTitle.tsx). At an act's
  // end it waits for the refresh so the cards read End of Act, Act N,
  // Chapter N rather than the chapter first.
  const publishChapterCard = () =>
    publishTitleCard(campaignId, {
      title: result.opened.title || `Chapter ${result.opened.index}`,
      subtitle: result.opened.title ? `Chapter ${result.opened.index}` : undefined,
      tone: "gold",
    });
  if (endsAct && arcAtClose && actAtClose !== null) {
    publishActEndCard(campaignId, actAtClose, actTitle(arcAtClose, actAtClose));
  } else {
    publishChapterCard();
  }
  const seq = allocateSeq(campaignId);
  const divider = insertCampaignMessage({
    campaignId,
    seq,
    authorType: "system",
    glyph: "cue-bell",
    content: `Chapter ${result.closed.index}${result.closed.title ? `, "${result.closed.title}",` : ""} comes to a close.`,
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

  // Chapter boundaries are the arc's heartbeat: mark beats the chapter
  // accomplished, settle or open sub-arcs. Never throws (arc.ts swallows).
  await refreshStoryArc(campaignId, result.closed, { endAnnounced: endsAct, since: chapter.createdAt });
  // The quest log follows the story: steps the chapter finished are ticked
  // and a job the party took on is written down (quest-check.ts). Never
  // throws.
  await checkQuests(campaignId, result.closed);
  // The opened chapter starts in whatever act the refreshed arc is in.
  const arcAfter = getCampaignById(campaignId)?.storyArc ?? null;
  if (arcAfter) {
    const stamped = setChapterAct(result.opened.id, currentAct(arcAfter), sagaIndexOf(arcAfter));
    if (stamped) {
      publishPersisted(campaignId, "chapter_updated", { chapter: stamped });
    }
  }
  if (endsAct) {
    publishChapterCard();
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

  // Freeze the settled world as the new chapter's rewind point, after every
  // close-time cascade (facts, XP, arc, NPC agency, relationships) has landed.
  // Never blocks a close.
  try {
    captureBoundarySnapshot(campaignId, result.opened.index, seqEnd);
  } catch (error) {
    console.error("[rollback] boundary snapshot failed", error);
  }

  // Fire-and-forget semantic indexing of the sealed chapter (CPU-only, so
  // it can run alongside GPU turns without contention).
  void indexChapter(campaignId, result.closed.id);
}

// Chapter rewind (src/lib/dm/rollback.ts) clears the in-memory pacing
// record; stale counts would close the reopened chapter on beats from the
// timeline that no longer happened.
export function resetChapterMemory(campaignId: string) {
  pacingByCampaign.delete(campaignId);
}

function previousChapterLines(campaignId: string, beforeIndex: number): string {
  return listChapters(campaignId)
    .filter((chapter) => chapter.status === "closed" && chapter.index < beforeIndex)
    .slice(-8)
    .map(
      (chapter) =>
        `${chapter.index}. "${chapter.title}"${chapter.highlights[0] ? ` - ${chapter.highlights[0]}` : ""}`,
    )
    .join("\n");
}
