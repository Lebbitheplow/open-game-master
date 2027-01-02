// An agent program that answered out of character gives its turn slot back
// with the answer (src/lib/dm/ooc-turn.ts), and a turn never waits on a
// finished program of its own table (src/lib/harness/bridge.ts). Reported
// from play on 2026-12-29: after two questions to the GM both slots were held
// by finished programs, and the next move waited until it timed out.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-ooc-slot-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.HARNESS_FAKE = "1";
process.env.HARNESS_FAKE_SCRIPT = path.join(dir, "script.json");
process.env.DM_THINKING = "0";
register("./lib/register-alias.mjs", import.meta.url);

const { saveGlobalConfig } = await import("../src/lib/db/app-settings.ts");
const { createUser } = await import("../src/lib/db/users.ts");
const { createCampaign, setCampaignStatus, updateStorySettings, allocateSeq } = await import("../src/lib/db/campaigns.ts");
const { createSheet } = await import("../src/lib/db/sheets.ts");
const { createSheetSchema } = await import("../src/lib/schemas/sheet.ts");
const { insertCampaignMessage, listRecentMessages } = await import("../src/lib/db/messages.ts");
const { startDmTurn } = await import("../src/lib/dm/turn.ts");
const { activeBridgeSessions, requestHarnessMessage } = await import("../src/lib/harness/bridge.ts");
const { handleMcpRequest } = await import("../src/lib/agents/mcp-server.ts");
const { removeTempDir } = await import("./lib/remove-temp-dir.mjs");

const server = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const response = await handleMcpRequest(
    new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: req.headers, body: req.method === "GET" ? undefined : Buffer.concat(chunks) }),
  );
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
});
server.keepAliveTimeout = 0;
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
process.env.HARNESS_MCP_URL = `http://127.0.0.1:${server.address().port}/api/mcp`;

const lead = createUser("rowan", "x");
saveGlobalConfig({ harness: { id: "claude", model: "fake-model", maxConcurrent: 2, turnTimeoutSec: 60 }, text: { provider: "harness" } });
const campaign = createCampaign(lead.id, {
  title: "The Bridge", description: "", theme: "low fantasy", maxPlayers: 4, startingLevel: 3, difficulty: "normal",
  gameSettings: { ttsEnabled: false, stages: { compaction: false } },
});
updateStorySettings(campaign.id, { textProvider: "harness", imageGenerationEnabled: false, autoImages: false });
setCampaignStatus(campaign.id, "active");
const avery = createSheet(campaign.id, lead.id, 3, createSheetSchema.parse({
  name: "Avery", race: "human", class: "rogue",
  abilities: { str: 14, dex: 17, con: 13, int: 12, wis: 12, cha: 11 },
  maxHp: 24, ac: 15, hitDice: { die: "d8", total: 3, spent: 0 },
  proficiencies: { saves: ["dex", "int"], skills: [], languages: ["common"], tools: [], armor: [], weapons: [] },
  equipment: [], gold: 5,
}));

async function say(content, reply) {
  fs.writeFileSync(process.env.HARNESS_FAKE_SCRIPT, JSON.stringify([[{ text: reply }]]));
  insertCampaignMessage({ campaignId: campaign.id, seq: allocateSeq(campaign.id), authorType: "player", userId: lead.id, characterId: avery.id, content });
  await startDmTurn(campaign.id);
  return listRecentMessages(campaign.id, 5).filter((message) => message.authorType === "dm").at(-1)?.content ?? "";
}

try {
  assert.match(await say("(ooc) @DM how wide is the gap?", "About ten feet across."), /ten feet/);
  assert.equal(activeBridgeSessions(), 0, "the answer's program is closed with the answer");
  assert.match(await say("(ooc) @DM and how deep?", "Deeper than the light reaches."), /Deeper/);
  assert.equal(activeBridgeSessions(), 0);
  assert.match(await say("I step onto the bridge.", "The planks creak under Avery and hold."), /planks creak/);
  assert.equal(activeBridgeSessions(), 0);

  // Whoever forgets to release one: the same table's next turn does not wait.
  const tool = { type: "function", function: { name: "request_roll", description: "Roll.", parameters: { type: "object", properties: {} } } };
  const ask = (campaignId, timeoutMs) =>
    requestHarnessMessage([{ role: "system", content: "You are the DM." }, { role: "user", content: "I look around." }], { tools: [tool], timeoutMs }, { role: "story", turn: true, campaignId });
  for (let turn = 0; turn < 4; turn += 1) {
    const { error, message } = await ask(campaign.id, 3_000);
    assert.equal(error, undefined, `turn ${turn} found a slot`);
    assert.ok(message.content);
  }
  assert.equal(activeBridgeSessions(), 1);

  // Another table's programs are left alone.
  const other = createCampaign(lead.id, { title: "The Mill", description: "", theme: "low fantasy", maxPlayers: 4, startingLevel: 3, difficulty: "normal", gameSettings: {} });
  updateStorySettings(other.id, { textProvider: "harness" });
  assert.equal((await ask(other.id, 3_000)).error, undefined);
  assert.equal(activeBridgeSessions(), 2);
} finally {
  server.close();
}
removeTempDir(dir);
console.log("harness ooc slot: an answer gives its slot back, and a turn never waits on its own table's finished program");
