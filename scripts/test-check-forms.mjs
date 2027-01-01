// A clear call is carried out whatever form it came in (epic run 2027-01-01,
// S4): refusals the server could have answered itself from the sheet, the
// record or the call. The calls as the run's GM sent them.
import assert from "node:assert/strict";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit } from "./lib/enforce-combat.mjs";
import { openWorld } from "./lib/enforce-world.mjs";

const { test, finish } = suite("test-check-forms");
const { rollMeant } = await import("../src/lib/dm/roll-args.ts");
const { usedAndKept } = await import("../src/lib/dm/item-logic.ts");
const { ATTITUDE_SHOWS } = await import("../src/lib/dm/social.ts");
const { dispatchAdjudication } = await import("../src/lib/dm/invoke-dispatch.ts");
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { listSheets } = await import("../src/lib/db/sheets.ts");

await test("A roll's kind is read from what the call names, and its words say so; what a person could mean two ways is left as sent.", () => {
  const meant = (args) => rollMeant({ characterId: "h", ...args });
  const bolt = meant({ kind: "skill_check", ability: "str", dc: 15, reason: "forces the bolt" });
  assert.deepEqual([bolt.args.kind, bolt.args.ability, bolt.args.skill], ["ability_check", "str", undefined]);
  assert.match(bolt.note, /no skill was named/);
  assert.equal(meant({ kind: "skill_check", skill: "strength" }).args.ability, "str");
  assert.equal(meant({ kind: "ability_check", skill: "athletics" }).args.kind, "skill_check");
  const sheet = meant({ kind: "custom", skill: "arcana", expression: "1d20+4" });
  assert.deepEqual([sheet.args.kind, sheet.args.expression], ["skill_check", undefined], "the sheet's bonus, not one made up");
  const plain = meant({ kind: "custom", dc: 15 });
  assert.equal(plain.args.expression, "1d20");
  assert.match(plain.note, /DC 15 with nothing added/);
  const save = meant({ kind: "saving_throw", ability: "dex", dc: 12, againstMonster: "Guard" });
  assert.equal(save.args.againstMonster, undefined);
  assert.match(save.note, /only a skill_check or an ability_check is contested/);
  for (const same of [{ kind: "skill_check", skill: "stealth" }, { kind: "skill_check", skill: "swagger" }, { kind: "custom" }, { kind: "custom", expression: "2d6", ability: "str" }, { kind: "ability_check", ability: "str", tool: "thieves' tools" }]) {
    assert.deepEqual(meant(same), { args: { characterId: "h", ...same }, note: null }, JSON.stringify(same));
  }
});

await test("Plain gear is used and kept; what is used up, worn, swung or magic is not answered so.", () => {
  for (const name of ["Rope, Hempen (50 feet)", "Crowbar", "Waterskin", "Favor of an admirer"]) {
    assert.equal(usedAndKept({ name }), true, name);
  }
  for (const name of ["Torch", "Rations (1 day)", "Potion of Healing", "Dagger", "Chain Mail", "Cloak of Protection", "Necklace of Prayer Beads"]) {
    assert.equal(usedAndKept({ name }), false, name);
  }
});

const world = await openWorld();
const hedda = world.addHero({ name: "Hedda Karrow", class: "fighter", level: 5, abilities: { str: 18, cha: 10 } });
world.patch(hedda.id, { equipment: [{ name: "Rope, Hempen (50 feet)", qty: 1 }, { name: "Crowbar", qty: 1 }] });
const rope = () => world.sheet(hedda.id).equipment.find((line) => line.name.startsWith("Rope"))?.qty;

async function ai(name, args) {
  world.say("dm", "The quay is quiet.");
  world.say("player", "I get on with it.", hedda);
  const turn = createDmTurn(world.campaignId, []);
  const sheets = listSheets(world.campaignId);
  return dispatchAdjudication(name, JSON.stringify(args), { campaign: world.campaign(), turn, sheets, sheetsById: new Map(sheets.map((sheet) => [sheet.id, sheet])), realDiceUserIds: new Set(), aiCall: true });
}

await test("An ability sent as a skill check, a custom check with no dice, and a check with no name on it for the one hero there is, are rolled.", async () => {
  world.dice(12);
  const bolt = await ai("request_roll", { kind: "skill_check", characterId: hedda.id, ability: "str", difficulty: "moderate", about: "devices", reason: "Hedda jams her crowbar behind the door's bolt and forces it" });
  assert.equal(bolt.total, 16, bolt.error);
  assert.match(bolt.formNote, /^Rolled as the \w+ check/);
  world.dice(14);
  const names = await ai("request_roll", { kind: "custom", characterId: hedda.id, difficulty: "moderate", about: "none", creature: "none", reason: "Hedda says the drowned name to the water, once" });
  assert.deepEqual([names.total, names.dc, names.success], [14, 15, false], JSON.stringify(names));
  world.dice(10);
  const alone = await ai("request_roll", { kind: "skill_check", skill: "athletics", difficulty: "easy", reason: "the climb" });
  world.clearDice();
  assert.equal(alone.ok, true, alone.error);
  assert.match(alone.rollerNote, /the only hero here/);
});

await test("Inspiration nobody holds costs the call nothing, and the answer says it was not spent.", async () => {
  world.dice(10);
  const out = await ai("request_roll", { kind: "skill_check", characterId: hedda.id, skill: "athletics", difficulty: "easy", useInspiration: true, reason: "the climb" });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  assert.match(out.advantageNote, /holds no Inspiration, so this was rolled without it/);
  const person = await world.invoke("request_roll", { kind: "skill_check", characterId: hedda.id, skill: "athletics", dc: 10, useInspiration: true });
  assert.match(person.error, /holds no Inspiration/, "a person at the console is told");
});

await test("An improvised attempt out of a fight is the check it is; one that lays harm on somebody still needs the fight.", async () => {
  world.dice(12);
  const out = await ai("take_action", { action: "improvise", characterId: hedda.id, ability: "str", scene: "jams the crowbar behind the tarred door's bolt", difficulty: "moderate", reason: "Hedda breaks the bolt" });
  assert.equal(out.success, true, out.error);
  assert.match(out.check, /16 vs DC 15/);
  world.dice(12);
  const unset = await ai("take_action", { action: "improvise", characterId: hedda.id, skill: "athletics", reason: "Hedda wrenches the strongbox off its shelf" });
  world.clearDice();
  assert.match(unset.difficultyNote, /DC 15/);
  const harm = await ai("take_action", { action: "improvise", characterId: hedda.id, skill: "athletics", condition: "prone", reason: "Hedda tips the watchman over" });
  assert.match(harm.error, /is a fight's/);
});

await test("A rope tied is used and kept; ending a fight that is over is answered, not sent back; a person is still told.", async () => {
  const tied = await ai("use_item", { characterId: hedda.id, item: "Rope, Hempen (50 feet)", reason: "ties the man's wrists" });
  assert.equal(tied.kept ?? tied.result?.kept, true, JSON.stringify(tied));
  assert.equal(rope(), 1);
  assert.match((await world.invoke("use_item", { characterId: hedda.id, item: "Rope, Hempen (50 feet)" })).error, /kept, not consumed/);
  const ended = await ai("end_encounter", { outcome: "victory", reason: "Both men are down" });
  assert.equal(ended.alreadyEnded, true, JSON.stringify(ended));
  assert.match((await world.invoke("end_encounter", { outcome: "victory" })).error, /no fight to end/);
});

await test("A contest named by an enemy's id with no fight running is against who that was, or judged by a difficulty.", async () => {
  world.dice(9, 15);
  const named = await ai("request_roll", { kind: "skill_check", characterId: hedda.id, skill: "stealth", againstEnemyId: "Guard", reason: "Hedda edges past" });
  world.clearDice();
  assert.match(named.contest, /^Guard rolled Perception 11/, JSON.stringify(named));
  const nobody = await ai("request_roll", { kind: "skill_check", characterId: hedda.id, skill: "stealth", againstEnemyId: "the night-walker", reason: "Hedda edges past again" });
  assert.equal(nobody.ok, true, nobody.error);
  assert.match(nobody.againstNote, /Nobody known is called/);
});

await test("A friendly reaction says what friendly looks like, over the wary trait sent with it (B20).", async () => {
  world.dice(6, 6);
  const out = await ai("npc_reaction", { name: "Maren Vess", gender: "Female", trait: "Apothecary; wary of strangers who sing the hanged man's song", modifier: -1 });
  world.clearDice();
  assert.equal(out.attitude, "friendly", JSON.stringify(out));
  assert.ok(out.note.includes(ATTITUDE_SHOWS.friendly));
  assert.match(out.note, /outranks the trait/);
});

await test("In a fight: a hero's grapple with the enemy's id in enemyId is that hero's on their own turn; work with what they hold, aimed at nobody, asks for no distance.", async () => {
  const kit = await combatKit(world);
  await kit.fight(1);
  kit.giveTurn(hedda.id);
  const [foe] = world.enemies();
  kit.place(hedda.id, 5, 5);
  kit.place(foe.id, 6, 5);
  kit.dice(18, 2);
  const out = await ai("take_action", { action: "grapple", characterId: hedda.id, enemyId: foe.id, reason: "Hedda grapples the labourer" });
  kit.dice();
  assert.equal(out.error, undefined, JSON.stringify(out));
  assert.ok(kit.enemy(foe.id).conditions.includes("grappled"), JSON.stringify(out));
  kit.freshTurn();
  // The bells hang in the scene and the rope is hers.
  world.say("dm", "Twelve bells hang in a row above the lighter.");
  const bells = { action: "improvise", characterId: hedda.id, skill: "sleight_of_hand", difficulty: "easy", scene: "the row of twelve bells, on her own hempen rope", reason: "Lowering the bells on her own hempen rope" };
  const lowered = await ai("take_action", bells);
  assert.match(lowered.check ?? "", /vs DC 10/, JSON.stringify(lowered));
  // With two ids and a target besides, whose action it is stays the GM's to say.
  const both = await ai("take_action", { action: "grapple", characterId: hedda.id, enemyId: foe.id, targetCharacterId: hedda.id });
  assert.match(both.error, /not both/);
  await kit.endFight();
});

world.close();
await finish();
