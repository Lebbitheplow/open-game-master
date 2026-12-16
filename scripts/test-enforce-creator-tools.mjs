// The workshop's creator tools through their routes: an entry's earlier
// versions (a save that changes nothing makes none, a stranger reads none), a prepared
// fight fitted to another party and kept beside the first with the creatures
// it needs, a change asked for in words answered without writing anything,
// and a ready-made shop opened with the shelf as written.
import assert from "node:assert/strict";
import "./lib/enforce-world.mjs";
import { call } from "./lib/enforce-campaign.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-creator-tools");
const campaigns = await import("../src/lib/db/campaigns.ts");
const { VERSIONS_KEPT } = await import("../src/lib/db/homebrew-versions.ts");
const { resolveMonster } = await import("../src/lib/bestiary/index.ts");
const { SHOP_STARTERS } = await import("../src/lib/workshop/starters/shops-and-tables.ts");

const table = await openWorld({ gameSettings: { dmMode: "human", ttsEnabled: false } });
assert.equal(campaigns.setHumanDm(table.campaignId, table.owner.id), true);
const stranger = table.addUser("stranger");
const params = { campaignId: table.campaignId };
const homebrew = await table.route("homebrew");
const entryRoute = await table.route("homebrew/[id]");
const versions = await table.route("homebrew/[id]/versions");
const bestiary = await table.route("campaigns/[campaignId]/dm/bestiary");
const monsterRoute = await table.route("campaigns/[campaignId]/dm/bestiary/[monsterId]");
const fights = await table.route("campaigns/[campaignId]/dm/encounter-templates");
const fit = await table.route("campaigns/[campaignId]/dm/encounter-templates/[templateId]/fit");
const describe = await table.route("campaigns/[campaignId]/dm/describe-change");
const shops = await table.route("campaigns/[campaignId]/shops");
table.signIn(table.owner);
const earlier = async (id) => (await call(versions, "GET", undefined, { id })).json.versions;

await test("Each save that changes something keeps what it replaced, the newest first, and no more than the shelf holds.", async () => {
  const made = (await call(homebrew, "POST", { kind: "item", name: "Lantern", data: { desc: "Plain." } })).json.entry;
  assert.deepEqual(await earlier(made.id), []);
  const save = (body) => call(entryRoute, "PATCH", body, { id: made.id });
  assert.equal((await save({ name: "Lantern", data: { desc: "Glows blue." } })).status, 200);
  await save({ name: "Lantern", data: { desc: "Glows blue." } });
  await save({ name: "Blue Lantern", data: { desc: "Glows blue." } });
  assert.deepEqual((await earlier(made.id)).map((row) => [row.name, row.data.desc]), [["Lantern", "Glows blue."], ["Lantern", "Plain."]]);
  for (let at = 0; at < VERSIONS_KEPT + 3; at += 1) await save({ name: "Blue Lantern", data: { desc: `Take ${at}.` } });
  assert.equal((await earlier(made.id)).length, VERSIONS_KEPT);
  table.signIn(stranger);
  assert.equal((await call(versions, "GET", undefined, { id: made.id })).status, 404);
  table.signIn(table.owner);
});

const brute = (await call(bestiary, "POST", { from: "cr", name: "Marsh Brute", cr: 2 }, params)).json.monster;

await test("A creature's earlier version comes back as the editor opens one, and saving it is a save like any other.", async () => {
  const sent = (draft) => ({ name: draft.name, ...draft.stats, extraDamagePerRound: draft.extraDamagePerRound });
  const patch = (draft, desc) => call(monsterRoute, "PATCH", { draft: sent(draft), desc }, { ...params, monsterId: brute.id });
  assert.equal((await patch({ ...brute.draft, stats: { ...brute.draft.stats, ac: 19 } }, "Wet.")).status, 200);
  const [was] = await earlier(brute.id);
  assert.equal(was.monster.draft.stats.ac, brute.draft.stats.ac);
  assert.equal((await patch(was.monster.draft, was.monster.desc)).json.monster.draft.stats.ac, brute.draft.stats.ac);
  assert.equal((await earlier(brute.id))[0].monster.draft.stats.ac, 19);
});

const prepared = (await call(fights, "POST", { name: "Ford", enemies: "goblin x3\nMarsh Brute", battlefield: "a ford", notes: "They run.", map: { mapId: null, scene: "river" }, extras: { overrides: [{ slot: 3, name: "Old Gus" }] } }, params)).json;
const fightId = prepared.template?.id ?? prepared.id;
const listed = async () => (await call(fights, "GET", undefined, params)).json.templates;
const asked = (body, id = fightId) => call(fit, "POST", body, { ...params, templateId: id });

await test("A fit is shown before it is kept, and shown it writes nothing.", async () => {
  assert.ok(fightId, JSON.stringify(prepared));
  const out = await asked({ size: 4, level: 8, want: "hard" });
  assert.equal(out.status, 200, JSON.stringify(out.json));
  assert.equal(out.json.proposal.plan.fits, true);
  assert.deepEqual(out.json.proposal.rows.map((row) => row.was), [3, 1]);
  assert.equal((await listed()).length, 1);
  assert.equal((await asked({ size: 4, level: 8, want: "gruelling" })).status, 400);
});

await test("Kept, it is a fight of its own for that party: the first stays, creatures made over join the bestiary once, the boss keeps its name.", async () => {
  const out = await asked({ size: 4, level: 8, want: "hard", keepAs: "Ford, level 8" });
  assert.equal(out.status, 201, JSON.stringify(out.json));
  const copy = out.json.template;
  assert.equal(copy.readout.unknownMonster, null, JSON.stringify(copy.enemies));
  assert.deepEqual([copy.battlefield, copy.notes, copy.map.scene], ["a ford", "They run.", "river"]);
  const boss = copy.enemies[0].count;
  assert.deepEqual(copy.extras.overrides.map((row) => [row.slot, row.name]), [[boss, "Old Gus"]]);
  const first = (await listed()).find((row) => row.id === fightId);
  assert.deepEqual(first.enemies, [{ monster: "goblin", count: 3 }, { monster: "Marsh Brute", count: 1 }]);
  const settings = campaigns.getCampaignById(table.campaignId).gameSettings;
  const tougher = resolveMonster(copy.enemies[0].monster, settings, { userIds: [table.owner.id] });
  assert.match(tougher.stats ? copy.enemies[0].monster : "", /Tougher/);
  const shelf = async () => (await call(bestiary, "GET", undefined, params, "http://test/bestiary")).json.monsters.length;
  const before = await shelf();
  assert.equal((await asked({ size: 4, level: 8, want: "hard", keepAs: "Ford again" })).status, 201);
  assert.equal(await shelf(), before, "the same creature was made a second time");
});

await test("A change asked for in words answers with suggestions from the model and writes nothing; a reply nobody can use says so.", async () => {
  const model = await fakeModel();
  model.pointAt(table);
  try {
    const sent = { name: brute.draft.name, ...brute.draft.stats };
    model.script([reply({ text: '{"name":"Peat Brute","strength":"boss","damage_to":"moonlight"}' })]);
    const out = await call(describe, "POST", { kind: "monster", asked: "make it the swamp's boss", draft: sent }, params);
    assert.equal(out.status, 200, JSON.stringify(out.json));
    assert.deepEqual(out.json.suggestions.map((row) => row.id), ["name", "role"]);
    assert.match(JSON.stringify(model.requests.at(-1).messages), /make it the swamp's boss/);
    model.script([reply({ text: "No." })]);
    assert.equal((await call(describe, "POST", { kind: "monster", asked: "sing", draft: sent }, params)).status, 502);
    assert.equal((await call(describe, "POST", { kind: "monster", asked: "", draft: sent }, params)).status, 400);
    table.signIn(stranger);
    assert.ok((await call(describe, "POST", { kind: "monster", asked: "x", draft: sent }, params)).status >= 401);
  } finally {
    table.signIn(table.owner);
    model.close();
  }
  assert.ok((await call(bestiary, "GET", undefined, params, "http://test/bestiary")).json.monsters.every((monster) => monster.draft.name !== "Peat Brute"));
});

await test("A ready-made shop opens with the shelf as written, and restocks to it.", async () => {
  for (const starter of SHOP_STARTERS) {
    const out = await call(shops, "POST", { name: starter.name, kind: starter.kind, size: starter.size, stockFromPack: true, stock: starter.stock }, params);
    assert.equal(out.status, 200, JSON.stringify(out.json));
    const lines = (rows) => rows.map((row) => [row.itemName, row.qty, row.priceCp]);
    assert.deepEqual(lines(out.json.shop.stock), lines(starter.stock), starter.id);
  }
});

table.close();
finish();
