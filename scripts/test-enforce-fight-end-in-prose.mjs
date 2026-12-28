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
//     a second time;
//   - a foe the prose runs out of the fight with no enemy_flees is sent back
//     the same way, once;
//   - when no call with tools is left (the third reply, or the turn's last
//     call, which has none), the narration that stands is read at the end of
//     the turn and the server makes the call the story made: end_encounter as
//     a truce, or enemy_flees, which holds its rules.
// Whole DM turns against the scripted fake model (scripts/lib/enforce-narrator.mjs).
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-fight-end-in-prose");
const world = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: false } });
const kit = await combatKit(world);
const { getLatestEndedEncounter, getEnemy } = await import("../src/lib/db/encounters.ts");
const { normalizeCreatureName } = await import("../src/lib/dm/engine-boundary.ts");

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
  model.claims([{ for: "The exercise is stopped", claims: [{ kind: "fight_end", quote: "The exercise is stopped" }] }]);
  const dm = await model.turn(world, ASK, bryn.id, bryn.userId);
  assert.equal(endOrders().length, 1);
  assert.equal(model.served(), 2, "the model was sent back a second time");
  assert.ok(world.encounter(), "the fight ended with no end_encounter");
  assert.ok(dm?.content.includes("It whirs and raises its arm"), `the table read: ${dm?.content}`);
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

// A fight against a bandit and a giant rat. `due`: the bandit's turn is
// handed to the GM, as end_turn's hand-off does: a foe goes on its own turn.
async function twoFoes({ due = true } = {}) {
  if (world.encounter()) {
    await world.invoke("end_encounter", { outcome: "truce" });
  }
  await world.beginFight([{ monster: "bandit" }, { monster: "giant-rat" }], { heroFaces: { [bryn.id]: 18 } });
  const runner = world.enemies().find((enemy) => /bandit/i.test(enemy.displayName));
  const other = world.enemies().find((enemy) => enemy.id !== runner.id);
  if (due) {
    kit.enemyTurn(runner.id);
  }
  return { runner, other, key: normalizeCreatureName(runner.displayName, "english") };
}
const fleeOrders = () => orders().filter((text) => /never called enemy_flees/.test(text));
// Replies of a call alone, which leave the turn's later replies with fewer
// calls, or none, to make.
const busy = (count) => Array.from({ length: count }, (_, at) => reply({ calls: [call("record_event", { characterId: bryn.id, kind: "story", summary: `Bryn held the line, moment ${at + 1} of the drill ${Date.now()}.` })] }));

await test("A foe the prose runs out of the fight on its own turn is held back once, and the model is sent to enemy_flees: the foe leaves the board and the other stays.", async () => {
  const { runner, other, key } = await twoFoes();
  const told = `The ${runner.displayName} turns tail and bolts into the trees.`;
  model.script([
    reply({ text: told }),
    reply({ calls: [call("enemy_flees", { enemyId: runner.id })] }),
    reply({ text: `The ${runner.displayName} vanishes into the undergrowth; the ${other.displayName} holds its ground.` }),
  ]);
  model.claims([{ for: "turns tail and bolts", claims: [{ kind: "flees", target: key, quote: "turns tail and bolts into the trees" }] }]);
  await model.turn(world, "I shout at them to clear off.", bryn.id, bryn.userId);
  assert.equal(fleeOrders().length, 1, `the model was not sent to enemy_flees: ${JSON.stringify(orders())}`);
  assert.match(fleeOrders()[0], /call enemy_flees with its enemyId/);
  assert.equal(getEnemy(runner.id)?.status, "fled");
  assert.equal(getEnemy(other.id)?.status, "alive");
  assert.ok(world.encounter(), "the fight ended with a foe still in it");
});

await test("The third reply ends the fight with no call left to send back: nothing is sent, and the server ends it as a truce at the end of the turn.", async () => {
  await drill();
  model.script([...busy(2), reply({ text: STOPPED }), reply({ text: "This reply must never be asked for." })]);
  model.claims([{ for: "The exercise is stopped", claims: [{ kind: "fight_end", quote: "The exercise is stopped" }] }]);
  const dm = await model.turn(world, ASK, bryn.id, bryn.userId);
  assert.deepEqual(endOrders(), []);
  assert.equal(model.served(), 3);
  assert.equal(world.encounter(), null, "the encounter is still running");
  assert.equal(getLatestEndedEncounter(world.campaignId)?.outcome, "truce");
  assert.ok(dm?.content.includes("twists the brass key"), `the table read: ${dm?.content}`);
});

await test("The turn's last call, which has no tools, ends the fight: the end-of-turn read finds it with the outcome check off, and the server ends it.", async () => {
  await drill();
  const last = '"Enough. The drill is over," Nell says, and the sentinel settles with a hiss.';
  model.script([...busy(3), reply({ text: last })]);
  // Read twice: for the narrator's asides as the reply comes in, then at the
  // end of the turn for what it told.
  const over = { for: "The drill is over", claims: [{ kind: "fight_end", quote: "The drill is over" }] };
  model.claims([over, over]);
  const dm = await model.turn(world, ASK, bryn.id, bryn.userId);
  assert.equal(model.served(), 4);
  assert.equal(world.encounter(), null, "the encounter is still running");
  assert.equal(getLatestEndedEncounter(world.campaignId)?.outcome, "truce");
  assert.ok(dm?.content.includes("The drill is over"), `the table read: ${dm?.content}`);
});

await test("A foe the last call runs off on its own turn is taken off the board by the server through enemy_flees; the other stays and the fight runs on.", async () => {
  const { runner, other, key } = await twoFoes();
  model.script([...busy(3), reply({ text: `The ${runner.displayName} breaks and flees into the dark.` })]);
  const flees = { for: "breaks and flees", claims: [{ kind: "flees", target: key, quote: "breaks and flees into the dark" }] };
  model.claims([flees, flees]);
  await model.turn(world, "I raise my shield.", bryn.id, bryn.userId);
  assert.equal(getEnemy(runner.id)?.status, "fled");
  assert.equal(getEnemy(other.id)?.status, "alive");
  assert.ok(world.encounter());
});

await test("A foe the last call runs off when it is not its turn stays: enemy_flees holds its rules for the server too.", async () => {
  const { other } = await twoFoes({ due: false });
  const otherKey = normalizeCreatureName(other.displayName, "english");
  model.script([...busy(3), reply({ text: `The ${other.displayName} slinks away into the dark.` })]);
  const slinks = { for: "slinks away", claims: [{ kind: "flees", target: otherKey, quote: "slinks away into the dark" }] };
  model.claims([slinks, slinks]);
  await model.turn(world, "I raise my shield.", bryn.id, bryn.userId);
  assert.equal(getEnemy(other.id)?.status, "alive", "a foe left the fight off its own turn");
});

await test("The sentence that ran off a foe the engine kept is cut from what the table reads, and the rest of the telling stays.", async () => {
  // Full arc run 2026-12-26: "It retreats into the dark water below the
  // stair, gone." stood, and on its next turn the thing that was gone struck.
  const { other } = await twoFoes({ due: false });
  const otherKey = normalizeCreatureName(other.displayName, "english");
  const told = `Bryn's shield comes up and the yard rings with it. The ${other.displayName} retreats into the dark water below the stair, gone. Dust hangs in the lantern light over the trampled sand of the yard.`;
  model.script([...busy(3), reply({ text: told })]);
  const gone = { for: "retreats into the dark water", claims: [{ kind: "flees", target: otherKey, quote: `The ${other.displayName} retreats into the dark water below the stair, gone.` }] };
  model.claims([gone, gone]);
  const dm = await model.turn(world, "I raise my shield.", bryn.id, bryn.userId);
  assert.equal(getEnemy(other.id)?.status, "alive");
  assert.ok(!dm?.content.includes("retreats into the dark water"), `the table read: ${dm?.content}`);
  assert.ok(dm?.content.includes("shield comes up") && dm.content.includes("Dust hangs"), `the table read: ${dm?.content}`);
});

model.close();
world.close();
await finish();
