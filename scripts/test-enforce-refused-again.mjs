// A refused call sent again, and a refused call told as done (audit
// 2026-12-06, A3). A turn has four model calls, and the last goes out with
// no tools. gpt-oss-20b, refused once, sends the same call back unchanged
// (issue 1226's Stealth check, three times): each copy ran again, got the
// same words, and the turn ran out.
//   - the same call (tool and arguments) sent again in a turn after it was
//     answered with an error does not run: it gets the first answer and is
//     told it is the same call, and a mistake in the call is answered with
//     who there is to name, by name and id;
//   - a call that changed, or the same call after another call changed the
//     game, runs;
//   - the turn's last call, which narrates with no tools, is told first what
//     was refused and never made good, so it does not tell it as done. A turn
//     that left nothing undone is sent no such line.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";
import { TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-refused-again");
const world = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: true } });
const { callKey, sameCallAnswer, undoneLine } = await import("../src/lib/dm/refused-calls-logic.ts");

const bram = world.addHero({
  name: "Bram",
  class: "fighter",
  level: 3,
  abilities: { str: 16, dex: 12 },
  proficiencies: TRAINED,
  gold: 5,
  equipment: [{ name: "Longsword", qty: 1 }],
});
world.patch(bram.id, { currentHp: 10 });

const model = await fakeModel();
model.pointAt(world);

// The answer each reply's first call got, in order.
const answers = () => model.requests.slice(1).map((request) => model.results(request).at(-1)?.result ?? {});
const SAME = /same call/i;

// ---- the logic ----

await test("A call is known again by its tool and its arguments, whatever order the fields come in.", () => {
  assert.equal(callKey("take_action", '{"characterId":"a","action":"shove"}'), callKey("take_action", '{ "action": "shove", "characterId": "a" }'));
  assert.notEqual(callKey("take_action", '{"characterId":"a","action":"shove"}'), callKey("take_action", '{"characterId":"a","action":"grapple"}'));
  assert.notEqual(callKey("take_action", '{"characterId":"a"}'), callKey("end_turn", '{"characterId":"a"}'));
  assert.equal(callKey("pc_attack", '{"attacks":[{"weapon":"Longsword","targetEnemyId":"e1"}]}'), callKey("pc_attack", '{"attacks":[{"targetEnemyId":"e1","weapon":"Longsword"}]}'));
});

await test("The answer to a call sent again keeps the first answer and its kind; a mistake in the call is told who there is, and a ruling is not.", () => {
  const party = [{ id: "pc-1", name: "Bram" }];
  const enemies = [{ id: "en-1", name: "Goblin 1" }];
  const mistake = sameCallAnswer({ error: "shove needs a living targetEnemyId.", retry: true }, { party, enemies });
  assert.equal(mistake.retry, true);
  assert.ok(mistake.error.startsWith("shove needs a living targetEnemyId."), mistake.error);
  assert.match(mistake.error, SAME);
  assert.ok(mistake.error.includes("Bram (pc-1)") && mistake.error.includes("Goblin 1 (en-1)"), mistake.error);
  const ruling = sameCallAnswer({ error: "Bram has 0/1 Second Wind left.", refused: "rules" }, { party, enemies });
  assert.equal(ruling.refused, "rules");
  assert.match(ruling.error, SAME);
  assert.ok(!ruling.error.includes("pc-1"), `a ruling listed the party: ${ruling.error}`);
  // Who the first answer already listed is not listed twice.
  const listed = sameCallAnswer({ error: 'Unknown targetEnemyId "goblin". Use one of: Goblin 1 (en-1).', retry: true }, { party: [], enemies });
  assert.equal(listed.error.split("en-1").length, 2, listed.error);
});

await test("What the last call is told: each tool whose latest answer for a character was an error, by name and reason, and nothing once a later call made it good.", () => {
  const known = [{ id: "pc-1", name: "Bram" }, { id: "pc-2", name: "Mira" }];
  const refused = { error: "Bram has 0/1 Second Wind left; they cannot spend 1. The feature is not available; narrate accordingly.", refused: "rules" };
  const wind = { name: "use_resource", args: { characterId: "pc-1", resource: "second_wind" } };
  const line = undoneLine([{ ...wind, result: refused }], known);
  assert.match(line, /^\[System\] Not done this turn/);
  assert.ok(line.includes("use_resource for Bram (Bram has 0/1 Second Wind left; they cannot spend 1)"), line);
  assert.ok(!line.includes("narrate accordingly"), `the rest of the refusal was carried along: ${line}`);
  assert.equal(line.split("\n").length, 1, "the line is one line, so a copy of it is cut whole");
  // Made good by a later call of the same tool for the same character.
  const shove = (targetEnemyId) => ({ name: "take_action", args: { characterId: "pc-1", action: "shove", targetEnemyId } });
  assert.equal(undoneLine([{ ...shove("goblin"), result: { error: "Unknown targetEnemyId.", retry: true } }, { ...shove("en-1"), result: { success: true } }], known), null);
  // Another character's call of the same tool does not make it good.
  const other = undoneLine([{ ...wind, result: refused }, { name: "use_resource", args: { characterId: "pc-2", resource: "channel_divinity" }, result: { ok: true } }], known);
  assert.ok(other?.includes("use_resource for Bram"), String(other));
  // Used, then asked for a second time and refused: it did happen.
  assert.equal(undoneLine([{ ...wind, result: { healed: 9 } }, { ...wind, result: refused }], known), null);
  // Nothing refused, and a call still waiting on dice: no line.
  assert.equal(undoneLine([{ ...wind, result: { healed: 9 } }, { name: "request_roll", args: { characterId: "pc-1" }, result: null }], known), null);
});

// ---- the turn loop ----

await test("Second Wind with no use left, sent three times: the second and third copies are answered as the same call, with the first refusal.", async () => {
  await world.invoke("use_resource", { characterId: bram.id, resource: "second_wind" });
  const wind = () => call("use_resource", { characterId: bram.id, resource: "second_wind", reason: "catching his breath" });
  model.script([reply({ calls: [wind()] }), reply({ calls: [wind()] }), reply({ calls: [wind()] }), reply({ text: "Bram is spent, and his breath comes ragged." })]);
  model.claims([]);
  await model.turn(world, "I use Second Wind.", bram.id, bram.userId);
  const [first, second, third] = answers();
  assert.equal(first.refused, "rules", JSON.stringify(first));
  assert.doesNotMatch(first.error, SAME);
  for (const again of [second, third]) {
    assert.equal(again.refused, "rules", JSON.stringify(again));
    assert.ok(again.error.startsWith(first.error), `the first refusal was not kept: ${again.error}`);
    assert.match(again.error, SAME);
  }
  assert.equal(second.error, third.error);
  // The last call narrates with no tools: it is told what was not done.
  const last = model.requests.at(-1);
  assert.equal(last.tool_choice, "none");
  const told = last.messages.at(-1);
  assert.equal(told.role, "user", `the last call was sent nothing after the refusal: ${JSON.stringify(told).slice(0, 200)}`);
  assert.match(told.content, /^\[System\] Not done this turn/);
  assert.ok(told.content.includes("use_resource for Bram") && told.content.includes("0/1 Second Wind"), told.content);
  assert.equal(last.messages.filter((message) => typeof message.content === "string" && message.content.startsWith("[System] Not done this turn")).length, 1);
});

await test("A purchase the purse cannot cover, sent again once the purse can: it runs, since another call changed the game in between.", async () => {
  const buy = () => call("purchase", { characterId: bram.id, action: "buy", items: [{ item: "Shield", price: 10 }], reason: "bought at the forge" });
  model.script([
    reply({ calls: [buy()] }),
    reply({ calls: [call("modify_gold", { characterId: bram.id, delta: 50, reason: "the reeve pays what he owes" })] }),
    reply({ calls: [buy()] }),
    reply({ text: "The smith hands the shield across the counter." }),
  ]);
  model.claims([]);
  await model.turn(world, "I collect my pay and buy a shield.", bram.id, bram.userId);
  const [first, , again] = answers();
  assert.equal(typeof first.error, "string", `the first purchase was not refused: ${JSON.stringify(first)}`);
  assert.equal(again.error, undefined, `the purchase did not run once the purse could cover it: ${JSON.stringify(again)}`);
  assert.ok(world.sheet(bram.id).equipment.some((line) => /shield/i.test(line.name)), "no shield on the sheet");
  // The refused purchase was made good: the last call is told of nothing undone.
  const last = model.requests.at(-1);
  assert.equal(last.tool_choice, "none");
  assert.ok(!last.messages.some((message) => typeof message.content === "string" && message.content.includes("Not done this turn")), "a purchase made good was told as not done");
});

await test("A shove that names no enemy of the fight, sent again unchanged: the copy is told it is the same call and who stands in the fight; the call corrected runs.", async () => {
  await world.beginFight([{ monster: "goblin", count: 2 }]);
  const [goblin] = world.enemies();
  const shove = (targetEnemyId) => call("take_action", { characterId: bram.id, action: "shove", targetEnemyId });
  model.script([reply({ calls: [shove("goblin")] }), reply({ calls: [shove("goblin")] }), reply({ calls: [shove(goblin.id)] }), reply({ text: "Bram puts his shoulder into the goblin." })]);
  model.claims([]);
  await model.turn(world, "I shove the goblin into the mud.", bram.id, bram.userId);
  const [first, second, third] = answers();
  assert.equal(first.retry, true, JSON.stringify(first));
  assert.equal(second.retry, true, JSON.stringify(second));
  assert.match(second.error, SAME);
  for (const enemy of world.enemies()) {
    assert.ok(second.error.includes(`${enemy.displayName} (${enemy.id})`), `the copy's answer does not name ${enemy.displayName}: ${second.error}`);
  }
  assert.ok(second.error.includes(`Bram (${bram.id})`), `the copy's answer does not name the party: ${second.error}`);
  // The corrected call is read on its own: the goblin stands across the room.
  assert.doesNotMatch(third.error ?? "", SAME);
  assert.notEqual(third.error, first.error, `the corrected shove was not read afresh: ${JSON.stringify(third)}`);
});

// ---- a move, and the calls around it (arc run 2026-12-26, turn f9810f) ----

// Two heroes at the market; one call for each scene of a party that parts.
async function market() {
  const table = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: false } });
  model.pointAt(table);
  const [grusha, ilvane] = ["Grusha", "Ilvane"].map((name) => table.addHero({ name, class: "fighter", level: 3, maxHp: 30, gold: 20 }));
  const moved = await table.invoke("move_party", { name: "Market row", visionClear: true, layoutDescription: "A shingle street of four shops." });
  assert.equal(moved.ok, true, moved.error);
  const ink = () => call("grant_item", { characterId: ilvane.id, items: [{ item: "a bottle of oak-gall ink", tags: [] }], reason: "bought over the counter" });
  const leave = () => call("move_party", { name: "The apothecary", visionClear: true, layoutDescription: "Shelves of stoppered jars.", characterIds: [grusha.id] });
  const has = () => table.sheet(ilvane.id).equipment.some((line) => /oak-gall ink/i.test(line.name));
  return { table, grusha, ilvane, ink, leave, has };
}

await test("A call sent before the move that leaves its hero behind runs before the move: the ink is bought, then the scene goes across the row.", async () => {
  const { table, grusha, ilvane, ink, leave, has } = await market();
  model.script([reply({ calls: [ink(), leave()] }), reply({ text: "Ilvane pockets the ink while Grusha crosses the row." })]);
  model.claims([]);
  await model.turn(table, "I go across to the apothecary.", grusha.id, grusha.userId);
  const [bought, moved] = model.results(model.requests[1]);
  assert.equal(bought.result.error, undefined, `the call before the move was judged after it: ${JSON.stringify(bought.result)}`);
  assert.equal(moved.result.error, undefined, JSON.stringify(moved.result));
  assert.ok(has(), "no ink on the sheet");
  const { getParty } = await import("../src/lib/db/party.ts");
  assert.deepEqual(getParty(table.campaignId).away.map((group) => group.ids), [[ilvane.id]], "the move still parted the party");
  table.close();
});

await test("A move sent first still runs first: what follows it happens in the new scene.", async () => {
  const { table, grusha, ink, leave } = await market();
  model.script([reply({ calls: [leave(), ink()] }), reply({ text: "Grusha crosses the row alone." })]);
  model.claims([]);
  await model.turn(table, "I go across to the apothecary.", grusha.id, grusha.userId);
  const [moved, bought] = model.results(model.requests[1]);
  assert.equal(moved.result.error, undefined, JSON.stringify(moved.result));
  assert.match(String(bought.result.error), /is not in this scene/, "a call after the move reached a hero the move left behind");
  table.close();
});

await test("A call refused for a hero out of the scene runs when it is sent again after the move its refusal asked for.", async () => {
  const { table, grusha, ilvane, ink, has } = await market();
  // The party has parted already: the scene is Grusha's, across the row.
  const parted = await table.invoke("move_party", { name: "The apothecary", visionClear: true, layoutDescription: "Shelves of stoppered jars.", characterIds: [grusha.id] });
  assert.equal(parted.ok, true, parted.error);
  const cutBack = call("move_party", { name: "Market row", visionClear: true, characterIds: [ilvane.id] });
  model.script([reply({ calls: [ink()] }), reply({ calls: [cutBack] }), reply({ calls: [ink()] }), reply({ text: "Back at the counter, Ilvane pays for her ink." })]);
  model.claims([]);
  await model.turn(table, "And Ilvane buys her ink at the general store.", grusha.id, grusha.userId);
  const answer = (at) => model.results(model.requests[at]).at(-1).result;
  assert.match(String(answer(1).error), /is not in this scene/, JSON.stringify(answer(1)));
  assert.equal(answer(2).error, undefined, JSON.stringify(answer(2)));
  assert.equal(answer(3).error, undefined, `the call the scene was cut for was answered from memory: ${JSON.stringify(answer(3))}`);
  assert.ok(has(), "no ink on the sheet");
  table.close();
});

await test("A person put on the roster by the loop's own set_npc lets the social check refused for their name run when it is sent again.", async () => {
  const table = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: false } });
  model.pointAt(table);
  const tobin = table.addHero({ name: "Tobin", class: "cleric", level: 3, maxHp: 24 });
  const ask = () => call("social_check", { characterId: tobin.id, npc: "Marla Ashcombe", approach: "persuade", reason: "asks her to open the back room" });
  model.script([
    reply({ calls: [ask()] }),
    reply({ calls: [call("set_npc", { name: "Marla Ashcombe", attitude: "indifferent", trait: "an apothecary who has been alone too long" })] }),
    reply({ calls: [ask()] }),
    reply({ text: "Marla weighs the dwarf's words." }),
  ]);
  model.claims([]);
  await model.turn(table, "I lean on the counter and argue with Mistress Ashcombe until she opens the back room.", tobin.id, tobin.userId);
  const first = model.results(model.requests[1]).at(-1).result;
  const again = model.results(model.requests[3]).at(-1).result;
  assert.equal(typeof first.error, "string", `the check ran for a name off the roster: ${JSON.stringify(first)}`);
  assert.doesNotMatch(String(again.error ?? ""), SAME, `the check was answered from memory after set_npc: ${JSON.stringify(again)}`);
  table.close();
});

model.close();
world.close();
finish();
