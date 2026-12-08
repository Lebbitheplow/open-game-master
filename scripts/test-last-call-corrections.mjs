// A correction that orders a tool call is sent only while a call with tools
// is left to obey it (audit 2026-12-06, finding A6).
//
// A turn has four model calls and the last is sent with no tools. A reply told
// on the third call was still held to every send-back check: "Goblins leap
// from the ledges" on the third reply was held back and "call start_encounter
// now" went into the call that cannot call anything, which spent that call on
// an order it could not obey. Only the written-roll and settled-deed
// corrections looked at how many calls were left.
//   - a correction whose text orders a tool (the fight announced, a blow or a
//     figure nobody rolled, a cast nobody paid, a thing nobody moved, a card
//     nobody resolved, the story arc's bookkeeping, a check a player asked
//     for) is not sent when the next call has no tools: the reply stands, and
//     the end-of-turn guard holds it to the engine as it holds any last reply;
//   - a check a player asked for by one skill's name is then rolled by the
//     server itself, with that skill for that character, and the last call
//     narrates from the dice.
// Whole DM turns against the scripted fake model (scripts/lib/enforce-narrator.mjs).
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";
import { TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-last-call-corrections");
const world = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: false } });
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { MAX_MODEL_CALLS } = await import("../src/lib/dm/turn.ts");

const bram = world.addHero({ name: "Bram", class: "fighter", level: 3, abilities: { str: 16, dex: 12, wis: 12 }, proficiencies: TRAINED });

const model = await fakeModel();
model.pointAt(world);

const rolled = () => listRecentRolls(world.campaignId, 500).length;
const orders = () => model.requests.map((request) => String(request.messages.at(-1)?.content ?? "")).filter((text) => text.startsWith("[System]"));
const notice = (by) => call("check_notice", { sense: "perception", by, difficulty: "moderate", reason: "the cavern mouth" });
// Two replies of calls alone, which roll nothing and leave the turn's third
// reply as the last one whose calls still run.
const arrive = (name) => reply({ calls: [call("move_party", { name, visionClear: true })] });
const meet = (name) => reply({ calls: [call("set_npc", { name, gender: "Unknown" })] });

await test("The turn's last call has no tools, and the third reply is the last whose calls run.", () => {
  assert.equal(MAX_MODEL_CALLS, 4, "the cases below count the calls of a four-call turn");
});

await test("A fight announced on the third reply is not sent back into the call that has no tools: no order to call start_encounter, and no call spent on one.", async () => {
  const ambush = "Goblins leap from the ledges with blades drawn and rush at Bram";
  model.script([reply({ calls: [notice("sight")] }), reply({ calls: [notice("hearing")] }), reply({ text: `The cavern opens wide before you. ${ambush}!` }), reply({ text: "Steel rings on stone as the goblins close in around Bram, shrieking." })]);
  model.claims([{ for: "Goblins leap", claims: [{ kind: "fight_start", quote: ambush }] }]);
  const dm = await model.turn(world, "We step into the cavern, watching the ledges.", bram.id, bram.userId);
  assert.deepEqual(orders().filter((text) => /start_encounter/.test(text)), [], "the tool-less call was ordered to call start_encounter");
  assert.equal(model.served(), 3, "a call was spent on an order it could not obey");
  assert.ok(dm?.content.includes("Goblins leap from the ledges"), `the third reply is not the turn's story: ${dm?.content}`);
});

await test("On an earlier reply the same announcement is still sent back, while a call with tools is left to open the fight.", async () => {
  const ambush = "Wolves burst from the bracken and go for Bram's throat";
  model.script([
    reply({ text: `The trail narrows. ${ambush}!` }),
    reply({ calls: [call("start_encounter", { enemies: [{ monster: "wolf", count: 2 }], summary: "Wolves on the trail" })] }),
    reply({ text: "Two wolves circle Bram, hackles up. What do you do?" }),
  ]);
  model.claims([{ for: "Wolves burst", claims: [{ kind: "fight_start", quote: ambush }] }]);
  await model.turn(world, "We follow the trail into the bracken.", bram.id, bram.userId);
  assert.equal(orders().filter((text) => /start_encounter/.test(text)).length, 1);
  assert.ok(world.encounter(), "the fight never opened");
  await world.invoke("end_encounter", { outcome: "victory" });
});

await test("A check a player asked for by its skill, told with no roll on the third reply, is rolled by the server for that character, and the last call narrates from the dice.", async () => {
  const told = "Bram studies the alley for a long moment. Nothing stirs among the crates.";
  const after = "Bram's eye catches a boot heel drawn back behind the farthest crate.";
  model.script([arrive("Tanner's Alley"), meet("Alley Watcher"), reply({ text: told }), reply({ text: after })]);
  model.claims([]);
  const before = rolled();
  world.dice(15);
  const dm = await model.turn(world, "Can I make a Perception check on the alley before we go in?", bram.id, bram.userId);
  world.clearDice();
  assert.deepEqual(orders().filter((text) => /asked for a check/.test(text)), [], "the tool-less call was ordered to call request_roll");
  assert.equal(rolled() - before, 1, "the Perception check was not rolled");
  const result = model.results(model.requests[3]).at(-1)?.result;
  assert.equal(typeof result?.total, "number", `the last call was not handed the roll: ${JSON.stringify(result).slice(0, 200)}`);
  const roll = listRecentRolls(world.campaignId, 1)[0];
  assert.equal(roll.characterId, bram.id);
  assert.match(String(roll.detail), /perception/i, `the wrong check was rolled: ${roll.detail}`);
  assert.ok(dm?.content.includes("boot heel"), `the telling after the dice is missing: ${dm?.content}`);
  assert.ok(!dm?.content.includes("Nothing stirs among the crates"), `the telling with no dice reached the table: ${dm?.content}`);
  assert.equal(model.served(), 4);
});

await test("An ask that names no one skill is not rolled by the server and not sent to the tool-less call: the third reply stands.", async () => {
  const told = "Bram heaves at the grating, and it grinds a hand's breadth up before it sticks.";
  model.script([arrive("Tanner's Culvert"), meet("Culvert Keeper"), reply({ text: told }), reply({ text: "This reply must never be asked for." })]);
  model.claims([]);
  const before = rolled();
  const dm = await model.turn(world, "Can I roll for it? I want the grating up.", bram.id, bram.userId);
  assert.deepEqual(orders(), []);
  assert.equal(rolled() - before, 0);
  assert.equal(model.served(), 3);
  assert.ok(dm?.content.includes("grinds a hand's breadth up"), `the table read: ${dm?.content}`);
});

model.close();
world.close();
await finish();
