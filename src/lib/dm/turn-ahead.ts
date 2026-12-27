// The next turn's prompt as far as it is known when a turn ends: the rules,
// a fight's rules, the standing state and the transcript up to the GM's last
// reply. Everything before the moment (src/lib/dm/prompt.ts
// stateBeforeAnswers).
//
// A local narrator's server reads only what follows the part of the prompt it
// still holds, and a model that cannot drop the end of what it read (Qwen's
// hybrid layers, a sliding window) is held by its server at checkpoints: one
// where the last user message of a request starts, a few a slot, oldest
// thrown away first. Measured on a recorded campaign (arc run, 2026-12-26):
// the only checkpoint that outlived a turn was the one at the end of the
// rules, so the first call of each of 178 turns read 7,500 to 24,000 tokens
// again, 18 to 58 seconds of each wait, where the prompt itself had changed
// in 2,300 to 5,600.
//
// So this part is sent ahead while the table reads (turn-warmup.ts
// warmNextTurn), closed by one short user message: the server's checkpoint
// then stands where the turn's own first call goes on from.
//
// It is built by the builder the turn uses, from the state the last turn
// used with what a turn can change read again from the database. What is
// said once (a director's steer, a whisper, the world's sparks) rides in the
// moment and is left out. If the two ever differ the turn loses nothing but
// the head start: its own call sends its own prompt, and openTurn says where
// they parted (DM_DEBUG).
import { getCampaignById, getCampaignSummaryState, listMembers } from "@/lib/db/campaigns";
import { listChapters } from "@/lib/db/chapters";
import { listMessagesPage, listRecentMessages, toldMessages } from "@/lib/db/messages";
import { listDmPrepNotes, listPublicCampaignNotes } from "@/lib/db/notes";
import { listPins } from "@/lib/db/pins";
import { peakImportanceByChapter } from "@/lib/db/scene-chunks";
import { listSheets } from "@/lib/db/sheets";
import { factionsBlockFor } from "@/lib/dm/faction-attention";
import { sceneHistory } from "@/lib/dm/party-split";
import { buildDmMessages, type DmGameState } from "@/lib/dm/prompt";
import { relationshipRosterForPrompt } from "@/lib/dm/relationship-tools";
import { buildEncounterState } from "@/lib/dm/turn-encounter-state";
import { THIS_FIGHT_HEADING, THIS_MOMENT_HEADING, THIS_ROUND_HEADING } from "@/lib/prompt-boundary";
import { settingHere } from "@/lib/realms/realm-here";
import { serverEnv } from "@/lib/server-env";
import type { ChatMessage } from "@/lib/model-client";

declare global {
  var __odmTurnPrompts: Map<string, DmGameState> | undefined;
  var __odmTurnsAhead: Map<string, ChatMessage[]> | undefined;
}

function prompts() {
  return (globalThis.__odmTurnPrompts ??= new Map<string, DmGameState>());
}

// What was last sent ahead for each table, until its turn has been compared
// with it.
function sentAhead() {
  return (globalThis.__odmTurnsAhead ??= new Map<string, ChatMessage[]>());
}

const textOf = (message: ChatMessage | undefined) => (typeof message?.content === "string" ? message.content : "");

// A turn built its prompt from this state (src/lib/dm/turn-open.ts).
export function rememberTurnPrompt(campaignId: string, state: DmGameState, conversation: readonly ChatMessage[]): void {
  prompts().set(campaignId, state);
  const ahead = sentAhead().get(campaignId);
  sentAhead().delete(campaignId);
  if (ahead && serverEnv("DM_DEBUG") === "1") {
    const parted = ahead.findIndex((message, index) => message.role !== conversation[index]?.role || textOf(message) !== textOf(conversation[index]));
    console.log(
      parted < 0
        ? `[dm-debug] read-ahead: the turn's prompt opens on all ${ahead.length} messages sent ahead`
        : `[dm-debug] read-ahead: the turn's prompt parts from what was sent ahead at message ${parted} of ${ahead.length} ("${textOf(ahead[parted]).slice(0, 60)}")`,
    );
  }
}

// The read-ahead that went out, for the comparison above.
export function noteSentAhead(campaignId: string, messages: ChatMessage[]): void {
  sentAhead().set(campaignId, messages);
}

// The next turn's messages before the moment, or null when they cannot be
// known: no turn has run since the app started, the table's prompt follows
// the players' words (a small window), or its rules are no longer `rules`.
export function nextTurnPrefix(campaignId: string, rules: string): ChatMessage[] | null {
  const last = prompts().get(campaignId);
  const campaign = getCampaignById(campaignId);
  if (!last || !campaign || !last.momentApart || !last.stateAfterRules || last.momentAfterHistory || last.ruleContext) {
    return null;
  }
  const sheets = listSheets(campaignId);
  const history = sceneHistory(campaign, listRecentMessages(campaignId, 400));
  const { summary, coveredCount } = getCampaignSummaryState(campaignId);
  const chapterImportance = peakImportanceByChapter(campaignId);
  // As openTurn reads them (turn-open.ts): whatever stands before the moment
  // and a turn, its upkeep or the table can change.
  const state: DmGameState = {
    ...last,
    campaign,
    sheets,
    members: listMembers(campaignId),
    encounter: buildEncounterState(campaignId, sheets),
    storySummary: summary,
    summaryCoveredSeq: coveredCount ? (listMessagesPage(campaignId, coveredCount - 1, 1)[0]?.seq ?? history.at(-1)?.seq ?? null) : null,
    factionsBlock: factionsBlockFor(campaignId, { forTable: false }),
    // Whether anyone has a standing decides a line of the rules; the
    // standings themselves ride in the moment.
    relationships: campaign.gameSettings.relationships === "off" ? [] : relationshipRosterForPrompt(campaignId),
    ...(last.setting ? { setting: settingHere(campaign) } : {}),
    pins: listPins(campaignId).map((pin) => ({ text: pin.text })),
    chapters: listChapters(campaignId)
      .filter((chapter) => chapter.status === "closed")
      .map((chapter) => ({
        id: chapter.id,
        index: chapter.index,
        title: chapter.title,
        oneLiner: chapter.highlights[0] ?? "",
        summary: chapter.summary || chapter.highlights[0] || "",
        importance: chapterImportance.get(chapter.id),
      })),
    publicNotes: listPublicCampaignNotes(campaignId, 10).map((note) => ({ pinned: note.pinned, title: note.title, body: note.body })),
    dmPrepNotes: listDmPrepNotes(campaignId, 8).map((note) => ({ title: note.title, body: note.body })),
    // Said once, to the turn they were armed for; all of it rides in the
    // moment or after it.
    directorBlock: "",
    directorNotes: [],
    pendingPlayerWhispers: [],
    factCue: "",
    conversation: null,
    contextTrace: undefined,
  };
  const messages = buildDmMessages(state, toldMessages(history));
  const end = state.contextTrace?.shape?.historyEnd ?? -1;
  const moment = textOf(messages[end]);
  if (textOf(messages[0]) !== rules || !(moment.startsWith(THIS_MOMENT_HEADING) || moment.startsWith(THIS_ROUND_HEADING))) {
    return null;
  }
  return messages.slice(0, end);
}

// The fight's rules a prefix carries after the rules, if any.
export function fightRulesOf(prefix: readonly ChatMessage[]): string | undefined {
  const second = textOf(prefix[1]);
  return second.startsWith(THIS_FIGHT_HEADING) ? second : undefined;
}
