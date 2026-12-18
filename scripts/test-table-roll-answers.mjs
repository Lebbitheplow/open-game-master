// A roll a player makes at the table reaches the model in a shape every
// backend takes (issue 1417).
//
// A player on their own dice rolls to hit, and on a hit rolls the damage. The
// damage roll has no call of its own: the attack's call is answered by the
// to-hit roll. It went into the conversation as a tool message with no
// tool_call_id, which llama.cpp takes and a strict backend (OpenAI, Anthropic
// behind LiteLLM) refuses the whole request for: every hit a player rolled
// halted the GM turn with a 400, and Retry sent the same stored message and
// halted again. The damage now rides in the attack's one answer, a roll that
// answers no call is told as news, and Retry repairs a turn stored the old
// way.
//
// The scripted fake model refuses what a strict backend refuses
// (scripts/lib/strict-chat-shape.mjs), so each turn here fails on the old
// shape without a strict backend to try it on.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { call as callRoute } from "./lib/enforce-campaign.mjs";
import { call, failure, fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";
import { chatShapeErrors } from "./lib/strict-chat-shape.mjs";

const { test, finish } = suite("test-table-roll-answers");
const world = await openWorld({
  gameSettings: { ttsEnabled: false, narrationGuard: false, dicePolicy: "real_allowed", stages: { compaction: false } },
});
const model = await fakeModel();
model.pointAt(world);
const kit = await combatKit(world);
const { setMemberRealDice } = await import("../src/lib/db/campaigns.ts");
const { getDmTurn, getLatestDmTurnId, listOpenPendingRolls, saveDmTurn } = await import("../src/lib/db/dm-turns.ts");

const kara = world.addHero({
  name: "Kara", class: "fighter", level: 5, maxHp: 60, abilities: { str: 16 }, proficiencies: TRAINED,
  equipment: [{ name: "Longsword", qty: 1, equipped: true }],
});
const submit = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]");

// A fight with one creature beside Kara, on her turn, her dice her own.
async function stage() {
  setMemberRealDice(world.campaignId, kara.userId, false);
  await kit.endFight();
  await kit.fight(1);
  const [foe] = world.enemies();
  kit.setEnemy(foe.id, { maxHp: 999, currentHp: 999 });
  kit.place(kara.id, 5, 5);
  kit.place(foe.id, 6, 5);
  kit.giveTurn(kara.id);
  setMemberRealDice(world.campaignId, kara.userId, true);
  return foe;
}

// Every card on the table rolled, one at a time as they are dealt: a d20 of
// `d20` for a to-hit roll, a 5 on each damage die. The kinds rolled, in order.
async function rollCards(d20 = 18) {
  world.signIn({ id: kara.userId });
  const rolled = [];
  for (let guard = 0; guard < 12; guard += 1) {
    const [open] = listOpenPendingRolls(world.campaignId);
    if (!open) break;
    const answered = await callRoute(submit, "POST", { dice: open.kind === "attack" ? [d20] : [5] }, { campaignId: world.campaignId, pendingRollId: open.id });
    assert.equal(answered.status, 200, JSON.stringify(answered.json));
    rolled.push(open.kind);
  }
  await settleQueue(world.campaignId);
  return rolled;
}

const swing = (foe, parts = 1) =>
  call("pc_attack", { characterId: kara.id, attacks: Array.from({ length: parts }, () => ({ targetEnemyId: foe.id, weapon: "Longsword" })) });

const toolMessages = (request) => request.messages.filter((message) => message.role === "tool");
const news = (request) => request.messages.filter((message) => message.role === "user" && /rolled at the table|roll made at the table/.test(String(message.content)));

await test("A hit the player rolls answers the attack's call once, with the damage they rolled in it", async () => {
  const foe = await stage();
  const attack = swing(foe);
  model.script([reply({ calls: [attack] }), reply({ text: "Kara's blade bites deep." })]);
  await model.turn(world, "I swing at it.", kara.id, kara.userId);
  assert.deepEqual(await rollCards(), ["attack", "damage"]);

  assert.equal(model.requests.length, 2, "the turn went on once both rolls were in");
  const resumed = model.requests[1];
  assert.deepEqual(chatShapeErrors(resumed.messages), [], "a strict backend takes the resumed request");
  const answers = toolMessages(resumed);
  assert.equal(answers.length, 1, `the one call has one answer: ${JSON.stringify(answers).slice(0, 400)}`);
  assert.equal(answers[0].tool_call_id, attack.id);
  const [part] = JSON.parse(answers[0].content).attacks;
  assert.match(part.combat, /HIT/);
  assert.equal(part.damageRoll.total, 8, "a 5 on the d8 and Strength's 3");
  assert.match(part.damageRoll.combat, /already applied this 8 damage/);
  assert.match(part.damageRoll.rolledBy, /physical dice/);
  assert.equal(part.damageRoll.note, undefined, "the part says once how to narrate a roll");
  assert.equal(typeof part.note, "string");
  assert.deepEqual(news(resumed), [], "the damage is in the call's answer, told nowhere else");
  assert.equal(kit.enemy(foe.id).currentHp, 999 - 8);
  assert.equal(getDmTurn(getLatestDmTurnId(world.campaignId)).status, "done");
});

await test("A miss the player rolls answers the call with no damage roll", async () => {
  const foe = await stage();
  const attack = swing(foe);
  model.script([reply({ calls: [attack] }), reply({ text: "The blade whistles past." })]);
  await model.turn(world, "I swing at it.", kara.id, kara.userId);
  assert.deepEqual(await rollCards(2), ["attack"]);

  const resumed = model.requests[1];
  assert.deepEqual(chatShapeErrors(resumed.messages), []);
  const [part] = JSON.parse(toolMessages(resumed)[0].content).attacks;
  assert.match(part.combat, /MISS/);
  assert.equal("damageRoll" in part, false);
});

await test("Each attack of a call carries its own damage roll", async () => {
  const foe = await stage();
  const attack = swing(foe, 2);
  model.script([reply({ calls: [attack] }), reply({ text: "Two cuts, one after the other." })]);
  await model.turn(world, "I attack twice.", kara.id, kara.userId);
  assert.deepEqual(await rollCards(), ["attack", "damage", "attack", "damage"]);

  const resumed = model.requests[1];
  assert.deepEqual(chatShapeErrors(resumed.messages), []);
  const answers = toolMessages(resumed);
  assert.equal(answers.length, 1, "two attacks, one call, one answer");
  const parts = JSON.parse(answers[0].content).attacks;
  assert.equal(parts.length, 2);
  for (const part of parts) {
    assert.match(part.combat, /HIT/);
    assert.equal(part.damageRoll.total, 8);
  }
  assert.equal(kit.enemy(foe.id).currentHp, 999 - 16);
});

await test("Retry repairs a turn an older build stored with the damage as a tool message naming no call", async () => {
  const foe = await stage();
  const attack = swing(foe);
  // The backend falls over on the resumed call, so the turn halts with its
  // conversation kept.
  model.script([reply({ calls: [attack] }), failure(500), reply({ text: "Kara's blade bites deep." })]);
  await model.turn(world, "I swing at it.", kara.id, kara.userId);
  await rollCards();
  const turnId = getLatestDmTurnId(world.campaignId);
  const halted = getDmTurn(turnId);
  assert.equal(halted.status, "failed");
  // As 0.47.2 wrote the damage roll.
  const stored = JSON.stringify({ total: 8, combat: "The server already applied this 8 damage to the creature." });
  halted.conversation.push({ role: "tool", content: stored });
  saveDmTurn(halted);
  assert.notDeepEqual(chatShapeErrors(getDmTurn(turnId).conversation), [], "the stored turn is one a strict backend refuses");

  const retry = await world.route("campaigns/[campaignId]/dm-turn/retry");
  world.signIn(world.owner);
  const pressed = await callRoute(retry, "POST", { turnId }, { campaignId: world.campaignId });
  assert.equal(pressed.status, 200, JSON.stringify(pressed.json));
  await settleQueue(world.campaignId);

  const retried = model.requests.at(-1);
  assert.deepEqual(chatShapeErrors(retried.messages), [], "a strict backend takes the retried request");
  const told = news(retried);
  assert.equal(told.length, 1);
  assert.equal(told[0].content, `[GAME STATE UPDATE] A roll made at the table: ${stored}`);
  assert.equal(getDmTurn(turnId).status, "done", "the retry narrated");
});

// A backend that sends its calls with no id (Ollama's own API) reads a tool
// answer by its place, and has no other way to be answered: nothing changes
// for it but the damage joining its to-hit roll.
await test("A backend whose calls carry no id is still answered by place", async () => {
  const lax = await fakeModel({ strict: false });
  lax.pointAt(world);
  const foe = await stage();
  const attack = { ...swing(foe), id: undefined };
  lax.script([reply({ calls: [attack] }), reply({ text: "Kara's blade bites deep." })]);
  await lax.turn(world, "I swing at it.", kara.id, kara.userId);
  assert.deepEqual(await rollCards(), ["attack", "damage"]);

  const resumed = lax.requests[1];
  const answers = toolMessages(resumed);
  assert.ok(answers.length > 0 && answers.every((message) => message.tool_call_id === undefined), "its answers name no call, as its calls name none");
  const last = JSON.parse(answers.at(-1).content);
  assert.match(last.combat, /HIT/);
  assert.equal(last.damageRoll.total, 8);
  assert.deepEqual(news(resumed), []);
  lax.close();
  model.pointAt(world);
});

model.close();
world.close();
await finish();
