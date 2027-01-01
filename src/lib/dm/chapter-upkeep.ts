import { withLanguage } from "@/lib/dm/table-language-logic";
import { publishTitleCard } from "@/lib/dm/scene-state";
import { listTranscriptSince } from "@/lib/db/voice-transcript";
import { renderTranscript } from "@/lib/voice/transcript";
import { getCampaignById, getCampaignSummaryState, latestSeq, setCampaignSummaryState } from "@/lib/db/campaigns";
import {
  getChapter,
  getChapterUpkeep,
  getOpenChapter,
  listChapters,
  listChaptersOwed,
  setChapterAct,
  setChapterUpkeep,
  updateChapter,
  type Chapter,
} from "@/lib/db/chapters";
import { countMessagesUpToSeq, listMessagesInSeqRange, listMessagesPage, updateMessageContent } from "@/lib/db/messages";
import { publishEphemeral, publishPersisted } from "@/lib/events";
import { parseChapterJson } from "@/lib/dm/chapter-logic";
import { recordExtractedFacts, retireFacts } from "@/lib/db/facts";
import { listNpcs } from "@/lib/db/npcs";
import { detectWitnesses } from "@/lib/dm/witness-logic";
import type { FactCandidate } from "@/lib/dm/fact-logic";
import { CONSOLIDATION_INSTRUCTIONS, consolidationRetirements } from "@/lib/dm/fact-consolidation-logic";
import { factsOnFileFor } from "@/lib/dm/fact-consolidation";
import { captureBoundarySnapshot } from "@/lib/db/snapshots";
import { indexChapter } from "@/lib/dm/memory-index";
import { currentAct, sagaIndexOf } from "@/lib/dm/arc-logic";
import { arcUpkeepSteps } from "@/lib/dm/arc";
import { roomBesidePlay } from "@/lib/dm/turn-warmup";
import { checkQuests } from "@/lib/dm/quest-check";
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
import { fightsIn, kindOf, recordBlock, type StretchRecord } from "@/lib/dm/recap-record-logic";
import { fightTold, killsPutRight, stretchRecord, trueToRecord } from "@/lib/dm/recap-record";
import { passageLines, playSince } from "@/lib/dm/story-evidence";
import { stripMilestoneBlock } from "@/lib/dm/compaction";
import { extractStoryText } from "@/lib/story-prompt";
import { requestUtilityMessage } from "@/lib/dm/model";
import { trackUtilityCall } from "@/lib/dm/call-tracker";
import { isStageEnabled } from "@/lib/dm/stages";
import { setDmStatus } from "@/lib/dm/status";
import { listSheets, sheetNamesById } from "@/lib/db/sheets";
import { transcriptLine } from "@/lib/dm/scene-logic";
import { chapterDeedInstructions } from "@/lib/dm/deed-claims";
import { enqueueDmJob } from "@/lib/dm/queue";

// What a closed chapter owes, written behind play.
//
// A chapter used to close inside the turn that earned it: the summary, the
// facts, the arc's refresh, the course check, the next act and its recap all
// ran in that turn's job, and every post waited for the lot. In a full
// campaign that was 55 to 85 seconds at an ordinary close and up to two and
// a half minutes at an act's end (arc run of 2026-12-26), for work none of
// the next turn needed.
//
// The turn now only seals the chapter (chapter-close.ts): the row, the
// divider, the XP, the world's own passes and the rewind point. Everything a
// model writes follows here, one step a job on the same queue, each queued
// when the one before it ends. A player's turn therefore runs between two
// steps and waits for at most the one in flight, and every write to the arc
// stays serialized as it always was. The chapter row says what is still owed
// (db/chapters.ts ChapterUpkeep), so a restart or a rewind picks the work up
// where it stood, and no step is the table's to wait for.

// The chapter's play, one line per message, with what was said aloud at a
// transcribed table (docs/vtt-parity-implementation-plan.md 13.3), so a
// chapter the DM narrated out loud still closes with a summary of what
// happened.
export function chapterPlay(campaignId: string, chapter: Chapter, seqEnd: number, fromSeq = chapter.seqStart) {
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
  record: StretchRecord,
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
  // inside the chapter; otherwise the whole chapter is read as play. Written
  // behind play, the summary can also find the mark past the chapter's end
  // (the table played on and the log was compacted): that summary holds the
  // next chapter's play, so the chapter is read whole here too.
  const running = runningRaw && coveredSeq >= chapter.seqStart && coveredSeq <= seqEnd ? runningRaw : "";
  const play = chapterPlay(campaignId, chapter, seqEnd, running ? coveredSeq + 1 : chapter.seqStart);
  const context = [
    previous ? `Previous chapters for continuity:\n${previous}` : "",
    onFile.text ? `Facts already on file:\n${onFile.text}` : "",
    running ? `What came before in this chapter (the running summary):\n${running}` : "",
    recordBlock(record),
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
        { role: "user", content: [recordBlock({ fights: fightsIn(span.join("\n"), record.fights, language), met: [], deeds: [] }), span.join("\n\n")].filter(Boolean).join("\n\n") },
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
  if (!reply) {
    return { reply, parsed: { title: `Chapter ${chapter.index}`, summary: "", highlights: [], facts: [] } };
  }
  const parsed = parseChapterJson(reply, chapter.index);
  if (parsed.summary.trim()) {
    const told = playSince(campaignId, chapter.seqStart, seqEnd);
    const foes = [...new Set(record.fights.flatMap((fight) => fight.foes.map(kindOf)))];
    const passages = passageLines(foes, told.filter((line) => line.who === "GM"), campaign, { passageChars: 500, totalChars: 5_000, perStep: 4 });
    parsed.summary = await trueToRecord(campaign, parsed.summary, {
      owed: record.fights,
      fights: record.fights,
      sources: [context, ...told.map((line) => line.content), ...play.lines, ...listSheets(campaignId).map((sheet) => sheet.name)].join("\n"),
      passages: passages.length ? `Passages of the play:\n${passages.join("\n")}` : "",
    });
  }
  const falls = record.fights.flatMap((fight) => fight.falls);
  parsed.highlights = parsed.highlights.map((line) => killsPutRight(campaign, line, falls));
  return { reply, parsed };
}

// The divider the table read when the chapter was sealed, and the same line
// once the chapter has its name.
export function chapterDivider(index: number, title: string): string {
  return `Chapter ${index}${title ? `, "${title}",` : ""} comes to a close.`;
}

// The new chapter's card on every screen (SceneTitle.tsx).
export function publishChapterCard(campaignId: string, opened: Pick<Chapter, "index" | "title">) {
  publishTitleCard(campaignId, {
    title: opened.title || `Chapter ${opened.index}`,
    subtitle: opened.title ? `Chapter ${opened.index}` : undefined,
    tone: "gold",
  });
}

// The chapter's summary, its title and highlights, and the facts it holds.
// A chapter sealed under its stand-in title gets its own here, on the row
// and on the divider the table already read.
async function writeSummary(campaignId: string, chapterId: string) {
  const campaign = getCampaignById(campaignId);
  const chapter = getChapter(chapterId);
  if (!campaign || !chapter || chapter.seqEnd === null) {
    return;
  }
  const summariesOn = isStageEnabled(campaign.gameSettings.stages, "chapterSummary");
  // Skipped when the table turned chapter summaries off; the chapter keeps
  // its stand-in title and carries no summary (src/lib/dm/stages.ts).
  if (!summariesOn) {
    return;
  }
  const seqEnd = chapter.seqEnd;
  setDmStatus(campaignId, "writing_chapter");
  try {
    const play = listMessagesInSeqRange(campaignId, chapter.seqStart, seqEnd).filter((message) => message.authorType !== "system");
    // The facts already on file only sharpen the summary; a failure reading
    // them writes it without them rather than leaving the table on "writing
    // the chapter" (issue #383).
    const onFile = await factsOnFileFor(campaignId, play).catch((error: unknown) => {
      console.error(`[chapter] campaign ${campaignId}: could not read the facts on file; the summary is written without them`, error);
      return { text: "", shown: [] };
    });
    const record = stretchRecord(
      campaignId,
      { seq: chapter.seqStart, at: play[0]?.createdAt ?? chapter.createdAt },
      { seq: seqEnd, at: play.at(-1)?.createdAt ?? "" },
    );
    let reply = "";
    let parsed = { title: `Chapter ${chapter.index}`, summary: "", highlights: [] as string[], facts: [] as FactCandidate[] };
    try {
      ({ reply, parsed } = await trackUtilityCall(campaign.id, "chapter", () =>
        writeChapterSummary(campaign, chapter, seqEnd, previousChapterLines(campaignId, chapter.index), onFile, record),
      ));
    } catch {
      // Model unavailable; the chapter keeps its stand-in title so the
      // campaign never wedges on a chapter boundary.
    }
    // A summary is what lets the turn leave this chapter's transcript out
    // (context-budget.ts cutCoveredHistory). Without one the running summary
    // and its mark stay as they are, so the next turn still reads the
    // chapter's play (and the running summary of its start); a failed
    // summary also keeps a bounded record of the chapter from what the
    // server holds, never an empty one.
    const summarized = Boolean(parsed.summary.trim());
    if (!summarized) {
      const { summary: running } = getCampaignSummaryState(campaignId);
      const lastNarration = [...play].reverse().find((message) => message.authorType === "dm")?.content ?? "";
      parsed = {
        ...parsed,
        summary: extractiveChapterSummary({
          running: stripMilestoneBlock(running),
          milestones: [...record.fights.map((fight) => fightTold(campaign, fight)), ...record.deeds],
          lastNarration,
        }),
      };
      console.warn(
        `[chapter] campaign ${campaignId}: chapter ${chapter.index} has no model summary; it keeps a record from the server's own, and the running summary and its coverage are left in place`,
      );
    }
    // The chapter as it stands now: a rewind while the summary was written
    // reopened it, and its record belongs to a timeline that is gone.
    if (getChapter(chapterId)?.status !== "closed") {
      return;
    }
    const named = updateChapter(chapterId, { title: parsed.title, summary: parsed.summary, highlights: parsed.highlights });
    if (named) {
      publishPersisted(campaignId, "chapter_updated", { chapter: named });
      // The divider the table read at the close takes the chapter's name.
      const told = chapterDivider(chapter.index, "");
      const divider = listMessagesInSeqRange(campaignId, seqEnd + 1, seqEnd + 24).find((message) => message.authorType === "system" && message.content === told);
      const renamed = divider && named.title !== `Chapter ${chapter.index}` ? updateMessageContent(divider.id, chapterDivider(chapter.index, named.title), []) : null;
      if (renamed) {
        publishPersisted(campaignId, "message_updated", { message: renamed });
      }
    }

    // Fold the chapter's durable facts into the world-state sheet (deduped;
    // same-subject facts supersede what was on file).
    if (parsed.facts.length) {
      try {
        // Stamp who was on screen during the chapter, so an NPC can later be
        // held to what they could plausibly have witnessed. Chapter-level
        // rather than per-fact: the extraction gives no per-fact provenance,
        // and over-crediting a witness is the safe direction to err (the
        // prompt treats witness data as evidence of knowledge, never as proof
        // of ignorance).
        const witnessedBy = detectWitnesses(
          chapterPlay(campaignId, chapter, seqEnd).lines.join("\n\n"),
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
    // The facts on file the summary call said this chapter repeats, updates
    // or proved false.
    try {
      if (retireFacts(campaignId, consolidationRetirements(reply, onFile.shown))) {
        publishEphemeral(campaignId, "facts_updated", {});
      }
    } catch (error) {
      console.error("[facts] chapter consolidation failed", error);
    }

    // The rolling summary now only covers the open chapter, once the closed
    // one has a summary that stands for it. Left alone when it already
    // reaches past the chapter: the table played on, and it holds that play.
    const { coveredCount } = getCampaignSummaryState(campaignId);
    const coveredSeq = coveredCount ? (listMessagesPage(campaignId, coveredCount - 1, 1)[0]?.seq ?? 0) : 0;
    if (summarized && coveredSeq <= seqEnd) {
      setCampaignSummaryState(campaignId, "", countMessagesUpToSeq(campaignId, seqEnd));
    }
    // Fire-and-forget semantic indexing of the sealed chapter (CPU-only, so
    // it can run alongside GPU turns without contention).
    void indexChapter(campaignId, chapterId);
  } finally {
    setDmStatus(campaignId, "idle");
  }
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

// The last step: the chapter that opened is put in the act the arc is in
// now, and the rewind point is taken again with the upkeep's work in it,
// when nobody has played on since the close. When they have, the point taken
// at the boundary stands, and the row says its chapter's work is not in it
// ('kept'), so a rewind to there owes that work again (rollback.ts).
function finishUpkeep(campaignId: string, chapter: Chapter, endsAct: boolean) {
  const arc = getCampaignById(campaignId)?.storyArc ?? null;
  const open = getOpenChapter(campaignId);
  if (arc && open) {
    const stamped = setChapterAct(open.id, currentAct(arc), sagaIndexOf(arc));
    if (stamped) {
      publishPersisted(campaignId, "chapter_updated", { chapter: stamped });
    }
  }
  if (endsAct && open) {
    publishChapterCard(campaignId, open);
  }
  const seqEnd = chapter.seqEnd ?? 0;
  const playedOn = listMessagesInSeqRange(campaignId, seqEnd + 1, latestSeq(campaignId)).some((message) => message.authorType !== "system");
  if (!playedOn && open && open.index === chapter.index + 1) {
    try {
      captureBoundarySnapshot(campaignId, open.index, seqEnd);
      setChapterUpkeep(chapter.id, "");
      return;
    } catch (error) {
      console.error("[rollback] boundary snapshot failed", error);
    }
  }
  setChapterUpkeep(chapter.id, "kept");
}

// ---- the chain ----

// The steps one chapter owes, and how far along they are.
type Plan = { chapterId: string; steps: Array<() => Promise<void>>; at: number };
type Run = { plan: Plan | null; startedAt: number; settled: Promise<void>; settle: () => void };

declare global {
  var __odmChapterUpkeep: Map<string, Run> | undefined;
  var __odmChapterSeals: Map<string, { endsAct: boolean }> | undefined;
}
const runs = (globalThis.__odmChapterUpkeep ??= new Map<string, Run>());
// What the seal knew that the row does not hold: whether the table was
// already shown the act's end. Lost to a restart, which costs one card twice.
const seals = (globalThis.__odmChapterSeals ??= new Map<string, { endsAct: boolean }>());

// A step that has not come back after this long was stopped with its job and
// abandoned (src/lib/dm/queue.ts): the chain is started again from the row.
const STALE_MS = 15 * 60_000;

function planFor(campaignId: string, owed: { chapter: Chapter; upkeep: "summary" | "arc" }): Plan {
  const { chapter } = owed;
  const endsAct = seals.get(chapter.id)?.endsAct ?? false;
  // The closed chapter as the arc's steps read it: with the summary the
  // first step writes, once it has.
  const closed = { ...chapter };
  const steps: Array<() => Promise<void>> = [];
  if (owed.upkeep === "summary") {
    steps.push(async () => {
      try {
        await writeSummary(campaignId, chapter.id);
      } finally {
        Object.assign(closed, getChapter(chapter.id) ?? {});
        if (getChapterUpkeep(chapter.id) === "summary") {
          setChapterUpkeep(chapter.id, "arc");
        }
      }
    });
  }
  // The quest log follows the story: steps the chapter finished are ticked
  // and a job the party took on is written down (quest-check.ts). Beside the
  // arc's own work where the model server has the room, after it otherwise.
  const quests = async () => {
    await checkQuests(campaignId, closed);
  };
  const settings = getCampaignById(campaignId)?.settings;
  const room = Boolean(settings && roomBesidePlay(settings));
  steps.push(...arcUpkeepSteps(campaignId, closed, { endAnnounced: endsAct, since: chapter.createdAt, ...(room ? { beside: quests } : {}) }));
  if (!room) {
    steps.push(quests);
  }
  steps.push(async () => {
    seals.delete(chapter.id);
    finishUpkeep(campaignId, closed, endsAct);
  });
  return { chapterId: chapter.id, steps, at: 0 };
}

// Whether a plan's chapter is still closed with work owed: a rewind reopens
// a chapter or takes it away, and its steps belong to a story that is gone.
function planStands(plan: Plan): boolean {
  const upkeep = getChapterUpkeep(plan.chapterId);
  return getChapter(plan.chapterId)?.status === "closed" && (upkeep === "summary" || upkeep === "arc");
}

// One step, as one job. True when more is owed.
async function advance(campaignId: string, run: Run): Promise<boolean> {
  if (run.plan && !planStands(run.plan)) {
    run.plan = null;
  }
  if (!run.plan) {
    const owed = listChaptersOwed(campaignId)[0];
    if (!owed) {
      return false;
    }
    run.plan = planFor(campaignId, owed);
  }
  const plan = run.plan;
  const step = plan.steps[plan.at];
  plan.at += 1;
  run.startedAt = Date.now();
  try {
    await step();
  } catch (error) {
    console.error(`[chapter] campaign ${campaignId}: a step of the chapter's upkeep failed; the next one runs`, error);
  }
  if (plan.at >= plan.steps.length) {
    // Whatever the last step managed, the chapter owes nothing more: work
    // that keeps failing is not tried at every turn for ever.
    const upkeep = getChapterUpkeep(plan.chapterId);
    if (upkeep === "summary" || upkeep === "arc") {
      setChapterUpkeep(plan.chapterId, "kept");
    }
    run.plan = null;
  }
  return Boolean(run.plan) || listChaptersOwed(campaignId).length > 0;
}

function queueStep(campaignId: string, run: Run) {
  const job = async () => {
    let more = false;
    try {
      more = runs.get(campaignId) === run && (await advance(campaignId, run));
    } finally {
      if (more) {
        // Queued from inside the job that ends, so the queue never reads as
        // dry between two steps, and a turn posted meanwhile is ahead of it.
        queueStep(campaignId, run);
      } else {
        if (runs.get(campaignId) === run) {
          runs.delete(campaignId);
        }
        run.settle();
      }
    }
  };
  // Not play, so a pause does not hold it (queue.ts throughPause).
  enqueueDmJob(campaignId, job, { throughPause: true });
}

// Starts the upkeep a campaign's closed chapters owe, unless it is running.
// `sealed` is the chapter the caller has just sealed, with what it knew.
export function startChapterUpkeep(campaignId: string, sealed?: { chapterId: string; endsAct: boolean }) {
  if (sealed) {
    seals.set(sealed.chapterId, { endsAct: sealed.endsAct });
  }
  const running = runs.get(campaignId);
  if (running && Date.now() - running.startedAt < STALE_MS) {
    return;
  }
  if (!listChaptersOwed(campaignId).length) {
    return;
  }
  let settle: () => void = () => {};
  const settled = new Promise<void>((resolve) => {
    settle = resolve;
  });
  const run: Run = { plan: null, startedAt: Date.now(), settled, settle };
  runs.set(campaignId, run);
  // A run this one replaces was abandoned with its job: whoever waited on it
  // waits on this one.
  if (running) {
    void settled.then(running.settle);
  }
  queueStep(campaignId, run);
}

// Whether a closed chapter of the campaign still owes its summary: the log
// is not compacted across it meanwhile (turn.ts), since the summary resets
// the running one.
export function chapterSummaryOwed(campaignId: string): boolean {
  return listChaptersOwed(campaignId).some((owed) => owed.upkeep === "summary");
}

// Resolves once the upkeep running now has finished; at once when none is.
// For a caller that needs the chapter's record whole (a suite, an export).
export function chapterUpkeepSettled(campaignId: string): Promise<void> {
  return runs.get(campaignId)?.settled ?? Promise.resolve();
}
