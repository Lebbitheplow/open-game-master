// The out-of-character answer on the table's draft while it is written
// (ooc-turn.ts).
import { createDeltaBatcher } from "@/lib/dm/delta-buffer";
import { oocAnswer } from "@/lib/dm/ooc-question";
import { publishEphemeral } from "@/lib/events";
import { createStreamingArtifactFilter } from "@/lib/story-prompt";

// The answer as it is written, on the table's draft as the aside it becomes
// (MessageList.tsx). Only its first paragraph: what follows is read whole
// first, since a reply that goes on is often telling the story
// (ooc-question.ts answerAlone).
export function asideStream(campaignId: string) {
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

// Takes what was shown of an answer off the table again.
export function clearAside(campaignId: string): void {
  publishEphemeral(campaignId, "dm_draft_reset", { text: "" });
}
