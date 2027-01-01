// What a magic item's own text gives an ability check rides every check the
// character makes, the ones the server rolls itself included (issue #1416).
// A Glazed Blade (Vault of Magic): "While it is on your person, you have
// advantage on Charisma (Persuasion) checks made to interact with humanoids
// and fey." Before, only seven SRD items rode checks, from a hand table, and
// a haggle, a social check or a relationship beat named no creature, so the
// blade did nothing at a shop's counter: the haggle rolled one d20.
//
// The riders come from the content pack's text (scripts/lib/
// magic-item-checks.mjs into magic-items.json `checks`), and a rider keyed to
// a creature, a circumstance or a terrain applies only to a check that names
// it, the way a trait's does (src/lib/srd/roll-keys.ts).
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-pack-check-riders");
const world = await openWorld({ campaign: { maxPlayers: 10 } });
const { itemCheckRiders, itemCheckKeys, checkRidersNamed } = await import("../src/lib/srd/item-check-riders.ts");
const { creatureFits } = await import("../src/lib/srd/roll-keys.ts");
const { parseCheckRiders } = await import("./lib/magic-item-checks.mjs");
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { listSheets } = await import("../src/lib/db/sheets.ts");
const { dispatchAdjudication } = await import("../src/lib/dm/invoke-dispatch.ts");
const { rolledAdvantage } = await import("../src/lib/dice.ts");

// The model's call, through the turn loop's dispatch.
async function ai(name, args, actor) {
  world.say("player", "I do it.", actor);
  const turn = createDmTurn(world.campaignId, []);
  const sheets = listSheets(world.campaignId);
  return dispatchAdjudication(name, JSON.stringify(args), { campaign: world.campaign(), turn, sheets, sheetsById: new Map(sheets.map((sheet) => [sheet.id, sheet])), realDiceUserIds: new Set() });
}

const BLADE = { name: "Glazed Blade", qty: 1 };
// The list comes oldest first.
const latestRoll = (characterId) => listRecentRolls(world.campaignId, 20).findLast((roll) => roll.characterId === characterId);

await test("The parser reads the Glazed Blade's sentence as advantage on Persuasion with humanoids and fey, from the pack.", () => {
  const read = parseCheckRiders("While it is on your person, you have advantage on Charisma (Persuasion) checks made to interact with humanoids and fey.", "weapon");
  assert.deepEqual(read.riders, [{ skills: ["persuasion"], advantage: true, creatures: ["humanoid", "fey"] }]);
  assert.equal(read.carried, true);
  // Someone else's disadvantage, a duration, a circumstance nothing tracks
  // and a narrowing no check names are left to the GM.
  for (const sentence of [
    "The target has disadvantage on Strength checks.",
    "For 1 hour, you have advantage on Dexterity (Stealth) checks.",
    "While on a boat or while standing in any depth of water, you have advantage on Dexterity checks and saving throws.",
    "While wearing this armor, you don't have disadvantage on Dexterity (Stealth) checks.",
    "You have advantage on Charisma (Persuasion) checks made to interact with humanoids of a higher social rank than you.",
    "If the ring has at least 1 charge, you have advantage on grapple checks.",
  ]) {
    assert.deepEqual(parseCheckRiders(sentence, "wondrous item").riders, [], sentence);
  }
  // A bonus to AC beside the clause does not swallow it.
  assert.deepEqual(parseCheckRiders("While wearing it, you gain a +1 bonus to AC, and you have advantage on grapple checks.", "armor").riders, [
    { skills: ["athletics"], about: "grapple_shove", advantage: true },
  ]);
});

await test("A creature-keyed rider fits a check with that creature: a people is its type and its people, never another's.", () => {
  assert.equal(creatureFits("humanoid", "human"), true);
  assert.equal(creatureFits("humanoid", "hill_dwarf"), true);
  assert.equal(creatureFits("dwarf", "mountain_dwarf"), true);
  assert.equal(creatureFits("dwarves", "dwarf"), true);
  assert.equal(creatureFits("elf", "half_elf"), false);
  assert.equal(creatureFits("humanoid", "satyr"), false);
  assert.equal(creatureFits("fey", "satyr"), true);
  assert.equal(creatureFits("humanoid", "fiend"), false);
});

await test("Carried, the blade gives advantage on Persuasion with a humanoid or a fey, and nothing with a fiend or on another skill.", () => {
  const pack = [BLADE];
  assert.equal(itemCheckRiders(pack, "persuasion", { ability: "cha", creature: "humanoid" }).advantage, true);
  assert.equal(itemCheckRiders(pack, "persuasion", { ability: "cha", creature: "fey" }).advantage, true);
  assert.equal(itemCheckRiders(pack, "persuasion", { ability: "cha", creature: "wood_elf" }).advantage, true);
  assert.equal(itemCheckRiders(pack, "persuasion", { ability: "cha", creature: "fiend" }).advantage, false);
  assert.equal(itemCheckRiders(pack, "deception", { ability: "cha", creature: "humanoid" }).advantage, false);
  // Named no creature, it does not apply, and the key asks for one.
  assert.equal(itemCheckRiders(pack, "persuasion", { ability: "cha" }).advantage, false);
  assert.deepEqual(itemCheckKeys(pack), [{ roll: "check", skills: ["persuasion"], creatures: ["humanoid", "fey"] }]);
  // A second blade is the same blade's magic.
  assert.match(itemCheckRiders([BLADE, { name: "Glazed Blade", qty: 1 }], "persuasion", { ability: "cha", creature: "human" }).notes.join(" "), /^Glazed Blade: advantage on Persuasion checks with humanoid or fey$/);
});

await test("Worn and attuned where the text asks: Cloak of the Bat's Stealth, Rod of Alertness's initiative, Crab Gloves' disadvantage, the gloves' +5 to climb and not to grapple.", () => {
  assert.equal(itemCheckRiders([{ name: "Cloak of the Bat", qty: 1, equipped: true, attuned: true }], "stealth", { ability: "dex" }).advantage, true);
  // Not attuned, the cloak gives nothing; packed away, neither.
  assert.equal(itemCheckRiders([{ name: "Cloak of the Bat", qty: 1, equipped: true }], "stealth", { ability: "dex" }).advantage, false);
  assert.equal(itemCheckRiders([{ name: "Cloak of the Bat", qty: 1, equipped: false, attuned: true }], "stealth", { ability: "dex" }).advantage, false);
  // The blade works from the pack, packed away or not.
  assert.equal(itemCheckRiders([{ ...BLADE, equipped: false }], "persuasion", { ability: "cha", creature: "human" }).advantage, true);
  const rod = [{ name: "Rod of Alertness", qty: 1, equipped: true, attuned: true }];
  assert.equal(itemCheckRiders(rod, undefined, { initiative: true }).advantage, true);
  assert.equal(itemCheckRiders(rod, "perception", { ability: "wis" }).advantage, true);
  const crab = [{ name: "Crab Gloves", qty: 1, equipped: true, attuned: true }];
  assert.equal(itemCheckRiders(crab, "acrobatics", { ability: "dex" }).disadvantage, true);
  assert.equal(itemCheckRiders(crab, undefined, { initiative: true }).disadvantage, true);
  const gloves = [{ name: "Gloves of Swimming and Climbing", qty: 1, equipped: true, attuned: true }];
  assert.equal(itemCheckRiders(gloves, "athletics", { ability: "str", about: "footing" }).bonus, 5);
  assert.equal(itemCheckRiders(gloves, "athletics", { ability: "str", about: "swimming" }).bonus, 5);
  assert.equal(itemCheckRiders(gloves, "athletics", { ability: "str", about: "grapple_shove" }).bonus, 0);
});

await test("A workshop copy starts with the pack item's keyless riders, and with none it has no field for.", () => {
  assert.deepEqual(checkRidersNamed("Circlet of Persuasion"), { requiresAttunement: false, carried: false, advantage: ["persuasion"] });
  // The blade's advantage is keyed to who the check is with: no field of the
  // form holds that, so the copy carries it as a rider and works the same.
  const blade = checkRidersNamed("Glazed Blade");
  assert.equal(blade?.advantage, undefined);
  assert.equal(blade?.carried, true);
  assert.deepEqual(blade?.riders, [{ skills: ["persuasion"], advantage: true, creatures: ["humanoid", "fey"] }]);
  const copy = [{ name: "Moonlit Blade", qty: 1, slug: "homebrew:moonlit-blade", gear: { checks: { riders: blade.riders }, magic: { requiresAttunement: false, carried: true, effects: [] } } }];
  assert.equal(itemCheckRiders(copy, "persuasion", { ability: "cha", creature: "human" }).advantage, true);
  assert.equal(itemCheckRiders(copy, "persuasion", { ability: "cha", creature: "fiend" }).advantage, false);
});

await test("A roll goes on record with the advantage it was rolled with: the resolver's merged state, else what its d20 term holds.", () => {
  assert.equal(rolledAdvantage("2d20kh1+2"), "advantage");
  assert.equal(rolledAdvantage("2d20kl1r1f10-1"), "disadvantage");
  assert.equal(rolledAdvantage("3d20kh1+5"), "advantage");
  assert.equal(rolledAdvantage("1d20+4"), "none");
  assert.equal(rolledAdvantage("2d6+3"), "none");
  // A luck point's extra d20 is no advantage, and the site says so.
  assert.equal(rolledAdvantage("2d20kh1+9", "none"), "none");
});

let withBlade = 0;
const envoy = world.addHero({ class: "bard", level: 3, abilities: { cha: 12 }, proficiencies: { ...TRAINED, skills: [] } });

await test("The issue's haggle: the blade on the haggler's person rolls the Persuasion with two d20s and keeps the higher, against a keeper whose people nobody recorded.", async () => {
  world.patch(envoy.id, { equipment: [BLADE] });
  const opened = await world.invoke("open_shop", { name: "Brannoc's Goods", kind: "general", size: "town" });
  assert.equal(opened.ok, true, opened.error);
  world.dice(1, 18);
  const out = await ai("haggle", { characterId: envoy.id, shop: "Brannoc's Goods" }, envoy);
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  withBlade = out.rolled;
  const roll = latestRoll(envoy.id);
  assert.equal(roll.advantage, "advantage", JSON.stringify(roll));
  assert.equal(roll.breakdown.rolls?.length ?? roll.breakdown.dice?.length ?? 2, 2, JSON.stringify(roll.breakdown));
});

await test("Without the blade the same haggle rolls one d20.", async () => {
  world.patch(envoy.id, { equipment: [] });
  const opened = await world.invoke("open_shop", { name: "Brannoc's Other Goods", kind: "general", size: "town" });
  assert.equal(opened.ok, true, opened.error);
  world.dice(1, 18);
  const out = await ai("haggle", { characterId: envoy.id, shop: "Brannoc's Other Goods" }, envoy);
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  // The same modifier on the 1 alone: seventeen less than the blade's 18.
  assert.equal(withBlade - out.rolled, 17, `with the blade ${withBlade}, without ${out.rolled}`);
  assert.notEqual(latestRoll(envoy.id).advantage, "advantage");
});

await test("A Belt of Dwarvenkind's Persuasion rides a social check with a dwarf, and not with a keeper or NPC whose people is another.", async () => {
  world.patch(envoy.id, { equipment: [{ name: "Belt of Dwarvenkind", qty: 1, equipped: true, attuned: true }] });
  await world.invoke("set_npc", { name: "Dagna Ironfist", attitude: "indifferent", race: "mountain dwarf" });
  await world.invoke("set_npc", { name: "Pell Haverly", attitude: "indifferent", race: "human" });
  world.dice(1, 18);
  const dwarf = await ai("social_check", { characterId: envoy.id, npc: "Dagna Ironfist", approach: "persuade" }, envoy);
  world.clearDice();
  assert.equal(dwarf.ok, true, dwarf.error);
  assert.equal(latestRoll(envoy.id).advantage, "advantage", JSON.stringify(latestRoll(envoy.id)));
  world.dice(1, 18);
  const human = await ai("social_check", { characterId: envoy.id, npc: "Pell Haverly", approach: "persuade" }, envoy);
  world.clearDice();
  assert.equal(human.ok, true, human.error);
  assert.notEqual(latestRoll(envoy.id).advantage, "advantage");
});

await test("A request_roll with the blade carried and no creature named rolls, and says it took nobody the blade works on; named, it rolls with advantage.", async () => {
  world.patch(envoy.id, { equipment: [BLADE] });
  const unnamed = await ai("request_roll", { kind: "skill_check", characterId: envoy.id, skill: "persuasion", difficulty: "moderate", reason: "talking the guard round" }, envoy);
  assert.equal(unnamed.ok, true, unnamed.error);
  assert.match(unnamed.taken, /creature none/);
  assert.notEqual(latestRoll(envoy.id).advantage, "advantage");
  const named = await ai("request_roll", { kind: "skill_check", characterId: envoy.id, skill: "persuasion", difficulty: "moderate", reason: "talking the next guard round", creature: "humanoid" }, envoy);
  assert.equal(named.ok, true, named.error);
  assert.ok((named.conditionEffects ?? []).some((line) => /Glazed Blade/.test(line)), JSON.stringify(named.conditionEffects));
});

finish();
