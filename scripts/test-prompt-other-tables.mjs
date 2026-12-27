// The tables a change to the local narrator's prompt must not touch.
//
// The prompt order with the state before the transcript and the date after
// it, and the prompt sent ahead of each turn, are for one kind of table: a
// custom address whose server has shown that it keeps a slot for the table
// (src/lib/dm/turn-warmup.ts narratorKeepsTableSlot). Every other table reads
// what it read before: a cloud provider, the Ollama provider, an agent
// program, any other custom address, the compact and short-rules profiles, a
// 16K window, in a fight and out of one.
//
// Held two ways:
// 1. scripts/fixtures/prompt-other-tables.json holds each of those prompts as
//    it was built at commit 56a4e317a, before the change: a digest of every
//    message. The same table is built here and compared, message by message.
//    A change that means to alter these prompts records them again
//    (RECORD_PROMPT_TABLES=1) and says so in its pull request.
// 2. which of the four fields each provider's table is built with, and that
//    none of them is read ahead: a real state from src/lib/dm/turn-state.ts.
//
// Usage: npx vitest run scripts/test-prompt-other-tables.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { promptTableCases } from "./lib/prompt-table-cases.mjs";
import { openWorld } from "./lib/enforce-world.mjs";

const file = path.join(import.meta.dirname, "fixtures", "prompt-other-tables.json");
const cases = await promptTableCases();

if (process.env.RECORD_PROMPT_TABLES === "1") {
  fs.writeFileSync(file, `${JSON.stringify({ cases: Object.fromEntries(cases.map((entry) => [entry.name, entry.messages.map((message) => `${message.role} ${message.chars} ${message.digest}`)])) }, null, 1)}\n`);
  console.log(`recorded ${cases.length} prompts to ${path.basename(file)}`);
} else {
  const recorded = JSON.parse(fs.readFileSync(file, "utf8")).cases;
  assert.deepEqual(cases.map((entry) => entry.name).sort(), Object.keys(recorded).sort(), "the cases built are not the cases recorded");
  for (const entry of cases) {
    const built = entry.messages.map((message) => `${message.role} ${message.chars} ${message.digest}`);
    const was = recorded[entry.name];
    const at = built.findIndex((message, index) => message !== was[index]);
    assert.ok(
      at < 0 && built.length === was.length,
      `${entry.name}: the prompt is not the one recorded. Message ${at < 0 ? Math.min(built.length, was.length) : at} of ${built.length} (recorded ${was.length}) is "${built[at] ?? "missing"}", recorded "${was[at] ?? "missing"}"`,
    );
  }
  console.log(`ok: ${cases.length} prompts of the tables this must not touch are the ones recorded`);

  // Which table each provider's is, as a turn builds it.
  const { turnPromptState } = await import("../src/lib/dm/turn-state.ts");
  const { loadContext } = await import("../src/lib/dm/turn-context.ts");
  const { getCampaignById } = await import("../src/lib/db/campaigns.ts");
  const { renderVariantRules } = await import("../src/lib/dm/rules-logic.ts");
  const world = await openWorld();
  world.addHero({ name: "Kara", class: "fighter", level: 1 });
  const table = getCampaignById(world.campaignId);
  const stateFor = (settings) => {
    const campaign = { ...table, settings: { ...table.settings, ...settings } };
    const retrieval = { variantRulesBlock: renderVariantRules(campaign.gameSettings.variantRules, campaign.gameSettings.levelUp), houseRulesBlock: "", loreBlock: "" };
    return turnPromptState(campaign, [], loadContext(campaign), {
      oocOnly: false,
      toolTokens: 0,
      retrieval,
      standingRetrieval: retrieval,
      encounter: null,
      ruleContext: null,
      steadyRules: false,
      regionalAway: new Set(),
      factCue: "",
      conversation: null,
      directorBlock: "",
      directorNotes: [],
      pendingPlayerWhispers: [],
      leavingNotes: [],
    });
  };
  const fields = (state) => ({ stateAfterRules: Boolean(state.stateAfterRules), momentApart: Boolean(state.momentApart), readAhead: Boolean(state.readAhead), standing: state.standing !== undefined });
  const chat = { stateAfterRules: true, momentApart: false, readAhead: false, standing: false };
  for (const [what, settings, expected] of [
    ["a cloud provider", { textProvider: "openrouter" }, chat],
    ["the Ollama provider", { textProvider: "local" }, chat],
    ["an agent program", { textProvider: "harness" }, { ...chat, stateAfterRules: false }],
    // A hosted service that speaks the same API, with a key: a custom address
    // like any other until its server answers the slot questions.
    ["a custom address that never answered about its slots", { textProvider: "custom", customBaseUrl: "https://api.example.com/v1", customModel: "some-model", customApiKey: "k" }, { ...chat, momentApart: true }],
  ]) {
    assert.deepEqual(fields(stateFor(settings)), expected, `${what} is built as another kind of table`);
  }
  console.log("ok: a cloud provider, Ollama, an agent program and an unanswering custom address are none of them read ahead");
  console.log("PASS: the tables a local narrator's prompt order must not touch read what they read");
}
