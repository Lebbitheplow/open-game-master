// "Draft a creature" (src/lib/bestiary/creature-draft-logic.ts, its route
// .../dm/bestiary/draft): the model only picks from the bestiary's catalogue
// and every number comes from the challenge rating and the Adjust recipe; a
// reply naming anything outside the catalogue is sent back once, then what
// is still not an option is dropped and said; with no model the catalogue is
// rolled; and a model's draft is marked AI-drafted when it is kept.
import assert from "node:assert/strict";
import "./lib/enforce-world.mjs";
import { call } from "./lib/enforce-campaign.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-creature-draft");
const campaigns = await import("../src/lib/db/campaigns.ts");
const C = await import("../src/lib/bestiary/creature-draft-logic.ts");
const { readMonster } = await import("../src/lib/bestiary/monster-draft.ts");
const { crRowIndex } = await import("../src/lib/bestiary/derive-cr.ts");
const { DAMAGE_TYPES, CONDITIONS, MOVEMENT_MODES, ANCESTRY_OPTIONS, CLASS_KIT_OPTIONS } = await import("../src/lib/bestiary/kit.ts");
const { CREATURE_TYPES } = await import("../src/lib/bestiary/creature-type.ts");
const { mulberry32 } = await import("../src/lib/battlemap/generate.ts");
const { SERVER_FEATURES } = await import("../src/lib/capabilities.ts");

const input = (extra = {}) => ({ idea: "a drowned knight guarding a sunken chapel", cr: 5, role: "standard", environment: "swamp", ...extra });

const GOOD = {
  name: "Drowned Knight",
  type: "undead",
  size: "Medium",
  ancestry: "none",
  class: "paladin",
  features: [],
  damage: "necrotic",
  attack: "Barnacled Blade",
  on_hit: "frightened",
  resist: ["necrotic"],
  immune: ["poison"],
  condition_immune: ["poisoned"],
  senses: ["darkvision"],
  movement: ["swim"],
  trait: { name: "Tideborn", text: "It moves through water as easily as air and never tires there." },
  look: "Rusted plate weeps brine; seaweed trails from the visor.",
};

// ---- the pure half ----

await test("a reply that picks only from the catalogue is read whole, with nothing dropped", () => {
  const paladin = C.featureOptions("paladin", 5);
  assert.ok(paladin.length, "a level 9 paladin has features to offer");
  const { picks, problems } = C.readDraftReply(JSON.stringify({ ...GOOD, features: [paladin[0]] }), input());
  assert.deepEqual(problems, []);
  assert.equal(picks.type, "undead");
  assert.equal(picks.classId, "paladin");
  assert.deepEqual(picks.features, [paladin[0]]);
  assert.deepEqual(picks.movement, ["swim"]);
  assert.equal(picks.onHit, "frightened");
});

await test("anything outside the catalogue is named as a problem and left out; a number in the trait is refused", () => {
  const { picks, problems } = C.readDraftReply(
    JSON.stringify({ ...GOOD, type: "eldritch god", damage: "void", resist: ["fire", "shadow"], senses: ["x-ray"], class: "gunslinger", features: ["Rage"], trait: { name: "Huge", text: "It has 300 hit points." } }),
    input(),
  );
  for (const named of ["eldritch god", "void", "shadow", "x-ray", "gunslinger", "Rage".toLowerCase()]) {
    assert.ok(problems.some((line) => line.toLowerCase().includes(named)), `${named} was not named: ${problems.join(" | ")}`);
  }
  assert.ok(problems.some((line) => /number/.test(line)));
  assert.equal(picks.type, "monstrosity");
  assert.equal(picks.damage, "bludgeoning");
  assert.deepEqual(picks.resist, ["fire"]);
  assert.equal(picks.trait, null);
  assert.equal(C.readDraftReply("I cannot help with that.", input()).picks, null);
});

await test("every number comes from the rating: the block sits on the rating asked, the derived rating within a row, with its working", () => {
  for (const cr of [0.25, 1, 4, 9, 15]) {
    const { picks } = C.readDraftReply(JSON.stringify(GOOD), input({ cr }));
    const { draft } = C.assembleCreature(picks, input({ cr }));
    assert.equal(draft.stats.cr, cr);
    const readout = readMonster(draft);
    assert.ok(Math.abs(crRowIndex(readout.derived.cr) - crRowIndex(cr)) <= 1, `CR ${cr} derived ${readout.derived.cr}`);
    assert.ok(readout.derived.parts.length >= 3, "the working is shown");
    assert.equal(draft.stats.attacks[0].type, "necrotic");
    assert.equal(draft.stats.attacks[0].name, "Barnacled Blade");
    assert.equal(draft.stats.attacks[0].onHit.condition, "frightened");
    assert.match(draft.stats.resist, /necrotic/);
    assert.match(draft.stats.immune, /poison/);
    assert.match(draft.stats.speed, /swim 40/);
    assert.equal(draft.stats.senses.darkvision, 60);
    assert.ok(draft.stats.traits.some((line) => line.startsWith("Tideborn:")));
  }
});

await test("the role is the Adjust recipe's: a boss gets legendary actions and more hit points at the same rating", () => {
  const { picks } = C.readDraftReply(JSON.stringify(GOOD), input());
  const standard = C.assembleCreature(picks, input()).draft;
  const boss = C.assembleCreature(picks, input({ role: "boss" })).draft;
  assert.equal(boss.stats.cr, standard.stats.cr);
  assert.ok(boss.stats.traits.some((line) => /Legendary actions/.test(line)));
  const minion = C.assembleCreature(picks, input({ role: "minion" })).draft;
  assert.ok(minion.stats.maxHp < boss.stats.maxHp);
});

await test("a rolled draft picks only from the catalogue, the same seed rolls the same creature, and no role, rating or place throws", () => {
  for (const environment of C.ENVIRONMENTS) {
    for (const role of C.DRAFT_ROLES) {
      for (const cr of [0, 0.5, 3, 11, 24]) {
        const picks = C.rollPicks(input({ environment, role, cr }), mulberry32(cr * 7 + role.length));
        assert.ok(CREATURE_TYPES.includes(picks.type));
        assert.ok(DAMAGE_TYPES.includes(picks.damage));
        assert.ok(picks.resist.every((type) => DAMAGE_TYPES.includes(type)));
        assert.ok(picks.conditionImmune.every((name) => CONDITIONS.includes(name)));
        assert.ok(picks.movement.every((mode) => MOVEMENT_MODES.includes(mode)));
        assert.ok(!picks.ancestry || ANCESTRY_OPTIONS.some((option) => option.id === picks.ancestry));
        assert.ok(!picks.classId || CLASS_KIT_OPTIONS.some((klass) => klass.id === picks.classId));
        const { draft } = C.assembleCreature(picks, input({ environment, role, cr }));
        assert.equal(draft.stats.cr, cr);
      }
    }
  }
  const once = C.rollPicks(input(), mulberry32(7));
  assert.deepEqual(C.rollPicks(input(), mulberry32(7)), once);
});

await test("a rolled draft takes its kind from the idea's words where they name one", () => {
  assert.equal(C.ideaType("a drowned knight guarding a sunken chapel"), "undead");
  assert.equal(C.ideaType("a clockwork sentry"), "construct");
  assert.equal(C.ideaType("something strange"), null);
  for (let seed = 1; seed < 6; seed += 1) assert.equal(C.rollPicks(input({ environment: "urban" }), mulberry32(seed)).type, "undead");
  assert.match(C.rollPicks(input(), mulberry32(1)).look, /^A drowned knight/);
});

await test("the ask stays small enough for a small local model, and says the game sets the numbers", () => {
  const ask = C.draftAsk(input({ cr: 20 }), "high fantasy");
  assert.ok(ask.length < 3500, `the ask is ${ask.length} characters`);
  assert.match(C.DRAFT_SYSTEM, /Never write a number/);
  assert.match(C.retryAsk(['"type" was "god"']), /not among the options/);
});

// ---- the route ----

const table = await openWorld({ gameSettings: { dmMode: "human", ttsEnabled: false } });
assert.equal(campaigns.setHumanDm(table.campaignId, table.owner.id), true);
const stranger = table.addUser("stranger");
const params = { campaignId: table.campaignId };
const draftRoute = await table.route("campaigns/[campaignId]/dm/bestiary/draft");
const bestiary = await table.route("campaigns/[campaignId]/dm/bestiary");
const monsterRoute = await table.route("campaigns/[campaignId]/dm/bestiary/[monsterId]");
table.signIn(table.owner);

await test("with no model, a roll always answers, the same seed the same creature, another seed another", async () => {
  const body = { mode: "roll", idea: "a bog lurker", cr: 2, role: "minion", environment: "swamp" };
  const one = await call(draftRoute, "POST", body, params);
  assert.equal(one.status, 200, JSON.stringify(one.json));
  assert.equal(one.json.drafted, "rolled");
  assert.equal(one.json.draft.stats.cr, 2);
  assert.ok(one.json.readout.derived.parts.length);
  assert.deepEqual((await call(draftRoute, "POST", body, params)).json, one.json);
  const again = await call(draftRoute, "POST", { ...body, seed: "roll-1" }, params);
  assert.notDeepEqual(again.json.picks, one.json.picks);
  assert.equal((await call(draftRoute, "POST", { mode: "roll", cr: 99 }, params)).status, 400);
  table.signIn(stranger);
  assert.ok((await call(draftRoute, "POST", body, params)).status >= 401);
  table.signIn(table.owner);
});

await test("with a model: it picks, code numbers; an off-catalogue reply is sent back once, then what is still wrong is dropped and said", async () => {
  const model = await fakeModel();
  model.pointAt(table);
  try {
    model.script([reply({ text: JSON.stringify(GOOD) })]);
    const out = await call(draftRoute, "POST", { mode: "ai", idea: "a drowned knight", cr: 5, role: "elite", environment: "swamp" }, params);
    assert.equal(out.status, 200, JSON.stringify(out.json));
    assert.equal(out.json.drafted, "ai");
    assert.equal(out.json.draft.name, "Drowned Knight");
    assert.equal(out.json.draft.stats.cr, 5);
    assert.deepEqual(out.json.dropped, []);
    assert.match(JSON.stringify(model.requests.at(-1).messages), /a drowned knight/);

    // A new script empties the request log, so this counts the calls of the
    // draft alone.
    model.script([reply({ text: JSON.stringify({ ...GOOD, type: "cosmic horror" }) }), reply({ text: JSON.stringify(GOOD) })]);
    const fixed = await call(draftRoute, "POST", { mode: "ai", idea: "x", cr: 3 }, params);
    assert.equal(fixed.status, 200);
    assert.equal(model.requests.length, 2, "the reply was not sent back");
    assert.match(JSON.stringify(model.requests.at(-1).messages), /not among the options/);
    assert.deepEqual(fixed.json.dropped, []);
    assert.equal(fixed.json.picks.type, "undead");

    model.script([reply({ text: JSON.stringify({ ...GOOD, damage: "void" }) }), reply({ text: JSON.stringify({ ...GOOD, damage: "void" }) })]);
    const dropped = await call(draftRoute, "POST", { mode: "ai", idea: "x", cr: 3 }, params);
    assert.equal(dropped.status, 200);
    assert.ok(dropped.json.dropped.some((line) => /void/.test(line)));
    assert.equal(dropped.json.picks.damage, "bludgeoning");

    model.script([reply({ text: "No." }), reply({ text: "Still no." })]);
    const unread = await call(draftRoute, "POST", { mode: "ai", idea: "x", cr: 3 }, params);
    assert.equal(unread.status, 502);
    assert.match(unread.json.error, /Roll a draft/);
  } finally {
    model.close();
  }
});

await test("a model's draft kept from the editor carries the drafted-by-a-model provenance every AI entry carries, and an edit keeps it; a rolled one is made here", async () => {
  const rolled = await call(draftRoute, "POST", { mode: "roll", cr: 1 }, params);
  const sent = (draft) => ({ name: draft.name, ...draft.stats, extraDamagePerRound: draft.extraDamagePerRound });
  // What DmBestiaryPanel sends for a draft a model wrote (show(..., drafted)).
  const kept = await call(bestiary, "POST", { from: "draft", draft: sent(rolled.json.draft), desc: rolled.json.desc, provenance: { origin: "drafted", ai: true } }, params);
  assert.equal(kept.status, 201, JSON.stringify(kept.json));
  assert.equal(kept.json.monster.aiDrafted, true);
  assert.deepEqual(kept.json.monster.provenance, { origin: "drafted", ai: true });
  // The editor's later save sends the credit it shows, never the model's part:
  // the stored provenance keeps it (src/lib/provenance/provenance-logic.ts mergeProvenance).
  const edited = await call(monsterRoute, "PATCH", { draft: { ...sent(kept.json.monster.draft), name: "Renamed Thing" }, desc: "changed", provenance: { origin: "made", source: "My notes" } }, { ...params, monsterId: kept.json.monster.id });
  assert.equal(edited.status, 200, JSON.stringify(edited.json));
  assert.equal(edited.json.monster.aiDrafted, true);
  assert.equal(edited.json.monster.provenance.origin, "drafted");
  assert.equal(edited.json.monster.provenance.ai, true);
  assert.equal(edited.json.monster.provenance.source, "My notes");
  const plain = await call(bestiary, "POST", { from: "draft", draft: sent(rolled.json.draft), desc: "" }, params);
  assert.equal(plain.json.monster.aiDrafted, undefined);
  assert.equal(plain.json.monster.provenance.origin, "made");
  // The old separate mark is gone: a body's aiDrafted is not read.
  const old = await call(bestiary, "POST", { from: "draft", draft: sent(rolled.json.draft), desc: "", aiDrafted: true }, params);
  assert.equal(old.json.monster.aiDrafted, undefined);
});

await test("the host says it drafts, so an older one hides the panel", () => {
  assert.equal(SERVER_FEATURES.creatureDraft, true);
});

finish();
