// A workshop creature keeps where it came from: the create route's preview
// keeps nothing, a kept copy carries its original and its adjustments
// through saves, an app from before either cannot cut a copy off from its
// original by leaving them out, and the fight takes the adjusted block.
import assert from "node:assert/strict";
import "./lib/enforce-world.mjs";
import { call } from "./lib/enforce-campaign.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { hasPack, openWorld } from "./lib/enforce-world.mjs";

const { test, finish } = suite("test-enforce-workshop-adjust");
const { adjustDraft, changesFrom } = await import("../src/lib/bestiary/origin-logic.ts");
const { resolveMonster } = await import("../src/lib/bestiary/index.ts");
const { getContentDb } = await import("../src/lib/content/db.ts");
const campaigns = await import("../src/lib/db/campaigns.ts");

const table = await openWorld({ gameSettings: { dmMode: "human" } });
assert.equal(campaigns.setHumanDm(table.campaignId, table.owner.id), true);
const bestiary = await table.route("campaigns/[campaignId]/dm/bestiary");
const one = await table.route("campaigns/[campaignId]/dm/bestiary/[monsterId]");
const params = { campaignId: table.campaignId };
table.signIn(table.owner);

const post = (body) => call(bestiary, "POST", body, params);
const patch = (id, body) => call(one, "PATCH", body, { ...params, monsterId: id });
const shelf = async () => (await call(bestiary, "GET", undefined, params, "http://test/bestiary")).json.monsters;
const sent = (draft) => ({ name: draft.name, ...draft.stats, extraDamagePerRound: draft.extraDamagePerRound });

const made = (await post({ from: "cr", name: "Marsh Brute", cr: 2 })).json.monster;

await test("A preview answers with the copy and where it came from, and keeps nothing on the shelf.", async () => {
  const out = await post({ from: "monster", preview: true, slug: made.slug, name: "Marsh Brute Variant" });
  assert.equal(out.status, 200, JSON.stringify(out.json));
  assert.equal(out.json.preview.draft.name, "Marsh Brute Variant");
  assert.equal(out.json.preview.origin.name, "Marsh Brute");
  assert.deepEqual(changesFrom(out.json.preview.draft, out.json.preview.origin), []);
  assert.deepEqual((await shelf()).map((monster) => monster.draft.name), ["Marsh Brute"]);
});

let copy = null;
const recipe = { cr: 5, role: "boss" };

await test("A kept copy carries its original and its adjustments, and the fight takes the adjusted numbers.", async () => {
  const { preview } = (await post({ from: "monster", preview: true, slug: made.slug, name: "Marsh King" })).json;
  const draft = adjustDraft(preview.draft, preview.origin, {}, recipe);
  const out = await post({ from: "draft", draft: sent(draft), desc: "It drips.", origin: preview.origin, adjust: recipe });
  assert.equal(out.status, 201, JSON.stringify(out.json));
  copy = out.json.monster;
  assert.equal(copy.draft.stats.cr, 5);
  assert.deepEqual(copy.adjust, recipe);
  assert.equal(copy.origin.stats.maxHp, made.draft.stats.maxHp);
  const fought = resolveMonster("Marsh King", campaigns.getCampaignById(table.campaignId).gameSettings, { userIds: [table.owner.id] });
  assert.equal(fought.stats.maxHp, draft.stats.maxHp);
  assert.ok(!("origin" in fought.stats), "a fight carries no history");
});

await test("Taken off after a reload, the adjustments leave the creature as it was copied.", async () => {
  const [again] = (await shelf()).filter((monster) => monster.id === copy.id);
  const off = adjustDraft(again.draft, again.origin, again.adjust, {});
  assert.deepEqual(changesFrom(off, again.origin).map((change) => change.id), []);
});

await test("A save that says nothing of either keeps both, and one that clears them clears them.", async () => {
  const silent = await patch(copy.id, { draft: { ...sent(copy.draft), ac: 19 }, desc: "" });
  assert.equal(silent.status, 200, JSON.stringify(silent.json));
  assert.equal(silent.json.monster.origin.name, "Marsh Brute");
  assert.deepEqual(silent.json.monster.adjust, recipe);
  const cleared = await patch(copy.id, { draft: sent(copy.draft), desc: "", origin: null });
  assert.ok(!cleared.json.monster.origin && !cleared.json.monster.adjust);
  const bad = await patch(copy.id, { draft: sent(copy.draft), desc: "", origin: { name: "X", stats: { attacks: [{ name: "Bite", damage: "lots" }] } } });
  assert.equal(bad.status, 200);
  assert.ok(!bad.json.monster.origin, "an original that does not hold together is none");
});

await test("A creature from the books previews under its own page, and kept at once it has its original too.", async () => {
  if (!hasPack) return;
  const { slug } = getContentDb().prepare("SELECT slug FROM monsters WHERE document_slug = 'wotc-srd' AND name = 'Owlbear'").get();
  const { preview } = (await post({ from: "monster", preview: true, slug })).json;
  assert.equal(preview.origin.name, "Owlbear");
  assert.equal(preview.origin.rulebook, "owlbear");
  assert.deepEqual(changesFrom(preview.draft, preview.origin), []);
  const before = (await shelf()).length;
  const old = await post({ from: "monster", slug, name: "Old Owlbear" });
  assert.equal(old.status, 201);
  assert.equal(old.json.monster.origin.name, "Owlbear");
  assert.equal((await shelf()).length, before + 1);
});

finish();
