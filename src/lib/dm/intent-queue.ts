// The DM console's "waiting on you" queue, read from the transcript.
//
// Live, the queue is fed by dm_intent_queued events and cleared by the DM's
// next narration. Those events are never replayed: a reload, a second
// device or a reconnect resumes the stream at the latest seq, and the queue
// came back empty while players still waited. The same rule read off the
// loaded messages rebuilds it: every player action (table talk excepted)
// after the last DM passage that answered the party. A beat is a DM passage
// that records play rather than answering it, so it answers nothing. A card
// the GM resolved as played (issue 685, src/lib/dm/resolve-card.ts) is
// answered too, unless it rode with typed words (discussion 1762): the card
// is resolved and the words wait on, so the row stays until the GM narrates.
//
// Pure, for scripts/test-intent-queue.mjs.

import { isNarration } from "@/lib/dm/ooc-question";

export type QueuedIntent = { messageId: string; userId: string; characterId: string; seq: number };

type MessageLike = {
  id: string;
  seq: number;
  authorType: string;
  userId: string | null;
  characterId: string | null;
  content: string;
  cardResolvedAt?: string;
  // A line said out of turn in a fight (fight-aside-logic.ts) is nothing to
  // adjudicate: it never joins the GM's list.
  // The words typed beside an attached card (discussion 1762) still wait
  // once the card is resolved: only the GM's narration answers them.
  intent?: { aside?: boolean; attached?: string } | null;
};

export function queuedIntents(messages: MessageLike[], beatMessageIds: Iterable<string>): QueuedIntent[] {
  const beats = new Set(beatMessageIds);
  const answered = messages.reduce(
    (latest, message) =>
      isNarration(message) && !beats.has(message.id) && message.seq > latest ? message.seq : latest,
    0,
  );
  return messages
    .filter(
      (message) =>
        message.authorType === "player" &&
        message.seq > answered &&
        (!message.cardResolvedAt || Boolean(message.intent?.attached)) &&
        !message.intent?.aside &&
        !message.content.startsWith("(ooc) "),
    )
    .sort((a, b) => a.seq - b.seq)
    .map((message) => ({
      messageId: message.id,
      userId: message.userId ?? "",
      characterId: message.characterId ?? "",
      seq: message.seq,
    }));
}
