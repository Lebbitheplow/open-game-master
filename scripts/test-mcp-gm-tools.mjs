// A connected GM agent's reach into the rules engine (issue 1462). Three
// things an external Game Master could not do through MCP:
//   - discover the engine's actions: odm_dm_catalog handed over the console's
//     whole catalog, three times the result cap, so the bound kept the combat
//     group's first few actions and request_roll, checks and saves were never
//     seen;
//   - read a character's sheet: odm_get_campaign summarizes every sheet but
//     the reader's own, and odm_get_character reads only the reader's library;
//   - retry safely: a call whose reply was lost ran again when resent.
// These drive workbenchCall into the real routes, as the GM seat and as a
// player, so the routes' own seat checks still decide what is read.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-mcp-gm-tools-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.chdir(dir);
register("./lib/register-routes.mjs", import.meta.url);

const { getDatabase } = await import("../src/lib/db/core.ts");
const { createUser } = await import("../src/lib/db/users.ts");
const { createCampaign, joinByInviteCode, setCampaignStatus, setDmMode } = await import("../src/lib/db/campaigns.ts");
const { createSheet } = await import("../src/lib/db/sheets.ts");
const { createSheetSchema } = await import("../src/lib/schemas/sheet.ts");
const { createConnectionGrant } = await import("../src/lib/agents/grants.ts");
const { workbenchCall, workbenchTools } = await import("../src/lib/agents/workbench.ts");
const { MAX_RESULT_CHARS } = await import("../src/lib/agents/agent-results.ts");
const { ADJUDICATIONS, consoleAdjudications } = await import("../src/lib/dm/invoke-catalog.ts");
const { catalogForAgent } = await import("../src/lib/agents/dm-catalog-logic.ts");
const { RECEIPT_TTL_MS } = await import("../src/lib/agents/call-receipts.ts");

const routes = {
  snapshot: await import("../src/app/api/campaigns/[campaignId]/route.ts"),
  invoke: await import("../src/app/api/campaigns/[campaignId]/dm/invoke/route.ts"),
};

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const sheetOf = (name, cls, abilities, saves, skills) =>
  createSheetSchema.parse({
    name,
    race: "human",
    class: cls,
    abilities,
    maxHp: 30,
    ac: 15,
    hitDice: { die: "d10", total: 3, spent: 0 },
    proficiencies: { saves, skills, languages: ["common"], tools: [], armor: [], weapons: [] },
    equipment: [{ name: "Longsword", qty: 1, equipped: true }],
    gold: 12,
    notes: "Owes the ferryman a favour.",
  });

const gm = createUser("gm-seat", "x");
const player = createUser("gm-player", "x");
const other = createUser("gm-other", "x");
const stranger = createUser("gm-stranger", "x");
const make = (owner, title) =>
  createCampaign(owner.id, { title, description: "", theme: "", maxPlayers: 4, startingLevel: 3, difficulty: "normal" });
const campaign = make(gm, "The Ashen Ford");
joinByInviteCode(player.id, campaign.inviteCode);
joinByInviteCode(other.id, campaign.inviteCode);
const fighter = createSheet(campaign.id, player.id, 3,
  sheetOf("Halvard", "fighter", { str: 16, dex: 12, con: 14, int: 10, wis: 13, cha: 8 }, ["str", "con"], ["athletics", "perception"]));
const rogue = createSheet(campaign.id, other.id, 3,
  sheetOf("Wren", "rogue", { str: 8, dex: 17, con: 12, int: 13, wis: 10, cha: 14 }, ["dex", "int"], ["stealth", "deception"]));
setDmMode(campaign.id, "human", gm.id);
setCampaignStatus(campaign.id, "active");
// A table the GM's pinned connection must never reach.
const elsewhere = make(stranger, "Another Road");
setCampaignStatus(elsewhere.id, "active");

const gmGrant = createConnectionGrant({ userId: gm.id, name: "GM agent", scopes: ["read", "dm"], campaignId: campaign.id }).grant;
const gmLoose = createConnectionGrant({ userId: gm.id, name: "GM agent, every table", scopes: ["read", "dm"] }).grant;
const playerGrant = createConnectionGrant({ userId: other.id, name: "Wren's agent", scopes: ["read", "dm"], campaignId: campaign.id }).grant;

const originalFetch = globalThis.fetch;
let routed = 0;
globalThis.fetch = async (url, init = {}) => {
  const target = new URL(url);
  // Background work a write starts (a note reaching for an embedding model)
  // fetches elsewhere; it is no call of the agent's.
  if (!/^\/api\/campaigns\//.test(target.pathname)) {
    return originalFetch(url, init);
  }
  globalThis.__odmTestToken = (new Headers(init.headers).get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const match = /^\/api\/campaigns\/([^/]+)(\/dm\/invoke)?$/.exec(target.pathname);
  assert.ok(match, `unexpected path ${target.pathname}`);
  const method = init.method ?? "GET";
  routed += 1;
  const mod = match[2] ? routes.invoke : routes.snapshot;
  return mod[method](new Request(target, { method, headers: init.headers, body: init.body }), { params: Promise.resolve({ campaignId: match[1] }) });
};

const call = async (grant, name, args) => workbenchCall(grant, name, args);
const json = (outcome) => {
  assert.equal(outcome.isError, false, outcome.text.slice(0, 400));
  return JSON.parse(outcome.text);
};

try {
  await test("the console's catalog is far over the result cap, so bounding it was never enough", () => {
    const whole = JSON.stringify({ groups: consoleAdjudications() });
    assert.ok(whole.length > MAX_RESULT_CHARS * 2, `catalog is ${whole.length} characters`);
  });

  await test("the GM seat's agent reads an index of every action, under the cap and untrimmed", async () => {
    const outcome = await call(gmGrant, "odm_dm_catalog", { campaignId: campaign.id });
    assert.ok(outcome.text.length < MAX_RESULT_CHARS / 2, `index is ${outcome.text.length} characters`);
    const index = json(outcome);
    assert.equal(index._truncated, undefined);
    assert.equal(index.total, ADJUDICATIONS.length);
    const names = index.groups.flatMap((group) => group.actions.map((action) => action.name));
    assert.deepEqual(names.sort(), ADJUDICATIONS.map((entry) => entry.name).sort());
    assert.deepEqual(index.groups.map((group) => group.category), ["combat", "party", "world", "social", "story", "table"]);
    for (const needed of ["request_roll", "group_check", "check_notice", "apply_damage", "heal", "use_resource", "start_encounter"]) {
      assert.ok(names.includes(needed), `${needed} is discoverable`);
    }
  });

  await test("a category narrows the index to its own actions", async () => {
    const index = json(await call(gmGrant, "odm_dm_catalog", { campaignId: campaign.id, category: "story" }));
    assert.deepEqual(index.groups.map((group) => group.category), ["story"]);
    assert.ok(index.groups[0].actions.some((action) => action.name === "request_roll"));
  });

  await test("request_roll's fields read whole: character, kind, skill, ability, DC, advantage, visibility, reason", async () => {
    const read = json(await call(gmGrant, "odm_dm_catalog", { campaignId: campaign.id, name: "request_roll" }));
    assert.equal(read.actions.length, 1);
    const fields = Object.fromEntries(read.actions[0].fields.map((field) => [field.name, field]));
    for (const name of ["characterId", "kind", "skill", "ability", "difficulty", "dc", "advantage", "visibility", "reason"]) {
      assert.ok(fields[name], `request_roll takes ${name}`);
    }
    assert.equal(fields.kind.required, true);
    const kinds = fields.kind.options.map((option) => option.value);
    for (const kind of ["skill_check", "saving_throw", "ability_check", "initiative"]) {
      assert.ok(kinds.includes(kind), kind);
    }
    assert.ok(fields.advantage.options.length >= 2);
    assert.ok(fields.visibility.options.length >= 2);
    assert.match(read.kinds.character, /sheet id/);
    assert.match(read.call, /odm_dm_invoke/);
    // The console's own drawing hints and older-app gates are not the agent's.
    assert.ok(read.actions[0].fields.every((field) => !("host" in field) && !("placeholder" in field) && !("square" in field)));
  });

  await test("several actions read together, and an unknown one is refused before any request", async () => {
    const read = json(await call(gmGrant, "odm_dm_catalog", { campaignId: campaign.id, names: ["apply_damage", "heal", "use_resource"] }));
    assert.deepEqual(read.actions.map((action) => action.name), ["apply_damage", "heal", "use_resource"]);
    const before = routed;
    const unknown = await call(gmGrant, "odm_dm_catalog", { campaignId: campaign.id, name: "roll_saving_throw" });
    assert.equal(unknown.isError, true);
    assert.match(unknown.text, /No action named roll_saving_throw/);
    const many = await call(gmGrant, "odm_dm_catalog", { campaignId: campaign.id, names: ["heal", "apply_damage", "request_roll", "group_check", "check_notice", "use_resource"] });
    assert.equal(many.isError, true);
    assert.equal(routed, before, "neither reached the route");
  });

  await test("every action reads whole under the cap", () => {
    const text = JSON.stringify({ groups: consoleAdjudications() });
    for (const entry of ADJUDICATIONS) {
      const read = catalogForAgent(text, { names: [entry.name] });
      assert.ok(read.length < MAX_RESULT_CHARS, `${entry.name} is ${read.length} characters`);
    }
  });

  await test("a player without the GM seat is still refused the catalog by the route", async () => {
    const outcome = await call(playerGrant, "odm_dm_catalog", { campaignId: campaign.id });
    assert.equal(outcome.isError, true);
    assert.match(outcome.text, /HTTP 403/);
  });

  await test("odm_get_campaign still summarizes the others' sheets", async () => {
    const read = json(await call(gmGrant, "odm_get_campaign", { campaignId: campaign.id }));
    const halvard = read.sheets.find((sheet) => sheet.id === fighter.id);
    assert.ok(halvard);
    assert.equal(halvard.abilities, undefined);
    assert.match(workbenchTools(gmGrant).find((tool) => tool.name === "odm_get_campaign").description, /odm_get_table_sheets/);
  });

  await test("the GM seat reads every sheet whole, with the numbers the sheet shows", async () => {
    const read = json(await call(gmGrant, "odm_get_table_sheets", { campaignId: campaign.id }));
    const byId = Object.fromEntries(read.sheets.map((sheet) => [sheet.id, sheet]));
    const halvard = byId[fighter.id];
    assert.deepEqual(halvard.abilities, { str: 16, dex: 12, con: 14, int: 10, wis: 13, cha: 8 });
    assert.deepEqual(halvard.proficiencies.saves, ["str", "con"]);
    assert.ok(halvard.equipment.some((item) => item.name === "Longsword"));
    assert.equal(halvard.derived.proficiencyBonus, 2);
    assert.equal(halvard.derived.abilityMods.str, 3);
    assert.equal(halvard.derived.saves.str, 5, "proficient Strength save: +3 and +2");
    assert.equal(halvard.derived.saves.dex, 1);
    assert.equal(halvard.derived.skills.athletics, 5);
    assert.equal(halvard.derived.passivePerception, 13);
    assert.equal(halvard.derived.parts, undefined, "the tooltip breakdown is left out");
    // The GM seat reads a player's notes, as the snapshot gives it.
    assert.equal(halvard.notes, "Owes the ferryman a favour.");
    assert.ok(byId[rogue.id], "and the other player's sheet");
  });

  await test("one sheet reads by its sheetId, and a sheetId not at the table names the ones that are", async () => {
    const read = json(await call(gmGrant, "odm_get_table_sheets", { campaignId: campaign.id, sheetId: rogue.id }));
    assert.deepEqual(read.sheets.map((sheet) => sheet.id), [rogue.id]);
    assert.equal(read.sheets[0].derived.skills.stealth, 5);
    const missing = JSON.parse((await call(gmGrant, "odm_get_table_sheets", { campaignId: campaign.id, sheetId: "no-such-sheet" })).text);
    assert.match(missing.error, /Halvard/);
    assert.match(missing.error, /Wren/);
  });

  await test("a player reads the other sheets as the party panel shows them: without their notes", async () => {
    const read = json(await call(playerGrant, "odm_get_table_sheets", { campaignId: campaign.id, sheetId: fighter.id }));
    assert.deepEqual(read.sheets[0].abilities.str, 16);
    assert.equal(read.sheets[0].notes, "", "Halvard's notes stay his and the GM's");
    const own = json(await call(playerGrant, "odm_get_table_sheets", { campaignId: campaign.id, sheetId: rogue.id }));
    assert.equal(own.sheets[0].notes, "Owes the ferryman a favour.");
  });

  await test("no other table's sheets: refused by the pin, and by the route without one", async () => {
    const pinned = await call(gmGrant, "odm_get_table_sheets", { campaignId: elsewhere.id });
    assert.equal(pinned.isError, true);
    assert.match(pinned.text, /limited to a different campaign/);
    const loose = await call(gmLoose, "odm_get_table_sheets", { campaignId: elsewhere.id });
    assert.equal(loose.isError, true);
    assert.match(loose.text, /HTTP 40[34]/);
    // The library stays the reader's own: another player's character is no
    // library character of the GM's, here or anywhere.
    const library = await call(gmGrant, "odm_get_character", { characterId: fighter.id });
    assert.equal(library.isError, true);
  });

  // A note is a write that lands the same way every time, on the AI's rails
  // too (damage there must be rolled by the server, never written).
  const notes = () => getDatabase().prepare(`SELECT COUNT(*) AS n FROM campaign_notes WHERE campaign_id = ?`).get(campaign.id).n;
  const note = (body) => ({ name: "write_campaign_note", args: { title: "The ford", body } });

  await test("a write sent again under its requestId returns the first answer and runs once", async () => {
    const start = notes();
    const first = await call(gmGrant, "odm_dm_invoke", { campaignId: campaign.id, requestId: "ford-1", ...note("The ferryman wants paying in silver.") });
    assert.equal(first.isError, false, first.text.slice(0, 400));
    assert.equal(notes(), start + 1);
    const before = routed;
    const again = await call(gmGrant, "odm_dm_invoke", { campaignId: campaign.id, requestId: "ford-1", ...note("The ferryman wants paying in silver.") });
    assert.equal(again.text, first.text);
    assert.equal(again.isError, false);
    assert.equal(routed, before, "the retry never reached the engine");
    assert.equal(notes(), start + 1, "the note was written once");
  });

  await test("a different call under a used requestId is refused, and changes nothing", async () => {
    const start = notes();
    const before = routed;
    const other = await call(gmGrant, "odm_dm_invoke", { campaignId: campaign.id, requestId: "ford-1", ...note("Something else entirely.") });
    assert.equal(other.isError, true);
    assert.match(other.text, /different call/);
    assert.equal(routed, before);
    assert.equal(notes(), start);
  });

  await test("without a requestId every call runs, as before", async () => {
    const start = notes();
    await call(gmGrant, "odm_dm_invoke", { campaignId: campaign.id, ...note("Twice told.") });
    await call(gmGrant, "odm_dm_invoke", { campaignId: campaign.id, ...note("Twice told.") });
    assert.equal(notes(), start + 2);
  });

  await test("a refusal frees its requestId for the corrected call", async () => {
    const refused = await call(gmGrant, "odm_dm_invoke", { campaignId: campaign.id, requestId: "fix-1", name: "write_campaign_note", args: { title: "No body" } });
    assert.equal(refused.isError, true, refused.text.slice(0, 300));
    assert.match(refused.text, /HTTP 4/);
    const row = getDatabase().prepare(`SELECT COUNT(*) AS n FROM agent_call_receipts WHERE request_id = 'fix-1'`).get();
    assert.equal(row.n, 0);
    const start = notes();
    const fixed = await call(gmGrant, "odm_dm_invoke", { campaignId: campaign.id, requestId: "fix-1", ...note("Now with a body.") });
    assert.equal(fixed.isError, false, fixed.text.slice(0, 300));
    assert.equal(notes(), start + 1);
  });

  await test("a requestId whose outcome is unknown is not run again", async () => {
    // A call whose reply never came back leaves its receipt without a result.
    const lost = { campaignId: campaign.id, requestId: "lost-1", ...note("Lost on the way back.") };
    assert.equal((await call(gmGrant, "odm_dm_invoke", lost)).isError, false);
    getDatabase().prepare(`UPDATE agent_call_receipts SET result = NULL WHERE request_id = 'lost-1'`).run();
    const start = notes();
    const before = routed;
    const outcome = await call(gmGrant, "odm_dm_invoke", lost);
    assert.equal(notes(), start);
    assert.equal(outcome.isError, true);
    assert.match(outcome.text, /still running, or its outcome is unknown/);
    assert.equal(routed, before);
  });

  await test("requestIds are kept a day, per connection, and must be plain", async () => {
    const start = notes();
    // Another connection's requestId is its own.
    const loose = await call(gmLoose, "odm_dm_invoke", { campaignId: campaign.id, requestId: "ford-1", ...note("From the other connection.") });
    assert.equal(loose.isError, false, loose.text.slice(0, 300));
    assert.equal(notes(), start + 1);
    getDatabase().prepare(`UPDATE agent_call_receipts SET created_at = ? WHERE request_id = 'ford-1'`).run(Date.now() - RECEIPT_TTL_MS - 1);
    const fresh = await call(gmGrant, "odm_dm_invoke", { campaignId: campaign.id, requestId: "ford-1", ...note("A day later.") });
    assert.equal(fresh.isError, false, "an expired requestId is free again");
    assert.equal(notes(), start + 2);
    const bad = await call(gmGrant, "odm_dm_invoke", { campaignId: campaign.id, requestId: "has spaces", ...note("x") });
    assert.equal(bad.isError, true);
    assert.match(bad.text, /requestId/);
  });

  await test("the GM tools say what they take", () => {
    const tools = Object.fromEntries(workbenchTools(gmGrant).map((tool) => [tool.name, tool.inputSchema]));
    assert.ok(tools.odm_dm_invoke.properties.requestId);
    assert.ok(tools.odm_dm_narrate.properties.requestId);
    assert.deepEqual(tools.odm_dm_catalog.properties.category.enum, ["combat", "party", "world", "social", "story", "table"]);
    assert.equal(tools.odm_get_table_sheets.additionalProperties, false);
  });

  console.log(`${passed} GM tool tests passed`);
} finally {
  globalThis.fetch = originalFetch;
  getDatabase().close();
  globalThis.__localRoleplayDb = undefined;
  removeTempDir(dir);
}
