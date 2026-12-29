// One wrong result taken back (arc run 2026-12-28, #34): asked out of
// character, the GM agreed that a bolt should have missed Isk and had no way
// to give the hit points back. The answer now lists the last results under
// marks, and the GM names the wrong one (src/lib/dm/ooc-results.ts). The
// party lead's own way back, the whole turn, holds every kind of result.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit } from "./lib/enforce-combat.mjs";
import { failure, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-ooc-results");
const { changeWords, readTakeBack, resultsBlock } = await import("../src/lib/dm/ooc-results-logic.ts");
const { lastResults, takeBackResults } = await import("../src/lib/dm/ooc-results.ts");
const { getEnemy } = await import("../src/lib/db/encounters.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { listRecentAudit } = await import("../src/lib/db/sheet-audit.ts");
const { OOC_ANSWER_INSTRUCTION } = await import("../src/lib/dm/ooc-question.ts");
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { runInTurnScope } = await import("../src/lib/dm/job-control.ts");
const { setDmMode } = await import("../src/lib/db/campaigns.ts");

const world = await openWorld({ gameSettings: { ttsEnabled: false, tableLanguage: "english" } });
const kit = await combatKit(world);
const isk = world.addHero({ name: "Isk", class: "rogue", level: 5, maxHp: 33, equipment: [{ name: "Torch", qty: 2 }] });
const wren = world.addHero({ name: "Wren", class: "druid", level: 5, maxHp: 30, spellcasting: { ability: "wis", slots: { 1: { max: 4, used: 0 } }, known: [], prepared: ["Cure Wounds"], cantrips: [], spellbook: [] } });
const iskUser = world.sheet(isk.id).userId;

async function ask(content) {
  const handler = await world.route("campaigns/[campaignId]/actions");
  world.signIn({ id: iskUser });
  const response = await handler.POST(new Request("http://odm.test/actions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "ooc", content }) }), {
    params: Promise.resolve({ campaignId: world.campaignId }),
  });
  assert.equal(response.status, 202, JSON.stringify(await response.json().catch(() => ({}))));
  const { dmQueueDepth } = await import("../src/lib/dm/queue.ts");
  for (const started = Date.now(); dmQueueDepth(world.campaignId) && Date.now() - started < 20_000; ) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
const lastLine = () => listRecentMessages(world.campaignId, 1)[0].content;
const hp = (id) => world.sheet(id).currentHp;
const markOf = (pattern) => lastResults(world.campaignId).find((result) => pattern.test(result.line))?.mark;

await test("The mark is read off its own line in any dress, and never reaches the table.", () => {
  assert.deepEqual(readTakeBack("You are right.\nTAKE BACK: R1"), { marks: ["R1"], text: "You are right." });
  assert.deepEqual(readTakeBack("**TAKE BACK: r2, R3**\n\nBoth were wrong."), { marks: ["R2", "R3"], text: "Both were wrong." });
  assert.deepEqual(readTakeBack("I can't take back what the bolt did."), { marks: [], text: "I can't take back what the bolt did." });
  assert.deepEqual(readTakeBack("TAKE BACK: nothing\nThat stands."), { marks: [], text: "That stands." });
  assert.deepEqual(readTakeBack("You are right, so TAKE BACK: R2 and R3. Both darts missed."), { marks: ["R2", "R3"], text: "You are right, so. Both darts missed." });
  assert.deepEqual(readTakeBack("Take back your sword first, then ask again."), { marks: [], text: "Take back your sword first, then ask again." });
  assert.equal(resultsBlock([]), "", "nothing to take back adds nothing");
  assert.equal(
    changeWords({ currentHp: 21, conditions: [], equipment: [{ name: "Torch", qty: 2 }], gold: 5, spellcasting: { slots: { 1: { used: 0 } } } }, { currentHp: 9, conditions: ["prone"], equipment: [{ name: "Torch", qty: 1 }], gold: 5, spellcasting: { slots: { 1: { used: 1 } } } }),
    "hit points 21 to 9, gained prone, lost Torch, 1 level 1 slot spent",
  );
});

await test("\"The whole turn\" holds every kind of result: hit points, a condition, a slot, an item and coin all come back for the party lead.", async () => {
  setDmMode(world.campaignId, "human", world.owner.id);
  const before = world.sheet(isk.id);
  const slots = world.sheet(wren.id).spellcasting.slots;
  const turn = createDmTurn(world.campaignId, [], "human_dm");
  const { patchSheetAudited } = await import("../src/lib/dm/audited-patch.ts");
  runInTurnScope(turn.id, () => {
    patchSheetAudited(world.campaignId, isk.id, { currentHp: 12, conditions: ["poisoned"], equipment: [{ name: "Torch", qty: 1 }], gold: before.gold + 7 }, { kind: "test", reason: "one bad turn", turnId: turn.id });
    patchSheetAudited(world.campaignId, wren.id, { spellcasting: { ...world.sheet(wren.id).spellcasting, slots: { 1: { max: 4, used: 1 } } } }, { kind: "test", reason: "Cure Wounds", turnId: turn.id });
  });
  assert.equal(hp(isk.id), 12);
  world.signIn(world.owner);
  const handler = await world.route("campaigns/[campaignId]/audit/revert-turn");
  const response = await handler.POST(new Request("http://test/", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ turnId: turn.id, confirm: true }) }), { params: Promise.resolve({ campaignId: world.campaignId }) });
  assert.equal(response.status, 200, JSON.stringify(await response.json()));
  const after = world.sheet(isk.id);
  assert.deepEqual([after.currentHp, after.conditions, after.gold, after.equipment.map((line) => [line.name, line.qty])], [before.currentHp, before.conditions, before.gold, before.equipment.map((line) => [line.name, line.qty])]);
  assert.deepEqual(world.sheet(wren.id).spellcasting.slots, slots);
});

await kit.fight(1);
const [wight] = world.enemies();
const hurt = (characterId, amount, reason) => world.invoke("apply_damage", { characterId, amount, damageType: "piercing", reason });

const model = await fakeModel();

await test("A bolt the GM agrees was wrong is given back, by the GM's own answer, and the answer says so.", async () => {
  const full = hp(isk.id);
  const blow = await hurt(isk.id, 12, "a glass bolt through the arrow slit");
  assert.equal(blow.ok, true, blow.error);
  const struck = hp(isk.id);
  assert.ok(struck < full);
  await hurt(wren.id, 4, "splinters");
  const wrenAt = hp(wren.id);
  setDmMode(world.campaignId, "ai", world.owner.id);
  model.pointAt(world);
  const mark = markOf(/^Isk: a glass bolt/);
  assert.ok(mark, JSON.stringify(lastResults(world.campaignId).map((result) => result.line)));
  model.script([reply({ text: `You are right, the wall was between you.\nTAKE BACK: ${mark}` }), reply({ text: "The bolt never reached you: Isk has those 12 hit points back." })]);
  await ask("@GM I was behind full cover, that bolt could not have hit me.");
  const first = model.requests[0].messages.at(-1).content;
  assert.ok(first.startsWith(OOC_ANSWER_INSTRUCTION));
  assert.match(first, new RegExp(`${mark} Isk: a glass bolt[^;]*\\(hit points ${full} to ${struck}`));
  assert.match(model.requests[1].messages.at(-1).content, /^\[System\] On the results named: Taken back: Isk: a glass bolt/);
  assert.equal(hp(isk.id), full);
  assert.equal(hp(wren.id), wrenAt, "only the one result went back");
  assert.equal(lastLine(), "(ooc) The bolt never reached you: Isk has those 12 hit points back.");
  assert.equal(listRecentAudit(world.campaignId, 1)[0].actor, "dm", "the log says the GM put it back");
});

await test("An answer that names the mark again beside its words is the answer: nothing goes back twice, and nobody is told it did not.", async () => {
  const full = hp(isk.id);
  await hurt(isk.id, 3, "a stray splinter");
  const mark = markOf(/^Isk: a stray splinter/);
  model.script([reply({ text: `TAKE BACK: ${mark}` }), reply({ text: `TAKE BACK: ${mark}\nIsk has those 3 hit points back.` })]);
  await ask("@GM the splinters flew the other way.");
  assert.equal(model.requests.length, 2, "the second answer is posted as it stands");
  assert.equal(hp(isk.id), full);
  assert.equal(lastLine(), "(ooc) Isk has those 3 hit points back.");
  await hurt(isk.id, 2, "a second splinter");
  model.script([reply({ text: `TAKE BACK: ${markOf(/^Isk: a second splinter/)}` }), failure(500)]);
  await ask("@GM and that one as well.");
  assert.equal(hp(isk.id), full);
  assert.match(lastLine(), /^\(ooc\) Taken back: Isk: a second splinter/, "a backend that falls over still leaves the table told");
});

await test("A turn's prompt carries none of it.", async () => {
  model.script([reply({ text: "The wight lowers its bow." })]);
  await model.turn(world, "I step back behind the wall.", isk.id);
  assert.ok(!JSON.stringify(model.requests[0].messages).includes("TAKE BACK"));
});

await test("What a turn did to a creature goes back the same way, and a later blow on it holds the first where it is.", async () => {
  const full = getEnemy(wight.id).currentHp;
  const blow = await world.invoke("damage_enemy", { enemyId: wight.id, amount: 3 });
  assert.equal(blow.ok, true, blow.error);
  const results = lastResults(world.campaignId);
  const mine = results.find((result) => result.kind === "creature");
  assert.match(mine?.line ?? "", /took 3 damage/, JSON.stringify(results.map((result) => result.line)));
  await world.invoke("damage_enemy", { enemyId: wight.id, amount: 1 });
  const stale = takeBackResults(world.campaign(), results, [mine.mark]);
  assert.deepEqual([stale.done.length, stale.refused.length], [0, 1]);
  assert.equal(getEnemy(wight.id).currentHp, full - 4);
  const fresh = lastResults(world.campaignId);
  const again = takeBackResults(world.campaign(), fresh, [fresh.find((result) => result.kind === "creature").mark]);
  assert.equal(again.done.length, 1);
  assert.equal(getEnemy(wight.id).currentHp, full - 3);
});

await test("A result a later change stands on is not taken back alone, and a mark nobody listed is nothing.", async () => {
  const start = hp(wren.id);
  await hurt(wren.id, 5, "the first dart");
  await hurt(wren.id, 6, "the second dart");
  const results = lastResults(world.campaignId);
  const [first, second] = [/the first dart/, /the second dart/].map((pattern) => results.find((result) => pattern.test(result.line)).mark);
  const alone = takeBackResults(world.campaign(), results, [first, "R99"]);
  assert.equal(alone.done.length, 0);
  assert.match(alone.refused.join("\n"), /R99 is not on the list/);
  assert.match(alone.refused.join("\n"), /a later change stands on it \(the second dart\)/);
  assert.equal(takeBackResults(world.campaign(), results, [first, second]).done.length, 2);
  assert.equal(hp(wren.id), start);
});

model.close();
world.close();
finish();
