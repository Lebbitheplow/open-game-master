// A hero's risky deed is decided by the dice, not by the narration (issue
// 1226). A lone rogue lost the bandits in a foggy forest and sneaked back into
// their camp while they searched the trees; qwen3.6-35b answered with two
// check_notice calls, which compare the party's own passive scores and decide
// nothing about a hero being seen, and narration in which "none of them turn
// to see you move". No Stealth roll was made.
//   - out of a fight, a reply that settles a party character's deed (a sneak,
//     a climb, a lock) when no check of theirs was rolled this turn is held
//     back and sent once to request_roll, and the table reads the telling
//     that follows the dice;
//   - a check the turn already rolled for them decides it, so the reply that
//     tells it is never sent back;
//   - the send-back is only made while a call is left to roll it in: the
//     last call is sent with no tools, so a roll asked of it never happens;
//   - check_notice says, out of a fight and until a Stealth roll is made,
//     that it settles only what the party notices and where a sneak goes;
//   - Hide out of a fight sends the model to one request_roll against the
//     watchers, where it once sent it on to check_notice "for the watchers".
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";
import { TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-settled-deed");
const world = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: true } });
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { uncheckedAttemptPrompt } = await import("../src/lib/dm/engine-boundary.ts");
const { OWN_STEALTH_NOTE } = await import("../src/lib/dm/check-tools.ts");

const ash = world.addHero({ name: "Ashley", class: "rogue", level: 3, abilities: { dex: 16 }, proficiencies: TRAINED });

const model = await fakeModel();
model.pointAt(world);

const rolled = () => listRecentRolls(world.campaignId, 500).length;
const SNEAK = "I sneak around the searchers and back into the camp to find Kethan alone.";
const stealth = () => call("request_roll", { kind: "skill_check", skill: "stealth", characterId: ash.id, againstMonster: "bandit", reason: "slipping past the searchers" });
const settled = (quote) => ({ kind: "settled", actor: ash.id, skill: "stealth", quote });
const lastSent = (index) => model.requests[index]?.messages.at(-1)?.content ?? "";
// Each case tells the sneak in words of its own: a reply that repeats an
// earlier turn's narration is sent back for that alone (narration-tidy-logic.ts).
const SCENES = {
  report: ["none of them turn to see you move", (quote) => `The fog swallows your footsteps as you slip back into the camp's shadow, and ${quote}. One tent near the fire is still lit.`],
  idol: ["you slip past the dozing guard unseen", (quote) => `Keeping below the brazier's light, ${quote} and lift the jade idol from its plinth.`],
  again: ["the sentries never glance your way", (quote) => `Snow muffles every step between the tents, and ${quote}.`],
  rolled: ["you reach the cook fire unseen", (quote) => `Keeping to the woodsmoke, ${quote}, its embers ticking under a black kettle.`],
  reported: ["no torch swings toward you", (quote) => `Crouched behind the stacked firewood, you wait out the patrol, and ${quote}. Voices murmur inside a canvas tent.`],
  unasked: ["the horses do not even stir", (quote) => `You thread the horse lines on your toes; ${quote}, and the picket ropes hang slack.`],
};
const scene = (name) => ({ quote: SCENES[name][0], text: SCENES[name][1](SCENES[name][0]) });

await test("A sneak the narration lets through with no roll is held back and sent once to request_roll; the table reads the telling that follows the dice.", async () => {
  const { quote, text } = scene("report");
  const after = "Your Stealth roll carries you between two torches to the edge of the lit tent.";
  model.script([reply({ text }), reply({ calls: [stealth()] }), reply({ text: after })]);
  model.claims([[settled(quote)]]);
  const before = rolled();
  const dm = await model.turn(world, SNEAK, ash.id, ash.userId);
  assert.equal(lastSent(1), uncheckedAttemptPrompt({ kind: "settled", character: ash.id, name: "Ashley", skill: "stealth", quote }), `the model was not sent back to the dice: ${lastSent(1)}`);
  assert.match(lastSent(1), /request_roll for Ashley/);
  assert.match(lastSent(1), /againstMonster/);
  assert.ok(rolled() - before >= 1, "no Stealth roll was made");
  assert.equal(model.served(), 3);
  assert.ok(dm?.content.includes(after), `the telling after the dice did not reach the table: ${dm?.content}`);
  assert.ok(!dm?.content.includes(quote), `the sneak settled with no roll reached the table: ${dm?.content}`);
});

// Audit 2026-12-06, finding A2: the send-back ran only for a reply told with
// no call, so a sneak settled beside grant_item was read and never acted on.
await test("A sneak settled beside a call that needs a follow-up (the idol lifted with grant_item) is held back too, and the send to the dice rides the call that follows the grant: none is added.", async () => {
  const { quote, text } = scene("idol");
  const grant = call("grant_item", { characterId: ash.id, items: [{ item: "Jade idol", tags: [] }], reason: "lifted from the plinth" });
  const after = "Your Stealth roll holds: the idol is cold in your hand, and the guard's breathing never changes.";
  model.script([reply({ text, calls: [grant] }), reply({ calls: [stealth()] }), reply({ text: after })]);
  model.claims([[settled(quote)]]);
  const before = rolled();
  const dm = await model.turn(world, "I sneak past the guard and take the idol.", ash.id, ash.userId);
  assert.equal(model.results(model.requests[1]).at(-1)?.id, grant.id, "the grant's result was not sent before the correction");
  assert.equal(lastSent(1), uncheckedAttemptPrompt({ kind: "settled", character: ash.id, name: "Ashley", skill: "stealth", quote }), `the model was not sent to the dice beside the grant's result: ${lastSent(1)}`);
  assert.ok(rolled() - before >= 1, "no Stealth roll was made");
  assert.equal(model.served(), 3, "the send-back cost a model call of its own");
  assert.ok(dm?.content.includes(after), `the telling after the dice did not reach the table: ${dm?.content}`);
  assert.ok(!dm?.content.includes(quote), `the sneak settled with no roll reached the table: ${dm?.content}`);
});

await test("Sent back once only: a reply that settles it again with no roll stands as the turn's story.", async () => {
  const { quote, text } = scene("again");
  const retold = `You weave between the tents in the falling snow, and ${quote}, not once.`;
  model.script([reply({ text }), reply({ text: retold })]);
  model.claims([[settled(quote)], [settled(quote)]]);
  const dm = await model.turn(world, SNEAK, ash.id, ash.userId);
  assert.equal(model.served(), 2, "the model was sent back twice");
  assert.ok(dm?.content.includes(retold), `the second telling did not stand: ${dm?.content}`);
});

await test("A Stealth check the turn rolled decides the sneak: the reply that tells it is never sent back.", async () => {
  const { quote, text } = scene("rolled");
  model.script([reply({ calls: [stealth()] }), reply({ text })]);
  model.claims([[settled(quote)]]);
  const dm = await model.turn(world, SNEAK, ash.id, ash.userId);
  assert.equal(model.served(), 2, `a deed the dice decided was sent back: ${lastSent(2)}`);
  assert.ok(dm?.content.includes(quote));
});

await test("The reported turn: two check_notice calls, then the sneak told on the third call. Each check_notice says where the sneak goes; the third call has no call left to roll it, so it is not sent back.", async () => {
  const { quote, text } = scene("reported");
  const notice = (by) => call("check_notice", { sense: "perception", by, difficulty: "moderate", reason: "voices in the lit tent" });
  model.script([reply({ calls: [notice("hearing")] }), reply({ calls: [notice("sight")] }), reply({ text })]);
  model.claims([[settled(quote)]]);
  const dm = await model.turn(world, SNEAK, ash.id, ash.userId);
  const [first] = model.results(model.requests[1]);
  assert.ok(first.result.ownStealth, `check_notice did not say where the sneak goes: ${JSON.stringify(first.result)}`);
  assert.equal(first.result.ownStealth, OWN_STEALTH_NOTE);
  assert.match(first.result.ownStealth, /request_roll kind skill_check skill stealth/);
  assert.equal(model.served(), 3, `the last call was asked for a roll it cannot make: ${lastSent(3)}`);
  assert.ok(!model.requests.some((request) => String(request.messages.at(-1)?.content ?? "").startsWith("[System] Your narration tells")));
  assert.ok(dm?.content.includes(quote));
});

await test("Once the turn has rolled a Stealth check, check_notice no longer points at it.", async () => {
  const { text } = scene("unasked");
  model.script([reply({ calls: [stealth()] }), reply({ calls: [call("check_notice", { sense: "perception", by: "hearing", difficulty: "moderate" })] }), reply({ text })]);
  model.claims([]);
  await model.turn(world, SNEAK, ash.id, ash.userId);
  const notice = model.results(model.requests[2]).at(-1);
  assert.equal(notice.result.ownStealth, undefined, `check_notice pointed at a Stealth roll the turn already made: ${JSON.stringify(notice.result)}`);
});

await test("Hide out of a fight sends the model to one request_roll against the watchers, never to check_notice for them.", async () => {
  model.script([reply({ calls: [call("take_action", { characterId: ash.id, action: "hide" })] }), reply({ text: "Ashley presses into the shadow of a tent." })]);
  model.claims([]);
  await model.turn(world, "I hide behind the nearest tent.", ash.id, ash.userId);
  const [answer] = model.results(model.requests[1]);
  assert.match(answer.result.error ?? "", /request_roll kind=skill_check skill=stealth with againstMonster/);
  assert.doesNotMatch(answer.result.error ?? "", /check_notice for the watchers/);
});

await test("A check sent with no characterId is refused with the party named, so the model can send it again and the sneak is rolled.", async () => {
  const blind = call("request_roll", { kind: "skill_check", skill: "stealth", difficulty: "hard", reason: "sneak upstairs" });
  model.script([reply({ calls: [blind] }), reply({ calls: [stealth()] }), reply({ text: "The stairs creak once, and you freeze until the house falls quiet." })]);
  model.claims([]);
  const before = rolled();
  await model.turn(world, "Later that night I sneak upstairs.", ash.id, ash.userId);
  const [answer] = model.results(model.requests[1]);
  assert.match(answer.result.error ?? "", /Ashley \(/, `the refusal did not name who can roll: ${answer.result.error}`);
  assert.ok(answer.result.error.includes(ash.id));
  assert.match(answer.result.error, /send it again with their characterId/);
  assert.ok(rolled() - before >= 1, "the Stealth check sent again was not rolled");
});

model.close();
finish();
