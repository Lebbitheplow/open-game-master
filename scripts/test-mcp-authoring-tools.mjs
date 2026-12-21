// The workshop authoring tools a GM's own AI client drafts with over MCP
// (src/lib/agents/authoring-tools.ts). Each one is driven through
// workbenchCall into the real route handlers, so what is proved is what an
// agent meets: only workshops the caller owns, the editors' own checks and
// refusals (dice the engine cannot roll, a published name, a loop), the
// AI-draft mark on what is saved and kept through a later editor save,
// nothing published, and answers in retry-or-refused words.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-mcp-authoring-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.chdir(dir);
register("./lib/register-routes.mjs", import.meta.url);

const { getDatabase } = await import("../src/lib/db/core.ts");
const { createUser } = await import("../src/lib/db/users.ts");
const { createCampaign } = await import("../src/lib/db/campaigns.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { createConnectionGrant } = await import("../src/lib/agents/grants.ts");
const { workbenchCall, workbenchTools } = await import("../src/lib/agents/workbench.ts");
const { getHomebrew } = await import("../src/lib/db/homebrew.ts");
const { getRollTable } = await import("../src/lib/db/roll-tables.ts");
const { getLoreEntry } = await import("../src/lib/db/lore.ts");
const { worldView } = await import("../src/lib/db/world-forge.ts");
const logic = await import("../src/lib/agents/authoring-logic.ts");
const marks = await import("../src/lib/agents/ai-draft-logic.ts");

// The routes the tools reach, by the path they answer.
const ROUTES = [
  [/^\/api\/homebrew$/, "../src/app/api/homebrew/route.ts", () => ({})],
  [/^\/api\/homebrew\/([^/]+)$/, "../src/app/api/homebrew/[id]/route.ts", (m) => ({ id: m[1] })],
  [/^\/api\/campaigns\/([^/]+)\/dm\/bestiary$/, "../src/app/api/campaigns/[campaignId]/dm/bestiary/route.ts", (m) => ({ campaignId: m[1] })],
  [/^\/api\/campaigns\/([^/]+)\/dm\/bestiary\/([^/]+)$/, "../src/app/api/campaigns/[campaignId]/dm/bestiary/[monsterId]/route.ts", (m) => ({ campaignId: m[1], monsterId: m[2] })],
  [/^\/api\/campaigns\/([^/]+)\/dm\/roll-tables$/, "../src/app/api/campaigns/[campaignId]/dm/roll-tables/route.ts", (m) => ({ campaignId: m[1] })],
  [/^\/api\/campaigns\/([^/]+)\/dm\/roll-tables\/([^/]+)$/, "../src/app/api/campaigns/[campaignId]/dm/roll-tables/[tableId]/route.ts", (m) => ({ campaignId: m[1], tableId: m[2] })],
  [/^\/api\/campaigns\/([^/]+)\/lore$/, "../src/app/api/campaigns/[campaignId]/lore/route.ts", (m) => ({ campaignId: m[1] })],
  [/^\/api\/campaigns\/([^/]+)\/lore\/([^/]+)$/, "../src/app/api/campaigns/[campaignId]/lore/[entryId]/route.ts", (m) => ({ campaignId: m[1], entryId: m[2] })],
  [/^\/api\/campaigns\/([^/]+)\/world\/entities$/, "../src/app/api/campaigns/[campaignId]/world/entities/route.ts", (m) => ({ campaignId: m[1] })],
  [/^\/api\/campaigns\/([^/]+)\/world\/entities\/([^/]+)$/, "../src/app/api/campaigns/[campaignId]/world/entities/[ref]/route.ts", (m) => ({ campaignId: m[1], ref: m[2] })],
  [/^\/api\/campaigns\/([^/]+)\/world$/, "../src/app/api/campaigns/[campaignId]/world/route.ts", (m) => ({ campaignId: m[1] })],
];
const loaded = new Map();
const originalFetch = globalThis.fetch;
const calls = [];
globalThis.fetch = async (url, init = {}) => {
  const target = new URL(url);
  const route = ROUTES.find(([pattern]) => pattern.test(target.pathname));
  if (!route) return originalFetch(url, init);
  const [pattern, file, paramsOf] = route;
  if (!loaded.has(file)) loaded.set(file, await import(file));
  const method = init.method ?? "GET";
  const handler = loaded.get(file)[method];
  assert.ok(handler, `no ${method} handler for ${target.pathname}`);
  calls.push(`${method} ${target.pathname}`);
  globalThis.__odmTestToken = (new Headers(init.headers).get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return handler(new Request(target, { method, headers: init.headers, body: init.body }), { params: Promise.resolve(paramsOf(pattern.exec(target.pathname))) });
};

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

const gm = createUser("author-gm", "x");
const stranger = createUser("author-stranger", "x");
const workshop = createWorkshop(gm.id, { title: "Salt Coast prep" });
const theirs = createWorkshop(stranger.id, { title: "Not yours" });
const table = createCampaign(gm.id, { title: "A live table", description: "", theme: "", maxPlayers: 2, startingLevel: 1, difficulty: "normal" });
const grant = createConnectionGrant({ userId: gm.id, name: "my agent", scopes: ["read", "campaigns"] }).grant;
const readOnly = createConnectionGrant({ userId: gm.id, name: "reader", scopes: ["read"] }).grant;
const pinned = createConnectionGrant({ userId: gm.id, name: "pinned", scopes: ["read", "campaigns"], campaignId: table.id }).grant;

const run = async (name, args, as = grant) => {
  const outcome = await workbenchCall(as, name, args);
  return { ...outcome, json: (() => { try { return JSON.parse(outcome.text); } catch { return null; } })() };
};

try {
  await test("the tools are offered on the scopes that may use them", () => {
    const all = workbenchTools(grant).map((tool) => tool.name);
    for (const name of ["odm_workshop_drafts", "odm_draft_monster", "odm_draft_homebrew", "odm_draft_roll_table", "odm_draft_lore", "odm_draft_world_entry"]) {
      assert.ok(all.includes(name), name);
    }
    const reading = workbenchTools(readOnly).map((tool) => tool.name);
    assert.ok(reading.includes("odm_workshop_drafts"));
    assert.ok(!reading.includes("odm_draft_homebrew"), "drafting needs the campaigns scope");
  });

  await test("only a workshop the caller owns, checked before any route runs", async () => {
    const before = calls.length;
    const notYours = await run("odm_draft_lore", { workshopId: theirs.id, title: "x", body: "y" });
    assert.equal(notYours.isError, true);
    assert.equal(notYours.json.refused, "rules");
    const aTable = await run("odm_draft_lore", { workshopId: table.id, title: "x", body: "y" });
    assert.equal(aTable.json.retry, true);
    assert.match(aTable.json.error, /No workshop of yours/);
    const pinnedOut = await run("odm_draft_lore", { workshopId: workshop.id, title: "x", body: "y" }, pinned);
    assert.equal(pinnedOut.json.refused, "rules");
    const noId = await run("odm_draft_lore", { title: "x", body: "y" });
    assert.equal(noId.json.retry, true);
    assert.equal(calls.length, before, "no route was reached");
  });

  let spellId = "";
  await test("a spell is saved through the homebrew route, marked as an AI draft", async () => {
    const out = await run("odm_draft_homebrew", { workshopId: workshop.id, kind: "spell", name: "Brine Lash", data: { desc: "A whip of seawater.", level: 1, school: "evocation", classes: ["wizard"] } });
    assert.equal(out.isError, false, out.text);
    assert.equal(out.json.saved.kind, "spell");
    assert.equal(out.json.aiDrafted, true);
    assert.equal(out.json.published, false);
    spellId = out.json.saved.id;
    const stored = getHomebrew(gm.id, spellId);
    assert.equal(stored.data.provenance.origin, "drafted");
    assert.equal(stored.data.provenance.ai, true);
    assert.match(stored.data.provenance.source, /my agent/);
  });

  await test("an editor save afterwards keeps the mark", async () => {
    const { mintSession } = await import("../src/lib/auth.ts");
    globalThis.__odmTestToken = mintSession(gm.id).token;
    const route = await import("../src/app/api/homebrew/[id]/route.ts");
    const response = await route.PATCH(
      new Request(`http://local/api/homebrew/${spellId}`, { method: "PATCH", body: JSON.stringify({ name: "Brine Lash", data: { desc: "Edited by the GM.", level: 1, school: "evocation" } }) }),
      { params: Promise.resolve({ id: spellId }) },
    );
    assert.equal(response.status, 200);
    const stored = getHomebrew(gm.id, spellId);
    assert.equal(stored.data.desc, "Edited by the GM.");
    assert.equal(stored.data.provenance.ai, true, "once a model wrote part of it, it says so");
  });

  await test("the editors' refusals come back as a call to fix, and nothing is saved", async () => {
    const before = getDatabase().prepare(`SELECT COUNT(*) AS n FROM homebrew_entries`).get().n;
    const badKind = await run("odm_draft_homebrew", { workshopId: workshop.id, kind: "monster", name: "x", data: {} });
    assert.equal(badKind.json.retry, true);
    const badDice = await run("odm_draft_homebrew", { workshopId: workshop.id, kind: "item", name: "Odd Blade", data: { desc: "", itemKind: "weapon", weapon: { damage: "banana", damageType: "slashing", category: "martial", range: "melee" } } });
    assert.equal(badDice.isError, true, badDice.text);
    assert.equal(badDice.json.retry, true);
    assert.match(badDice.json.error, /not a dice expression the table can roll/);
    const published = await run("odm_draft_homebrew", { workshopId: workshop.id, kind: "spell", name: "Fireball", data: { desc: "Mine now." } });
    assert.equal(published.isError, true);
    assert.equal(published.json.retry, true);
    assert.equal(published.json.saved, null);
    const after = getDatabase().prepare(`SELECT COUNT(*) AS n FROM homebrew_entries`).get().n;
    assert.equal(after, before, "nothing refused was saved");
  });

  await test("a creature goes through the bestiary's own check", async () => {
    const good = await run("odm_draft_monster", { workshopId: workshop.id, draft: { name: "Tide Hound", ac: 13, maxHp: 22, cr: 1, speed: "40 ft., swim 40 ft.", attacks: [{ name: "Bite", toHit: 4, damage: "2d6+2", type: "piercing" }] }, desc: "It hunts at low tide." });
    assert.equal(good.isError, false, good.text);
    assert.equal(good.json.saved.kind, "monster");
    assert.equal(getHomebrew(gm.id, good.json.saved.id).data.provenance.ai, true);
    const bad = await run("odm_draft_monster", { workshopId: workshop.id, draft: { name: "Broken", ac: 10, maxHp: 5, cr: 0, attacks: [{ name: "Slap", toHit: 2, damage: "lots", type: "bludgeoning" }] } });
    assert.equal(bad.isError, true);
    assert.equal(bad.json.retry, true);
    assert.match(bad.json.error, /not a dice expression/);
  });

  await test("a roll table is checked for loops and marked", async () => {
    const first = await run("odm_draft_roll_table", { workshopId: workshop.id, name: "Wrecks", rows: "1-2. Driftwood\n3. @table: Cargo (1d4 times)\n4. [[1d6]] gulls" });
    assert.equal(first.isError, false, first.text);
    assert.equal(getRollTable(first.json.saved.id).aiDrafted, true);
    const loop = await run("odm_draft_roll_table", { workshopId: workshop.id, name: "Cargo", rows: "1. @table: Wrecks" });
    assert.equal(loop.isError, true);
    assert.equal(loop.json.retry, true);
    assert.match(loop.json.error, /cannot roll back onto itself/);
  });

  await test("a lore entry is the GM's alone and tagged; an update keeps the GM's tags", async () => {
    const made = await run("odm_draft_lore", { workshopId: workshop.id, category: "history", title: "The Drowned Bell", body: "It rings at [[1d4]] bells past midnight.", tags: ["bells"] });
    assert.equal(made.isError, false, made.text);
    const entry = getLoreEntry(made.json.saved.id);
    assert.equal(entry.visibility, "dm", "nothing is shown to players by a tool");
    assert.deepEqual(entry.tags, ["bells", "ai-draft"]);
    const edited = await run("odm_draft_lore", { workshopId: workshop.id, entryId: entry.id, title: "The Drowned Bell", body: "It rings twice." });
    assert.equal(edited.isError, false, edited.text);
    assert.equal(edited.json.updated, true);
    assert.deepEqual(getLoreEntry(entry.id).tags, ["bells", "ai-draft"]);
  });

  await test("a WorldForge entry is saved as a draft, never as canon", async () => {
    const made = await run("odm_draft_world_entry", { workshopId: workshop.id, name: "Harbourmaster Quell", article: "Keeps the tide ledger." });
    assert.equal(made.isError, false, made.text);
    const entity = worldView(workshop.id).entities.find((candidate) => candidate.ref === made.json.saved.id);
    assert.ok(entity, `entity ${made.json.saved.id} in the world`);
    assert.equal(entity.entry.canon, "draft");
    assert.ok(entity.tags.includes("ai-draft"));
    const badRef = await run("odm_draft_world_entry", { workshopId: workshop.id, ref: "../../etc", name: "x" });
    assert.equal(badRef.json.retry, true);
  });

  await test("odm_workshop_drafts reads what the workshop holds", async () => {
    const spells = await run("odm_workshop_drafts", { workshopId: workshop.id, what: "spells" });
    assert.equal(spells.isError, false, spells.text);
    assert.ok(spells.text.includes("Brine Lash"));
    const tables = await run("odm_workshop_drafts", { workshopId: workshop.id, what: "tables" }, readOnly);
    assert.ok(tables.text.includes("Wrecks"));
    const theirsRead = await run("odm_workshop_drafts", { workshopId: theirs.id, what: "lore" });
    assert.equal(theirsRead.json.refused, "rules");
  });

  await test("the words: refusals by kind, and the mark's own shape", () => {
    assert.equal(JSON.parse(logic.refusalText(400, JSON.stringify({ error: "Bad", field: "data.level" }))).field, "data.level");
    assert.equal(JSON.parse(logic.refusalText(404, "{}")).refused, "rules");
    assert.equal(JSON.parse(logic.refusalText(413, "{}")).refused, "limit");
    assert.equal(marks.readAiDraftMark({ origin: "imported" }), null);
    assert.deepEqual(marks.keepAiMark({ provenance: { origin: "drafted", ai: true } }, { desc: "x" }).provenance, { origin: "drafted", ai: true });
    assert.deepEqual(marks.keepAiMark({ provenance: { origin: "drafted", ai: true } }, { provenance: { origin: "imported", format: "PDF" } }).provenance, { origin: "imported", format: "PDF", ai: true });
    assert.deepEqual(marks.withAiTag(["AI-Draft"]), ["AI-Draft"]);
  });

  console.log(`test-mcp-authoring-tools: ${passed} passed`);
} finally {
  globalThis.fetch = originalFetch;
  globalThis.__odmTestToken = undefined;
  getDatabase().close();
  globalThis.__localRoleplayDb = undefined;
  removeTempDir(dir);
}
