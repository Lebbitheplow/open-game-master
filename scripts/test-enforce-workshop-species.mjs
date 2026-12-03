// A species written in the workshop, or copied there from a published one,
// is that species at the table: its size, its traits, and the rules the
// engines read off a bundled race's id (SRD 5.1, Races: a halfling is
// Small, so a heavy weapon swings at disadvantage; Dwarven Toughness adds a
// hit point every level; a dwarf's speed is not reduced by heavy armor; a
// tiefling knows thaumaturgy; a dragonborn takes an ancestry). Before, a
// species the bundled list did not carry was Medium with none of those, so
// a workshop copy of the Halfling swung a greataxe like a human, and a pack
// Derro ("Your size is Small") did too.
import assert from "node:assert/strict";
import fs from "node:fs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { gearKit, profs } from "./lib/enforce-equipment.mjs";
import { openBuilder } from "./lib/enforce-builder.mjs";
import { PORTRAIT } from "./lib/enforce-creation.mjs";

const { test, finish } = suite("test-enforce-workshop-species");
const { raceMechanicsOf } = await import("../src/lib/workshop/catalog-mechanics.ts");
const { draftFromCatalog } = await import("../src/app/workshop/homebrew/draft.ts");
const { packRaceOptions } = await import("../src/lib/content/race-options.ts");
const { sizeForRace, speedFor } = await import("../src/lib/srd/index.ts");
const { innateCantripsFor, takesDraconicAncestry } = await import("../src/lib/srd/racial-grants.ts");
const { populateResources } = await import("../src/lib/srd/class-resources.ts");
const { movesByTraits, publishedTraits, resistanceTrait, speedTrait, withTrait } = await import("../src/lib/workshop/species-traits.ts");
const { pcResistances } = await import("../src/lib/dm/pc-defenses.ts");
const { traitSaveAdvantages, featureConditionImmunities } = await import("../src/lib/srd/trait-rules.ts");
const { sheetDarkvisionTiles, sheetSenses } = await import("../src/lib/battlemap/view.ts");

// The SRD's rows, so the suite runs the same with or without the pack.
const rows = JSON.parse(fs.readFileSync(new URL("./fixtures/srd-race-rows.json", import.meta.url), "utf8")).rows;
const srdRow = (slug) => rows.find((row) => row.slug === slug) ?? null;

const world = await openWorld();
const kit = await gearKit(world);
const homebrew = await world.route("homebrew");
const homebrewEntry = await world.route("homebrew/[id]");
const sheetRoute = await world.route("campaigns/[campaignId]/sheet");

// "Start from" a published species, renamed and saved, as the workshop does.
async function brewCopy(slug, name) {
  const row = srdRow(slug);
  const table = raceMechanicsOf({ ...row, source: "open5e" }, srdRow);
  const { data } = draftFromCatalog("race", { ...row, table });
  return brew(name, data);
}

// A species saved in the workshop, as the builder will read it.
async function brew(name, data) {
  world.signIn(world.owner);
  const response = await homebrew.POST(
    new Request("http://test/", { method: "POST", body: JSON.stringify({ kind: "race", name, data }) }),
  );
  const body = await response.json();
  assert.equal(response.status, 201, JSON.stringify(body));
  const id = `homebrew:${body.entry.id}`;
  const [option] = packRaceOptions([{ slug: id, name, documentSlug: "homebrew", document: "Homebrew", data: body.entry.data }], [id]);
  // The builder writes the species' traits onto the sheet by name.
  return { id, entryId: body.entry.id, data: body.entry.data, speed: option.speed, features: option.traitNames.map((trait) => ({ name: trait, source: "race" })) };
}

const smallkin = await brewCopy("lightfoot", "Smallkin");
const stonefolk = await brewCopy("hill-dwarf", "Stonefolk");
const plainsfolk = await brewCopy("human", "Plainsfolk");
const hellspawn = await brewCopy("tiefling", "Hellspawn");
const drakeborn = await brewCopy("dragonborn", "Drakeborn");

// A Half-Dragon of the DM's own: its own scores and a trait of its own, and
// two traits picked from the published ones in the species editor.
const published = publishedTraits(rows.map((row) => ({ name: row.name, traits: String(raceMechanicsOf({ ...row, source: "open5e" }, srdRow)?.traits ?? "") })));
let halfDragonTraits = "**_Scaled Hide._** Your scales turn the first blow of a fight.";
for (const name of ["Draconic Ancestry", "Breath Weapon", "Draconic Ancestry"]) {
  halfDragonTraits = withTrait(halfDragonTraits, published.find((trait) => trait.name === name));
}
// A species whose fire resistance was picked in the editor rather than
// named from memory.
const emberkin = await brew("Emberkin", {
  asi: [{ attributes: ["Charisma"], value: 2 }, { attributes: ["Dexterity"], value: 1 }],
  speed: { walk: 30 },
  size: "Medium",
  languages: ["Common"],
  traits: withTrait("**_Ember Blood._** Your veins run hot.", resistanceTrait("fire")),
});
const halfDragon = await brew("Half-Dragon", {
  asi: [{ attributes: ["Strength"], value: 2 }, { attributes: ["Constitution"], value: 1 }],
  speed: { walk: 30 },
  size: "Medium",
  languages: ["Common", "Draconic"],
  traits: halfDragonTraits,
});

const anchor = world.addHero({ class: "fighter", level: 5 });
const hero = world.addHero({ class: "fighter", level: 5 });
await kit.arena({ first: anchor.id });
kit.stand(hero.id, 1);

function become(species, { str = 14, equipment = [] } = {}) {
  return world.patch(hero.id, {
    race: species.id,
    speed: species.speed,
    features: species.features,
    abilities: { str, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    proficiencies: profs({ weapons: ["simple", "martial"], armor: ["light", "medium", "heavy"] }),
    equipment,
  });
}

await test("A workshop copy of the Halfling is Small: a heavy weapon swings at disadvantage, a light one does not.", async () => {
  become(smallkin, { equipment: [{ name: "Greataxe", qty: 1 }, { name: "Mace", qty: 1 }] });
  assert.equal(sizeForRace(world.sheet(hero.id).race), "Small");
  let swing = await kit.swing(hero.id, { weapon: "Greataxe" }, 15, 4, 6);
  assert.deepEqual(swing.d20s, [15, 4], "a Small copy swung a greataxe without disadvantage");
  swing = await kit.swing(hero.id, { weapon: "Mace" }, 15, 4);
  assert.deepEqual(swing.d20s, [15]);
  become(plainsfolk, { equipment: [{ name: "Greataxe", qty: 1 }] });
  swing = await kit.swing(hero.id, { weapon: "Greataxe" }, 15, 4);
  assert.deepEqual(swing.d20s, [15], "a Medium copy swung at disadvantage");
});

await test("Changing a workshop species' size in the workshop changes it at the table.", async () => {
  world.signIn(world.owner);
  const response = await homebrewEntry.PATCH(
    new Request("http://test/", { method: "PATCH", body: JSON.stringify({ data: { ...smallkin.data, size: "Medium" } }) }),
    { params: Promise.resolve({ id: smallkin.entryId }) },
  );
  assert.equal(response.status, 200, JSON.stringify(await response.json()));
  assert.equal(sizeForRace(smallkin.id), "Medium");
});

// Every door writes a species' walking speed onto the sheet (sheet-legality
// takes the race's), and its size and spells already follow an edit. Its
// speed did not: a DM who fixed a species' 25 feet to 35 left every hero
// already at the table at 25 until their next level.
await test("Changing a workshop species' speed in the workshop changes it for the heroes at the table.", async () => {
  const swiftkin = await brew("Swiftkin", { asi: [{ attributes: ["Dexterity"], value: 2 }], speed: { walk: 25 }, size: "Medium", languages: ["Common"], traits: "" });
  become(swiftkin);
  assert.equal(world.sheet(hero.id).speed, 25);
  world.signIn(world.owner);
  const response = await homebrewEntry.PATCH(
    new Request("http://test/", { method: "PATCH", body: JSON.stringify({ data: { ...swiftkin.data, speed: { walk: 35 } } }) }),
    { params: Promise.resolve({ id: swiftkin.entryId }) },
  );
  assert.equal(response.status, 200, JSON.stringify(await response.json()));
  assert.equal(world.sheet(hero.id).speed, 35);
  assert.equal(speedFor(world.sheet(hero.id)), 35);
});

await test("A workshop copy of the Dwarf keeps its speed in heavy armor too heavy for its Strength; a copy of the Human loses 10 feet.", async () => {
  const plate = [{ name: "Plate Armor", qty: 1, equipped: true }];
  const dwarf = become(stonefolk, { str: 10, equipment: plate });
  assert.equal(speedFor(dwarf), 25, "the dwarf copy was slowed by plate");
  const human = become(plainsfolk, { str: 10, equipment: plate });
  assert.equal(speedFor(human), 20);
});

await test("A workshop copy of the Dwarf has Dwarven Resilience: advantage on saves against poison.", async () => {
  const dwarf = become(stonefolk);
  assert.ok(traitSaveAdvantages(dwarf, "con", { against: "poisoned" }).length > 0);
});

await test("A workshop copy of the Hill Dwarf gains Dwarven Toughness's extra hit point with every level.", async () => {
  async function gained(species) {
    world.patch(anchor.id, { race: species.id, features: species.features, xp: 355000, currentHp: 40, maxHp: 40, abilities: { str: 14, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } });
    world.signIn(world.owner);
    const before = world.sheet(anchor.id).maxHp;
    const response = await sheetRoute.PATCH(
      new Request("http://test/", { method: "PATCH", body: JSON.stringify({ level: world.sheet(anchor.id).level + 1, levelUpClass: "fighter" }) }),
      { params: Promise.resolve({ campaignId: world.campaignId }) },
    );
    const body = await response.json();
    assert.equal(response.status, 200, body.error);
    return world.sheet(anchor.id).maxHp - before;
  }
  const human = await gained(plainsfolk);
  const dwarf = await gained(stonefolk);
  assert.equal(dwarf, human + 1, `the dwarf copy gained ${dwarf}, the human copy ${human}`);
});

await test("A workshop copy of the Tiefling knows thaumaturgy from its Infernal Legacy.", async () => {
  const tiefling = become(hellspawn);
  assert.deepEqual(innateCantripsFor(tiefling.race, 5), ["Thaumaturgy"]);
});

await test("A workshop copy of the Dragonborn takes a draconic ancestry.", async () => {
  const dragon = become(drakeborn);
  assert.equal(takesDraconicAncestry(dragon.race), true);
  assert.equal(takesDraconicAncestry(plainsfolk.id), false);
});

await test("A species of the DM's own that picks Draconic Ancestry and Breath Weapon from the published traits takes an ancestry and breathes (a Half-Dragon).", async () => {
  assert.equal(halfDragonTraits.match(/Draconic Ancestry\._\*\*/g)?.length, 1, "picking a held trait again wrote it twice");
  assert.match(halfDragonTraits, /^\*\*_Scaled Hide\._\*\*/, "the DM's own trait was lost");
  const dragon = become(halfDragon);
  assert.equal(takesDraconicAncestry(dragon.race), true, "the Half-Dragon asks for no ancestry");
  const counters = Object.keys(populateResources(halfDragon.features, 5, { con: 1 }));
  assert.ok(counters.includes("breath_weapon"), `no breath weapon among ${counters}`);
});

await test("A resistance picked in the species editor is resisted at the table.", async () => {
  assert.match(pcResistances(become(emberkin)), /\bfire\b/, "the Emberkin does not resist fire");
  assert.doesNotMatch(pcResistances(become(plainsfolk)), /\bfire\b/);
});

// The species editor offers a Vision field ("Darkvision 60 ft") and kept
// it, but only a pack row's vision was read, so a workshop species saw
// nothing in the dark.
await test("A workshop species' Vision is its sight on the board: darkvision, or another sense typed there.", async () => {
  const base = { asi: [], speed: { walk: 30 }, size: "Medium", languages: ["Common"], traits: "" };
  const owlkin = await brew("Owlkin", { ...base, vision: "Darkvision 60 ft" });
  const deepkin = await brew("Deepkin", { ...base, vision: "Superior darkvision 120 ft" });
  const moleborn = await brew("Moleborn", { ...base, vision: "Blindsight 30 ft" });
  assert.equal(sheetDarkvisionTiles(become(owlkin)), 12, "a workshop species with Darkvision 60 ft saw nothing in the dark");
  assert.equal(sheetDarkvisionTiles(become(deepkin)), 24);
  assert.equal(sheetSenses(become(moleborn)).blindsight, 6);
  assert.equal(sheetDarkvisionTiles(become(plainsfolk)), 0);
});

// "Add a published trait" writes a third-party trait's words under its name
// and says the engine runs it; only the name reached the sheet.
await test("A published trait added to a workshop species plays its words: Undead Resilience resists necrotic and poison, wards off disease and saves against charm.", async () => {
  const text = "You have resistance to necrotic damage and poison damage, you are immune to disease, and you have advantage on saving throws against being charmed or poisoned.";
  const ghoulkin = await brew("Ghoulkin", {
    asi: [{ attributes: ["Constitution"], value: 2 }],
    speed: { walk: 30 },
    size: "Medium",
    languages: ["Common"],
    traits: withTrait("**_Grave Hunger._** You crave the dark.", { name: "Undead Resilience", text }),
  });
  const sheet = become(ghoulkin);
  assert.match(pcResistances(sheet), /\bnecrotic\b/, "the trait resists no necrotic damage");
  assert.match(pcResistances(sheet), /\bpoison\b/);
  assert.ok(featureConditionImmunities(sheet).conditions.some((entry) => entry.condition === "diseased"), "the trait wards off no disease");
  assert.ok(traitSaveAdvantages(sheet, "wis", { against: "charmed" }).length > 0, "no advantage against being charmed");
  assert.ok(ghoulkin.features.some((feature) => feature.name === "Undead Resilience"), "the trait's own name is kept");
});

// Every paragraph's words were read for rules, so a GM's flavour granted
// them: the dwarves' poison immunity a people hated, a resistance only
// rumoured, the companions' advantage.
await test("A workshop species' words about others, hearsay or a denial grant nothing; its own trait's words still do.", async () => {
  const { workshopTraitNames } = await import("../src/lib/content/race-options.ts");
  const flavour = [
    "Your people hate the dwarves, who are immune to poison and have advantage on saving throws against being charmed.",
    "Some say you have resistance to fire damage, though the elders deny it.",
    "Your companions gain advantage on saving throws against poison when near you.",
    "You do not have resistance to cold damage.",
  ];
  for (const words of flavour) {
    assert.deepEqual(workshopTraitNames({ traits: `**_Old Grudges._** ${words}` }), ["Old Grudges"], words);
  }
  // "Add a published trait" writes the trait's words under its name.
  const resilience = { name: "Undead Resilience", text: "You have resistance to necrotic damage and poison damage, you are immune to disease, and you have advantage on saving throws against being charmed or poisoned." };
  const read = workshopTraitNames({ traits: withTrait("**_Old Grudges._** Your people hate the dwarves, who are immune to poison.", resilience) });
  for (const line of ["Necrotic Resistance", "Poison Resistance", "Disease Immunity"]) assert.ok(read.includes(line), `${line} missing from ${JSON.stringify(read)}`);
  assert.ok(read.some((line) => /advantage against charmed/.test(line)), JSON.stringify(read));
  // A leading phrase and the holder's own body are still the holder's.
  assert.ok(workshopTraitNames({ traits: "**_Ember Blood._** In addition, you have resistance to fire damage." }).includes("Fire Resistance"));
});

// A species had a walking speed field only; a flying, swimming or climbing
// speed came from trait wording the editor never showed or offered.
await test("A speed added in the species editor is the species' speed on the board: it flies, swims and climbs.", async () => {
  const { flyingSpeedOf, swimsFrom, climbsFrom } = await import("../src/lib/battlemap/types.ts");
  let traits = "**_Feathered._** Your people nest on cliffs.";
  assert.deepEqual(movesByTraits(traits), []);
  for (const mode of ["fly", "swim", "climb"]) traits = withTrait(traits, speedTrait(mode, 30));
  assert.deepEqual(movesByTraits(traits), ["fly", "swim", "climb"]);
  const skyfolk = await brew("Skyfolk", { asi: [{ attributes: ["Dexterity"], value: 2 }], speed: { walk: 30 }, size: "Medium", languages: ["Common"], traits });
  const sheet = become(skyfolk);
  assert.equal(flyingSpeedOf({ features: sheet.features, walkingFeet: 30 }), 30, "the Skyfolk does not fly");
  assert.equal(swimsFrom(undefined, sheet.features), true);
  assert.equal(climbsFrom(undefined, sheet.features), true);
});

// A feat's race prerequisite is met by the race and its subraces (SRD 5.1,
// legality/features.ts): a species started from a published race carries
// that race as its parent, so a copied Hill Dwarf is a dwarf and a copied
// Lightfoot a halfling; one written from nothing is neither. A species saved
// before the parent was kept has it from the source its copy recorded.
await test("A workshop species started from a published race is that race for a feat's prerequisite.", async () => {
  const { unmetPrerequisite } = await import("../src/lib/srd/legality/features.ts");
  const scores = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
  const meets = (species, prerequisite) => unmetPrerequisite(prerequisite, { abilities: scores, armor: [], casts: false, raceId: species.id, raceName: species.name ?? "" }) === null;
  assert.equal(stonefolk.data.parentRace, "hill-dwarf", "the copy keeps the race it was started from");
  const legacy = { ...stonefolk.data, copiedFrom: { name: "Hill Dwarf", source: "published", slug: "hill-dwarf" } };
  delete legacy.parentRace;
  const oldStonefolk = await brew("Old Stonefolk", legacy);
  assert.deepEqual(
    { stonefolk: meets(stonefolk, "Dwarf"), old: meets(oldStonefolk, "Dwarf"), smallkinHalfling: meets(smallkin, "Halfling"), smallkinDwarf: meets(smallkin, "Dwarf"), plainsfolk: meets(plainsfolk, "Dwarf") },
    { stonefolk: true, old: true, smallkinHalfling: true, smallkinDwarf: false, plainsfolk: false },
  );
});

// A species given the variant human's feat: the builder offers the feat
// picker, asks for the feat before it finishes, and the server keeps the
// feat. Only the variant human's own id counted before, so the picker never
// showed and a feat sent for the species was refused as one too many.
await test("A workshop species with the Feat trait starts with a feat of its player's choice, as the variant human does.", async () => {
  const { racialFeatCount } = await import("../src/lib/srd/race-id.ts");
  const human = { asi: [{ attributes: ["Strength"], value: 1 }, { attributes: ["Dexterity"], value: 1 }], speed: { walk: 30 }, size: "Medium", languages: ["Common"] };
  const gifted = await brew("Giftkin", { ...human, traits: "**_Feat._** You gain one feat of your choice." });
  const copied = await brew("Copykin", { ...human, traits: "One feat of your choice (pick it in the feats section)\nOne skill proficiency of your choice" });
  const feathered = await brew("Owlkin", { ...human, traits: "**_Silent Feathers._** You have proficiency in Stealth." });
  assert.deepEqual(
    { gifted: racialFeatCount(gifted.id), copied: racialFeatCount(copied.id), feathered: racialFeatCount(feathered.id), plainsfolk: racialFeatCount(plainsfolk.id) },
    { gifted: 1, copied: 1, feathered: 0, plainsfolk: 0 },
  );
  const builder = await openBuilder();
  const [race] = packRaceOptions([{ slug: gifted.id, name: "Giftkin", documentSlug: "homebrew", document: "Homebrew", data: gifted.data }], [gifted.id]);
  const fighter = { race, class: "fighter", background: "soldier", chosenSkills: ["acrobatics", "perception"], stylePicks: ["defense"] };
  assert.notEqual(builder.build(fighter).blocker, null, "the builder finished a Giftkin with no feat picked");
  const made = builder.build({ ...fighter, feats: ["Alert"] });
  assert.equal(made.blocker, null, made.blocker?.message);
  world.signIn(world.owner);
  const library = await world.route("characters");
  const response = await library.POST(new Request("http://test/", { method: "POST", body: JSON.stringify({ level: 1, sheet: { ...made.sheet, portrait: PORTRAIT } }) }));
  const body = await response.json();
  assert.equal(response.status, 201, JSON.stringify(body.problems ?? body.error));
  assert.deepEqual(body.character.sheet.feats, ["Alert"]);
});

await test("A content-pack species is the size its text says (Tome of Heroes' Derro: \"Your size is Small.\").", async () => {
  if (!world.hasPack) return;
  assert.equal(sizeForRace("derro"), "Small");
  assert.equal(sizeForRace("alseid"), "Medium");
});

finish();
