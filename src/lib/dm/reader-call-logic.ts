// The pure half of the per-turn readers' model call (reader-call.ts): what
// the call goes out with, where its answer is looked for, and when it is
// worth asking once more. The readers are the claims read, the hand-off
// read, the parting read, the NPC state guard and the read of a player's
// words: each answers one small JSON object and fails open, so a reply with
// no answer in it used to cost the table the check it was read for (audit
// 2026-12-06, D1 and D9).

// The most a reader's reply may run to. The largest answer any of them owes
// is the claims reader's: its schema's 40 claims (claims-logic.ts
// replySchema), about 1,600 tokens when each is a speaker line quoting a
// sentence, after up to 1,024 tokens of reasoning (the budget the app's own
// llama-server preset gives a model that thinks at any effort). The
// backend's own cap is 16,384, which a reader that ran away wrote in full,
// unstreamed, while the turn waited on it.
export const READER_REPLY_TOKENS = 3_000;

// What every reader call is sent with. No timeout of its own: the
// transport's applies, as it does to a story call, where the readers used to
// ask for the eight minutes a chapter summary may take
// (model-client.ts arcTextTimeoutMs).
export function readerCallOptions(meta: { task: string; turnId?: string }) {
  return { meta, thinking: false, temperature: 0, maxOutputTokens: READER_REPLY_TOKENS } as const;
}

// The text a reader's answer is in, or null when the reply holds none: the
// reply itself, or with nothing in the reply the reasoning beside it.
// llama-server files a gpt-oss answer written in the analysis channel under
// reasoning_content and leaves content empty.
export function readerAnswer(
  message: { content?: unknown; reasoning_content?: unknown } | undefined,
  readable: (text: string) => boolean,
): string | null {
  const content = String(message?.content ?? "");
  if (readable(content)) {
    return content;
  }
  const thought = message?.reasoning_content;
  return !content.trim() && typeof thought === "string" && readable(thought) ? thought : null;
}

// Whether a reply with no answer in it is asked for once more. Not one cut
// at its cap, which the same ask would cut again, and not an agent
// program's: no template parser sits between it and the server, so its
// reply is its answer (model.ts requestDmMessage), and a second ask is a
// second program run.
export function worthAskingAgain(finishReason: string | undefined, agentProgram: boolean): boolean {
  return finishReason !== "length" && !agentProgram;
}
