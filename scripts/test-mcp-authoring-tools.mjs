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
const { getWorldDoc, saveWorldDoc, worldView } = await import("../src/lib/db/world-forge.ts");
const logic = await import("../src/lib/agents/authoring-logic.ts");
const marks = await import("../src/lib/provenance/provenance-logic.ts");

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
    for (const name of ["odm_workshop_drafts", "odm_draft_monster", "odm_draft_homebrew", "odm_draft_roll_table", "odm_draft_lore", "odm_draft_world_entry", "odm_draft_world_link", "odm_draft_world_event"]) {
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

  await test("a connection that may only read and play cannot draft, even naming a tool it was never offered", async () => {
    const player = createConnectionGrant({ userId: gm.id, name: "player agent", scopes: ["read", "play", "characters"] }).grant;
    const offered = workbenchTools(player).map((tool) => tool.name);
    const before = calls.length;
    const rows = getDatabase().prepare(`SELECT COUNT(*) AS n FROM homebrew_entries`).get().n;
    const attempts = {
      odm_draft_monster: { draft: { name: "Sneak", ac: 10, maxHp: 5, cr: 0 } },
      odm_draft_homebrew: { kind: "feat", name: "Sneak", data: { desc: "x" } },
      odm_draft_roll_table: { name: "Sneak", rows: "1. x" },
      odm_draft_lore: { title: "Sneak", body: "x" },
      odm_draft_world_entry: { name: "Sneak" },
    };
    for (const [name, args] of Object.entries(attempts)) {
      assert.ok(!offered.includes(name), `${name} is offered without the campaigns scope`);
      const out = await run(name, { workshopId: workshop.id, ...args }, player);
      assert.equal(out.isError, true, `${name}: ${out.text}`);
      assert.match(out.text, /Unknown tool/);
    }
    assert.equal(calls.length, before, "no route was reached");
    assert.equal(getDatabase().prepare(`SELECT COUNT(*) AS n FROM homebrew_entries`).get().n, rows, "something was saved");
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

  await test("an update's id must be an entry of the kind named: a creature is never rewritten as a spell, past the bestiary's check", async () => {
    const beast = await run("odm_draft_monster", { workshopId: workshop.id, draft: { name: "Reef Stalker", ac: 14, maxHp: 30, cr: 2, attacks: [{ name: "Claw", toHit: 5, damage: "1d8+3", type: "slashing" }] } });
    assert.equal(beast.isError, false, beast.text);
    const stored = JSON.stringify(getHomebrew(gm.id, beast.json.saved.id).data);
    const before = calls.length;
    const asSpell = await run("odm_draft_homebrew", { workshopId: workshop.id, kind: "spell", id: beast.json.saved.id, name: "Reef Stalker", data: { desc: "x", level: 1, school: "evocation", classes: ["wizard"], draft: { name: "Reef Stalker", attacks: [{ name: "Claw", damage: "banana" }] } } });
    assert.equal(asSpell.isError, true, asSpell.text);
    assert.equal(asSpell.json.retry, true);
    assert.match(asSpell.json.error, /a creature: update it with odm_draft_monster/);
    const asItem = await run("odm_draft_homebrew", { workshopId: workshop.id, kind: "item", id: spellId, name: "Brine Lash", data: { desc: "x", itemKind: "gear" } });
    assert.equal(asItem.isError, true, asItem.text);
    assert.match(asItem.json.error, /a spell, not a item|a spell, not an item/);
    assert.equal(calls.length, before, "neither reached a route");
    assert.equal(JSON.stringify(getHomebrew(gm.id, beast.json.saved.id).data), stored, "the creature's stat block was written over");
    assert.equal(getHomebrew(gm.id, spellId).kind, "spell");
  });

  await test("a roll table is checked for loops and marked", async () => {
    const cargo = await run("odm_draft_roll_table", { workshopId: workshop.id, name: "Cargo", rows: "1. Rope\n2. Salt" });
    assert.equal(cargo.isError, false, cargo.text);
    const first = await run("odm_draft_roll_table", { workshopId: workshop.id, name: "Wrecks", rows: "1-2. Driftwood\n3. @table: Cargo (1d4 times)\n4. [[1d6]] gulls" });
    assert.equal(first.isError, false, first.text);
    assert.equal(getRollTable(first.json.saved.id).aiDrafted, true);
    // The one provenance every model-written entry carries, naming the client.
    assert.equal(getRollTable(first.json.saved.id).provenance.origin, "drafted");
    assert.match(getRollTable(first.json.saved.id).provenance.source, /connected agent/);
    const loop = await run("odm_draft_roll_table", { workshopId: workshop.id, tableId: cargo.json.saved.id, name: "Cargo", rows: "1. @table: Wrecks" });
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

  // Links and timeline events are rows of the world's document. The route
  // reads them through a floor that drops what it cannot read in silence,
  // so what an agent gets wrong is refused before the route runs.
  const entry = async (name, typeId) => (await run("odm_draft_world_entry", { workshopId: workshop.id, name, ...(typeId ? { typeId } : {}) })).json.saved.id;
  const linkOf = (id) => worldView(workshop.id).doc.links.find((link) => link.id === id);
  const eventOf = (id) => worldView(workshop.id).doc.events.find((event) => event.id === id);
  let mira = "";
  let saltcoats = "";
  let joined = "";

  await test("a link between two entries is saved through the world's route and read back from either end", async () => {
    const types = worldView(workshop.id).doc.types;
    mira = await entry("Mira Tidewright", types.find((type) => type.shelf === "npc")?.id);
    saltcoats = await entry("The Saltcoats", types.find((type) => type.shelf === "faction" && !type.god)?.id);
    const made = await run("odm_draft_world_link", { workshopId: workshop.id, from: mira, to: saltcoats, label: "member of", rank: "Quartermaster", veracity: "hidden" });
    assert.equal(made.isError, false, made.text);
    assert.equal(calls.at(-1), `PATCH /api/campaigns/${workshop.id}/world`);
    assert.equal(made.json.saved.kind, "link");
    assert.equal(made.json.saved.name, "Mira Tidewright member of The Saltcoats");
    assert.equal(made.json.published, false);
    joined = made.json.saved.id;
    assert.deepEqual({ ...linkOf(joined), id: "" }, { id: "", from: mira, to: saltcoats, label: "member of", veracity: "hidden", oneway: false, rank: "Quartermaster" });
    assert.ok(made.text.length < 1000, "the answer is the link, not the world");

    const all = await run("odm_workshop_drafts", { workshopId: workshop.id, what: "links" }, readOnly);
    assert.equal(all.isError, false, all.text);
    const row = all.json.links.find((link) => link.id === joined);
    assert.deepEqual({ fromName: row.fromName, label: row.label, toName: row.toName, rank: row.rank, veracity: row.veracity }, { fromName: "Mira Tidewright", label: "member of", toName: "The Saltcoats", rank: "Quartermaster", veracity: "hidden" });
    assert.equal(row.base, made.json.saved.base, "the read gives the base an update sends");
    // The faction's own side: the link is listed for the entry it points at.
    const theirs = await run("odm_workshop_drafts", { workshopId: workshop.id, what: "links", about: saltcoats });
    assert.deepEqual(theirs.json.links.map((link) => link.id), [joined]);
    const quell = worldView(workshop.id).entities.find((entity) => entity.name === "Harbourmaster Quell").ref;
    assert.deepEqual((await run("odm_workshop_drafts", { workshopId: workshop.id, what: "links", about: quell })).json.links, []);
  });

  await test("an update changes what it names and keeps the rest; a stale base is refused", async () => {
    const read = (await run("odm_workshop_drafts", { workshopId: workshop.id, what: "links", about: mira })).json.links[0];
    const changed = await run("odm_draft_world_link", { workshopId: workshop.id, id: joined, base: read.base, rank: "Captain" });
    assert.equal(changed.isError, false, changed.text);
    assert.equal(changed.json.updated, true);
    assert.deepEqual({ ...linkOf(joined) }, { id: joined, from: mira, to: saltcoats, label: "member of", veracity: "hidden", oneway: false, rank: "Captain" });
    assert.equal(worldView(workshop.id).doc.links.length, 1, "changed in place");
    const before = calls.length;
    const stale = await run("odm_draft_world_link", { workshopId: workshop.id, id: joined, base: read.base, rank: "Deckhand" });
    assert.equal(stale.isError, true);
    assert.equal(stale.json.retry, true);
    assert.match(stale.json.error, /changed since you read it/);
    assert.equal(calls.length, before, "no route was reached");
    assert.equal(linkOf(joined).rank, "Captain");
  });

  await test("the read tells a link's \"first\" mark and the years and note of a tie that has ended, and an update keeps them", async () => {
    const kept = worldView(workshop.id).doc;
    const past = { since: "1203", until: "1210", note: "Left after the purge." };
    const folk = await entry("River Folk", kept.types.find((type) => type.id === "t_culture").id);
    saveWorldDoc(workshop.id, { ...getWorldDoc(workshop.id), links: [...kept.links, { id: "l_was", from: mira, to: saltcoats, label: "formerly serves", veracity: "known", past }, { id: "l_folk", from: mira, to: folk, label: "culture is", veracity: "known", first: true }] });
    const rows = (await run("odm_workshop_drafts", { workshopId: workshop.id, what: "links" })).json.links;
    const row = (id) => rows.find((link) => link.id === id);
    assert.deepEqual([row("l_was").past, "first" in row("l_was"), row("l_folk").first, "past" in row("l_folk")], [past, false, true, false]);
    assert.ok(!("past" in row(joined)) && !("first" in row(joined)), "a link with neither reads as it did");
    const hidden = await run("odm_draft_world_link", { workshopId: workshop.id, id: "l_was", base: row("l_was").base, veracity: "hidden" });
    assert.equal(hidden.isError, false, hidden.text);
    assert.deepEqual([linkOf("l_was").veracity, linkOf("l_was").past], ["hidden", past]);
    saveWorldDoc(workshop.id, { ...getWorldDoc(workshop.id), links: kept.links });
  });

  await test("a link the world would drop in silence is refused with the field to fix", async () => {
    const before = calls.length;
    const kept = JSON.stringify(worldView(workshop.id).doc.links);
    const refusals = [
      [{ from: mira, to: "npc:nobody-here", label: "friend of" }, "to", /not an entry of this world/],
      [{ from: "the saltcoats", to: mira, label: "friend of" }, "from", /not an entry of this world/],
      [{ to: mira, label: "friend of" }, "from", /entry's ref/],
      [{ from: mira, to: mira, label: "friend of" }, "to", /two different entries/],
      [{ from: mira, to: saltcoats }, "label", /how the first entry stands/],
      [{ from: mira, to: saltcoats, label: "serves", veracity: "rumoured" }, "veracity", /known, hidden, believed/],
      [{ from: mira, to: saltcoats, label: "member of" }, "label", /already holds that link/],
      [{ from: mira, to: saltcoats, label: "x".repeat(61) }, "label", /60 characters at most/],
      [{ from: mira, to: saltcoats, label: "serves", rank: "x".repeat(61) }, "rank", /60 characters at most/],
      [{ id: "l_missing", label: "serves" }, "id", /no link with that id/],
      [{ id: "../../x", label: "serves" }, "id", /row's id/],
    ];
    for (const [args, field, words] of refusals) {
      const answer = await run("odm_draft_world_link", { workshopId: workshop.id, ...args });
      assert.equal(answer.isError, true, JSON.stringify(args));
      assert.equal(answer.json.field, field, answer.text);
      assert.match(answer.json.error, words);
      assert.equal(answer.json.saved, null);
    }
    // A tie the world reads from both ends is one link, whichever end says it.
    const parent = await run("odm_draft_world_link", { workshopId: workshop.id, from: mira, to: saltcoats, label: "parent of" });
    assert.equal(parent.isError, false, parent.text);
    const twin = await run("odm_draft_world_link", { workshopId: workshop.id, from: saltcoats, to: mira, label: "child of" });
    assert.match(twin.json.error, /already holds that link/);
    const oneway = await run("odm_draft_world_link", { workshopId: workshop.id, from: saltcoats, to: mira, label: "child of", oneway: true });
    assert.equal(oneway.isError, false, "a one-way link is its own end's alone");
    assert.equal(worldView(workshop.id).doc.links.length, 3);
    assert.equal(JSON.stringify(worldView(workshop.id).doc.links.slice(0, 1)), kept, "the refusals changed nothing");
    assert.equal(calls.length, before + 2, "only the two saves reached the route");
    const notYours = await run("odm_draft_world_link", { workshopId: theirs.id, from: mira, to: saltcoats, label: "serves" });
    assert.equal(notYours.json.refused, "rules");
    assert.equal((await run("odm_draft_world_link", { workshopId: workshop.id, from: mira, to: saltcoats, label: "serves" }, readOnly)).isError, true, "a read-only connection writes no link");
  });

  await test("a timeline event is saved as a draft, with its year and the entries it names", async () => {
    const { patchWorldDoc } = await import("../src/lib/db/world-forge.ts");
    patchWorldDoc(workshop.id, { calendars: [{ id: "tr", name: "Tide Reckoning", abbrev: "TR", epochOffset: 0, notes: "" }] });
    const made = await run("odm_draft_world_event", { workshopId: workshop.id, title: "The Drowning of the Light", body: "The lighthouse went dark.", era: "Age of Salt", when: { calendarId: "tr", yearNum: 412 }, refs: [mira, saltcoats] });
    assert.equal(made.isError, false, made.text);
    assert.deepEqual({ kind: made.json.saved.kind, name: made.json.saved.name, aiDrafted: made.json.aiDrafted, published: made.json.published }, { kind: "event", name: "The Drowning of the Light", aiDrafted: true, published: false });
    const id = made.json.saved.id;
    assert.deepEqual(eventOf(id), { id, title: "The Drowning of the Light", body: "The lighthouse went dark.", era: "Age of Salt", when: { calendarId: "tr", yearNum: 412, year: "" }, refs: [mira, saltcoats], canon: "draft" });

    const read = await run("odm_workshop_drafts", { workshopId: workshop.id, what: "events", about: mira }, readOnly);
    assert.equal(read.isError, false, read.text);
    assert.deepEqual(read.json.calendars, [{ id: "tr", name: "Tide Reckoning", abbrev: "TR" }]);
    const [row] = read.json.events;
    assert.deepEqual({ date: row.date, refNames: row.refNames, canon: row.canon, base: row.base }, { date: "412 TR", refNames: ["Mira Tidewright", "The Saltcoats"], canon: "draft", base: made.json.saved.base });

    // The GM makes it canon; the agent's next edit is a draft again, and
    // keeps what it did not send.
    patchWorldDoc(workshop.id, { events: [{ ...eventOf(id), canon: "canon" }] });
    const changed = await run("odm_draft_world_event", { workshopId: workshop.id, id, body: "The lamp was put out by a hand that knew it." });
    assert.equal(changed.isError, false, changed.text);
    assert.deepEqual(eventOf(id), { id, title: "The Drowning of the Light", body: "The lamp was put out by a hand that knew it.", era: "Age of Salt", when: { calendarId: "tr", yearNum: 412, year: "" }, refs: [mira, saltcoats], canon: "draft" });
    const words = await run("odm_draft_world_event", { workshopId: workshop.id, title: "The First Tide", when: { year: "before the counting" } });
    assert.equal(eventOf(words.json.saved.id).when.year, "before the counting");

    const before = calls.length;
    const refusals = [
      [{ body: "No title." }, "title", /has a title/],
      [{ title: "x", refs: [mira, "npc:nobody-here"] }, "refs", /not an entry of this world/],
      [{ title: "x", refs: "everyone" }, "refs", /lists the refs/],
      [{ title: "x", when: { calendarId: "gregorian", yearNum: 1 } }, "when", /not one of this world's calendars\. Use one of tr \(Tide Reckoning\)/],
      [{ title: "x", when: { calendarId: "tr", yearNum: "four hundred" } }, "when", /as a number/],
      [{ title: "x", when: "412 TR" }, "when", /calendarId, yearNum/],
      [{ title: "x".repeat(121) }, "title", /120 characters at most/],
      [{ title: "x", era: "x".repeat(61) }, "era", /60 characters at most/],
      [{ title: "x", body: "x".repeat(4001) }, "body", /4,000 characters at most/],
      [{ id: "ev_missing", title: "x" }, "id", /no event with that id/],
    ];
    for (const [args, field, wording] of refusals) {
      const answer = await run("odm_draft_world_event", { workshopId: workshop.id, ...args });
      assert.equal(answer.isError, true, JSON.stringify(args));
      assert.equal(answer.json.field, field, answer.text);
      assert.match(answer.json.error, wording);
    }
    assert.equal(calls.length, before, "no route was reached");
    assert.equal(worldView(workshop.id).doc.events.length, 2);
  });

  await test("the words for a world's rows: a shared workshop needs the base, a full world is a limit, a clash is named", async () => {
    const rows = await import("../src/lib/agents/authoring-world-logic.ts");
    const { rowHash } = await import("../src/lib/worldforge/ops.ts");
    const link = { id: "l1", from: "npc:a", to: "faction:b", label: "member of", veracity: "known", oneway: false, rank: "" };
    const event = { id: "e1", title: "A day", body: "", era: "", when: { calendarId: "", yearNum: null, year: "" }, refs: [], canon: "canon" };
    const world = { links: [link], events: [event], calendars: [], names: new Map([["npc:a", "Ada"], ["faction:b", "The Bell"]]) };
    for (const [problem, id] of [[rows.linkProblem, "l1"], [rows.eventProblem, "e1"]]) {
      const noBase = JSON.parse(problem({ id, label: "serves", title: "A day" }, world, true));
      assert.equal(noBase.retry, true);
      assert.match(noBase.error, /This workshop is shared/);
      assert.equal(problem({ id, label: "serves", title: "A day" }, world, false), null, "a workshop of one needs none");
      assert.equal(problem({ id, label: "serves", title: "A day", base: rowHash(id === "l1" ? link : event) }, world, true), null);
    }
    const full = { ...world, links: Array.from({ length: 8000 }, (_, index) => ({ ...link, id: `l${index}` })), events: Array.from({ length: 2000 }, (_, index) => ({ ...event, id: `e${index}` })) };
    assert.equal(JSON.parse(rows.linkProblem({ from: "npc:a", to: "faction:b", label: "serves" }, full, false)).refused, "limit");
    assert.equal(JSON.parse(rows.eventProblem({ title: "x" }, full, false)).refused, "limit");
    assert.match(JSON.parse(rows.eventProblem({ title: "x", when: { calendarId: "tr" } }, world, false)).error, /It has none yet: leave calendarId out/);
    // What the route answers when a row changed between the check and the save.
    const clash = JSON.stringify({ doc: { links: [link], events: [event], calendars: [] }, entities: [], conflicts: ["The link member of was changed by someone else since you opened it; theirs was kept."] });
    for (const answer of [rows.linkSavedText(clash, { id: "l1" }), rows.eventSavedText(clash, { id: "e1" })]) {
      assert.equal(JSON.parse(answer).saved, null);
      assert.match(JSON.parse(answer).error, /theirs was kept/);
    }
    // And when the floor kept nothing.
    const empty = JSON.stringify({ doc: { links: [], events: [], calendars: [] }, entities: [] });
    assert.equal(JSON.parse(rows.linkSavedText(empty, { from: "npc:a", to: "faction:b", label: "serves" })).saved, null);
    assert.equal(JSON.parse(rows.eventSavedText(empty, { title: "x" })).saved, null);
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

  // The same tools as an MCP client meets them: JSON-RPC over the endpoint
  // (src/app/api/mcp/route.ts), signed in by the connection's own token, no
  // model in the loop. Each call is one tools/call request a script makes.
  const { handleMcpRequest } = await import("../src/lib/agents/mcp-server.ts");
  const { listLoreEntries } = await import("../src/lib/db/lore.ts");
  const { listRollTables } = await import("../src/lib/db/roll-tables.ts");
  const connected = createConnectionGrant({ userId: gm.id, name: "scripted client", scopes: ["read", "campaigns"], campaignId: null });
  let rpcId = 0;
  const rpc = async (method, params = {}, token = connected.token, headers = {}) => {
    // Each call is its own minute for the per-connection throttle: the
    // throttle has its own suite, and this one makes more writes than ten.
    globalThis.__odmAgentThrottle = new Map();
    const response = await handleMcpRequest(
      new Request("http://127.0.0.1:3000/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-06-18", Authorization: `Bearer ${token}`, ...headers },
        body: typeof params === "string" ? params : JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
      }),
    );
    const raw = await response.text();
    const data = raw.split("\n").find((line) => line.startsWith("data: "));
    return { status: response.status, body: raw ? JSON.parse(data ? data.slice(6) : raw) : null };
  };
  const callTool = async (name, args) => {
    const answer = await rpc("tools/call", { name, arguments: args });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    const result = answer.body.result;
    const text = result.content[0].text;
    return { isError: Boolean(result.isError), text, json: JSON.parse(text) };
  };
  const counts = () => ({
    homebrew: getDatabase().prepare(`SELECT COUNT(*) AS n FROM homebrew_entries`).get().n,
    tables: listRollTables(workshop.id).length,
    lore: listLoreEntries(workshop.id).length,
    world: worldView(workshop.id).entities.length,
  });

  await test("over the MCP endpoint: the tools are listed with their schemas", async () => {
    const listed = await rpc("tools/list");
    assert.equal(listed.status, 200);
    const tools = new Map(listed.body.result.tools.map((tool) => [tool.name, tool]));
    for (const name of ["odm_workshop_drafts", "odm_draft_monster", "odm_draft_homebrew", "odm_draft_roll_table", "odm_draft_lore", "odm_draft_world_entry", "odm_draft_world_link", "odm_draft_world_event"]) {
      assert.ok(tools.has(name), name);
      assert.ok(tools.get(name).inputSchema.required.includes("workshopId"), `${name} names its workshop`);
    }
    assert.equal((await rpc("tools/list", {}, "odm_not-a-token")).status, 401);
  });

  await test("over the MCP endpoint: every tool saves, marked, and nothing is published", async () => {
    const live = { lore: listLoreEntries(table.id).length, tables: listRollTables(table.id).length };
    const monster = await callTool("odm_draft_monster", { workshopId: workshop.id, draft: { name: "Reef Lurker", ac: 14, maxHp: 30, cr: 2, attacks: [{ name: "Claw", toHit: 5, damage: "2d6+3", type: "slashing" }] } });
    assert.equal(monster.isError, false, monster.text);
    assert.equal(getHomebrew(gm.id, monster.json.saved.id).data.provenance.ai, true);
    const spell = await callTool("odm_draft_homebrew", { workshopId: workshop.id, kind: "spell", name: "Tidecall", data: { desc: "The sea answers.", level: 2, school: "conjuration", classes: ["druid", "wizard"] } });
    assert.equal(spell.isError, false, spell.text);
    const item = await callTool("odm_draft_homebrew", { workshopId: workshop.id, kind: "item", name: "Coral Knife", data: { desc: "Sharp as a reef.", itemKind: "weapon", weapon: { damage: "1d4", damageType: "piercing", category: "simple", range: "melee" } } });
    assert.equal(item.isError, false, item.text);
    const feat = await callTool("odm_draft_homebrew", { workshopId: workshop.id, kind: "feat", name: "Sea Legs", data: { desc: "You keep your feet on a rolling deck." } });
    assert.equal(feat.isError, false, feat.text);
    const rolls = await callTool("odm_draft_roll_table", { workshopId: workshop.id, name: "Reef Finds", rows: "1. @monster: Reef Lurker\n2. @item: Coral Knife\n3. @monster: Goblin\n4. @table: Wrecks (2 times)\n5. [[1d6]] shells" });
    assert.equal(rolls.isError, false, rolls.text);
    assert.equal(rolls.json.saved.rows, 5);
    const lore = await callTool("odm_draft_lore", { workshopId: workshop.id, category: "geography", title: "The Reef", body: "A wall of coral [[1d4]] miles long." });
    assert.equal(lore.isError, false, lore.text);
    const world = await callTool("odm_draft_world_entry", { workshopId: workshop.id, typeId: worldView(workshop.id).doc.types[0].id, name: "Old Mother Brine", article: "She sells charms.", hiddenTruth: "She drowned the lighthouse keeper." });
    assert.equal(world.isError, false, world.text);
    for (const answer of [monster, spell, item, feat, rolls, lore, world]) {
      assert.equal(answer.json.aiDrafted, true);
      assert.equal(answer.json.published, false);
    }
    assert.equal(getLoreEntry(lore.json.saved.id).visibility, "dm", "no player can read it");
    assert.equal(worldView(workshop.id).entities.find((entity) => entity.ref === world.json.saved.id).entry.canon, "draft");
    assert.equal(getRollTable(rolls.json.saved.id).aiDrafted, true);
    assert.deepEqual({ lore: listLoreEntries(table.id).length, tables: listRollTables(table.id).length }, live, "the GM's live table is untouched");
    const read = await callTool("odm_workshop_drafts", { workshopId: workshop.id, what: "monsters" });
    assert.equal(read.isError, false, read.text);
    assert.ok(read.text.includes("Reef Lurker"));
  });

  await test("over the MCP endpoint: each refusal says what to fix, and saves nothing", async () => {
    const before = counts();
    const refusals = [
      // unknown catalog names: a picker's choice an agent has to name
      [{ name: "odm_draft_monster", arguments: { workshopId: workshop.id, draft: { name: "Odd", ac: 12, maxHp: 9, cr: 1, attacks: [{ name: "Bite", toHit: 3, damage: "1d6", type: "banana" }] } } }, "retry", /"banana" is not a damage type/, "draft.attacks.0.type"],
      [{ name: "odm_draft_homebrew", arguments: { workshopId: workshop.id, kind: "spell", name: "Odd Spell", data: { desc: "x", level: 1, school: "chronomancy" } } }, "retry", /not a school of magic/, "data.school"],
      [{ name: "odm_draft_homebrew", arguments: { workshopId: workshop.id, kind: "spell", name: "Odd Spell", data: { desc: "x", level: 1, school: "evocation", classes: ["wizard", "nope"] } } }, "retry", /"nope" is not a class/, "data.classes"],
      [{ name: "odm_draft_roll_table", arguments: { workshopId: workshop.id, name: "Odd Table", rows: "1. @monster: Not A Real Beast" } }, "retry", /names nothing/, "rows"],
      [{ name: "odm_draft_roll_table", arguments: { workshopId: workshop.id, name: "Odd Table", rows: "1. @item: Nope Item" } }, "retry", /names nothing/, "rows"],
      [{ name: "odm_draft_roll_table", arguments: { workshopId: workshop.id, name: "Odd Table", rows: "1. @table: No Such Table" } }, "retry", /draft that table first/, "rows"],
      [{ name: "odm_draft_world_entry", arguments: { workshopId: workshop.id, typeId: "no-such-type", name: "Q" } }, "retry", /not one of this world's types/, "typeId"],
      [{ name: "odm_draft_lore", arguments: { workshopId: workshop.id, category: "nonsense", title: "L", body: "b" } }, "retry", /not a lore category/, "category"],
      // dice the engine cannot roll
      [{ name: "odm_draft_monster", arguments: { workshopId: workshop.id, draft: { name: "Broken", ac: 10, maxHp: 5, cr: 0, attacks: [{ name: "Slap", toHit: 2, damage: "lots", type: "bludgeoning" }] } } }, "retry", /not a dice expression/],
      [{ name: "odm_draft_homebrew", arguments: { workshopId: workshop.id, kind: "item", name: "Odd Blade", data: { desc: "", itemKind: "weapon", weapon: { damage: "banana", damageType: "slashing", category: "martial", range: "melee" } } } }, "retry", /not a dice expression the table can roll/],
      [{ name: "odm_draft_roll_table", arguments: { workshopId: workshop.id, name: "Odd Table", rows: "1. @table: Wrecks (1d0 times)" } }, "retry", /not a count the dice can roll/],
      // size limits
      [{ name: "odm_draft_lore", arguments: { workshopId: workshop.id, title: "Too long", body: "x".repeat(20_001) } }, "retry", /the limit is 20,000/],
      [{ name: "odm_draft_homebrew", arguments: { workshopId: workshop.id, kind: "spell", name: "Wordy", data: { desc: "x".repeat(20_001) } } }, "retry", /keeps 20,000 at most/, "desc"],
      // a workshop the caller does not own, and a live table
      [{ name: "odm_draft_lore", arguments: { workshopId: theirs.id, title: "x", body: "y" } }, "rules", /not yours/],
      [{ name: "odm_draft_homebrew", arguments: { workshopId: theirs.id, kind: "spell", name: "x", data: { desc: "y" } } }, "rules", /not yours/],
      [{ name: "odm_draft_roll_table", arguments: { workshopId: table.id, name: "x", rows: "1. y" } }, "retry", /No workshop of yours/],
    ];
    for (const [params, kind, words, field] of refusals) {
      const out = await callTool(params.name, params.arguments);
      const label = `${params.name} ${JSON.stringify(params.arguments).slice(0, 90)}`;
      assert.equal(out.isError, true, label);
      assert.match(out.json.error, words, label);
      assert.equal(out.json.saved, null, label);
      if (kind === "retry") assert.equal(out.json.retry, true, label);
      else assert.equal(out.json.refused, kind, label);
      if (field) assert.equal(out.json.field, field, label);
    }
    assert.deepEqual(counts(), before, "no refused call wrote anything");
    // A body past the endpoint's own cap never reaches a tool.
    const huge = JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name: "odm_draft_lore", arguments: { workshopId: workshop.id, title: "x", body: "x".repeat(1_000_001) } } });
    assert.equal((await rpc("tools/call", huge, connected.token, { "Content-Length": String(huge.length) })).status, 413);
    assert.deepEqual(counts(), before);
  });

  await test("reading a workshop's drafts spends no write from the throttle", async () => {
    const { throttleAgent } = await import("../src/lib/agents/activity.ts");
    globalThis.__odmAgentThrottle = new Map();
    for (let index = 0; index < 12; index += 1) assert.equal(throttleAgent("reader-grant", "odm_workshop_drafts"), null, `read ${index + 1}`);
    assert.equal(throttleAgent("reader-grant", "odm_draft_lore"), null, "a write still has its ten");
    globalThis.__odmAgentThrottle = new Map();
  });

  await test("a co-author's agent drafts into the shared workshop, on its owner's shelf, under the editors' turn-taking and save clash", async () => {
    const { inviteCoauthor, answerInvite } = await import("../src/lib/db/workshop-coauthors.ts");
    const { stepClaim } = await import("../src/lib/workshop/editing-claims.ts");
    const coauthor = createUser("author-coauthor", "x");
    const sharedPrep = createWorkshop(gm.id, { title: "Shared prep" });
    assert.ok(!("error" in inviteCoauthor(sharedPrep.id, gm.id, "author-coauthor")));
    assert.ok(answerInvite(sharedPrep.id, coauthor.id, true));
    const coGrant = createConnectionGrant({ userId: coauthor.id, name: "co agent", scopes: ["read", "campaigns"] }).grant;
    const pause = () => new Promise((resolve) => setTimeout(resolve, 15));

    // Scope: a co-author may draft there; their drafts land on the owner's shelf.
    const made = await run("odm_draft_homebrew", { workshopId: sharedPrep.id, kind: "spell", name: "Tide Call", data: { desc: "The sea answers.", level: 1, school: "evocation", classes: ["wizard"] } }, coGrant);
    assert.equal(made.isError, false, made.text);
    const id = made.json.saved.id;
    assert.ok(getHomebrew(gm.id, id), "on the workshop owner's shelf");
    assert.equal(getHomebrew(gm.id, id).data.provenance.ai, true);

    // The read gives each entry's savedAt, the base an update sends.
    const read = await run("odm_workshop_drafts", { workshopId: sharedPrep.id, what: "spells" }, coGrant);
    const row = read.json.entries.find((entry) => entry.id === id);
    assert.ok(row && typeof row.savedAt === "string" && row.savedAt.length > 0, JSON.stringify(row));

    // Shared: an update without base is refused before any route runs.
    const before = calls.length;
    const noBase = await run("odm_draft_homebrew", { workshopId: sharedPrep.id, kind: "spell", id, name: "Tide Call", data: { desc: "Changed." } }, coGrant);
    assert.equal(noBase.isError, true);
    assert.equal(noBase.json.retry, true);
    assert.match(noBase.json.error, /shared/);
    // Turn-taking: the owner has it open in the editor.
    stepClaim(sharedPrep.id, "homebrew", id, { userId: gm.id, name: "author-gm" }, "open");
    const held = await run("odm_draft_homebrew", { workshopId: sharedPrep.id, kind: "spell", id, base: row.savedAt, name: "Tide Call", data: { desc: "Changed." } }, coGrant);
    assert.equal(held.isError, true);
    assert.equal(held.json.retry, true);
    assert.match(held.json.error, /author-gm has this entry open/);
    assert.equal(calls.length, before, "neither refusal reached a route");
    stepClaim(sharedPrep.id, "homebrew", id, { userId: gm.id, name: "author-gm" }, "close");

    // The owner saves after the co-author read it: the co-author's stale
    // base is refused with the editors' 409, as a retry naming who saved.
    await pause();
    const ownerRead = await run("odm_workshop_drafts", { workshopId: sharedPrep.id, what: "spells" });
    const ownerRow = ownerRead.json.entries.find((entry) => entry.id === id);
    const ownerSave = await run("odm_draft_homebrew", { workshopId: sharedPrep.id, kind: "spell", id, base: ownerRow.savedAt, name: "Tide Call", data: { desc: "The owner's words.", level: 1, school: "evocation", classes: ["wizard"] } });
    assert.equal(ownerSave.isError, false, ownerSave.text);
    const stale = await run("odm_draft_homebrew", { workshopId: sharedPrep.id, kind: "spell", id, base: row.savedAt, name: "Tide Call", data: { desc: "Over their words.", level: 1, school: "evocation", classes: ["wizard"] } }, coGrant);
    assert.equal(stale.isError, true, stale.text);
    assert.equal(stale.json.retry, true);
    assert.equal(stale.json.savedBy, "author-gm");
    assert.equal(getHomebrew(gm.id, id).data.desc, "The owner's words.", "nothing was written over");

    // Read again, send the new savedAt: saved, by the co-author.
    await pause();
    const fresh = (await run("odm_workshop_drafts", { workshopId: sharedPrep.id, what: "spells" }, coGrant)).json.entries.find((entry) => entry.id === id);
    const kept = await run("odm_draft_homebrew", { workshopId: sharedPrep.id, kind: "spell", id, base: fresh.savedAt, name: "Tide Call", data: { desc: "Both our words.", level: 1, school: "evocation", classes: ["wizard"] } }, coGrant);
    assert.equal(kept.isError, false, kept.text);
    assert.equal(getHomebrew(gm.id, id).data.desc, "Both our words.");

    // A record that keeps no author of its own (a roll table) keeps the same
    // rules through the workshop's record of who saved it last.
    const tableMade = await run("odm_draft_roll_table", { workshopId: sharedPrep.id, name: "Tides", rows: "1. Low\n2. High" }, coGrant);
    assert.equal(tableMade.isError, false, tableMade.text);
    const tableId = tableMade.json.saved.id;
    const tables = (await run("odm_workshop_drafts", { workshopId: sharedPrep.id, what: "tables" })).json.tables;
    const tableBase = tables.find((entry) => entry.id === tableId).savedAt;
    const ownerTable = await run("odm_draft_roll_table", { workshopId: sharedPrep.id, tableId, base: tableBase, name: "Tides", rows: "1. Low\n2. High\n3. Storm" });
    assert.equal(ownerTable.isError, false, ownerTable.text);
    const staleTable = await run("odm_draft_roll_table", { workshopId: sharedPrep.id, tableId, base: tableBase, name: "Tides", rows: "1. Calm" }, coGrant);
    assert.equal(staleTable.isError, true, staleTable.text);
    assert.equal(staleTable.json.retry, true);
    assert.equal(getRollTable(tableId).entries.length, 3, "the owner's rows stand");

    // A co-author's connection reaches the shared workshop alone: not the
    // owner's other workshops, to read or to write.
    const beforeOther = calls.length;
    for (const [name, args] of [["odm_workshop_drafts", { what: "spells" }], ["odm_workshop_drafts", { what: "world" }], ["odm_draft_lore", { title: "x", body: "y" }], ["odm_draft_homebrew", { kind: "spell", id, base: fresh.savedAt, name: "Tide Call", data: { desc: "From the wrong door." } }]]) {
      const elsewhere = await run(name, { workshopId: workshop.id, ...args }, coGrant);
      assert.equal(elsewhere.isError, true, `${name}: ${elsewhere.text}`);
      assert.equal(elsewhere.json.refused, "rules");
    }
    assert.equal(calls.length, beforeOther, "a co-author's call reached a route of a workshop they do not co-author");

    // An invite not yet answered grants nothing, and a co-author the owner
    // removed loses the workshop at once, on the connection they already had.
    const invitee = createUser("author-invitee", "x");
    assert.ok(!("error" in inviteCoauthor(sharedPrep.id, gm.id, "author-invitee")));
    const waiting = createConnectionGrant({ userId: invitee.id, name: "waiting agent", scopes: ["read", "campaigns"] }).grant;
    assert.equal((await run("odm_workshop_drafts", { workshopId: sharedPrep.id, what: "spells" }, waiting)).json.refused, "rules");
    const { removeCoauthor } = await import("../src/lib/db/workshop-coauthors.ts");
    assert.ok(removeCoauthor(sharedPrep.id, coauthor.id));
    const afterRemoval = await run("odm_draft_homebrew", { workshopId: sharedPrep.id, kind: "spell", id, base: fresh.savedAt, name: "Tide Call", data: { desc: "After I was removed." } }, coGrant);
    assert.equal(afterRemoval.isError, true, afterRemoval.text);
    assert.equal(afterRemoval.json.refused, "rules");
    assert.equal((await run("odm_workshop_drafts", { workshopId: sharedPrep.id, what: "spells" }, coGrant)).json.refused, "rules");
    assert.equal(getHomebrew(gm.id, id).data.desc, "Both our words.");

    // Someone who neither owns nor co-authors it is still refused.
    const strangerGrant = createConnectionGrant({ userId: stranger.id, name: "their agent", scopes: ["read", "campaigns"] }).grant;
    const outsider = await run("odm_draft_lore", { workshopId: sharedPrep.id, title: "x", body: "y" }, strangerGrant);
    assert.equal(outsider.json.refused, "rules");
    assert.match(outsider.json.error, /own or co-author/);
  });

  await test("the words: refusals by kind, and the mark is the one provenance", () => {
    assert.equal(JSON.parse(logic.refusalText(400, JSON.stringify({ error: "Bad", field: "data.level" }))).field, "data.level");
    assert.equal(JSON.parse(logic.refusalText(404, "{}")).refused, "rules");
    assert.equal(JSON.parse(logic.refusalText(413, "{}")).refused, "limit");
    assert.deepEqual(marks.draftedProvenance({ source: "my agent (connected agent)", at: "2026-12-21T10:00:00.000Z" }), { origin: "drafted", source: "my agent (connected agent)", ai: true, at: "2026-12-21T10:00:00.000Z" });
    assert.equal(marks.aiWrote({ provenance: { origin: "imported" } }), false);
    // A save that sends none keeps the stored one; one that sends another
    // keeps the model's part (src/lib/db/homebrew.ts, roll-tables.ts).
    assert.deepEqual(marks.mergeProvenance({ origin: "drafted", ai: true }, null), { origin: "drafted", ai: true });
    assert.equal(marks.mergeProvenance({ origin: "drafted", ai: true }, { origin: "imported", format: "PDF" }).ai, true);
    assert.deepEqual(marks.withAiTag(["AI-Draft"]), ["AI-Draft"]);
    assert.deepEqual(marks.taggedProvenance(["bells", "ai-draft"]), { origin: "drafted", ai: true });
    assert.equal(marks.taggedProvenance(["bells"]), null);
  });

  console.log(`test-mcp-authoring-tools: ${passed} passed`);
} finally {
  globalThis.fetch = originalFetch;
  globalThis.__odmTestToken = undefined;
  getDatabase().close();
  globalThis.__localRoleplayDb = undefined;
  removeTempDir(dir);
}
