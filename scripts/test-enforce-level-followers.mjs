// What follows a character's level out of their own sheet
// (src/lib/dm/level-up-followers.ts), and what a feature leaves undone that
// the storyteller is told (src/lib/dm/owed-feature-lines.ts):
//
//   - a standing companion's block is built again from its maker at each
//     level-up (src/lib/dm/standing-summons-level.ts): the steel defender's
//     hit points are 2 + INT + five times the artificer level, the bonded
//     beast's five times the packmaster's; its wounds ride on;
//   - an infusion takes its artificer's level wherever its item is carried
//     (Enhanced Weapon's +2 from 10th), and one forgotten ends at once;
//   - a companion makes the class features' picks a player makes on the
//     sheet (src/lib/srd/companion-owed-picks.ts): a fighter's fighting
//     style, a warlock's invocations and pact boon;
//   - GAME STATE names an artificer with nothing infused, a suit Mystic Metal
//     has not transformed, and a player's picks still owed.
import assert from "node:assert/strict";
import { hasPack, openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { patchSheetAs, XP_BY_LEVEL } from "./lib/enforce-srd-progression.mjs";

const { test, finish } = suite("test-enforce-level-followers");

const { describeSheet } = await import("../src/lib/dm/prompt.ts");
const { afterLevelUp } = await import("../src/lib/dm/level-up-followers.ts");
const { owedChoiceGroups } = await import("../src/lib/srd/owed-choices.ts");
const { getCampaignById } = await import("../src/lib/db/campaigns.ts");

const first = await openWorld();
const sheetRoute = await first.route("campaigns/[campaignId]/sheet");
first.close();

const state = (world, id) => describeSheet(world.sheet(id), "Ori", false).split("\n");

// The player's own level-up, through the route a player's dialog sends.
async function levelUp(world, id) {
  const sheet = world.sheet(id);
  world.patch(id, { xp: XP_BY_LEVEL[sheet.level] });
  const out = await patchSheetAs(world, sheetRoute, world.owner, { characterId: id, level: sheet.level + 1 });
  assert.equal(out.status, 200, JSON.stringify(out.json));
  return world.sheet(id);
}

const summonOf = (world, makerId, spell) => world.sheets().filter((sheet) => sheet.summon?.casterId === makerId && sheet.summon.spell === spell);

await test("A steel defender made at 5th level takes the artificer's 6th: 5 more hit points, its wound kept.", async () => {
  const world = await openWorld();
  const smith = world.addHero({ class: "artificer", subclass: "Battle Smith", level: 5, maxHp: 38, abilities: { int: 16 } });
  const made = await world.invoke("use_resource", { characterId: smith.id, resource: "Steel Defender", reason: "test" });
  assert.equal(made.ok, true, made.error);
  const [defender] = summonOf(world, smith.id, "Steel Defender");
  // 2 + 3 (INT 16) + 5 x 5.
  assert.equal(defender.maxHp, 30);
  world.patch(defender.id, { currentHp: 24 });
  await levelUp(world, smith.id);
  const grown = world.sheet(defender.id);
  assert.deepEqual([grown.maxHp, grown.currentHp, grown.level], [35, 29, 6], "the defender kept its 5th-level block");
  world.close();
});

await test("A bonded beast grows with the packmaster's level, and one at 0 hit points stays down.", async () => {
  const world = await openWorld();
  const master = world.addHero({ class: "packmaster", level: 1, maxHp: 12, abilities: { wis: 14 } });
  const bonded = await world.invoke("use_resource", { characterId: master.id, resource: "Bonded Beast", reason: "test" });
  assert.equal(bonded.ok, true, bonded.error);
  const [beast] = summonOf(world, master.id, "Bonded Beast");
  assert.equal(beast.maxHp, 5);
  await levelUp(world, master.id);
  assert.deepEqual([world.sheet(beast.id).maxHp, world.sheet(beast.id).currentHp], [10, 10]);
  world.patch(beast.id, { currentHp: 0 });
  await levelUp(world, master.id);
  assert.deepEqual([world.sheet(beast.id).maxHp, world.sheet(beast.id).currentHp], [15, 0], "a fallen beast rose at the level-up");
  world.close();
});

await test("An infusion takes its artificer's level in other hands, and one forgotten ends with the level.", async () => {
  const world = await openWorld();
  const tinker = world.addHero({
    class: "artificer",
    level: 9,
    maxHp: 60,
    abilities: { int: 18 },
    equipment: [{ name: "Longsword", qty: 1 }, { name: "Shield", qty: 1 }],
  });
  const known = ["Enhanced Weapon", "Enhanced Defense"].map((name) => ({ name: `Infusion: ${name}`, source: "choice" }));
  world.patch(tinker.id, { features: [...world.sheet(tinker.id).features.filter((entry) => !entry.name.startsWith("Infusion: ")), ...known] });
  for (const [variant, item] of [["Enhanced Weapon", "Longsword"], ["Enhanced Defense", "Shield"]]) {
    const laid = await world.invoke("use_resource", { characterId: tinker.id, resource: "Infuse Item", variant, item, reason: "test" });
    assert.equal(laid.ok, true, laid.error);
  }
  const friend = world.addHero({ class: "fighter", level: 9, maxHp: 80, name: "Tamsin" });
  const sword = world.sheet(tinker.id).equipment.find((row) => row.name === "Longsword");
  world.patch(friend.id, { equipment: [sword] });
  world.patch(tinker.id, { equipment: world.sheet(tinker.id).equipment.filter((row) => row.name !== "Longsword") });
  await levelUp(world, tinker.id);
  assert.equal(world.sheet(friend.id).equipment[0].infusion?.level, 10, "the fighter's sword stayed at the 9th-level +1");
  assert.equal(world.sheet(tinker.id).equipment.find((row) => row.name === "Shield")?.infusion?.level, 10);
  // A level that trades Enhanced Defense away ends the shield's at once,
  // without the clock moving.
  world.patch(tinker.id, { features: world.sheet(tinker.id).features.filter((entry) => entry.name !== "Infusion: Enhanced Defense") });
  afterLevelUp(getCampaignById(world.campaignId), tinker.id);
  assert.equal(world.sheet(tinker.id).equipment.find((row) => row.name === "Shield")?.infusion, undefined, "the forgotten infusion stood");
  world.close();
});

await test("GAME STATE names an artificer with nothing infused until an infusion is laid.", async () => {
  const world = await openWorld();
  const tinker = world.addHero({ class: "artificer", level: 2, maxHp: 15, abilities: { int: 16 }, equipment: [{ name: "Longsword", qty: 1 }] });
  world.patch(tinker.id, { features: [...world.sheet(tinker.id).features.filter((entry) => !entry.name.startsWith("Infusion: ")), { name: "Infusion: Enhanced Weapon", source: "choice" }] });
  const owed = () => state(world, tinker.id).filter((line) => line.startsWith("  Infuse Item: "));
  assert.equal(owed().length, 1, "no line for an artificer with nothing infused");
  assert.match(owed()[0], /use_resource "Infuse Item"/);
  const laid = await world.invoke("use_resource", { characterId: tinker.id, resource: "Infuse Item", variant: "Enhanced Weapon", item: "Longsword", reason: "test" });
  assert.equal(laid.ok, true, laid.error);
  assert.deepEqual(owed(), []);
  world.close();
});

await test("GAME STATE names a suit Mystic Metal has not transformed until it is.", async () => {
  const world = await openWorld();
  const smith = world.addHero({ class: "mechanist", subclass: "Metallurgist", level: 3, maxHp: 24, equipment: [{ name: "Chain Mail", qty: 1, equipped: true }] });
  if (!world.sheet(smith.id).features.some((entry) => entry.name === "Mystic Metal")) {
    world.patch(smith.id, { features: [...world.sheet(smith.id).features, { name: "Mystic Metal", source: "class", classId: "mechanist" }] });
  }
  const owed = () => state(world, smith.id).filter((line) => line.startsWith("  Mystic Metal: "));
  assert.equal(owed().length, 1, "no line for armor never transformed");
  assert.match(owed()[0], /Chain Mail/);
  const done = await world.invoke("use_resource", { characterId: smith.id, resource: "Mystic Metal", variant: "Chain Mail", reason: "test" });
  assert.equal(done.ok, true, done.error);
  assert.deepEqual(owed(), []);
  world.close();
});

await test("GAME STATE names a player's owed class-feature picks; a companion owes none.", async () => {
  const world = await openWorld();
  const warlock = world.addHero({ class: "warlock", level: 5, maxHp: 33 });
  const line = state(world, warlock.id).find((entry) => entry.startsWith("  Picks owed "));
  assert.ok(line, "no line for the warlock's owed invocations");
  assert.match(line, /Eldritch Invocation/);
  world.close();
});

await test("A companion makes its own fighting style, invocations and pact boon, at recruitment and at each level.", async () => {
  if (!hasPack) {
    return;
  }
  const world = await openWorld();
  world.addHero({ class: "fighter", level: 1, maxHp: 12 });
  const recruit = async (classId) => {
    const joined = await world.invoke("add_companion", { gender: "Unknown", name: `The ${classId}`, class: classId, race: "human", level: 1, personality: "Quiet.", kind: "guest" });
    assert.equal(joined.ok, true, joined.error);
    return joined.result.characterId;
  };
  const fighter = await recruit("fighter");
  assert.ok(world.sheet(fighter).features.some((entry) => entry.name.startsWith("Fighting Style: ")), "the companion fighter has no fighting style");
  const warlock = await recruit("warlock");
  const awarded = await world.invoke("award_xp", { characterIds: [warlock], amount: XP_BY_LEVEL[4], reason: "test" });
  assert.equal(awarded.ok, true, awarded.error);
  const sheet = world.sheet(warlock);
  assert.equal(sheet.level, 5);
  assert.equal(sheet.features.filter((entry) => entry.name.startsWith("Invocation: ")).length, 3, "three invocations at 5th level");
  assert.ok(sheet.features.some((entry) => entry.name.startsWith("Pact Boon: ")), "no pact boon");
  for (const id of [fighter, warlock]) {
    assert.deepEqual(owedChoiceGroups(world.sheet(id)).onSheet, [], `${world.sheet(id).name} still owes picks`);
    assert.equal(state(world, id).some((entry) => entry.startsWith("  Picks owed ")), false);
  }
  world.close();
});

finish();
