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
import { insertCampaignMessage } from "@/lib/db/messages";
import { requestDmMessage } from "@/lib/dm/model";
import {
  OOC_ANSWER_INSTRUCTION,
  OOC_PROMISE_PROMPT,
  OOC_RECORD_TOOLS,
  OOC_UNANSWERED_PREFIX,
  oocAnswer,
  oocToolRefusal,
  promisesChange,
  withinAnAnswer,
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
import type { TurnContext } from "@/lib/dm/turn-context";
import { turnCallFit, turnMinOutputTokens } from "@/lib/dm/turn-fit";
import { answerModelCall, PARKED } from "@/lib/dm/turn-resolve";
import { noteTurnReuse, takeTurnHead } from "@/lib/dm/turn-warmup";
import { publishWithSeq } from "@/lib/events";
import { releaseHarnessConversation } from "@/lib/harness/bridge";
import { extractStoryText } from "@/lib/story-prompt";

// An answer, a correction and the answer that says what changed; one more for
// an answer that promised a change and made none.
const OOC_CALLS = 3;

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
  // What the calls are kept under, for the end below.
  let asked: DmTurn["conversation"] | null = null;
  try {
    const { slot } = tools.length ? await takeTurnHead(campaign.settings, campaignId, conversation, tools, { opens: true, pinned: options.pinned }) : {};
    // What the engine refused last turn is no secret from the table, and the
    // question is often about it ("why was Guidance refused?").
    const refused = refusedNoteFor(campaignId);
    // The last results, which the answer may take back one of (ooc-results.ts).
    const results = lastResults(campaignId);
    const messages: DmTurn["conversation"] = [...conversation, { role: "user", content: [OOC_ANSWER_INSTRUCTION, refused, oocLedger(campaignId), resultsBlock(results)].filter(Boolean).join("\n") }];
    asked = messages;
    const ownTurn = (held: DmTurn | null): DmTurn => {
      if (held) {
        return held;
      }
      const opened = createDmTurn(campaignId, messages);
      options.bind(opened.id);
      return opened;
    };
    let answer = "";
    let failure = "";
    let reminded = false;
    // The marks already dealt with: an answer that names one again beside its
    // words was told the result had not been taken back.
    const named = new Set<string>();
    // What came of them in the server's words, for an answer that never says.
    let settled = "";
    for (let made = 0; made < OOC_CALLS; made += 1) {
      const last = made === OOC_CALLS - 1;
      const { message, error, usage } = await requestDmMessage(campaign.settings, messages, {
        ...(slot !== undefined ? { slot } : {}),
        tools,
        toolChoice: tools.length && !last ? "auto" : "none",
        harness: { campaignId, turn: true },
        thinking: options.thinking && tools.length > 0 && !last,
        fit: turnCallFit({ contextTrace: trace ?? null }),
        minOutputTokens: turnMinOutputTokens(campaign),
        meta: { task: "ooc_answer" },
      });
      if (slot !== undefined && !error && made === 0) {
        // Not what it carried: a state without the storyteller's secrets is no
        // turn's, and no snapshot is written of it.
        noteTurnReuse(campaign.settings, campaignId, usage?.cachedInputTokens);
      }
      if (error) {
        failure = ((await error.json().catch(() => null)) as { error?: string } | null)?.error ?? "";
        break;
      }
      const { marks: said, text } = readTakeBack(stripToolText(extractStoryText(message?.content)).trim());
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
          answer = text;
          break;
        }
      }
      if (!calls.length && taken) {
        messages.push({ role: "assistant", content: text || "(taking a result back)" }, { role: "user", content: taken });
        continue;
      }
      if (!calls.length) {
        answer = text;
        // Promised and not made: asked once to make it, or to say who can.
        if (answer && !reminded && !last && tools.length && campaign.gameSettings.tableLanguage === "english" && promisesChange(answer)) {
          reminded = true;
          messages.push({ role: "assistant", content: answer }, { role: "user", content: OOC_PROMISE_PROMPT });
          continue;
        }
        break;
      }
      turn = ownTurn(turn);
      messages.push({ role: "assistant", content: text, tool_calls: message?.tool_calls });
      for (const sent of calls) {
        let result: ToolResult;
        if (!OOC_RECORD_TOOLS.has(offeredAs(sent.name)) && !OOC_RECORD_TOOLS.has(sent.name)) {
          result = oocToolRefusal(sent.name);
        } else {
          result = await answerModelCall(context, turn, sent);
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
    answer ||= settled;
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
    // A question that got no answer says so, rather than leaving the player
    // waiting on one that never comes.
    const notice = insertCampaignMessage({
      campaignId,
      seq,
      authorType: "system",
      glyph: "cue-bell",
      content: `${OOC_UNANSWERED_PREFIX}${failure ? ` (${failure.slice(0, 300)})` : ""}. Ask again, or carry on.`,
    });
    publishWithSeq(campaignId, allocateSeq(campaignId), "message_added", { message: notice });
  } finally {
    // An agent program that answered is stopped with the answer, as a turn's
    // is (turn.ts). Left to its idle timer it held one of the few turn slots
    // for ten minutes: two questions, and the table's next move waited on
    // nothing until it timed out (reported from play on 2026-12-29).
    if (asked) {
      releaseHarnessConversation(asked);
    }
    if (turn && turn.status !== "done") {
      turn.status = "done";
      saveDmTurn(turn);
    }
    setDmStatus(campaignId, "idle");
  }
}
