// Who speaks in a passage while it is still streaming. The table used to read
// the whole of it as plain prose, and the speaker cards came only once the
// turn had read it over, seconds later: every card was laid out at once under
// a reader halfway through (issue 1612). Now each line's speaker goes out with
// the words that settle it, read from the passage's own words with no model
// call, and the reading of the finished passage (speech-lines.ts
// modelTextLines) starts from the same lines.

import type { Campaign } from "@/lib/db/campaigns";
import { settledDraft } from "@/lib/dm/draft-speech-logic";
import { modelWordLines, structuralReading, type StructuralReading } from "@/lib/dm/speech-lines";
import { hasQuotedLine, type SpokenLine } from "@/lib/dm/speech";

export type DraftSpeech = {
  // The next words the table is shown; the lines they settled, if any.
  push: (text: string) => SpokenLine[];
  // The passage is over: the lines its last words settle.
  end: () => SpokenLine[];
};

// One model call's text. The table's people are read when its first line
// settles, so a call that quotes nobody costs nothing.
export function draftSpeech(campaign: Pick<Campaign, "id" | "gameSettings" | "storyArc">): DraftSpeech {
  let written = "";
  // How much of it has been read, in characters.
  let read = 0;
  let reading: StructuralReading | null = null;
  const sent = new Set<string>();
  const settle = (settled: string): SpokenLine[] => {
    if (settled.length <= read) {
      return [];
    }
    read = settled.length;
    try {
      reading ??= structuralReading(campaign);
      // A line keeps the speaker it was first shown with until the passage
      // is finished: a card that changed hands mid-read is another jump.
      const fresh = modelWordLines(campaign, settled, reading).filter((entry) => !sent.has(entry.line));
      fresh.forEach((entry) => sent.add(entry.line));
      return fresh;
    } catch (error) {
      // The story is worth more than its cards: the words go out plain.
      console.warn(`[dm-turn] who speaks in the draft was not read (${error instanceof Error ? error.message : "error"})`);
      return [];
    }
  };
  return {
    push(text) {
      written += text;
      return settle(settledDraft(written));
    },
    end: () => (hasQuotedLine(written) ? settle(written) : []),
  };
}
