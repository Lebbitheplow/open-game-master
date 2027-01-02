// Guidance asked for in the same words as a check rides that check. Players
// reported on 2027-01-02 that it was "constantly not applied" and the ability
// check rolled by itself: in one reply the model sent the check beside a cast
// that came too late, went to the wrong tool, or was not sent at all, and the
// check was thrown with no die of Guidance on it.
// And it rides initiative, a Dexterity check (SRD 5.1, Initiative).
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-check-cast");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { patchSheet } = await import("../src/lib/db/sheets.ts");

const CLERIC = { class: "cleric", level: 3, abilities: { wis: 16, dex: 12 }, spellcasting: { ability: "wis", slots: { 1: { max: 4, used: 0 } }, known: [], prepared: ["Bless"], cantrips: ["Guidance", "Light"] } };
const tobin = world.addHero({ name: "Tobin", ...CLERIC });
const pip = world.addHero({ name: "Pip", class: "rogue", level: 3, abilities: { dex: 16 } });
const model = await fakeModel();
model.pointAt(world);

const check = (who, skill = "investigation") => call("request_roll", { kind: "skill_check", skill, characterId: who.id, dc: 12, reason: "a careful look" });
const said = (roll) => roll.breakdown.expression;
const guided = (roll) => roll.breakdown.terms.some((term) => term.kind === "dice" && term.sides === 4);

// One turn whose first reply sends these calls; the rolls it made.
async function turn(line, calls, who = tobin) {
  for (const hero of [tobin, pip]) {
    patchSheet(hero.id, { conditions: [], conditionMeta: {}, concentratingOn: null });
  }
  const before = new Set(listRecentRolls(world.campaignId, 200).map((roll) => roll.id));
  model.script([reply({ calls }), reply({ text: "The desk gives up a folded letter, and the room stays quiet around them." })]);
  model.claims([]);
  await model.turn(world, line, who.id, who.userId);
  return listRecentRolls(world.campaignId, 200).filter((roll) => !before.has(roll.id));
}

const LINE = "I cast Guidance on myself and search the desk.";

await test("The cast the model forgot is made by the server in front of the check.", async () => {
  const rolls = await turn(LINE, [check(tobin)]);
  assert.equal(rolls.length, 1);
  assert.ok(guided(rolls[0]), `the check was rolled with no Guidance: ${said(rolls[0])}`);
  const results = model.results(model.requests.at(-1));
  assert.equal(results.length, 2, "the model is not told of the cast beside its check");
  assert.ok(results.some((entry) => entry.result?.applied === "guidance"), JSON.stringify(results));
  assert.equal(model.served(), 2, "the cast cost a model call");
  assert.equal(world.sheet(tobin.id).concentratingOn, null, "the spent spell is still concentrated on");
});

await test("A cast sent after the check, and one sent to use_spell_slot, is made once in front of it.", async () => {
  for (const calls of [
    [check(tobin), call("cast_buff", { characterId: tobin.id, spell: "Guidance" })],
    [call("use_spell_slot", { characterId: tobin.id, spell: "Guidance", reason: "on himself" }), check(tobin)],
    [check(tobin), call("use_spell_slot", { characterId: tobin.id, spell: "Guidance" })],
  ]) {
    const rolls = await turn(LINE, calls);
    assert.equal(rolls.length, 1);
    assert.ok(guided(rolls[0]), `${calls.map((sent) => sent.name)}: ${said(rolls[0])}`);
    assert.equal(model.results(model.requests.at(-1)).length, 2, "a call was answered twice or not at all");
    assert.deepEqual(world.sheet(tobin.id).conditions, [], "a second Guidance was left running");
  }
});

await test("It lands on the friend it is for, and a check of the caster's own in the same reply keeps its plain die.", async () => {
  const rolls = await turn("I cast Guidance on Pip, then watch the door.", [check(tobin, "perception"), check(pip, "sleight_of_hand")]);
  assert.ok(guided(rolls.find((roll) => roll.characterId === pip.id)), "Pip's check has no Guidance");
  assert.ok(!guided(rolls.find((roll) => roll.characterId === tobin.id)), "Tobin's own check took it");
});

await test("A late cast no words explain still goes in front of its check; one between two checks stays.", async () => {
  const late = await turn("I bless my own eyes and look.", [check(tobin), call("cast_buff", { characterId: tobin.id, spell: "Guidance" })]);
  assert.ok(guided(late[0]), said(late[0]));
  const between = await turn("I look about, then bless my own hands and climb.", [check(tobin), call("cast_buff", { characterId: tobin.id, spell: "Guidance" }), check(tobin, "athletics")]);
  assert.deepEqual(between.map((roll) => [roll.parts?.skill ?? roll.detail, guided(roll)]).filter(([, die]) => die).length, 1);
  assert.equal(between.length, 2);
});

await test("Words that cast nothing add nothing, and a spell with a slot is never cast for them.", async () => {
  for (const line of ["I pray for guidance and search the desk.", "Can I cast Guidance on myself before I search the desk?", "I cast Bless on myself and search the desk."]) {
    const rolls = await turn(line, [check(tobin)]);
    assert.ok(rolls.every((roll) => !guided(roll)), line);
    assert.equal(world.sheet(tobin.id).spellcasting.slots[1].used, 0, line);
  }
});

await test("Guidance held as a fight opens rides initiative and is spent by it.", async () => {
  patchSheet(pip.id, { conditions: [], conditionMeta: {} });
  await world.invoke("cast_buff", { characterId: tobin.id, spell: "Guidance", targetCharacterIds: [pip.id] });
  assert.ok(world.sheet(pip.id).conditions.includes("guidance"));
  const before = new Set(listRecentRolls(world.campaignId, 200).map((roll) => roll.id));
  await world.invoke("start_encounter", { enemies: [{ monster: "goblin" }] });
  const rolls = listRecentRolls(world.campaignId, 200).filter((roll) => !before.has(roll.id) && roll.kind === "initiative");
  assert.ok(guided(rolls.find((roll) => roll.characterId === pip.id)), "no d4 on initiative");
  assert.ok(!guided(rolls.find((roll) => roll.characterId === tobin.id)), "Tobin had none to add");
  assert.ok(!world.sheet(pip.id).conditions.includes("guidance"), "the die was not spent");
  assert.equal(world.sheet(tobin.id).concentratingOn, null);
});

model.close();
finish();
