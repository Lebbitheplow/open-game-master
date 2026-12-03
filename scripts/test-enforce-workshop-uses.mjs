// A workshop feature with limited uses is a card at the table: a species
// trait, a class or subclass feature, a feat or a background's feature the GM
// gives uses, a rest they come back on, a turn cost and an effect gets a
// counter on the sheet, is dealt as a card in the Hand, is spent and resolved
// by use_resource, and comes back on its rest (src/lib/srd/workshop-uses.ts).
// Before, a homebrew feature was a name and words only: a species' "Frost
// Mend, once a short rest" was never dealt, and nothing counted its use.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-enforce-workshop-uses");
const { packRaceOptions } = await import("../src/lib/content/race-options.ts");
const { featureCards } = await import("../src/lib/battlemap/hand-spells.ts");
const { directCardCall } = await import("../src/lib/dm/intent-logic.ts");
const { populateResources, resourceDef } = await import("../src/lib/srd/class-resources.ts");
const { checkWorkshopUse, workshopUseId } = await import("../src/lib/srd/workshop-uses.ts");
const { workshopClassId } = await import("../src/lib/homebrew/class-data.ts");

const world = await openWorld();
const homebrew = await world.route("homebrew");
const TURN = { myTurn: true, actionUsed: false, bonusUsed: false, reactionUsed: false, attacksMade: 0, table: null };

async function brew(kind, name, data) {
  world.signIn(world.owner);
  const response = await homebrew.POST(new Request("http://test/", { method: "POST", body: JSON.stringify({ kind, name, data }) }));
  const body = await response.json();
  assert.equal(response.status, 201, JSON.stringify(body));
  return body.entry;
}

const MEND = { count: 1, recharge: "short", action: "bonus", effect: { kind: "heal", dice: "1d8" } };
const frostkin = await brew("race", "Frostkin", {
  asi: [{ attributes: ["Constitution"], value: 2 }],
  speed: { walk: 30 },
  size: "Medium",
  languages: ["Common"],
  traits: "**_Frost Mend._** Once a short rest, frost knits your wounds closed.",
  traitUses: [{ trait: "Frost Mend", ...MEND }],
});
const raceId = `homebrew:${frostkin.id}`;
const [option] = packRaceOptions([{ slug: raceId, name: "Frostkin", documentSlug: "homebrew", document: "Homebrew", data: frostkin.data }], [raceId]);
const hero = world.addHero({ name: "Ysolde", class: "fighter", level: 3, maxHp: 30 });
world.patch(hero.id, { race: raceId, features: option.traitNames.map((name) => ({ name, source: "race" })) });
const counterId = workshopUseId("Frost Mend", MEND);

await test("The workshop keeps a trait's uses as given, and drops a block the engine cannot run.", () => {
  assert.deepEqual(frostkin.data.traitUses, [{ trait: "Frost Mend", ...MEND }]);
  assert.equal(checkWorkshopUse({ ...MEND, effect: { kind: "heal", dice: "lots" } }), null);
  assert.equal(checkWorkshopUse({ ...MEND, count: 0 }), null);
  assert.equal(checkWorkshopUse({ ...MEND, count: 40 })?.count, 10);
});

await test("A workshop species trait with one use a short rest has its counter on the sheet.", () => {
  assert.deepEqual(world.sheet(hero.id).resources[counterId], { max: 1, used: 0 }, JSON.stringify(world.sheet(hero.id).resources));
  assert.equal(resourceDef(counterId)?.displayName, "Frost Mend");
});

await test("It is dealt as a card: a bonus action that heals 1d8, one use of one.", () => {
  const card = featureCards(world.sheet(hero.id), TURN).find((entry) => entry.intent?.resourceId === counterId);
  assert.ok(card, "no Frost Mend card in the Hand");
  assert.deepEqual([card.name, card.cost, card.heals, card.damage, card.resource], ["Frost Mend", "bonus", true, "1d8", "Uses 1/1"]);
});

await test("Played, use_resource spends the use and heals; a short rest gives it back.", async () => {
  world.patch(hero.id, { currentHp: 10 });
  const card = featureCards(world.sheet(hero.id), TURN).find((entry) => entry.intent?.resourceId === counterId);
  const call = directCardCall({ ...card.intent, targetKind: "self", targetId: hero.id }, hero.id, { inFight: false }) ?? { name: "use_resource", args: { characterId: hero.id, resource: counterId } };
  assert.equal(call.name, "use_resource");
  world.dice(6);
  const out = await world.invoke(call.name, call.args);
  assert.equal(out.ok, true, out.error);
  const spent = world.sheet(hero.id);
  assert.equal(spent.currentHp, 16, `healed to ${spent.currentHp}`);
  assert.equal(spent.resources[counterId].used, 1);
  const again = await world.invoke("use_resource", { characterId: hero.id, resource: "Frost Mend" });
  assert.equal(again.ok, false, "a spent use was spent again");
  const rest = await world.invoke("take_rest", { kind: "short" });
  assert.equal(rest.ok, true, rest.error);
  assert.equal(world.sheet(hero.id).resources[counterId].used, 0, "a short rest did not give the use back");
});

await test("A workshop class feature, a subclass feature and a feat with uses each have their counter.", async () => {
  const surge = { count: 2, recharge: "long", action: "action", effect: { kind: "damage", dice: "2d6", type: "lightning", save: "dex" } };
  const made = await brew("class", "Stormcaller", {
    desc: "",
    hitDie: 8,
    saves: ["dex", "wis"],
    skillChoices: { count: 2, from: ["athletics", "nature", "perception"] },
    armor: ["light"],
    weapons: ["simple"],
    tools: [],
    casterType: "none",
    subclassLevel: 3,
    levels: { 1: [{ n: "Storm Surge", d: "Lightning leaps from you.", uses: surge }] },
  });
  const classId = workshopClassId(made.id);
  const caller = world.addHero({ name: "Tamsin", class: classId, level: 2 });
  const surgeId = workshopUseId("Storm Surge", surge);
  assert.deepEqual(world.sheet(caller.id).resources[surgeId], { max: 2, used: 0 }, JSON.stringify(world.sheet(caller.id).resources));
  const card = featureCards(world.sheet(caller.id), TURN).find((entry) => entry.intent?.resourceId === surgeId);
  assert.deepEqual([card?.cost, card?.target, card?.damage, card?.damageType, card?.save?.ability], ["action", "enemy", "2d6", "lightning", "DEX"]);

  const ward = { count: 1, recharge: "long", action: "reaction", effect: { kind: "temp_hp", dice: "1d10" } };
  await brew("archetype", "Path of Ash", { desc: "", classSlug: "barbarian", levels: { 3: [{ n: "Ashen Ward", d: "Ash hardens on you.", uses: ward }] } });
  const heal = { count: 1, recharge: "short", action: "action", effect: { kind: "heal_touch", dice: "2d4" } };
  await brew("feat", "Field Medic", { desc: "You patch a friend up.", prerequisite: "", uses: heal });
  const resources = populateResources([{ name: "Ashen Ward", classId: "barbarian", source: "class" }], 3, {}, undefined, undefined, ["Field Medic"], world.campaignId, { race: "human", class: "barbarian", subclass: "Path of Ash" });
  assert.deepEqual(Object.keys(resources).sort(), [workshopUseId("Ashen Ward", ward), workshopUseId("Field Medic", heal)].sort());
  // At another table the same names carry no uses.
  assert.deepEqual(populateResources([{ name: "Ashen Ward" }], 3, {}, undefined, undefined, ["Field Medic"], "another-table"), {});
});

// A Channel Divinity option the cost table does not list (a workshop
// subclass's own) cost an action whatever its words said.
await test("A workshop subclass's Channel Divinity option costs the turn its words state.", async () => {
  const { channelOptions } = await import("../src/lib/dm/option-costs.ts");
  await brew("archetype", "Storm Domain", {
    desc: "",
    classSlug: "cleric",
    levels: { 2: [{ n: "Channel Divinity: Storm Call", d: "As a bonus action, you present your holy symbol and lightning answers." }, { n: "Channel Divinity: Thunder Rite", d: "You call the storm down on your foes." }] },
  });
  const priest = world.addHero({ name: "Oswin", class: "cleric", level: 2 });
  world.patch(priest.id, { features: [...world.sheet(priest.id).features, { name: "Channel Divinity: Storm Call", source: "class", classId: "cleric" }, { name: "Channel Divinity: Thunder Rite", source: "class", classId: "cleric" }] });
  const costs = Object.fromEntries(channelOptions(world.sheet(priest.id)).map((option) => [option.name, option.cost]));
  assert.deepEqual([costs["Storm Call"], costs["Thunder Rite"], costs["Turn Undead"]], ["bonus", "action", "action"], JSON.stringify(costs));
});

// A bonus action named anywhere in the words was the cost, and a reaction
// was never read; the browser read only workshop subclasses' words, so a
// workshop class's option cost an action on its card and its own cost in
// use_resource.
await test("A workshop option costs the first turn its words state, and a workshop class's options cost the same in the browser as on the server.", async () => {
  const { channelOptions } = await import("../src/lib/dm/option-costs.ts");
  const made = await brew("class", "Stormpriest", {
    desc: "",
    hitDie: 8,
    saves: ["wis", "cha"],
    skillChoices: { count: 2, from: ["religion", "insight", "medicine"] },
    armor: ["light"],
    weapons: ["simple"],
    tools: [],
    casterType: "none",
    subclassLevel: 3,
    levels: {
      2: [
        { n: "Channel Divinity: Gale Lash", d: "As an action, you call a gale down on a foe, then as a bonus action on later turns you can steer it." },
        { n: "Channel Divinity: Storm Ward", d: "When a creature hits you, you can use your reaction to wrap yourself in wind." },
        { n: "Channel Divinity: Calm Skies", d: "As a bonus action, you still the air around you." },
      ],
    },
  });
  const classId = workshopClassId(made.id);
  const priest = world.addHero({ user: world.owner, name: "Ilse", class: classId, level: 2 });
  const sheet = world.sheet(priest.id);
  const want = { "Gale Lash": "action", "Storm Ward": "reaction", "Calm Skies": "bonus" };
  const server = Object.fromEntries(channelOptions(sheet).map((option) => [option.name, option.cost]));
  // The browser holds no table reader: the sheet without its table, and the
  // workshop classes the snapshot sent.
  const browser = Object.fromEntries(channelOptions({ ...sheet, campaignId: undefined }).map((option) => [option.name, option.cost]));
  assert.deepEqual(server, want, JSON.stringify(server));
  assert.deepEqual(browser, want, JSON.stringify(browser));
});

// A counter's id keeps an ASCII slug of its feature's name, and the card,
// the sheet and use_resource's replies read the name from that slug, so an
// apostrophe or an accent was lost ("Dragons Roar", "Souffle Glace").
await test("A workshop counter shows its feature's own name, apostrophe and accent kept, and either spelling finds it.", async () => {
  const { sheetResourceName } = await import("../src/lib/srd/class-resources.ts");
  const roar = { count: 1, recharge: "short", action: "action", effect: { kind: "damage", dice: "2d6", type: "thunder", save: "con" } };
  const breath = { count: 1, recharge: "long", action: "action", effect: { kind: "heal", dice: "1d6" } };
  const drakes = await brew("race", "Drakeborn", {
    asi: [{ attributes: ["Strength"], value: 2 }],
    speed: { walk: 30 },
    size: "Medium",
    languages: ["Common"],
    traits: "**_Dragon's Roar._** You roar like your forebears.",
    traitUses: [{ trait: "Dragon's Roar", ...roar }],
  });
  await brew("feat", "Souffle glacé", { desc: "Un souffle de givre referme vos plaies.", prerequisite: "", uses: breath });
  const raceRef = `homebrew:${drakes.id}`;
  const [drake] = packRaceOptions([{ slug: raceRef, name: "Drakeborn", documentSlug: "homebrew", document: "Homebrew", data: drakes.data }], [raceRef]);
  const hero = world.addHero({ name: "Vesk", class: "fighter", level: 3, maxHp: 30 });
  world.patch(hero.id, { race: raceRef, feats: ["Souffle glacé"], features: [...world.sheet(hero.id).features, ...drake.traitNames.map((name) => ({ name, source: "race" }))] });
  const roarId = workshopUseId("Dragon's Roar", roar);
  const breathId = workshopUseId("Souffle glacé", breath);
  const sheet = world.sheet(hero.id);
  assert.ok(sheet.resources[roarId] && sheet.resources[breathId], JSON.stringify(sheet.resources));
  // The sheet's counter rows.
  assert.equal(sheetResourceName(roarId, sheet), "Dragon's Roar");
  assert.equal(sheetResourceName(breathId, sheet), "Souffle glacé");
  // The Hand's cards.
  const cards = featureCards(sheet, TURN);
  assert.equal(cards.find((card) => card.intent?.resourceId === roarId)?.name, "Dragon's Roar");
  assert.equal(cards.find((card) => card.intent?.resourceId === breathId)?.name, "Souffle glacé");
  // use_resource, by the real name and by the plain spelling the id makes.
  world.patch(hero.id, { currentHp: 10 });
  world.dice(4);
  const healed = await world.invoke("use_resource", { characterId: hero.id, resource: "Souffle glacé" });
  assert.equal(healed.ok, true, healed.error);
  assert.match(JSON.stringify(healed.result), /Souffle glacé/, JSON.stringify(healed.result));
  assert.doesNotMatch(JSON.stringify(healed.result), /Souffle Glace/);
  const roared = await world.invoke("use_resource", { characterId: hero.id, resource: "Dragons Roar" });
  assert.equal(roared.ok, true, roared.error);
  assert.match(JSON.stringify(roared.result), /Dragon's Roar/, JSON.stringify(roared.result));
  assert.equal(world.sheet(hero.id).resources[roarId].used, 1);
  await world.invoke("take_rest", { kind: "long" });
  const again = await world.invoke("use_resource", { characterId: hero.id, resource: "Souffle glace" });
  assert.equal(again.ok, true, again.error);
});

// The id carried every number and a 48-letter slug, so "Storm Surge" made
// a 41-character id the sheet schema refuses: an undo and the lead's sheet
// correction failed on any sheet that held it.
await test("Every workshop counter's id fits the sheet's 40-character counter key, the longest one included.", async () => {
  const { fullPatchSheetSchema } = await import("../src/lib/schemas/sheet.ts");
  const widest = { count: 10, recharge: "long", action: "reaction", effect: { kind: "damage", dice: "99d20+99", type: "lightning", save: "dex" } };
  const ids = ["Storm Surge", "An Exceedingly Long Name For A Feature Of The Storm Herald's Own Making", "龍の息"].map((name) => workshopUseId(name, widest));
  for (const id of ids) {
    assert.ok(id && id.length <= 40, `${id} is ${id?.length} characters`);
    assert.equal(resourceDef(id)?.effect?.kind, "enemy_save", `${id} reads back no counter`);
  }
  const parsed = fullPatchSheetSchema.safeParse({ resources: Object.fromEntries(ids.map((id) => [id, { max: 10, used: 3 }])) });
  assert.equal(parsed.success, true, JSON.stringify(parsed.error?.issues));
});

await test("A name the slug loses or cuts short keeps a counter of its own.", async () => {
  const breath = { count: 2, recharge: "short", action: "action", effect: { kind: "heal", dice: "1d6" } };
  await brew("feat", "龍の息", { desc: "竜の息吹。", prerequisite: "", uses: breath });
  const longA = "Breath of the Ancient Mountain Wyrm That Sleeps Beneath, First Form";
  const longB = "Breath of the Ancient Mountain Wyrm That Sleeps Beneath, Second Form";
  await brew("feat", longA.slice(0, 80), { desc: "Breath.", prerequisite: "", uses: breath });
  await brew("feat", longB.slice(0, 80), { desc: "Breath.", prerequisite: "", uses: breath });
  const resources = populateResources([], 3, {}, undefined, undefined, ["龍の息", longA, longB], world.campaignId);
  const ids = [workshopUseId("龍の息", breath), workshopUseId(longA, breath), workshopUseId(longB, breath)];
  assert.equal(new Set(ids).size, 3, ids.join(" "));
  assert.deepEqual(Object.keys(resources).sort(), ids.sort(), JSON.stringify(resources));
});

// The uses were stored by the feature's name alone, so any sheet at the
// table holding a feature of that name got the workshop's counter: a
// workshop class's "Sneak Attack" with uses gave every published rogue one.
await test("A workshop feature's uses are its own entry's holders' only.", async () => {
  const sneak = { count: 2, recharge: "short", action: "bonus", effect: { kind: "none" } };
  const made = await brew("class", "Shadowblade", {
    desc: "",
    hitDie: 8,
    saves: ["dex", "int"],
    skillChoices: { count: 2, from: ["stealth", "acrobatics", "perception"] },
    armor: ["light"],
    weapons: ["simple"],
    tools: [],
    casterType: "none",
    subclassLevel: 3,
    levels: { 1: [{ n: "Sneak Attack", d: "Twice a short rest you strike from the dark.", uses: sneak }] },
  });
  const sneakId = workshopUseId("Sneak Attack", sneak);
  const blade = world.addHero({ user: world.owner, name: "Nyx", class: workshopClassId(made.id), level: 1 });
  const rogue = world.addHero({ user: world.owner, name: "Pell", class: "rogue", level: 1 });
  assert.deepEqual(world.sheet(blade.id).resources[sneakId], { max: 2, used: 0 });
  assert.ok(world.sheet(rogue.id).features.some((feature) => feature.name === "Sneak Attack"));
  assert.deepEqual(Object.keys(world.sheet(rogue.id).resources).filter((id) => id.startsWith("wu_")), [], "a published rogue got the workshop class's counter");
  // A species trait, a subclass feature and a feat named by hand on a sheet
  // that holds none of their entries count nothing.
  const stranger = world.addHero({ user: world.owner, name: "Oda", class: "fighter", level: 3 });
  world.patch(stranger.id, { features: [...world.sheet(stranger.id).features, ...["Frost Mend", "Ashen Ward", "Field Medic"].map((name) => ({ name, source: "story" }))] });
  assert.deepEqual(Object.keys(world.sheet(stranger.id).resources).filter((id) => id.startsWith("wu_")), [], JSON.stringify(world.sheet(stranger.id).resources));
});

// A background's feature is held as "Feature (Background)" cut to 80
// characters, so past that the bracket was cut open and no counter was
// made, and use_resource by the feature's own name never found it.
await test("A workshop background's feature with uses has its counter, its bracket closed or cut, found by its own name.", async () => {
  const lore = { count: 1, recharge: "long", action: "action", effect: { kind: "none" } };
  const label = (feature, background) => `${feature} (${background})`.slice(0, 80);
  const sailor = await brew("background", "Sailor of the Salt", { desc: "", feature: "Salt Lore", feature_desc: "You read the sea.", featureUses: lore });
  const longName = "Keeper of the Sunken Chapel Beneath the Grey Harbour Waters";
  const keeper = await brew("background", longName, { desc: "", feature: "Lore of the Drowned Bells", feature_desc: "The bells speak.", featureUses: lore });
  assert.ok(!label("Lore of the Drowned Bells", longName).endsWith(")"), "the label was not cut");
  for (const [entry, feature, background] of [[sailor, "Salt Lore", "Sailor of the Salt"], [keeper, "Lore of the Drowned Bells", longName]]) {
    const hero = world.addHero({ user: world.owner, name: `Holder of ${feature}`, class: "fighter", level: 2 });
    world.patch(hero.id, { background: `homebrew:${entry.id}`, features: [...world.sheet(hero.id).features, { name: label(feature, background), source: "background" }] });
    const id = workshopUseId(feature, lore);
    assert.deepEqual(world.sheet(hero.id).resources[id], { max: 1, used: 0 }, JSON.stringify(world.sheet(hero.id).resources));
    const { sheetResourceName } = await import("../src/lib/srd/class-resources.ts");
    assert.equal(sheetResourceName(id, world.sheet(hero.id)), feature);
    const spent = await world.invoke("use_resource", { characterId: hero.id, resource: feature });
    assert.equal(spent.ok, true, spent.error);
    assert.equal(world.sheet(hero.id).resources[id].used, 1);
    // Another background holding the same label counts nothing.
    const other = world.addHero({ user: world.owner, name: `Not ${feature}`, class: "fighter", level: 2 });
    world.patch(other.id, { background: "sailor", features: [...world.sheet(other.id).features, { name: label(feature, background), source: "background" }] });
    assert.equal(world.sheet(other.id).resources[id], undefined);
  }
});

// A published counter of the same name was made instead, and the GM's own
// uses dropped: a workshop species' three-use "Breath Weapon" had the
// dragonborn's one. A feat run as Lucky with uses of its own had both.
await test("A workshop entry's own uses win over a published counter of that name, and a feat run as a published one has one counter.", async () => {
  const thrice = { count: 3, recharge: "short", action: "action", effect: { kind: "none" } };
  const wu = (resources) => Object.keys(resources).filter((id) => id.startsWith("wu_"));
  const published = (resources) => Object.keys(resources).filter((id) => !id.startsWith("wu_"));
  const kin = await brew("race", "Ashdrake", {
    asi: [{ attributes: ["Strength"], value: 2 }],
    speed: { walk: 30 },
    size: "Medium",
    languages: ["Common"],
    traits: "**_Breath Weapon._** You exhale ash.\n\n**_Healing Hands._** You mend a wound.",
    traitUses: [{ trait: "Breath Weapon", ...thrice }, { trait: "Healing Hands", ...thrice }],
  });
  const race = { race: `homebrew:${kin.id}` };
  for (const trait of ["Breath Weapon", "Healing Hands"]) {
    assert.ok(published(populateResources([{ name: trait, source: "race" }], 5, {}, undefined)).length, `${trait} has no published counter to win over`);
    const resources = populateResources([{ name: trait, source: "race" }], 5, {}, undefined, undefined, [], world.campaignId, race);
    assert.deepEqual(resources, { [workshopUseId(trait, thrice)]: { max: 3, used: 0 } }, `${trait}: ${JSON.stringify(resources)}`);
  }
  await brew("archetype", "Path of the Long Breath", { desc: "", classSlug: "fighter", levels: { 3: [{ n: "Second Wind", d: "Three times a rest you catch your breath.", uses: thrice }] } });
  const wind = populateResources([{ name: "Second Wind", classId: "fighter", source: "class" }], 3, {}, undefined, undefined, [], world.campaignId, { race: "human", class: "fighter", subclass: "Path of the Long Breath" });
  assert.deepEqual(wind, { [workshopUseId("Second Wind", thrice)]: { max: 3, used: 0 } }, JSON.stringify(wind));
  const made = await brew("class", "Ravager", {
    desc: "",
    hitDie: 12,
    saves: ["str", "con"],
    skillChoices: { count: 2, from: ["athletics", "intimidation", "survival"] },
    armor: ["light", "medium"],
    weapons: ["simple", "martial"],
    tools: [],
    casterType: "none",
    subclassLevel: 3,
    levels: { 1: [{ n: "Rage", d: "Three times a rest you rage.", uses: thrice }] },
  });
  const ravager = workshopClassId(made.id);
  const rage = populateResources([{ name: "Rage", classId: ravager, source: "class" }], 1, {}, undefined, undefined, [], world.campaignId, { race: "human", class: ravager });
  assert.deepEqual(rage, { [workshopUseId("Rage", thrice)]: { max: 3, used: 0 } }, JSON.stringify(rage));
  // A feat run as Lucky with uses of its own, held as a feat and as the
  // published feat's name among the features.
  await brew("feat", "Fortune's Favour", { desc: "Luck bends to you.", prerequisite: "", runsAs: "Lucky", uses: thrice });
  const lucky = populateResources([{ name: "Lucky", source: "feat" }], 4, {}, undefined, undefined, ["Fortune's Favour"], world.campaignId, { race: "human", class: "fighter" });
  assert.deepEqual([wu(lucky), published(lucky)], [[workshopUseId("Fortune's Favour", thrice)], []], JSON.stringify(lucky));
});

world.close();
finish();
