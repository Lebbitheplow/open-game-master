// A reply's calls that come after the roll deciding them wait for its result
// (audit 2026-12-06, findings E3 and E4). "Kaia slips past the guards into the
// vault" came with request_roll (Stealth), move_party, set_npc, record_event,
// set_quest done and award_xp in one reply: the Stealth roll failed against DC
// 15, and the party stood in the Inner Vault with the quest done and 50 XP.
// The calls of a reply ran in the order sent with nothing reading the roll
// between them, and the story's bookkeeping (the place, an event, an NPC's
// record, the beat) ran ahead of them all.
//   - a call that says where the party is, what happened, how an NPC stands,
//     what was earned or how far a quest has come, sent after a check, a
//     social roll or a charming beat in the same reply, is answered "Nothing
//     changed ... before that result was known" and does not run
//     (src/lib/dm/roll-order-logic.ts), as a thing or coin is since issue 1165;
//   - sent before the roll it runs: the party arrives, then looks around;
//   - sent again after the result, it runs.
// Pure checks of the rule, then whole DM turns against the scripted fake
// model (scripts/lib/enforce-narrator.mjs).
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-roll-order");
const logic = await import("../src/lib/dm/roll-order-logic.ts");
const { getCurrentLocation } = await import("../src/lib/db/locations.ts");
const { listQuests } = await import("../src/lib/db/quests.ts");
const { getNpcByName } = await import("../src/lib/db/npcs.ts");

// ---- the rule ----

await test("What comes after a check, a social roll or a charming beat waits; what comes before it, or beside a passive check, initiative or a deed, runs.", () => {
  const held = (calls, roster = ["Vault Guard"]) => [...logic.callsAfterRoll(calls, (name) => roster.includes(name)).keys()];
  const roll = { name: "request_roll", args: { kind: "skill_check", skill: "stealth" } };
  const move = { name: "move_party", args: { name: "Inner Vault" } };
  const reported = [
    roll,
    move,
    { name: "set_npc", args: { name: "Vault Guard", attitude: "hostile" } },
    { name: "record_event", args: { kind: "achievement" } },
    { name: "set_quest", args: { title: "Reach the vault", status: "done" } },
    { name: "party_award", args: { xp: 50 } },
    { name: "pass_time", args: { amount: 10, unit: "minutes" } },
  ];
  assert.deepEqual(held(reported), [1, 2, 3, 4, 5], "the audit's reply: all but the clock");
  assert.deepEqual(held([roll, { name: "update_location", args: {} }, { name: "travel", args: {} }, { name: "npc_state", args: {} }, { name: "complete_beat", args: {} }, { name: "tick_objective", args: {} }]), [1, 2, 3, 4, 5]);
  assert.deepEqual(held([move, roll]), [], "the party arrives, then looks around");
  assert.deepEqual(held([move, roll, { name: "complete_beat", args: {} }]), [2]);
  for (const name of ["group_check", "social_check", "npc_reaction", "romance_advance"]) {
    assert.deepEqual(held([{ name, args: {} }, move]), [1], name);
  }
  const guard = { name: "set_npc", args: { name: "Vault Guard", attitude: "friendly" } };
  assert.deepEqual(held([{ name: "relationship_beat", args: { beat: "gift" } }, guard]), [1], "a gift's Persuasion roll decides how they stand");
  assert.deepEqual(held([{ name: "relationship_beat", args: { beat: "helped" } }, guard]), [], "a deed rolls nothing");
  // social_check refuses a name the roster lacks: the set_npc that registers them runs.
  assert.deepEqual(held([{ name: "social_check", args: { npc: "Vault Guard" } }, guard], []), [], "someone new is registered whatever the roll says");
  assert.deepEqual(held([{ name: "social_check", args: { npc: "Vault Guard" } }, guard]), [1], "someone known keeps their attitude until the roll is read");
  assert.deepEqual(held([{ name: "check_notice", args: {} }, move]), [], "what the party notices does not decide where it goes");
  assert.deepEqual(held([{ name: "request_roll", args: { kind: "initiative" } }, move]), [], "initiative decides an order");
  assert.deepEqual(held([{ name: "pc_attack", args: {} }, move]), []);
  assert.deepEqual(held([move, { name: "party_award", args: { xp: 50 } }]), []);
  const [error] = logic.callsAfterRoll([roll, move], () => false).values();
  assert.equal(error.retry, true);
  assert.equal(error.error, "Nothing changed: move_party was sent in the same reply as request_roll, whose result decides whether this happens, before that result was known. Narrate from the result; if it still happens, send move_party again then.");
});

// ---- whole turns ----

const world = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: false } });
const kaia = world.addHero({ name: "Kaia", class: "rogue", level: 1 });
const model = await fakeModel();
model.pointAt(world);

const place = () => getCurrentLocation(world.campaignId)?.name ?? null;
const xp = () => world.sheet(kaia.id).xp;
const quest = (title) => listQuests(world.campaignId).find((entry) => entry.title === title) ?? null;
const answers = (request) => new Map(model.results(request).map((entry) => [entry.id, entry.result]));
const stealth = () => call("request_roll", { kind: "skill_check", skill: "stealth", characterId: kaia.id, dc: 15, reason: "sneaking past the guards into the vault" });
const arrive = (name) => call("move_party", { name, visionClear: true });

model.script([reply({ text: "The party stands in the guard corridor.", calls: [arrive("Guard Corridor")] }), reply({ text: "Two guards play dice at the far door." })]);
model.claims([]);
await model.turn(world, "We arrive.", kaia.id, kaia.userId);

await test("The audit's reply: a failed Stealth roll leaves the party where it stood, the quest open, no XP awarded and the guard as he was, and each held call says why.", async () => {
  assert.equal(place(), "Guard Corridor");
  await world.invoke("set_npc", { name: "Vault Guard", gender: "Male", attitude: "indifferent" });
  const sent = [
    stealth(),
    arrive("Inner Vault"),
    call("set_npc", { name: "Vault Guard", attitude: "hostile" }),
    call("record_event", { characterId: kaia.id, kind: "achievement", summary: "Kaia slipped past the vault guards unseen." }),
    call("set_quest", { title: "Reach the vault", objectives: ["Get past the guards"], status: "done" }),
    call("award_xp", { characterIds: [kaia.id], amount: 50, reason: "sneaking past the guards" }),
  ];
  model.script([reply({ text: "Kaia slips past the guards into the vault.", calls: sent }), reply({ text: "A boot scuffs stone; both guards look up and see Kaia in the open." })]);
  model.claims([]);
  world.dice(2);
  const dm = await model.turn(world, "I sneak past the guards into the vault.", kaia.id, kaia.userId);
  world.clearDice();
  const told = answers(model.requests[1]);
  assert.equal(told.get(sent[0].id)?.success, false, "the Stealth roll was made and failed");
  for (const held of sent.slice(1)) {
    assert.match(String(told.get(held.id)?.error ?? ""), /^Nothing changed: \w+ was sent in the same reply as request_roll/, `${held.name}: ${JSON.stringify(told.get(held.id)).slice(0, 200)}`);
    assert.equal(told.get(held.id)?.retry, true, held.name);
  }
  assert.equal(place(), "Guard Corridor", "the party moved on a failed roll");
  assert.equal(xp(), 0, "XP was awarded on a failed roll");
  assert.equal(quest("Reach the vault"), null, "the quest was written as done on a failed roll");
  assert.equal(getNpcByName(world.campaignId, "Vault Guard")?.attitude, "indifferent", "the guard turned hostile before the roll was read");
  assert.match(dm?.content ?? "", /both guards look up/);
  assert.equal(model.served(), 2, "holding the calls cost a model call");
});

await test("Sent again once the result is read, the same calls run.", async () => {
  model.script([
    reply({ text: "Kaia slips past the guards into the vault.", calls: [stealth(), arrive("Inner Vault"), call("award_xp", { characterIds: [kaia.id], amount: 50, reason: "sneaking past the guards" })] }),
    reply({ calls: [arrive("Inner Vault"), call("award_xp", { characterIds: [kaia.id], amount: 50, reason: "sneaking past the guards" })] }),
    reply({ text: "The vault door sighs shut behind Kaia, and the guards' dice rattle on." }),
  ]);
  model.claims([]);
  world.dice(19);
  await model.turn(world, "I try again, slower this time.", kaia.id, kaia.userId);
  world.clearDice();
  assert.equal(place(), "Inner Vault");
  assert.equal(xp(), 50);
});

await test("Sent before the roll, an arrival runs: the party arrives, then listens.", async () => {
  const sent = [arrive("Counting Room"), call("request_roll", { kind: "skill_check", skill: "perception", characterId: kaia.id, dc: 12, reason: "listening in the counting room" })];
  model.script([reply({ text: "Kaia steps into the counting room.", calls: sent }), reply({ text: "Coins tick somewhere behind the far wall." })]);
  model.claims([]);
  world.dice(14);
  await model.turn(world, "I go on into the counting room and listen.", kaia.id, kaia.userId);
  world.clearDice();
  assert.equal(place(), "Counting Room");
  assert.equal(answers(model.requests[1]).get(sent[0].id)?.ok, true);
});

model.close();
world.close();
await finish();
