// The next turn's prompt as far as it is known when a turn ends: the rules,
// a fight's rules, the game state as it stands and the transcript up to the
// GM's last reply. Everything before the lines told after the transcript
// (src/lib/dm/prompt.ts nowLast, in a fight fightStateLast).
//
// A local narrator's server reads only what follows the part of the prompt it
// still holds, and a model that cannot drop the end of what it read (Qwen's
// hybrid layers, a sliding window) is held by its server at checkpoints: one
// where the last user message of a request starts, a few a slot, oldest
// thrown away first. Measured on a recorded campaign (arc run, 2026-12-26):
// the only checkpoint that outlived a turn was the one at the end of the
// rules, so the first call of each of 178 turns read 7,500 to 24,000 tokens
// again, 18 to 58 seconds of each wait.
//
// So this part is sent ahead while the table reads (turn-warmup.ts
// warmNextTurn), closed by one short user message: the server's checkpoint
// then stands where the turn's own first call goes on from, and that call
// reads the date, what the newest lines bring up and the lines themselves.
// Only to a server that has shown it keeps a slot for the table
// (prompt-snapshot.ts askPromptSlots): to any other address it would be one
// more request of the whole prompt after every turn, kept by nobody.
//
// It is built by the builder the turn uses, from the table as it stands once
// the turn has ended (src/lib/dm/turn-state.ts nextTurnPrefix): the turn's
// own minutes, hit points, items, ticked steps, people and place are written
// by then. What nobody can know yet rides after the transcript and is left
// out. If the two ever differ (a player changed a sheet between turns, the
// lead a setting) the turn loses nothing but the head start: its own call
// sends its own prompt, a server that cannot go back has its rules put back
// first (turnParted), and DM_DEBUG says at which message they parted.
//
// This module only keeps the notes; it imports nothing of the turn. A note
// holds no word of a prompt, only a digest of each message: the state it
// would otherwise keep is the GM's alone and would outlive its table.
import { createHash } from "node:crypto";
import { THIS_FIGHT_HEADING } from "@/lib/prompt-boundary";
import { serverEnv } from "@/lib/server-env";

type Said = { role: string; content?: unknown };
// One digest a message, in order.
export type AheadNote = { key: string; digests: string[] };

declare global {
  var __odmTurnsAheadable: Map<string, boolean> | undefined;
  var __odmTurnsAhead: Map<string, string[]> | undefined;
  var __odmTurnsParted: Map<string, number> | undefined;
  var __odmTurnsRead: Map<string, string> | undefined;
  var __odmStoriesSaved: Map<string, AheadNote> | undefined;
  var __odmSlotsAhead: Map<string, AheadNote> | undefined;
  var __odmLastAhead: Map<string, AheadNote> | undefined;
}

// Whether each table's last turn was built in a way that can be sent ahead.
function aheadable() {
  return (globalThis.__odmTurnsAheadable ??= new Map<string, boolean>());
}

// What was last sent ahead for each table, until its turn has been compared
// with it.
function sentAhead() {
  return (globalThis.__odmTurnsAhead ??= new Map<string, string[]>());
}

// The message at which each table's opening turn left what was sent ahead of
// it, until its first call has asked.
function parted() {
  return (globalThis.__odmTurnsParted ??= new Map<string, number>());
}

// What each campaign's narrator was last sent ahead and has read, until a
// turn's own call takes the slot.
export function readAheadMarks() {
  return (globalThis.__odmTurnsRead ??= new Map<string, string>());
}

// What each table's story snapshot holds (prompt-snapshot.ts
// keepPromptAhead): the messages read ahead when it was written. A prompt
// that goes on from them has that file put back; any other the rules', whose
// checkpoint at the end of the rules is the one it needs.
export function storiesSaved() {
  return (globalThis.__odmStoriesSaved ??= new Map<string, AheadNote>());
}

// What each table's slot was last read ahead with, until a turn's call takes
// it: a read-ahead that goes on from that needs nothing put back.
export function slotsAhead() {
  return (globalThis.__odmSlotsAhead ??= new Map<string, AheadNote>());
}

// And what each table was last sent ahead and read, kept across its turns:
// a read-ahead that goes on from it found the state standing as it stood a
// turn ago, which is when the story's snapshot is worth writing.
export function lastAhead() {
  return (globalThis.__odmLastAhead ??= new Map<string, AheadNote>());
}

const textOf = (message: Said | undefined) => (typeof message?.content === "string" ? message.content : "");
const digestOf = (message: Said) => createHash("sha1").update(`${message.role}\u0000${textOf(message)}`).digest("hex");

export function digestsOf(messages: readonly Said[]): string[] {
  return messages.map(digestOf);
}

// Whether `conversation` opens on every message `digests` were taken of.
export function opensOn(conversation: readonly Said[], digests: readonly string[]): boolean {
  return digests.length <= conversation.length && digests.every((digest, index) => digest === digestOf(conversation[index]));
}

// A turn built its prompt this way (src/lib/dm/turn-open.ts): the next one's
// can be sent ahead when the narrator's server keeps a slot for the table
// (`readAhead`), the state stands apart from the rules, and no small window
// chose the rules by the players' words.
export function rememberTurnPrompt(campaignId: string, state: { readAhead?: boolean; momentApart?: boolean; stateAfterRules?: boolean; momentAfterHistory?: boolean; ruleContext?: unknown }): void {
  aheadable().set(campaignId, Boolean(state.readAhead && state.momentApart && state.stateAfterRules && !state.momentAfterHistory && !state.ruleContext));
}

// False until a turn has run since the app started: the narrator's window
// and tools are known from then on.
export function turnCanBeSentAhead(campaignId: string): boolean {
  return aheadable().get(campaignId) === true;
}

// The read-ahead that went out, for the comparison below.
export function noteSentAhead(campaignId: string, digests: string[]): void {
  sentAhead().set(campaignId, digests);
}

// A turn, or an out-of-character answer, built its prompt: whether it opens
// on what was sent ahead of it.
export function noteTurnOpens(campaignId: string, conversation: readonly Said[]): void {
  const ahead = sentAhead().get(campaignId);
  sentAhead().delete(campaignId);
  parted().delete(campaignId);
  if (!ahead) {
    return;
  }
  const at = ahead.findIndex((digest, index) => !conversation[index] || digest !== digestOf(conversation[index]));
  if (at >= 0) {
    parted().set(campaignId, at);
  }
  if (serverEnv("DM_DEBUG") === "1") {
    console.log(
      at < 0
        ? `[dm-debug] read-ahead: the turn's prompt opens on all ${ahead.length} messages sent ahead`
        : `[dm-debug] read-ahead: the turn's prompt parts from what was sent ahead at message ${at} of ${ahead.length} (the turn's reads "${textOf(conversation[at]).slice(0, 60)}")`,
    );
  }
}

// Asked once by the turn's first call (turn-warmup.ts takeTurnHead): whether
// its prompt left what the narrator was sent ahead.
export function turnParted(campaignId: string): boolean {
  return parted().delete(campaignId);
}

// A table that ended, was deleted or went back to its lobby: nothing of its
// turns is kept, and nothing is read ahead for it until a turn has run again.
export function forgetTurnsAhead(campaignId: string): void {
  for (const store of [aheadable(), sentAhead(), parted(), readAheadMarks(), storiesSaved(), slotsAhead(), lastAhead()]) {
    store.delete(campaignId);
  }
}

// The fight's rules a prefix carries after the rules, if any.
export function fightRulesOf(prefix: readonly Said[]): string | undefined {
  const second = textOf(prefix[1]);
  return second.startsWith(THIS_FIGHT_HEADING) ? second : undefined;
}
