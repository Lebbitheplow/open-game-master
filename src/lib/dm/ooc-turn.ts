// The out-of-character answer to table talk put to the GM
// (src/lib/dm/ooc-question.ts): a few calls with the turn's whole prompt,
// written as table talk. It tells no story and runs none of a turn's
// after-effects. Its place is taken before the first call, so a move posted
// while the GM is answering lands after the answer and is still the newest
// line for the turn it wakes.
//
// It can put the record right. The answer used to have no tools at all, so
// "can I have that slot back?" got "I'll have the server correct it" and
// nothing changed (arc run 2026-12-26, three of three such answers). It may
// now call the tools that only change the record (OOC_RECORD_TOOLS); anything
// that rolls dice or moves the story is refused in so many words. A plain
// answer still makes no turn row. One that changes something runs under a row
// of its own, so the changes are filed, audited and reverted like any turn's.
import { allocateSeq, type Campaign } from "@/lib/db/campaigns";
import { createDmTurn, saveDmTurn, type DmTurn } from "@/lib/db/dm-turns";
import { insertCampaignMessage, listRecentMessages } from "@/lib/db/messages";
import { createDeltaBatcher } from "@/lib/dm/delta-buffer";
import { requestDmMessage } from "@/lib/dm/model";
import { ANSWER_THOUGHT_TOKENS } from "@/lib/dm/model-tuning-logic";
import {
  answerAlone,
  OOC_ANSWER_INSTRUCTION,
  OOC_PROMISE_PROMPT,
  OOC_RECORD_TOOLS,
  OOC_UNANSWERED_PREFIX,
  oocAnswer,
  oocToolRefusal,
  personNotAskedAbout,
  placeNotAskedAbout,
  promisesChange,
  questionLine,
  questionsToGm,
  withinAnAnswer,
  withoutPromise,
} from "@/lib/dm/ooc-question";
import { oocLedger } from "@/lib/dm/ooc-ledger";
import { lastResults, takeBackResults } from "@/lib/dm/ooc-results";
import { readTakeBack, resultsBlock, takenBackPrompt } from "@/lib/dm/ooc-results-logic";
import { refusedNoteFor } from "@/lib/dm/refused-calls";
import { extractToolCalls } from "@/lib/dm/rolls";
import { setDmStatus } from "@/lib/dm/status";
import { offeredAs } from "@/lib/dm/tool-merge-logic";
import type { ToolResult } from "@/lib/dm/tool-errors";
import { stripToolText } from "@/lib/dm/tool-text";
import { argsObject, type TurnContext } from "@/lib/dm/turn-context";
import { turnCallFit, turnMinOutputTokens } from "@/lib/dm/turn-fit";
import { answerModelCall, PARKED } from "@/lib/dm/turn-resolve";
import { noteTurnReuse, takeTurnHead } from "@/lib/dm/turn-warmup";
import { publishEphemeral, publishWithSeq } from "@/lib/events";
import { createStreamingArtifactFilter, extractStoryText } from "@/lib/story-prompt";

// An answer, a correction and the answer that says what changed; one more for
// an answer that promised a change and made none.
const OOC_CALLS = 3;
// How far back the questions put to the GM since its last word are looked for.
const QUESTION_LOOKBACK = 60;

// The answer as it is written, on the table's draft as the aside it becomes
// (MessageList.tsx). Only its first paragraph: what follows is read whole
// first, since a reply that goes on is often telling the story
// (ooc-question.ts answerAlone).
function asideStream(campaignId: string) {
  const filter = createStreamingArtifactFilter();
  let written = "";
  let sent = "";
  const batcher = createDeltaBatcher((text) => {
    written += text;
    const first = written.trimStart().split(/\n[ \t]*\n/)[0];
    // Held until a label of the model's own could have ended.
    if (first.length < 24 && first === written.trimStart()) {
      return;
    }
    const shown = oocAnswer(first);
    if (shown.length > sent.length && shown.startsWith(sent)) {
      publishEphemeral(campaignId, "dm_delta", { text: shown.slice(sent.length) });
      sent = shown;
    }
  });
  return {
    push: (text: string) => {
      const visible = filter.push(text);
      if (visible) {
        batcher.push(visible);
      }
    },
    // Whether the table was shown anything.
    end: (): boolean => {
      batcher.push(filter.flush());
      batcher.flush();
      return sent !== "";
    },
  };
}

export async function answerOutOfCharacter(
  campaign: Campaign,
  context: TurnContext,
  conversation: DmTurn["conversation"],
  trace: DmTurn["contextTrace"] | undefined,
  // The tools a turn's first call would carry, kept in the prompt so the
  // narrator's cache holds (turn-context.ts proseOnlyTools). The answer may
  // call the ones that only change the record.
  tools: unknown[],
  options: {
    // Whether a turn's first message stays the same from turn to turn here,
    // and the answer is read on the table's own slot (turn-warmup.ts).
    pinned: boolean;
    // Whether the table's model is asked to think before it calls a tool.
    thinking: boolean;
    // Files what the answer's calls write under their turn (turn-open.ts
    // bindTurn), once it has one.
    bind: (turnId: string) => void;
  },
) {
  const campaignId = campaign.id;
  const seq = allocateSeq(campaignId);
  let turn: DmTurn | null = null;
  try {
    const { slot } = tools.length ? await takeTurnHead(campaign.settings, campaignId, conversation, tools, { opens: true, pinned: options.pinned }) : {};
    // What the engine refused last turn is no secret from the table, and the
    // question is often about it ("why was Guidance refused?").
    const refused = refusedNoteFor(campaignId);
    // The last results, which the answer may take back one of (ooc-results.ts).
    const results = lastResults(campaignId);
    const asked = questionsToGm(listRecentMessages(campaignId, QUESTION_LOOKBACK)).map((line) => ({ who: context.sheetsById.get(line.characterId ?? "")?.name ?? "A player", content: line.content }));
    const question = questionLine(asked);
    const english = campaign.gameSettings.tableLanguage === "english";
    const messages: DmTurn["conversation"] = [...conversation, { role: "user", content: [OOC_ANSWER_INSTRUCTION, question, refused, oocLedger(campaignId), resultsBlock(results)].filter(Boolean).join("\n") }];
    const ownTurn = (held: DmTurn | null): DmTurn => {
      if (held) {
        return held;
      }
      const opened = createDmTurn(campaignId, messages);
      options.bind(opened.id);
      return opened;
    };
    let answer = "";
    let reminded = false;
    // Whether a call of the answer already changed the record.
    let changed = false;
    // What the first reply said beside its calls, for a question whose later
    // calls say nothing more.
    let beside = "";
    // Whether the question was asked of the model again, by itself, after a
    // call that failed: the run's one failure came back whole on the second
    // ask. That ask does not think.
    let askedAgain = false;
    let drafted = false;
    // The marks already dealt with: an answer that names one again beside its
    // words was told the result had not been taken back.
    const named = new Set<string>();
    // What came of them in the server's words, for an answer that never says.
    let settled = "";
    for (let made = 0; made < OOC_CALLS; made += 1) {
      const last = made === OOC_CALLS - 1;
      // An answer already on the table's draft is not written over by the call
      // that only adds to it.
      const aside = answer ? null : asideStream(campaignId);
      if (drafted && aside) {
        publishEphemeral(campaignId, "dm_draft_reset", { text: "" });
        drafted = false;
      }
      const { message, error, usage } = await requestDmMessage(campaign.settings, messages, {
        ...(slot !== undefined ? { slot } : {}),
        tools,
        toolChoice: tools.length && !last ? "auto" : "none",
        harness: { campaignId, turn: true },
        // Streamed, so the time allowed is for silence and not for the whole
        // reply, and a thought is stopped at its cap on any server: one ran to
        // 15,720 characters for a line of a sheet, and one to the time-out.
        onDelta: (text) => aside?.push(text),
        thinking: options.thinking && tools.length > 0 && !last && !askedAgain,
        thinkingTokens: ANSWER_THOUGHT_TOKENS,
        fit: turnCallFit({ contextTrace: trace ?? null }),
        minOutputTokens: turnMinOutputTokens(campaign),
        meta: { task: "ooc_answer" },
      });
      drafted = Boolean(aside?.end()) || drafted;
      if (slot !== undefined && !error && made === 0) {
        // Not what it carried: a state without the storyteller's secrets is no
        // turn's, and no snapshot is written of it.
        noteTurnReuse(campaign.settings, campaignId, usage?.cachedInputTokens);
      }
      if (error) {
        // The server's own words (a time-out, a setting to lower) are for who
        // runs it, and go to the log: the table read them as the answer.
        console.error(`[ooc] the answer's call ${made} failed (${error.status}): ${((await error.json().catch(() => null)) as { error?: string } | null)?.error ?? ""}`);
        if (!answer && !settled && !askedAgain) {
          askedAgain = true;
          made -= 1;
          continue;
        }
        break;
      }
      const { marks: said, text: wrote } = readTakeBack(stripToolText(extractStoryText(message?.content)).trim());
      const text = answerAlone(wrote, english);
      const calls = last ? [] : extractToolCalls(message?.tool_calls);
      const marks = said.filter((mark) => !named.has(mark));
      marks.forEach((mark) => named.add(mark));
      let taken = "";
      if (marks.length) {
        turn = ownTurn(turn);
        const { done, refused: kept } = takeBackResults(campaign, results, marks);
        taken = takenBackPrompt(done, kept);
        settled = done.length ? `Taken back: ${done.join("; ")}.` : `Not taken back: ${kept.join("; ")}.`;
        if (!calls.length && last) {
          answer ||= text;
          break;
        }
      }
      if (!calls.length && taken) {
        messages.push({ role: "assistant", content: text || "(taking a result back)" }, { role: "user", content: taken });
        continue;
      }
      if (!calls.length) {
        // The first answer is the one the table asked for. What a later call
        // says is what came of the change it promised, and goes behind it.
        answer = answer ? [withoutPromise(answer), text].filter(Boolean).join(" ") : text;
        // Promised and not made: asked once to make it, or to say who can. Not
        // once something was changed: a good answer that ended on "I'll move
        // the boat out then" was asked what it had not done, and its defence
        // of itself was posted in its place.
        if (answer && !reminded && !changed && !last && tools.length && english && promisesChange(answer)) {
          reminded = true;
          messages.push({ role: "assistant", content: answer }, { role: "user", content: OOC_PROMISE_PROMPT });
          continue;
        }
        break;
      }
      turn = ownTurn(turn);
      beside ||= text;
      messages.push({ role: "assistant", content: text, tool_calls: message?.tool_calls });
      for (const sent of calls) {
        let result: ToolResult;
        if (!OOC_RECORD_TOOLS.has(offeredAs(sent.name)) && !OOC_RECORD_TOOLS.has(sent.name)) {
          result = oocToolRefusal(sent.name);
        } else {
          const args = argsObject(sent.rawArguments);
          result = personNotAskedAbout(offeredAs(sent.name), args, question) ?? placeNotAskedAbout(offeredAs(sent.name), args, question, english) ?? (await answerModelCall(context, turn, sent));
          changed ||= !("error" in result) && !result[PARKED];
          // Nothing here waits on a player's dice: a call that would is told so.
          if (result[PARKED]) {
            result = oocToolRefusal(sent.name);
          }
        }
        messages.push({ role: "tool", ...(sent.id ? { tool_call_id: sent.id } : {}), content: JSON.stringify(result) });
      }
      if (taken) {
        messages.push({ role: "user", content: taken });
      }
      turn.conversation = messages;
      turn.callIndex = made + 1;
      saveDmTurn(turn);
    }
    answer ||= beside || settled;
    if (turn) {
      turn.conversation = messages;
      turn.status = "done";
      saveDmTurn(turn);
    }
    if (answer) {
      // No speech: an aside is not read aloud as narration.
      const inserted = insertCampaignMessage({
        campaignId,
        seq,
        authorType: "dm",
        content: oocAnswer(withinAnAnswer(answer)),
        speech: [],
        ...(turn ? { dmTurnId: turn.id } : {}),
      });
      publishWithSeq(campaignId, allocateSeq(campaignId), "message_added", { message: inserted });
      return;
    }
    if (drafted) {
      publishEphemeral(campaignId, "dm_draft_reset", { text: "" });
    }
    // A question that got no answer says so, rather than leaving the player
    // waiting on one that never comes.
    const notice = insertCampaignMessage({
      campaignId,
      seq,
      authorType: "system",
      glyph: "cue-bell",
      content: `${OOC_UNANSWERED_PREFIX}. Ask again, or carry on.`,
    });
    publishWithSeq(campaignId, allocateSeq(campaignId), "message_added", { message: notice });
  } finally {
    if (turn && turn.status !== "done") {
      turn.status = "done";
      saveDmTurn(turn);
    }
    setDmStatus(campaignId, "idle");
  }
}
