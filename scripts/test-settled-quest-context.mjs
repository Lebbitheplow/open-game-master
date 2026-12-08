import assert from "node:assert/strict";
import { renderSettledQuestsForPrompt } from "../src/lib/dm/quest-logic.ts";

const quest = (title, overrides = {}) => ({
  id: title, campaignId: "table", title, status: "done", objectives: [],
  source: "dm", sourceRef: "", visibility: "party",
  createdAt: "2026-01-01", updatedAt: "2026-01-01", ...overrides,
});

const recent = [2, 3, 4, 5].map((n) => quest(`Recent ${n}`, { updatedAt: `2026-01-0${n}` }));
const earlier = quest("Die vermisste Botenrolle");
const hidden = quest("Hidden task", { status: "hidden" });
const secret = quest("Secret task", { visibility: "dm", updatedAt: "2026-01-06" });
const retry = quest("Die vermisste Botenrolle", { id: "retry", status: "active" });

const named = renderSettledQuestsForPrompt([...recent, earlier, hidden, secret], "Ist DIE VERMISSTE BOTENROLLE erledigt?");
assert.match(named, /authoritative over earlier narration and NPC dialogue/);
assert.match(named, /Botenrolle: completed/);
assert.match(named, /Recent 5: completed/);
assert.doesNotMatch(named, /Recent 2|Hidden task|Secret task/);
assert.doesNotMatch(renderSettledQuestsForPrompt([...recent, earlier], "Wir gehen."), /Botenrolle/);
assert.equal(renderSettledQuestsForPrompt([hidden, secret, retry], "Hidden task? Secret task?"), "");
assert.equal(renderSettledQuestsForPrompt([earlier], earlier.title, 20), "");
assert.ok(named.length <= 600);

const ambiguous = renderSettledQuestsForPrompt([earlier, retry, { ...secret, title: earlier.title }], earlier.title);
assert.match(ambiguous, /2 distinct quests \(1 open, 1 completed\); clarify/);
assert.match(renderSettledQuestsForPrompt([quest("The crossing", { status: "failed" })], ""), /The crossing: failed/);
console.log("settled-quest-context: all passed");
