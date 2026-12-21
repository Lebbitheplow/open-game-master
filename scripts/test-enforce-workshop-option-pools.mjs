// Workshop option pools: a named list of options a class or a subclass
// teaches a number of, the way the warlock learns invocations (research
// report "Option pools give classes their maneuvers, invocations and
// disciplines"). A homebrew class leaning on a pick-from-a-list mechanic
// could not be written: the published lists live in options.json, and no
// homebrew kind or editor made one.
//
//   - The workshop keeps a pool, each option with its words, uses, standing
//     effects and prerequisites, and refuses one the table would misread
//     (a published list's noun, a name it runs, a prerequisite in a ring).
//   - A workshop class teaches a pool at the levels its table says; a
//     workshop subclass teaches one through the pool's own feature, so a
//     fighter of another subclass learns none.
//   - The level-up offers the picks, explains a locked option and refuses
//     it; an old sheet owes them; a pick's uses are a counter and its
//     standing effects apply; its card explains it.
//   - A grant that lets a level trade one pick for another offers the trade.
//   - A species' flying, swimming and climbing speeds reach the sheet and
//     the board as a magic item's do.
import assert from "node:assert/strict";
import { suite } from "./lib/enforce-harness.mjs";
import { openCreation } from "./lib/enforce-creation.mjs";
import { patchSheetAs } from "./lib/enforce-srd-progression.mjs";

const { test, finish } = suite("test-enforce-workshop-option-pools");
const { world, call } = await openCreation({ campaign: { maxPlayers: 16 } });
const homebrewRoute = await world.route("homebrew");
const entryRoute = await world.route("homebrew/[id]");
const sheetRoute = await world.route("campaigns/[campaignId]/sheet");
const owedRoute = await world.route("campaigns/[campaignId]/sheet/owed");
const { openOptionSlots, findOptionByFeatureName, optionReqProblem, kindsSwappedAtLevel, optionsOfKind } = await import("../src/lib/srd/options.ts");
const { levelUpOptions } = await import("../src/lib/srd/level-up-options.ts");
const { levelUpChangeOffers } = await import("../src/lib/srd/level-up-changes.ts");
const { owedPickLines, owedPickSlots } = await import("../src/lib/srd/owed-picks-logic.ts");
const { subclassExtrasForTable } = await import("../src/lib/db/subclass-extras.ts");
const { describeFeature } = await import("../src/lib/help/index.ts");
const { magicItemRiders, itemSpeeds } = await import("../src/lib/srd/magic-items.ts");
const { forgetTableUses } = await import("../src/lib/db/table-uses.ts");
const { workshopClassId } = await import("../src/lib/homebrew/class-data.ts");
const { poolKind, poolSteps, poolTotalAt } = await import("../src/lib/srd/workshop-pools.ts");

const owner = world.owner;
const names = (sheet) => (sheet.features ?? []).map((feature) => feature.name);
const extras = () => subclassExtrasForTable(world.campaignId, owner.id);

async function brew(kind, name, data) {
  world.signIn(owner);
  return call(homebrewRoute, "POST", { kind, name, data });
}
async function edit(id, data) {
  world.signIn(owner);
  return call(entryRoute, "PATCH", { data }, { id });
}

const TRICKS = {
  desc: "Dirty fighting learned in alleys.",
  noun: "Trick",
  options: [
    { name: "Feint", d: "Your next attack this turn has advantage.", uses: { count: 2, recharge: "short", action: "bonus", effect: { kind: "none" } } },
    { name: "Iron Skin", d: "Your hide hardens.", effects: [{ kind: "ac_bonus", amount: 1 }] },
    { name: "Gut Punch", d: "A blow that leaves them retching.", req: { level: 5 } },
    { name: "Second Feint", d: "Feint again.", req: { option: "feint" } },
  ],
};

let pool;
await test("The workshop keeps a pool, ids made from the options' names, each option's uses and effects as stored; a pool the table would misread is refused by name.", async () => {
  const saved = await brew("option_pool", "Alley Tricks", TRICKS);
  assert.equal(saved.status, 201, JSON.stringify(saved.json));
  pool = saved.json.entry;
  assert.deepEqual(pool.data.options.map((option) => option.id), ["feint", "iron-skin", "gut-punch", "second-feint"]);
  assert.equal(pool.data.options[0].uses.count, 2);
  assert.deepEqual(pool.data.options[1].effects, [{ kind: "ac_bonus", amount: 1 }]);
  assert.deepEqual(pool.data.options[2].req, { level: 5 });

  const noNoun = await brew("option_pool", "Nameless Tricks", { ...TRICKS, noun: "" });
  assert.equal(noNoun.status, 400);
  assert.match(noNoun.json.error, /what one option is called/i);
  const published = await brew("option_pool", "Fake Maneuvers", { ...TRICKS, noun: "Maneuver" });
  assert.equal(published.status, 400);
  assert.match(published.json.error, /"Maneuver" is what a published list's picks are called/);
  const colon = await brew("option_pool", "Colon Tricks", { ...TRICKS, options: [{ name: "Feint: Low", d: "" }] });
  assert.equal(colon.status, 400, "a colon would read as a pick's prefix");
  const ring = await brew("option_pool", "Ring Tricks", {
    ...TRICKS,
    options: [
      { id: "a", name: "First", d: "", req: { option: "b" } },
      { id: "b", name: "Second", d: "", req: { option: "a" } },
    ],
  });
  assert.equal(ring.status, 400);
  assert.match(ring.json.error, /lead back to itself/);
  const opener = await brew("option_pool", "Metamagic", TRICKS);
  assert.equal(opener.status, 400, JSON.stringify(opener.json));
  assert.match(opener.json.error, /would read the pool's name, "Metamagic"/);
});

await test("A grant's table counts the picks known at each level, as the published lists' steps do.", () => {
  const gains = { 3: 2, 7: 1, 10: 1 };
  assert.equal(poolTotalAt(gains, 2), 0);
  assert.equal(poolTotalAt(gains, 3), 2);
  assert.equal(poolTotalAt(gains, 9), 3);
  assert.equal(poolTotalAt(gains, 20), 4);
  assert.deepEqual(poolSteps(gains), [[10, 4], [7, 3], [3, 2]]);
});

let klass;
await test("A workshop class teaches the pool: its sheet gets the pool's feature at the first level, and the picks are slots the level-up offers, a locked option explained.", async () => {
  const saved = await brew("class", "Alleycat", {
    desc: "A brawler of the back streets.",
    hitDie: 8,
    saves: ["str", "dex"],
    skillChoices: { count: 2, from: ["athletics", "stealth", "acrobatics"] },
    armor: ["light"],
    weapons: ["simple"],
    tools: [],
    casterType: "none",
    subclassLevel: 3,
    levels: { 1: [{ n: "Street Wise", d: "You know the alleys." }] },
    pools: [{ pool: pool.id, gains: { 1: 2, 5: 1 }, swap: true }],
  });
  assert.equal(saved.status, 201, JSON.stringify(saved.json));
  klass = saved.json.entry;
  assert.deepEqual(klass.data.pools, [{ pool: pool.id, gains: { 1: 2, 5: 1 }, swap: true }]);
  const classId = workshopClassId(klass.id);
  const user = world.addUser("alley-1");
  const hero = world.addHero({ class: classId, level: 1, user });
  const sheet = world.sheet(hero.id);
  assert.ok(names(sheet).includes("Alley Tricks"), names(sheet).join(", "));
  const [slot] = openOptionSlots({ classId, subclass: "", level: 1, features: sheet.features }).filter((entry) => entry.label === "Alley Tricks");
  assert.ok(slot, "the pool is a pick-list of the class");
  assert.equal(slot.total, 2);
  assert.equal(slot.remaining, 2);
  assert.deepEqual(slot.options.map((option) => option.n), ["Feint", "Iron Skin", "Gut Punch", "Second Feint"]);
  const facts = { classLevel: (id) => (id === classId ? 1 : 0), features: sheet.features, cantrips: [] };
  assert.match(optionReqProblem(slot.options[2], facts), /Gut Punch needs level 5/);
  assert.match(optionReqProblem(slot.options[3], facts), /Second Feint needs Feint first/);
  assert.equal(optionReqProblem(slot.options[3], { ...facts, features: [...sheet.features, { name: "Trick: Feint" }] }), null);
});

let alley;
await test("The level-up takes two picks, refuses a locked one, and the sheet keeps them as \"Trick: Feint\" with the pick's counter and standing effect.", async () => {
  const classId = workshopClassId(klass.id);
  const user = world.addUser("alley-2");
  alley = { ...world.addHero({ class: classId, level: 1, maxHp: 10, user }), user };
  // Picked at the first level by the builder; here the level-up's own
  // offer is read at level 2 against a sheet that holds none, so it owes them.
  const before = world.sheet(alley.id);
  assert.ok(owedPickLines(before, {}).some((line) => /Alley Tricks: 2 to choose/.test(line)), owedPickLines(before, {}).join(" | "));
  await world.invoke("award_xp", { characterIds: [alley.id], amount: 300, reason: "earned in play" });
  const options = levelUpOptions(world.sheet(alley.id), { hpMethod: "average", multiclassAllowed: true, subclassesOf: () => [], freeCantrips: 0, classId, classOf: () => ({ id: classId, name: "Alleycat", hitDie: 8 }) });
  assert.ok(!("error" in options), JSON.stringify(options));
  const pick = options.choices.featurePicks?.find((entry) => entry.label === "Alley Tricks");
  assert.ok(pick, JSON.stringify(options.choices));
  assert.equal(pick.count, 2);
  assert.ok(pick.options.includes("Trick: Feint") && !pick.options.includes("Trick: Gut Punch"), pick.options.join(", "));
  assert.ok(pick.notYet?.some((entry) => entry.option === "Trick: Gut Punch" && /level 5/.test(entry.reason)), JSON.stringify(pick.notYet));
  const level = (features) => patchSheetAs(world, sheetRoute, alley.user, { level: 2, features });
  const locked = await level([{ name: "Trick: Feint", source: "choice" }, { name: "Trick: Gut Punch", source: "choice" }]);
  assert.equal(locked.status, 400, JSON.stringify(locked.json));
  assert.match(locked.json.error, /Gut Punch needs level 5/);
  const taken = await level([{ name: "Trick: Feint", source: "choice" }, { name: "Trick: Iron Skin", source: "choice" }]);
  assert.equal(taken.status, 200, JSON.stringify(taken.json));
  forgetTableUses();
  const after = world.sheet(alley.id);
  assert.ok(names(after).includes("Trick: Feint") && names(after).includes("Trick: Iron Skin"), names(after).join(", "));
  const counter = Object.entries(after.resources ?? {}).find(([id]) => id.startsWith("wu_") && id.endsWith(id.slice(id.indexOf("__"))) && id.includes("trick_feint"));
  assert.ok(counter, `the pick's uses are a counter: ${Object.keys(after.resources ?? {}).join(", ")}`);
  assert.equal(counter[1].max, 2);
  const riders = magicItemRiders([], { ...after, campaignId: world.campaignId });
  assert.equal(riders.acBonus, 1, JSON.stringify(riders));
  assert.ok(riders.featureSources.includes("Trick: Iron Skin"));
});

await test("A pick's card explains it, with its prerequisites; a published pick still explains itself as before.", () => {
  assert.equal(describeFeature("", "", "Trick: Feint"), "Your next attack this turn has advantage.");
  assert.match(describeFeature("", "", "Trick: Gut Punch"), /A blow that leaves them retching\. \(Requires level 5\.\)/);
  assert.match(describeFeature("warlock", "", "Invocation: Agonizing Blast") ?? "", /Charisma modifier/);
  assert.equal(findOptionByFeatureName("Trick: Feint")?.n, "Feint");
});

await test("A grant that lets a level trade a pick offers the trade at a level of the class, and only to options the character may take.", () => {
  const classId = workshopClassId(klass.id);
  assert.ok(kindsSwappedAtLevel(classId).some((entry) => entry.label === "Alley Tricks"));
  const sheet = world.sheet(alley.id);
  const offers = levelUpChangeOffers(sheet, classId, { classLevel: (id) => (id === classId ? 3 : 0), features: sheet.features, cantrips: [] });
  const trade = offers.find((offer) => offer.label === "Alley Tricks");
  assert.ok(trade, JSON.stringify(offers));
  assert.deepEqual(trade.froms.sort(), ["Trick: Feint", "Trick: Iron Skin"]);
  assert.ok(trade.options.includes("Trick: Second Feint") && !trade.options.includes("Trick: Gut Punch"), trade.options.join(", "));
  assert.equal(kindsSwappedAtLevel("fighter").some((entry) => entry.label === "Alley Tricks"), false);
});

await test("A workshop subclass teaches a pool through the pool's own feature: its fighters owe the picks, a fighter of another subclass none.", async () => {
  const saved = await brew("archetype", "Gutter Knight", {
    desc: "Knights of the gutter.",
    classSlug: "fighter",
    levels: { 3: [{ n: "Gutter Oath", d: "You swear by the drains." }] },
    pools: [{ pool: pool.id, gains: { 3: 1 } }],
  });
  assert.equal(saved.status, 201, JSON.stringify(saved.json));
  const knight = world.addHero({ class: "fighter", subclass: "Gutter Knight", level: 3, user: world.addUser("knight") });
  const sheet = world.sheet(knight.id);
  assert.ok(names(sheet).includes("Alley Tricks"), names(sheet).join(", "));
  const slots = owedPickSlots(sheet, { extras: extras() });
  assert.ok(owedPickLines(sheet, { extras: extras() }).some((line) => /Alley Tricks: 1 to choose/.test(line)), JSON.stringify(slots));
  const champion = world.addHero({ class: "fighter", subclass: "Champion", level: 3, user: world.addUser("champion") });
  assert.equal(owedPickLines(world.sheet(champion.id), { extras: extras() }).some((line) => /Alley Tricks/.test(line)), false);
});

await test("The owed picks make a pool's pick and refuse an option the pool does not hold.", async () => {
  const user = world.addUser("knight-2");
  const knight = world.addHero({ class: "fighter", subclass: "Gutter Knight", level: 3, user });
  const post = async (features) => {
    world.signIn(user);
    const response = await owedRoute.POST(
      new Request("http://test/", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ characterId: knight.id, features }) }),
      { params: Promise.resolve({ campaignId: world.campaignId }) },
    );
    return { status: response.status, json: await response.json() };
  };
  const odd = await post(["Trick: Somersault"]);
  assert.equal(odd.status, 400, JSON.stringify(odd.json));
  const made = await post(["Trick: Iron Skin"]);
  assert.equal(made.status, 200, JSON.stringify(made.json));
  assert.ok(names(world.sheet(knight.id)).includes("Trick: Iron Skin"));
});

await test("A character file carries the class's pool, named rather than by this server's id, and the class lands on another shelf teaching the pool that landed with it.", async () => {
  const { characterFileShelf, landCharacterFile } = await import("../src/lib/db/character-file.ts");
  const { listHomebrew } = await import("../src/lib/db/homebrew.ts");
  const file = characterFileShelf(owner.id, world.sheet(alley.id));
  const carried = file.homebrew.find((entry) => entry.kind === "option_pool");
  assert.ok(carried, file.homebrew.map((entry) => `${entry.kind}:${entry.name}`).join(", "));
  assert.equal(carried.name, "Alley Tricks");
  const classEntry = file.homebrew.find((entry) => entry.kind === "class");
  assert.equal(classEntry.data.pools[0].pool, "homebrew:@option_pool:Alley Tricks");
  const other = world.addUser("importer");
  const landed = landCharacterFile(other.id, { name: "Alley", sheet: file.sheet, homebrew: file.homebrew });
  assert.equal(landed.arrival.refused.length, 0, landed.arrival.refused.join(" | "));
  const theirPool = listHomebrew(other.id, "option_pool")[0];
  const theirClass = listHomebrew(other.id, "class")[0];
  assert.ok(theirPool && theirClass);
  assert.equal(theirClass.data.pools[0].pool, theirPool.id);
  assert.notEqual(theirPool.id, pool.id);
});

await test("An option renamed in the workshop is what the next level-up offers, and a pick of it on a sheet follows the rename.", async () => {
  const renamed = await edit(pool.id, {
    ...pool.data,
    options: pool.data.options.map((option) => (option.id === "gut-punch" ? { ...option, name: "Kidney Shot" } : option.id === "iron-skin" ? { ...option, name: "Stone Skin" } : option)),
  });
  assert.equal(renamed.status, 200, JSON.stringify(renamed.json));
  assert.ok(renamed.json.carried.characters >= 1, JSON.stringify(renamed.json.carried));
  const held = names(world.sheet(alley.id));
  assert.ok(held.includes("Trick: Stone Skin") && !held.includes("Trick: Iron Skin"), held.join(", "));
  // This pool's own list, the importer's copy aside.
  const listed = optionsOfKind(poolKind(pool.id)).map((option) => option.n);
  assert.ok(listed.includes("Kidney Shot") && !listed.includes("Gut Punch"), listed.join(", "));
  assert.ok(findOptionByFeatureName("Trick: Kidney Shot"));
});

await test("A species' flying and swimming speeds, picked as its walking speed or feet, reach the sheet's speeds as a magic item's do; an option of its choice gives its own.", async () => {
  const saved = await brew("race", "Reedfolk", {
    desc: "Marsh dwellers.",
    traits: "**_Marsh Stride._** Mud slows you less.",
    size: "Medium",
    speed: { walk: 30, swim: "walk", climb: 20 },
    asi: [],
    languages: "Common",
    variants: {
      label: "Lineage",
      options: [
        { name: "Skyborn", speeds: { fly: 40 } },
        { name: "Deepborn", speeds: { swim: 50 } },
      ],
    },
  });
  assert.equal(saved.status, 201, JSON.stringify(saved.json));
  const entry = saved.json.entry;
  assert.deepEqual(entry.data.speed, { walk: 30, swim: "walk", climb: 20 });
  assert.deepEqual(entry.data.variants.options[0].speeds, { fly: 40 });
  const bad = await brew("race", "Bad Reeds", { ...entry.data, variants: undefined, speed: { walk: 30, burrow: 10 } });
  assert.equal(bad.status, 201, "a mode the species has no word for is dropped from the speed block");
  assert.equal(bad.json.entry.data.speed.burrow, undefined);
  const badOption = await brew("race", "Odd Reeds", { ...entry.data, variants: { label: "Lineage", options: [{ name: "A", speeds: { fly: 500 } }, { name: "B" }] } });
  assert.equal(badOption.status, 400);
  assert.match(badOption.json.error, /a speed is its walking speed or 5 to 120 feet/);
  forgetTableUses();
  const reed = world.addHero({ race: `homebrew:${entry.id}`, level: 1, speed: 30, user: world.addUser("reed") });
  const sheet = { ...world.sheet(reed.id), campaignId: world.campaignId };
  assert.deepEqual(itemSpeeds([], sheet, 30), { swim: 30, climb: 20 });
  const winged = { ...sheet, features: [...sheet.features, { name: "Lineage (Skyborn)", source: "race" }] };
  assert.deepEqual(itemSpeeds([], winged, 30), { swim: 30, climb: 20, fly: 40 });
});

finish();
