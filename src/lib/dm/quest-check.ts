import { campaignSeats, getCampaignById, latestSeq } from "@/lib/db/campaigns";
import { listChapters } from "@/lib/db/chapters";
import { listMessagesInSeqRange } from "@/lib/db/messages";
import { editQuest } from "@/lib/db/quest-arc";
import { getQuest, insertQuest, listQuests } from "@/lib/db/quests";
import { currentAct, sagaComplete } from "@/lib/dm/arc-logic";
import { GUESS_IS_NOT_EVENT } from "@/lib/dm/fact-logic";
import { tableT } from "@/lib/dm/lend-character";
import { withLanguage } from "@/lib/dm/table-language-logic";
import { requestDmMessage } from "@/lib/dm/model";
import { normalizeObjectives, tickObjective } from "@/lib/dm/quest-logic";
import { jobAlreadyLogged, parseQuestCheck, questSteps, renderQuestSteps } from "@/lib/dm/quest-check-logic";
import { payQuestReward, promiseReward } from "@/lib/dm/quest-reward";
import { readReward } from "@/lib/dm/quest-reward-logic";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import { questUnproven } from "@/lib/dm/story-evidence-logic";
import { passageLines, playSince, storyRecord, unseenPlaces } from "@/lib/dm/story-evidence";
import { hasHumanDm, narratorIsAi } from "@/lib/dm/viewer";
import { insertCampaignMessage } from "@/lib/db/messages";
import { publishEphemeral, publishWithSeq } from "@/lib/events";
import { arcTextTimeoutMs } from "@/lib/model-client";
import { stripReasoningArtifacts } from "@/lib/story-prompt";

// Quests are ticked when done and written down when given
// (quest-check-logic.ts has why). One small call at each chapter close,
// behind play: the open steps of the party's quests against what the story
// has told, and one question about a job newly taken. What it finds goes
// through the door tick_objective and set_quest use (db/quest-arc.ts), so a
// quest that mirrors a thread of the arc closes that thread too, and a quest
// whose steps are all ticked reads done. With no model, or a reply that
// cannot be read, no quest changes.

const QUEST_CHECK_SYSTEM = `You keep the quest log of a D&D campaign true to its story. You are given the party's open quests with their open steps, numbered, and what the story has told: the chapters so far, the chapter that just closed, and how it ended. Reply with ONLY a strict JSON object, no code fences, shaped exactly: {"done": [{"step": int, "quote": string, "answer": string}], "taken": {"title": string, "goal": string, "pay": string}|null, "promised": [{"step": int, "pay": string}]}

done: the steps the story shows as finished, at any time so far, each with a sentence or two copied word for word from the play given to you that tells of it happening, and as answer, in a few words, what the story gave for everything the step asks for: the name, the place, the reason, the thing. A step you cannot quote is not finished, nor is one that still has a part without an answer. A step is finished when what it asks for has happened, however it came about: found, learned, delivered, settled, or made impossible to need because the party resolved it another way. Working toward a step is not the step, and neither is planning it, being offered it or hearing of it. An act or a chapter ending finishes no quest by itself. ${GUESS_IS_NOT_EVENT} Reply [] when none is.
taken: one job somebody asked of the party in the chapter that just closed and the party agreed to take, when it is on no quest listed above: a short title, and as goal one line saying what is to be done, for whom, and what was promised for it; and as pay the coin promised for it, as the story gave it and by whom ("50 gp each from Mira", or "200 gp from Mira" for a sum to share), or "" when no coin was named. null when there is none, when the party did not agree, or when a listed quest already covers it.
promised: for a listed quest with no pay beside it, the number of any step of it and the coin somebody has promised the party for it, written the same way. Only an amount the story names; coin already handed over counts as part of it. Reply [] when there is none.`;

const CHAPTERS_BEFORE = 8;
const CHAPTER_BEFORE_CHARS = 300;
const CHAPTERS_CHARS = 2_400;
const TAIL_MESSAGES = 8;
const TAIL_CHARS = 5_000;
const QUEST_LIMIT = 40;
const PASSAGES = { passageChars: 360, totalChars: 6_000, perStep: 2 };

type ClosedChapter = { index: number; title: string; summary: string; highlights: string[]; seqStart?: number; seqEnd?: number | null };

function noteAtTable(campaignId: string, content: string) {
  const seq = tableNoteSeq(campaignId);
  const message = insertCampaignMessage({ campaignId, seq, authorType: "system", glyph: "cue-bell", content });
  publishWithSeq(campaignId, seq, "message_added", { message });
}

// Runs at a chapter close, on the storyteller's queue. Returns what changed,
// for the caller's log line and the suite.
export async function checkQuests(campaignId: string, chapter: ClosedChapter): Promise<{ ticked: string[]; finished: string[]; added: string | null }> {
  const nothing = { ticked: [], finished: [], added: null };
  try {
    const campaign = getCampaignById(campaignId);
    // A person in the GM's seat keeps their own log.
    if (!campaign || !narratorIsAi(campaign.gameSettings.dmMode) || hasHumanDm(campaignSeats(campaign))) {
      return nothing;
    }
    const quests = listQuests(campaignId).filter((quest) => quest.status !== "hidden");
    const chapters = listChapters(campaignId);
    // The next chapter opened as this one was sealed.
    const sealed = chapters.find((entry) => entry.index === chapter.index + 1)?.createdAt ?? "";
    const steps = questSteps(quests, sealed);
    const arc = campaign.storyArc;
    const earlier = chapters.filter((entry) => entry.status === "closed" && entry.index < chapter.index).slice(-CHAPTERS_BEFORE);
    const chapterLines: string[] = [];
    let spent = 0;
    for (const entry of [...earlier].reverse()) {
      const line = `Chapter ${entry.index}, "${entry.title}": ${(entry.summary || entry.highlights.join(" ")).slice(0, CHAPTER_BEFORE_CHARS)}`;
      if (spent + line.length > CHAPTERS_CHARS) {
        break;
      }
      chapterLines.unshift(line);
      spent += line.length;
    }
    const tail =
      chapter.seqStart === undefined
        ? ""
        : listMessagesInSeqRange(campaignId, chapter.seqStart, chapter.seqEnd ?? latestSeq(campaignId))
            .filter((message) => message.authorType !== "system")
            .slice(-TAIL_MESSAGES)
            .map((message) => `${message.authorType === "dm" ? "GM" : "Player"}: ${message.content}`)
            .join("\n\n")
            .slice(-TAIL_CHARS);
    // The whole play, for the lines that speak of each step and for the words
    // the answer gives.
    const play = steps.length ? playSince(campaignId, 0) : [];
    // What was told before a quest was made is no answer to it.
    const since = steps.map((step) => play.filter((line) => (line.at ?? "") > step.since));
    const passages = steps.length ? passageLines(steps.map((step) => step.text), play, campaign, PASSAGES, since.map((lines) => lines[0]?.seq ?? Infinity)) : [];
    // What the arc itself knows is done: the beats of the act in play that
    // the story has finished, and a saga whose central conflict is settled.
    const act = arc ? currentAct(arc) : 0;
    const beatsDone = arc ? arc.beats.filter((beat) => beat.act === act && beat.status === "done").map((beat) => `- ${beat.text}${beat.detail ? ` (${beat.detail})` : ""}`) : [];
    const user = [
      steps.length ? `The party's open quests:\n${renderQuestSteps(steps)}` : "The party's quest log holds no open quest.",
      passages.length ? `Lines of the play that speak of the steps:\n${passages.join("\n")}` : "",
      chapterLines.length ? `The story so far, chapter by chapter:\n${chapterLines.join("\n")}` : "",
      `The chapter that just closed, "${chapter.title}":\n${chapter.summary || chapter.highlights.join(" ") || "(no summary was written)"}`,
      tail ? `How that chapter ended, word for word:\n${tail}` : "",
      beatsDone.length ? `What the story has finished in this act:\n${beatsDone.join("\n")}` : "",
      arc && sagaComplete(arc)
        ? `The saga "${arc.saga?.title ?? ""}" is over and its central conflict is settled${arc.saga?.concluded ? `: ${arc.saga.concluded}` : "."}`
        : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    const { message, error } = await requestDmMessage(
      campaign.settings,
      [
        // A job it writes down is read on the party's log: in their language.
        { role: "system", content: withLanguage(QUEST_CHECK_SYSTEM, campaign.gameSettings.tableLanguage) },
        { role: "user", content: user },
      ],
      { meta: { task: "quest_check" }, timeoutMs: arcTextTimeoutMs() },
    );
    if (error) {
      return nothing;
    }
    const raw = stripReasoningArtifacts(typeof message?.content === "string" ? message.content : "");
    const check = parseQuestCheck(raw, steps.length);
    const record = storyRecord(campaign, play, "");
    const unseen = check.done.length ? unseenPlaces(campaignId) : [];
    const claims = check.done.map((claim) => ({ at: claim.at, missing: questUnproven(steps[claim.at].text, claim, { ...record, play: since[claim.at] }, unseen) }));
    if (process.env.DM_DEBUG) {
      console.log(`[dm-debug] quest check: ${raw.slice(0, 120)} -> done ${claims.map(({ at, missing }) => `${at + 1}${missing ? ` (${missing})` : ""}`).join(", ") || "none"}, taken ${check.taken?.title ?? "none"}`);
    }

    // The log as it stands now: the call was out for seconds, and a quest
    // the table settled meanwhile stays as they left it.
    const t = tableT(campaign);
    const ticked: string[] = [];
    const finished: string[] = [];
    let promised = false;
    const byQuest = new Map<string, string[]>();
    for (const { at } of claims.filter((claim) => claim.missing === null)) {
      const step = steps[at];
      byQuest.set(step.questId, [...(byQuest.get(step.questId) ?? []), step.objectiveId]);
    }
    for (const [questId, objectiveIds] of byQuest) {
      const quest = listQuests(campaignId).find((entry) => entry.id === questId);
      if (!quest || quest.status !== "active") {
        continue;
      }
      let objectives = quest.objectives;
      for (const objectiveId of objectiveIds) {
        const objective = objectives.find((entry) => entry.id === objectiveId);
        if (objective && !objective.done) {
          objectives = tickObjective(objectives, objectiveId, true);
          ticked.push(objective.text);
        }
      }
      // A quest with no step written was listed by its title: finished whole.
      const allDone = objectives.length ? objectives.every((objective) => objective.done) : objectiveIds.includes("");
      if (objectives === quest.objectives && !allDone) {
        continue;
      }
      editQuest(quest.id, { objectives, ...(allDone ? { status: "done" as const } : {}) });
      if (allDone) {
        finished.push(quest.title);
        noteAtTable(campaignId, t("Quest finished: {title}.", { title: quest.title }));
      }
    }

    // A promise the story made and nobody wrote on its quest.
    for (const { step, pay } of check.promised) {
      const quest = getQuest(steps[step].questId);
      const promise = readReward(pay);
      if (quest && promise && !quest.reward?.copper) {
        promiseReward(campaign, quest.id, promise);
        promised = true;
      }
    }
    // A job done for nobody in particular pays as it is finished; one with a
    // giver waits until the party meets them (quest-reward.ts settleQuestPay).
    for (const quest of listQuests(campaignId)) {
      if (quest.status === "done" && quest.visibility === "party" && quest.reward?.copper && !quest.reward.from) {
        payQuestReward(campaign, quest.id);
      }
    }

    let added: string | null = null;
    const job = check.taken;
    const all = listQuests(campaignId);
    if (job && !jobAlreadyLogged(job, all, campaign.gameSettings.tableLanguage) && all.filter((quest) => quest.status === "active").length < QUEST_LIMIT) {
      const pay = readReward(job.pay) ?? readReward(job.goal);
      const quest = insertQuest({ campaignId, title: job.title, objectives: normalizeObjectives([job.goal]), source: "dm", visibility: "party" });
      if (pay) {
        promiseReward(campaign, quest.id, pay);
      }
      added = job.title;
      noteAtTable(campaignId, t("New quest: {title}.", { title: job.title }));
    }
    if (ticked.length || finished.length || added || promised) {
      publishEphemeral(campaignId, "quests_updated", { at: Date.now() });
    }
    return { ticked, finished, added };
  } catch (error) {
    console.error(`[quests] campaign ${campaignId}: the quest check failed`, error);
    return nothing;
  }
}
