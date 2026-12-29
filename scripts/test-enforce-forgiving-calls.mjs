// A tool call the model gets slightly wrong still works, and nothing it
// named is dropped in silence (arc run 2026-12-28, #3).
//   - an id one or two characters off reaches whoever was meant, at the top
//     of a call, in a list and inside an attack, on every road into the
//     engine, and the conversation keeps the id put right;
//   - request_player_input gives the floor to those it could read and says
//     who was not asked and why;
//   - an attack that names a manoeuvre, or another option, its hero does not
//     have is made without it, and says so.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-forgiving-calls");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const { getFloor, setFloor } = await import("../src/lib/db/campaigns.ts");
const { markSheetAsCompanion } = await import("../src/lib/db/sheets.ts");
// A call at the console's door, as its handler answered it.
const invoked = async (name, args) => {
  const out = await world.invoke(name, args);
  const { attacks, ...rest } = out.result ?? { error: out.error };
  return attacks?.[0] ?? rest;
};

const sarn = world.addHero({ name: "Sarnivax", class: "paladin", level: 5, abilities: { str: 16, cha: 16 }, proficiencies: TRAINED, equipment: [{ name: "Longsword", qty: 1 }], spellcasting: { ability: "cha", slots: { 1: { max: 4, used: 0 } }, prepared: [], known: [], cantrips: [] } });
const ode = world.addHero({ name: "Ode", class: "warlock", level: 5 });
const orlai = world.addHero({ name: "Orlai", class: "fighter", level: 5 });
markSheetAsCompanion(orlai.id, "guest", "");

// Two letters of the first block changed places, as the run's model did.
const miscopied = (id) => id.replace(/^(..)(.)(.)/, (_, head, a, b) => (a === b ? `${head}${a}${b === "0" ? "1" : "0"}` : `${head}${b}${a}`));

const model = await fakeModel();
model.pointAt(world);
let turnNo = 0;
async function answersTo(calls, who = sarn) {
  turnNo += 1;
  model.script([reply({ calls: calls.map(([name, args]) => call(name, args)) }), reply({ text: `Take ${turnNo}. The dust hangs in the lamplight and the old lamp burns on.` })]);
  model.claims([]);
  await model.turn(world, `I look around the yard. (${turnNo})`, who.id, who.userId);
  return model.results(model.requests[1]).map((entry) => entry.result);
}

await test("a miscopied id reaches the hero it names, and the next call reads it put right", async () => {
  const [event] = await answersTo([["record_event", { characterId: miscopied(sarn.id), kind: "story", summary: "Sarnivax laid the old oath down." }]]);
  assert.equal(event.error, undefined, event.error);
  const echoed = JSON.stringify(model.requests[1].messages);
  assert.ok(echoed.includes(sarn.id));
  assert.ok(!echoed.includes(miscopied(sarn.id)), "the conversation kept the miscopied id");
});

await test("request_player_input asks those it could read and says who was not asked", async () => {
  const [asked] = await answersTo([["request_player_input", { characterIds: [miscopied(ode.id), sarn.id], prompt: "What now?" }]]);
  assert.equal(asked.ok, true);
  assert.match(asked.note, /The floor is theirs: Ode and Sarnivax\./);
  assert.deepEqual([...getFloor(world.campaignId).userIds].sort(), [ode.userId, sarn.userId].sort());

  setFloor(world.campaignId, { mode: "open" });
  const [partly] = await answersTo([["request_player_input", { characterIds: [ode.id, "Brom", orlai.id], prompt: "What now?" }]]);
  assert.equal(partly.ok, true);
  assert.match(partly.note, /The floor is theirs: Ode\. Not asked: "Brom" names nobody at this table: use one of Sarnivax \(.+\), Ode \(.+\); Orlai is an AI companion/);
  assert.deepEqual(getFloor(world.campaignId).userIds, [ode.userId]);

  setFloor(world.campaignId, { mode: "open" });
  const [none] = await answersTo([["request_player_input", { characterIds: ["Brom"], prompt: "What now?" }]]);
  assert.equal(none.ok, false);
  assert.match(none.note, /"Brom" names nobody at this table/);
  assert.equal(getFloor(world.campaignId).mode, "open");
});

await test("the console's floor call says who was left out", async () => {
  const out = await invoked("request_player_input", { characterIds: [ode.id, orlai.id], prompt: "Well?" });
  assert.equal(out.ok, true);
  assert.match(out.note, /Orlai is an AI companion/);
  setFloor(world.campaignId, { mode: "open" });
});

const kit = await combatKit(world);
await kit.fight(1, { heroFaces: { [sarn.id]: 19 }, enemyFace: 1 });
const [foe] = world.enemies();
kit.setEnemy(foe.id, { maxHp: 900, ac: 10 });
kit.place(sarn.id, 5, 5);
kit.place(foe.id, 5, 6);

await test("a foe's miscopied id inside an attack list is that foe, for the model and for the console", async () => {
  kit.giveTurn(sarn.id);
  world.dice(15, 4);
  const out = await invoked("pc_attack", { characterId: miscopied(sarn.id), attacks: [{ targetEnemyId: miscopied(foe.id), weapon: "Longsword" }] });
  world.clearDice();
  assert.equal(out.error, undefined, out.error);
  assert.equal(out.hit, true);
});

await test("a smite sent with a manoeuvre the paladin never learned is struck without it, and says so", async () => {
  kit.giveTurn(sarn.id);
  world.dice(15, 4, 3, 3);
  const out = await invoked("pc_attack", { characterId: sarn.id, attacks: [{ targetEnemyId: foe.id, weapon: "Longsword", smite: 1, maneuver: "Trip Attack" }] });
  world.clearDice();
  assert.equal(out.error, undefined, out.error);
  assert.equal(out.hit, true);
  assert.match(out.leftOut, /Sarnivax has no maneuver "Trip Attack": the attack was made without it/);
});

await test("an Open Hand choice and a Hurl Through Hell the hero lacks are left off too; a plain attack says nothing", async () => {
  kit.giveTurn(sarn.id);
  world.dice(15, 4);
  const out = await invoked("pc_attack", { characterId: sarn.id, targetEnemyId: foe.id, weapon: "Longsword", openHand: "prone", hurlThroughHell: true });
  assert.equal(out.error, undefined, out.error);
  assert.match(out.leftOut, /does not have Open Hand Technique; Sarnivax does not have Hurl Through Hell/);
  kit.giveTurn(sarn.id);
  world.dice(15, 4);
  const plain = await invoked("pc_attack", { characterId: sarn.id, targetEnemyId: foe.id, weapon: "Longsword", maneuver: "none" });
  world.clearDice();
  assert.equal(plain.leftOut, undefined);
});

await test("a Battle Master's misspelled pick is still asked about, and one of the rules' they never took is left off", async () => {
  world.patch(sarn.id, { features: [...world.sheet(sarn.id).features, { name: "Maneuver: Precision Attack", source: "class" }] });
  kit.giveTurn(sarn.id);
  const typo = await invoked("pc_attack", { characterId: sarn.id, targetEnemyId: foe.id, weapon: "Longsword", maneuver: "Precisoin Atack" });
  assert.match(typo.error ?? "", /Their maneuvers: Maneuver: Precision Attack/);
  world.dice(15, 4);
  const other = await invoked("pc_attack", { characterId: sarn.id, targetEnemyId: foe.id, weapon: "Longsword", maneuver: "Trip Attack" });
  world.clearDice();
  assert.equal(other.error, undefined, other.error);
  assert.match(other.leftOut, /no maneuver "Trip Attack" \(theirs: Maneuver: Precision Attack\)/);
});

model.close();
world.close();
finish();
