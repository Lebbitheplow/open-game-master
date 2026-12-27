// The world behind the party keeps to one story (run of 2026-12-26): a
// rivalry has one outcome, a townsperson does not settle the story's own
// question off screen, and a world thread the story is about holds one step
// from its end while the story is still being played. On a real database,
// with the dice held.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register, syncBuiltinESMExports } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-world-threads-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");

register("./lib/register-alias.mjs", import.meta.url);

const { createUser } = await import("../src/lib/db/users.ts");
const { createCampaign, getCampaignById, setStoryArc } = await import("../src/lib/db/campaigns.ts");
const { listNewsFacts } = await import("../src/lib/db/facts.ts");
const { upsertNpc, patchNpcAgency, getNpcById } = await import("../src/lib/db/npcs.ts");
const { normalizeStoryArc } = await import("../src/lib/dm/arc-logic.ts");
const { advanceNpcAgency } = await import("../src/lib/dm/npc-agency.ts");
const { tickWorldState, tickWorldTimeskip } = await import("../src/lib/dm/world-tick.ts");

let passed = 0;
function test(name, fn) {
  try {
    fn();
  } catch (error) {
    error.message = `${name}: ${error.message}`;
    throw error;
  }
  passed += 1;
}

// Every die a natural 20 (the engine rolls through crypto.randomInt).
function withTwenties(run) {
  const randomInt = crypto.randomInt;
  crypto.randomInt = (min, max) => (max === undefined ? min - 1 : max - 1);
  syncBuiltinESMExports();
  try {
    run();
  } finally {
    crypto.randomInt = randomInt;
    syncBuiltinESMExports();
  }
}

const owner = createUser(`gm-${randomBytes(3).toString("hex")}`, "x");
const flat = { drive: 0, diligence: 0, boldness: 0, warmth: 0, empathy: 0, composure: 0 };
const newsOf = (campaignId) => listNewsFacts(campaignId).map((fact) => fact.fact);

test("a rivalry is rolled once: one piece of news, one grudge, however many chapters pass", () => {
  const table = createCampaign(owner.id, { title: "Briar Road", description: "", theme: "high-fantasy", maxPlayers: 4, startingLevel: 1, difficulty: "normal", gameSettings: { worldSimulation: true } });
  const captain = upsertNpc({ campaignId: table.id, name: "Raider Captain" });
  const osric = upsertNpc({ campaignId: table.id, name: "Osric Fen" });
  const want = (npc, text, drive) => patchNpcAgency(npc.id, { goals: { session: { text, progress: 0, target: 6 } }, personality: { ...flat, drive } });
  want(captain, "Steal the strongbox before the caravan leaves.", 3);
  want(osric, "Guard the strongbox until the reeve comes.", 0);
  withTwenties(() => {
    advanceNpcAgency(table.id, "");
    // Their goals stand as they were for the next two passes.
    want(captain, "Steal the strongbox before the caravan leaves.", 3);
    want(osric, "Guard the strongbox until the reeve comes.", 0);
    advanceNpcAgency(table.id, "");
    advanceNpcAgency(table.id, "");
  });
  const rivalry = newsOf(table.id).filter((fact) => /outmaneuvered/.test(fact));
  assert.deepEqual(rivalry, ['Off-screen, Raider Captain outmaneuvered Osric Fen in their rivalry over "strongbox"; Osric Fen lost ground and resents it.']);
  assert.deepEqual(getNpcById(osric.id).agency.relations, [{ npcName: "Raider Captain", score: -1, note: "outmaneuvered over strongbox" }]);
  assert.deepEqual(getNpcById(captain.id).agency.relations, [{ npcName: "Osric Fen", score: -1, note: "rival over strongbox" }]);
});

const HARROWMERE = {
  title: "The Bell Beneath Harrowmere",
  description: "Harrowmere is a fishing town on a cold black lake. Now the drowned bell has begun to ring again, and each night it rings, somebody walks into the water.",
};
const storyArc = (beats, worldArcs = []) =>
  normalizeStoryArc({ premise: "The drowned bell calls the town into the lake.", antagonist: "The Tidefather, a drowned god bound under the bell", beats, worldArcs });

test("a townsperson does not settle the story's own question off screen; once the story is told she may", () => {
  const table = createCampaign(owner.id, { ...HARROWMERE, theme: "high-fantasy", maxPlayers: 4, startingLevel: 1, difficulty: "normal", gameSettings: { worldSimulation: true } });
  const arc = storyArc(["The bell rings", "The chapel under the lake"]);
  assert.ok(arc, "the arc normalizes");
  setStoryArc(table.id, arc);
  const alderman = upsertNpc({ campaignId: table.id, name: "Alderman Besskara" });
  const smith = upsertNpc({ campaignId: table.id, name: "Edda Greaves" });
  patchNpcAgency(alderman.id, { goals: { session: { text: "Stop the disappearances quietly \u2014 without anyone tracing the bell to what she built over.", progress: 0, target: 2 } }, personality: flat });
  patchNpcAgency(smith.id, { goals: { session: { text: "Pay off her debt to the capital", progress: 0, target: 2 } }, personality: flat });
  withTwenties(() => {
    for (let pass = 0; pass < 4; pass += 1) advanceNpcAgency(table.id, "");
  });
  assert.deepEqual(newsOf(table.id).filter((fact) => /achieved/.test(fact)), ["Off-screen, Edda Greaves achieved what they were working toward: Pay off her debt to the capital."]);
  assert.deepEqual(getNpcById(alderman.id).agency.goals.session, { text: "Stop the disappearances quietly \u2014 without anyone tracing the bell to what she built over.", progress: 1, target: 2 }, "one step short, and waiting");
  // The story is told: every beat done.
  setStoryArc(table.id, { ...arc, beats: arc.beats.map((beat) => ({ ...beat, status: "done" })) });
  withTwenties(() => advanceNpcAgency(table.id, ""));
  assert.ok(newsOf(table.id).some((fact) => /^Off-screen, Alderman Besskara achieved/.test(fact)));
});

test("the antagonist's own thread stands at the brink while the story is open, and a side thread runs out", () => {
  const table = createCampaign(owner.id, { ...HARROWMERE, theme: "high-fantasy", maxPlayers: 4, startingLevel: 1, difficulty: "normal", gameSettings: { worldSimulation: true } });
  const arc = storyArc(["The bell rings", "The chapel under the lake"], [
    { id: "wa1", name: "The Pulling Tide", driver: "the Tidefather's hunger", rungs: ["The lake runs low.", "Three boats fail to return.", "The bell shatters and the Tidefather rises."] },
    { id: "wa2", name: "The Salt Road", driver: "a trade war between two guilds", rungs: ["Prices rise.", "A caravan is turned back.", "The road closes for good."] },
  ]);
  setStoryArc(table.id, arc);
  const random = Math.random;
  Math.random = () => 0;
  try {
    for (let turn = 0; turn < 5; turn += 1) tickWorldState(table.id);
    tickWorldTimeskip(table.id, 6);
    const threads = Object.fromEntries(getCampaignById(table.id).storyArc.worldArcs.map((thread) => [thread.id, [thread.rung, thread.status]]));
    assert.deepEqual(threads, { wa1: [1, "building"], wa2: [2, "climax"] });
    assert.ok(!newsOf(table.id).some((fact) => /Tidefather rises/.test(fact)), "the catastrophe was told as news");
    // The party failed or walked away and the story closed: now it happens.
    const now = getCampaignById(table.id).storyArc;
    setStoryArc(table.id, { ...now, beats: now.beats.map((beat) => ({ ...beat, status: "skipped" })) });
    tickWorldState(table.id);
    assert.equal(getCampaignById(table.id).storyArc.worldArcs[0].status, "climax");
  } finally {
    Math.random = random;
  }
});

console.log(`world threads: ${passed} passed`);
removeTempDir(dir);
