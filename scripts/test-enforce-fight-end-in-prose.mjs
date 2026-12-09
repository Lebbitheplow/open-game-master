// A fight the narration ends with no end_encounter behind it (issue 1316).
//
// A supervisor running a training drill was asked to stop it. The GM wrote
// "The exercise is stopped" and told the sentinel powering down, and called
// no tool: the board kept the encounter, round 1, the player's turn and the
// sentinel at full hit points, after a reload too.
//   - the claims reader is asked, in a running fight, whether the prose ends
//     it (a fight_end claim), and never out of one;
//   - prose that ends the fight with the encounter still running is held
//     back once and the model is sent to end_encounter, or to tell the
//     moment again with the fight still on;
//   - a question or an offer to stop is no end, and sends nothing back;
//   - a model that keeps the fight on after the correction is not sent back
//     a second time.
// Whole DM turns against the scripted fake model (scripts/lib/enforce-narrator.mjs).
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";
import { TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-fight-end-in-prose");
const world = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: false } });
const { getLatestEndedEncounter } = await import("../src/lib/db/encounters.ts");

const bryn = world.addHero({ name: "Bryn", class: "fighter", level: 1, abilities: { str: 16 }, proficiencies: TRAINED });

const model = await fakeModel();
model.pointAt(world);

const ASK = "Nell, please stop the exercise now, as agreed. I am not attacking or ending my turn; I am asking you to stop the drill.";
const STOPPED = '"The exercise is stopped," Nell says, and twists the brass key. With a long hiss of steam, the sentinel powers down.';
const orders = () => model.requests.map((request) => String(request.messages.at(-1)?.content ?? "")).filter((text) => text.startsWith("[System]"));
const endOrders = () => orders().filter((text) => /never called end_encounter/.test(text));
const askedOf = (words) =>
  model.readerRequests
    .map((request) => String(request.messages.at(-1)?.content ?? ""))
    .filter((content) => content.includes(words))
    .map((content) => /^Ask: (.*)$/m.exec(content)?.[1] ?? "");

async function drill() {
  if (!world.encounter()) {
    await world.beginFight([{ monster: "goblin" }], { heroFaces: { [bryn.id]: 18 } });
  }
  assert.ok(world.encounter(), "the drill never started");
}

await test("Prose that stops the drill with the encounter running is held back, and the model is sent to end_encounter; the fight closes as a truce and the table reads the telling that follows.", async () => {
  await drill();
  const after = "Nell pockets the key and nods to Bryn. The sentinel stands silent at the edge of the yard.";
  model.script([
    reply({ text: STOPPED }),
    reply({ calls: [call("end_encounter", { outcome: "truce", reason: "the drill is called off" })] }),
    reply({ text: after }),
  ]);
  model.claims([{ for: "The exercise is stopped", claims: [{ kind: "fight_end", quote: '"The exercise is stopped," Nell says' }] }]);
  const dm = await model.turn(world, ASK, bryn.id, bryn.userId);
  assert.equal(endOrders().length, 1, `the model was not sent to end_encounter: ${JSON.stringify(orders())}`);
  assert.match(endOrders()[0], /\("\\?"The exercise is stopped,\\?" Nell says"\)|The exercise is stopped/);
  assert.equal(world.encounter(), null, "the encounter is still running");
  assert.equal(getLatestEndedEncounter(world.campaignId)?.outcome, "truce");
  assert.ok(dm?.content.includes("Nell pockets the key"), `the telling after the call is missing: ${dm?.content}`);
  assert.ok(!dm?.content.includes("twists the brass key"), `the held-back telling reached the table: ${dm?.content}`);
});

await test("A model that answers the fight is not over tells the moment again, the encounter keeps running, and it is sent back only once.", async () => {
  await drill();
  const still = "Nell shakes her head. \"Not until the sentinel's round is done.\" It whirs and raises its arm. Bryn, what do you do?";
  model.script([reply({ text: STOPPED }), reply({ text: still }), reply({ text: "This reply must never be asked for." })]);
  model.claims([
    { for: "The exercise is stopped", claims: [{ kind: "fight_end", quote: "The exercise is stopped" }] },
    { for: "Not until the sentinel", claims: [{ kind: "fight_end", quote: "Not until the sentinel's round is done." }] },
  ]);
  const dm = await model.turn(world, ASK, bryn.id, bryn.userId);
  assert.equal(endOrders().length, 1);
  assert.equal(model.served(), 2, "the model was sent back a second time");
  assert.ok(world.encounter(), "the fight ended with no end_encounter");
  assert.ok(dm?.content.includes("It whirs and raises its arm"), `the table read: ${dm?.content}`);
  assert.deepEqual(askedOf("Not until the sentinel").filter((kinds) => kinds.split(", ").includes("fight_end")), [], "the spent correction's kind was asked again");
});

await test("An offer to stop is no end: a fight_end read on a question sends nothing back, and the fight runs on.", async () => {
  await drill();
  const offer = 'Nell\'s hand hovers over the sentinel\'s key. "Shall I stop the drill now?"';
  model.script([reply({ text: offer }), reply({ text: "This reply must never be asked for." })]);
  model.claims([{ for: "Shall I stop the drill", claims: [{ kind: "fight_end", quote: "Shall I stop the drill now?" }] }]);
  const dm = await model.turn(world, "Nell, can we stop?", bryn.id, bryn.userId);
  assert.deepEqual(endOrders(), []);
  assert.equal(model.served(), 1);
  assert.ok(world.encounter());
  assert.ok(dm?.content.includes("Shall I stop the drill now?"), `the table read: ${dm?.content}`);
});

await test("The reader is asked for a fight's end only while a fight runs.", async () => {
  await drill();
  model.script([reply({ text: "The sentinel's gears grind as it squares up to Bryn." })]);
  model.claims([]);
  await model.turn(world, "I keep my guard up.", bryn.id, bryn.userId);
  assert.ok(askedOf("gears grind").some((kinds) => kinds.split(", ").includes("fight_end")), `asked: ${JSON.stringify(askedOf("gears grind"))}`);
  await world.invoke("end_encounter", { outcome: "truce" });
  model.script([reply({ text: "The yard is quiet; the sentinel stands where it stopped." })]);
  model.claims([]);
  await model.turn(world, "I look around the yard.", bryn.id, bryn.userId);
  const asked = askedOf("The yard is quiet");
  assert.ok(asked.length, "the out-of-fight reply was never read");
  assert.ok(asked.every((kinds) => !kinds.split(", ").includes("fight_end")), `asked: ${JSON.stringify(asked)}`);
});

model.close();
world.close();
await finish();
