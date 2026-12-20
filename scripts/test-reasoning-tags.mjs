// A reasoning block a model writes into its reply under a tag the template
// left in is never story (src/lib/story-prompt.ts), the <antThinking> form
// included: Qwen3.6-35B wrote one mid-sentence into a fight's last narration
// and the table read it (play test 2026-12-19).
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { createStreamingArtifactFilter, endsInsideReasoning, stripReasoningArtifacts } = await import("../src/lib/story-prompt.ts");

const LEAK = "Der letzte Goblin bricht zusammen, und <antThinking> Wait, the fight ended. I need to check if I should resolve Sera's death before narrating. </antThinking>Stille legt sich über das Lager.";
const STORY = "Der letzte Goblin bricht zusammen, und Stille legt sich über das Lager.";

assert.equal(stripReasoningArtifacts(LEAK), STORY, "a whole reply keeps its thinking");

let streamed = "";
const filter = createStreamingArtifactFilter();
for (const piece of LEAK.match(/.{1,7}/gs)) {
  streamed += filter.push(piece);
}
streamed += filter.flush();
assert.equal(streamed.replace(/\s+/g, " ").trim(), STORY, "a streamed reply shows its thinking");

assert.equal(endsInsideReasoning("Die Goblins fliehen. <antThinking> Should I end the fight"), true);
assert.equal(stripReasoningArtifacts("<think>plan</think>Kara draws her blade."), "Kara draws her blade.", "the tags it read before still go");

console.log("test-reasoning-tags: 4 passed");
