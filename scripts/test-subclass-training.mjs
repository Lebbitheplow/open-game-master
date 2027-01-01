// What a subclass trains its character in reaches the training the engines
// read (issue 251). A Life Domain cleric's sheet listed "Bonus Proficiency
// (heavy armor)" while proficiencies.armor had no heavy armor, so the chain
// mail its own kit offers counted as untrained and the cast guard refused
// every spell. The grants are applied where a character is made, edited,
// brought to a table, levelled and repaired at boot (src/lib/srd/
// subclass-training.ts).
import assert from "node:assert/strict";
import { hasPack } from "./lib/enforce-world.mjs";
import { openCreation, LEGAL_FIGHTER, PORTRAIT } from "./lib/enforce-creation.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-subclass-training");

const training = await import("../src/lib/srd/subclass-training.ts");
const srd = await import("../src/lib/srd/index.ts");
const features = await import("../src/lib/srd/features.ts");
const { wearsUntrainedArmor } = await import("../src/lib/srd/armor.ts");
const { casterStateProblem } = await import("../src/lib/dm/cast-rules.ts");
const { buildLevelUp } = await import("../src/lib/srd/level-up.ts");
const { keyedFeatChoices } = await import("../src/lib/schemas/sheet.ts");

await test("Every entry of the training table names a real feature of a real subclass.", () => {
  const missing = training.trainingTableKeys().filter((key) => {
    const [classId, subclass, feature] = key.split("|");
    return !features.classFeaturesFor(classId, subclass, 20).some((entry) => entry.name.toLowerCase() === feature);
  });
  assert.deepEqual(missing, []);
});

await test("The grants arrive at the class level their feature does, and only then.", () => {
  // The subclass's own: a ranger's Favored Enemy language is its class's.
  const at = (classId, subclass, level) => training.subclassGrants([{ id: classId, subclass, level }]).filter((grant) => grant.subclass);
  assert.deepEqual(at("cleric", "Life Domain", 1).map((grant) => grant.spec.armor), [["heavy"]]);
  assert.equal(at("bard", "College of Lore", 2).length, 0, "Lore's skills come at bard 3");
  assert.equal(at("bard", "College of Lore", 3)[0].spec.skills, 3);
  assert.equal(at("ranger", "Gloom Stalker", 6).length, 0, "Iron Mind comes at ranger 7");
  assert.deepEqual(at("ranger", "Gloom Stalker", 7)[0].saves, { save: "wis", otherwise: ["int", "cha"] });
  const knowledge = at("cleric", "Knowledge Domain", 1)[0].spec;
  assert.deepEqual([knowledge.skills, knowledge.languages, knowledge.pickedExpertise], [2, 2, true]);
  assert.deepEqual(knowledge.skillsFrom, ["arcana", "history", "nature", "religion"]);
  const hexblade = at("warlock", "The Hexblade", 1)[0].spec;
  assert.deepEqual([hexblade.armor, hexblade.fixedWeapons], [["medium", "shields"], ["martial"]]);
  assert.equal(at("cleric", "Light Domain", 20).length, 0, "a subclass with no training grants none");
  // The Knowledge Domain's ten minutes and the Phantom's "after each rest"
  // are not lasting training.
  assert.equal(at("rogue", "Phantom", 20).length, 0);
});

await test("A feature's text grants its training when the subclass is a pack's or a workshop's.", () => {
  const storm = training.trainingFromText("Bonus Proficiency", "When you choose this domain at 1st level, you gain proficiency with heavy armor as well as with martial weapons.");
  assert.deepEqual([storm.armor, storm.fixedWeapons], [["heavy"], ["martial"]]);
  const terse = training.trainingFromText("Bonus Proficiencies (Oath of Ash)", "Proficiency with medium armor, shields and martial weapons.");
  assert.deepEqual([terse.armor.sort(), terse.fixedWeapons], [["medium", "shields"], ["martial"]]);
  const tools = training.trainingFromText("Bonus Proficiencies", "At 3rd level, you gain proficiency with thieves' tools and mason's tools.");
  assert.deepEqual(tools.fixedTools.sort(), ["mason's tools", "thieves' tools"]);
  assert.equal(training.trainingFromText("Channel Divinity: Knowledge", "Gain proficiency with one skill or tool of your choice for 10 minutes."), null);
  assert.equal(training.trainingFromText("Divine Strike", "Once per turn a weapon hit deals an extra 1d8 damage."), null, "only features named for training");
});

if (hasPack) {
  await test("The content pack's archetypes grant their training (Storm Domain, Tunnel Watcher).", async () => {
    const { packSubclassExtras } = await import("../src/lib/content/archetype-tables.ts");
    const extras = packSubclassExtras();
    const storm = training.subclassGrants([{ id: "cleric", subclass: "Storm Domain", level: 1 }], extras);
    assert.ok(storm.some((grant) => grant.spec.armor.includes("heavy") && grant.spec.fixedWeapons.includes("martial")), JSON.stringify(storm.map((grant) => grant.name)));
    const watcher = training.subclassGrants([{ id: "fighter", subclass: "Tunnel Watcher", level: 3 }], extras);
    assert.ok(watcher.some((grant) => grant.spec.fixedTools.includes("mason's tools")), JSON.stringify(watcher.map((grant) => grant.name)));
  });
}

// The reporter's character: a level 1 human acolyte Life Domain cleric with
// the kit's chain mail, made in the library and brought to a table.
const creation = await openCreation();
const CLERIC = {
  ...LEGAL_FIGHTER,
  name: "Sister Ama",
  race: "human",
  class: "cleric",
  subclass: "Life Domain",
  background: "acolyte",
  abilities: { str: 15, dex: 11, con: 14, int: 9, wis: 16, cha: 13 },
  maxHp: 10,
  ac: 18,
  hitDice: { die: "d8", total: 1, spent: 0 },
  proficiencies: {
    saves: ["wis", "cha"],
    skills: ["insight", "religion", "history", "medicine"],
    expertise: [],
    languages: ["Common", "Elvish", "Dwarvish", "Celestial"],
    tools: [],
    armor: ["light", "medium", "shields"],
    weapons: ["simple"],
  },
  equipment: [
    { name: "Mace", qty: 1 },
    { name: "Chain Mail", qty: 1 },
    { name: "Shield", qty: 1 },
  ],
  features: [],
  kitChoices: { options: [0, 2, 0, 0, 0], picks: [] },
  spellcasting: { ability: "wis", slots: { 1: { max: 2, used: 0 } }, prepared: ["Bless", "Cure Wounds", "Healing Word", "Guiding Bolt"], known: [], cantrips: ["Sacred Flame", "Guidance", "Light"] },
  portrait: PORTRAIT,
};

await test("A Life Domain cleric made in the library holds heavy armor, and casts in the kit's chain mail.", async () => {
  const made = await creation.throughLibrary(CLERIC, 1);
  assert.equal(made.status, 201, made.error);
  assert.ok(made.character.sheet.proficiencies.armor.includes("heavy"), "the library copy has no heavy armor");
  assert.ok(made.sheet.proficiencies.armor.includes("heavy"), "the table copy has no heavy armor");
  assert.ok(made.sheet.features.some((feature) => feature.name === "Bonus Proficiency (heavy armor)"));
  assert.equal(wearsUntrainedArmor(made.sheet), false, "the chain mail reads as untrained armor");
  assert.equal(casterStateProblem(made.sheet), null, "the cast guard still refuses the cleric");
  // Every other grant stays: the class's, the background's, the race's.
  for (const armor of ["light", "medium", "shields"]) {
    assert.ok(made.sheet.proficiencies.armor.includes(armor), armor);
  }
  assert.deepEqual(made.sheet.proficiencies.weapons, ["simple"]);
});

await test("Without the domain the same chain mail is still untrained armor, and the guard still says so.", async () => {
  const made = await creation.throughLibrary({ ...CLERIC, subclass: "Light Domain", kitChoices: { options: [0, 0, 0, 0, 0], picks: [] }, equipment: [{ name: "Mace", qty: 1 }, { name: "Shield", qty: 1 }] }, 1);
  assert.equal(made.status, 201, made.error);
  assert.ok(!made.sheet.proficiencies.armor.includes("heavy"));
  const inMail = { ...made.sheet, equipment: [...made.sheet.equipment, { name: "Chain Mail", qty: 1, equipped: true }] };
  assert.equal(wearsUntrainedArmor(inMail), true);
  assert.match(casterStateProblem(inMail)?.error ?? "", /not trained in/);
});

// A level 3 bard, standard array, made at the table.
const BARD = {
  ...LEGAL_FIGHTER,
  name: "Wren",
  race: "human",
  class: "bard",
  subclass: "College of Lore",
  background: "entertainer",
  abilities: { str: 9, dex: 15, con: 14, int: 11, wis: 13, cha: 16 },
  maxHp: 8 + 2 + 2 * (5 + 2),
  ac: 13,
  hitDice: { die: "d8", total: 3, spent: 0 },
  proficiencies: {
    saves: ["dex", "cha"],
    skills: ["acrobatics", "performance", "deception", "persuasion", "insight"],
    expertise: ["performance", "persuasion"],
    languages: ["Common", "Elvish"],
    tools: ["disguise kit", "lute", "drum", "flute", "lyre"],
    armor: ["light"],
    weapons: ["simple", "hand crossbow", "longsword", "rapier", "shortsword"],
  },
  equipment: [],
  features: [],
  spellcasting: null,
};

await test("A Lore bard made at level 3 names its three skills, and the server holds it to them.", async () => {
  const library = creation.libraryRoute;
  creation.world.signIn(creation.player);
  const without = await creation.call(library, "POST", { level: 3, sheet: BARD });
  assert.equal(without.status, 400);
  assert.match(without.json.error, /Bonus Proficiencies \(Lore\): pick 3 skills/);
  const withPicks = await creation.call(library, "POST", {
    level: 3,
    sheet: { ...BARD, featChoices: { "bonus proficiencies (lore)": { skills: ["arcana", "history", "stealth"] } } },
  });
  assert.equal(withPicks.status, 201, withPicks.json.error);
  const skills = withPicks.json.character.sheet.proficiencies.skills;
  for (const skill of ["arcana", "history", "stealth"]) {
    assert.ok(skills.includes(skill), `${skill} missing from ${skills.join(", ")}`);
  }
});

// Level-up, through the builder every level goes through.
const { classGrantsFor } = await import("../src/lib/characters/catalog.ts");
const levelContext = async (extra = {}) => ({
  hpMethod: "average",
  multiclassAllowed: true,
  classOf: classGrantsFor,
  racialCantrips: 0,
  spellOf: () => null,
  featOf: () => null,
  subclassOffered: () => true,
  rollDie: () => 1,
  ...extra,
});

const bardAt2 = {
  id: "s1", campaignId: "c1", userId: "u1", name: "Wren", race: "human", class: "bard", subclass: "", level: 2, xp: 900,
  background: "entertainer", classes: [], abilities: { str: 9, dex: 15, con: 14, int: 11, wis: 13, cha: 16 },
  maxHp: 17, currentHp: 17, tempHp: 0, ac: 13, speed: 30, hitDice: { die: "d8", total: 2, spent: 0 }, hitDicePools: null,
  proficiencies: { saves: ["dex", "cha"], skills: ["acrobatics", "performance", "deception"], expertise: [], languages: ["Common"], tools: [], armor: ["light"], weapons: ["simple"] },
  equipment: [], gold: 0, feats: [], features: features.populateFeatures([], "bard", "", "human", 2), spellcasting: null, conditions: [], conditionMeta: {}, resources: {},
};
const levelRequest = (extra = {}) => ({ level: 3, subclass: "College of Lore", maxHp: 22, currentHp: 22, hitDice: { die: "d8", total: 3, spent: 0 }, ...extra });

await test("A bard who takes College of Lore at level 3 is asked for the three skills, and gets them.", async () => {
  const context = await levelContext();
  const refused = buildLevelUp(bardAt2, levelRequest(), context);
  assert.ok("error" in refused);
  assert.match(refused.error, /Bonus Proficiencies \(Lore\): pick 3 skills/);
  // And where the request names them, for an app that fills it in by key.
  assert.equal(refused.field, "featChoices.Bonus Proficiencies (Lore).skills");
  const taken = buildLevelUp(bardAt2, levelRequest({ featChoices: keyedFeatChoices({ "Bonus Proficiencies (Lore)": { skills: ["arcana", "history", "stealth"] } }) }), context);
  assert.ok(!("error" in taken), taken.error);
  for (const skill of ["arcana", "history", "stealth", "acrobatics"]) {
    assert.ok(taken.patch.proficiencies.skills.includes(skill), skill);
  }
});

await test("A companion levelling into College of Lore takes its skills on its own.", async () => {
  const taken = buildLevelUp(bardAt2, levelRequest(), await levelContext({ autoPicks: true }));
  assert.ok(!("error" in taken), taken.error);
  assert.equal(taken.patch.proficiencies.skills.length, bardAt2.proficiencies.skills.length + 3);
});

await test("A wizard multiclassing into a Life Domain cleric gains heavy armor with the domain.", async () => {
  const wizard = {
    ...bardAt2, class: "wizard", classes: [], level: 2, abilities: { str: 10, dex: 14, con: 14, int: 16, wis: 14, cha: 8 },
    proficiencies: { saves: ["int", "wis"], skills: ["arcana", "history"], expertise: [], languages: ["Common"], tools: [], armor: [], weapons: ["dagger", "dart", "sling", "quarterstaff", "light crossbow"] },
    features: features.populateFeatures([], "wizard", "", "human", 2),
  };
  const taken = buildLevelUp(wizard, { level: 3, levelUpClass: "cleric", subclass: "Life Domain", maxHp: 20, currentHp: 20, hitDice: wizard.hitDice }, await levelContext());
  assert.ok(!("error" in taken), taken.error);
  const held = taken.patch.proficiencies.armor.map((entry) => entry.replace(/ armor$/, ""));
  for (const armor of ["light", "medium", "shields", "heavy"]) {
    assert.ok(held.includes(armor), `${armor}: ${taken.patch.proficiencies.armor.join(", ")}`);
  }
});

await test("A Gloom Stalker reaching 7 gains Wisdom saves, or Intelligence or Charisma when Wisdom is held.", async () => {
  const ranger = {
    ...bardAt2, class: "ranger", subclass: "Gloom Stalker", level: 6, xp: 23000,
    proficiencies: { ...bardAt2.proficiencies, saves: ["str", "dex"] },
    features: features.populateFeatures([], "ranger", "Gloom Stalker", "human", 6),
  };
  const taken = buildLevelUp(ranger, { level: 7, maxHp: 60, currentHp: 60, hitDice: { die: "d10", total: 7, spent: 0 } }, await levelContext());
  assert.ok(!("error" in taken), taken.error);
  assert.ok(taken.patch.proficiencies.saves.includes("wis"));
  const wise = { ...ranger, proficiencies: { ...ranger.proficiencies, saves: ["str", "wis"] }, abilities: { ...ranger.abilities, int: 8, cha: 16 } };
  const instead = buildLevelUp(wise, { level: 7, maxHp: 60, currentHp: 60, hitDice: { die: "d10", total: 7, spent: 0 } }, await levelContext());
  assert.ok(!("error" in instead), instead.error);
  assert.ok(instead.patch.proficiencies.saves.includes("cha"), "the better of Intelligence and Charisma");
});

await test("A sheet stored before the fix gains its earned training, and keeps everything it held.", () => {
  const stored = {
    proficiencies: { saves: ["wis", "cha"], skills: ["insight"], expertise: [], languages: ["Common"], tools: ["herbalism kit"], armor: ["light", "medium", "shields"], weapons: ["simple", "Longsword"] },
  };
  const repaired = training.repairedTraining(stored, [{ id: "cleric", subclass: "Life Domain", level: 5 }]);
  assert.deepEqual(repaired.armor, ["light", "medium", "shields", "heavy"]);
  for (const kind of ["saves", "skills", "languages", "tools", "weapons"]) {
    assert.deepEqual(repaired[kind], stored.proficiencies[kind], kind);
  }
  assert.equal(training.repairedTraining({ proficiencies: repaired }, [{ id: "cleric", subclass: "Life Domain", level: 5 }]), null, "a repaired sheet is left alone");
  assert.equal(training.repairedTraining(stored, [{ id: "cleric", subclass: "Light Domain", level: 5 }]), null);
});

await test("The boot resync repairs a Life Domain cleric already in play, and a library character.", async () => {
  const world = creation.world;
  const hero = world.addHero({ name: "Old Cleric", class: "cleric", subclass: "Life Domain", level: 2 });
  const { getDatabase } = await import("../src/lib/db/core.ts");
  const { resyncSheets } = await import("../src/lib/db/sheet-resync.ts");
  const before = { saves: ["wis", "cha"], skills: [], expertise: [], languages: ["Common"], tools: [], armor: ["light", "medium", "shields"], weapons: ["simple"] };
  // A sheet from before the fix, as the database holds it.
  getDatabase().prepare(`UPDATE character_sheets SET proficiencies_json = ? WHERE id = ?`).run(JSON.stringify(before), hero.id);
  assert.ok(!world.sheet(hero.id).proficiencies.armor.includes("heavy"));
  const made = await creation.throughLibrary(CLERIC, 1);
  const row = getDatabase().prepare(`SELECT sheet_json FROM library_characters WHERE id = ?`).get(made.character.id);
  const stale = JSON.parse(row.sheet_json);
  stale.proficiencies.armor = ["light", "medium", "shields"];
  getDatabase().prepare(`UPDATE library_characters SET sheet_json = ? WHERE id = ?`).run(JSON.stringify(stale), made.character.id);
  resyncSheets(getDatabase());
  assert.deepEqual(world.sheet(hero.id).proficiencies.armor, ["light", "medium", "shields", "heavy"]);
  assert.deepEqual(world.sheet(hero.id).proficiencies.weapons, ["simple"], "nothing else changed");
  const repaired = JSON.parse(getDatabase().prepare(`SELECT sheet_json FROM library_characters WHERE id = ?`).get(made.character.id).sheet_json);
  assert.ok(repaired.proficiencies.armor.includes("heavy"), "the library character was not repaired");
});

// Arc run, F17: a cleric posted with subclass "life" (an alias the door takes)
// was granted the Life Domain's feature names and none of its training, so
// he could not cast in his own kit's chain mail. The features read the name
// loosely and the training table read the stored text. One name now: the
// table's own, stored at every door and read by both.
await test("A subclass by its alias or short name trains as its full name does.", () => {
  const armorOf = (classId, subclass, level = 1) => training.subclassGrants([{ id: classId, subclass, level }]).flatMap((grant) => grant.spec.armor);
  for (const spelling of ["Life Domain", "life", "Life", "life-domain", "LIFE DOMAIN"]) {
    assert.deepEqual(armorOf("cleric", spelling), ["heavy"], spelling);
  }
  assert.deepEqual(armorOf("bard", "valor", 3).sort(), ["medium", "shields"], "College of Valor by its short name");
  assert.equal(training.subclassGrants([{ id: "bard", subclass: "Lore", level: 3 }]).find((grant) => grant.subclass)?.spec.skills, 3);
  // The Tiger's two skills hang off the subclass by name too (mt-fb-training.ts).
  const tiger = training.subclassGrants([{ id: "barbarian", subclass: "totem warrior", level: 6 }], undefined, [{ name: "Aspect of the Beast (Tiger)" }]);
  assert.ok(tiger.some((grant) => grant.name === "Aspect of the Beast (Tiger)"), "the option's training is owed under the short name");
});

await test("The table's own name is the one name for a subclass; half a name names none.", () => {
  const name = features.canonicalSubclassName;
  assert.equal(name("cleric", "life"), "Life Domain");
  assert.equal(name("cleric", " Life Domain "), "Life Domain");
  assert.equal(name("wizard", "Evocation"), "School of Evocation");
  assert.equal(name("paladin", "devotion"), "Oath of Devotion");
  assert.equal(name("fighter", "purple dragon knight"), "Banneret", "an alias");
  assert.equal(name("paladin", "Oath"), "Oath", "part of a name is no subclass, and stays as written");
  assert.equal(name("fighter", "Master"), "Master");
  assert.equal(name("cleric", "Hearth Domain of my own"), "Hearth Domain of my own", "a name no table knows is kept");
  assert.equal(name("rogue", ""), "");
});

await test("A cleric posted as 'life' is stored as the Life Domain and holds its heavy armor, at the table and in the library.", async () => {
  const short = { ...CLERIC, name: "Tobin", subclass: "life" };
  const seated = await creation.atTable(short);
  assert.equal(seated.status, 201, seated.error);
  assert.equal(seated.sheet.subclass, "Life Domain");
  assert.ok(seated.sheet.proficiencies.armor.includes("heavy"), seated.sheet.proficiencies.armor.join(", "));
  assert.equal(casterStateProblem(seated.sheet), null, "he still cannot cast in his kit's chain mail");
  const made = await creation.throughLibrary(short, 1);
  assert.equal(made.status, 201, made.error);
  assert.equal(made.character.sheet.subclass, "Life Domain");
  assert.equal(made.character.subclass, "Life Domain");
  assert.equal(made.sheet.subclass, "Life Domain");
  assert.ok(made.sheet.proficiencies.armor.includes("heavy"));
});

await test("A subclass the lead writes on a sheet is stored by its full name and brings its training.", async () => {
  const world = creation.world;
  const { patchSheet } = await import("../src/lib/db/sheets.ts");
  const hero = world.addHero({ name: "Plain Cleric", class: "cleric", subclass: "", level: 1 });
  const { getDatabase } = await import("../src/lib/db/core.ts");
  const before = { saves: ["wis", "cha"], skills: [], expertise: [], languages: ["Common"], tools: [], armor: ["light", "medium", "shields"], weapons: ["simple"] };
  getDatabase().prepare(`UPDATE character_sheets SET proficiencies_json = ?, subclass = '' WHERE id = ?`).run(JSON.stringify(before), hero.id);
  const patched = patchSheet(hero.id, { subclass: "life" });
  assert.equal(patched.subclass, "Life Domain");
  assert.ok(patched.features.some((feature) => feature.name === "Bonus Proficiency (heavy armor)"));
  assert.deepEqual(patched.proficiencies.armor, ["light", "medium", "shields", "heavy"]);
  assert.deepEqual(patched.proficiencies.weapons, ["simple"], "nothing else changed");
  // A patch that names no subclass leaves the name alone.
  assert.equal(patchSheet(hero.id, { notes: "kept" }).subclass, "Life Domain");
});

await test("The boot resync gives a sheet stored under a short name its full name and its training.", async () => {
  const world = creation.world;
  const hero = world.addHero({ name: "Short Cleric", class: "cleric", subclass: "Life Domain", level: 2 });
  const { getDatabase } = await import("../src/lib/db/core.ts");
  const { resyncSheets } = await import("../src/lib/db/sheet-resync.ts");
  const before = { saves: ["wis", "cha"], skills: [], expertise: [], languages: ["Common"], tools: [], armor: ["light", "medium", "shields"], weapons: ["simple"] };
  // The run's row: the alias as typed, and no heavy armor.
  getDatabase().prepare(`UPDATE character_sheets SET proficiencies_json = ?, subclass = 'life' WHERE id = ?`).run(JSON.stringify(before), hero.id);
  const made = await creation.throughLibrary(CLERIC, 1);
  const row = getDatabase().prepare(`SELECT sheet_json FROM library_characters WHERE id = ?`).get(made.character.id);
  const stale = JSON.parse(row.sheet_json);
  stale.proficiencies.armor = ["light", "medium", "shields"];
  stale.subclass = "life";
  getDatabase().prepare(`UPDATE library_characters SET sheet_json = ?, subclass = 'life' WHERE id = ?`).run(JSON.stringify(stale), made.character.id);
  resyncSheets(getDatabase());
  assert.equal(world.sheet(hero.id).subclass, "Life Domain");
  assert.deepEqual(world.sheet(hero.id).proficiencies.armor, ["light", "medium", "shields", "heavy"]);
  const repaired = getDatabase().prepare(`SELECT subclass, sheet_json FROM library_characters WHERE id = ?`).get(made.character.id);
  assert.equal(repaired.subclass, "Life Domain");
  assert.equal(JSON.parse(repaired.sheet_json).subclass, "Life Domain");
  assert.ok(JSON.parse(repaired.sheet_json).proficiencies.armor.includes("heavy"), "the library character was not repaired");
});

await test("A level-up takes a subclass by its short name, and one that names the held subclass again is no second choice.", async () => {
  const taken = buildLevelUp(bardAt2, levelRequest({ subclass: "lore", featChoices: keyedFeatChoices({ "Bonus Proficiencies (Lore)": { skills: ["arcana", "history", "stealth"] } }) }), await levelContext({ subclassOffered: (classId, name) => name === "College of Lore" }));
  assert.ok(!("error" in taken), taken.error);
  assert.equal(taken.patch.subclass ?? taken.patch.classes?.[0]?.subclass, "College of Lore");
  const ranger = {
    ...bardAt2, class: "ranger", subclass: "Gloom Stalker", level: 6, xp: 23000,
    proficiencies: { ...bardAt2.proficiencies, saves: ["str", "dex"] },
    features: features.populateFeatures([], "ranger", "Gloom Stalker", "human", 6),
  };
  const again = buildLevelUp(ranger, { level: 7, subclass: "gloom-stalker", maxHp: 60, currentHp: 60, hitDice: { die: "d10", total: 7, spent: 0 } }, await levelContext());
  assert.ok(!("error" in again), again.error);
});

// The same split one field over: the door finds a class whatever its case,
// and the feature tables are keyed by the id.
await test("A hero posted under a class name in another case is stored under the class's id, with its class features.", async () => {
  const seated = await creation.atTable({ ...LEGAL_FIGHTER, name: "Capital", class: "Fighter" });
  assert.equal(seated.status, 201, seated.error);
  assert.equal(seated.sheet.class, "fighter");
  assert.ok(seated.sheet.features.some((feature) => feature.name === "Second Wind"), seated.sheet.features.map((feature) => feature.name).join(", "));
  const { patchSheet } = await import("../src/lib/db/sheets.ts");
  const hero = creation.world.addHero({ name: "Renamed", class: "fighter", level: 1 });
  const patched = patchSheet(hero.id, { class: "Fighter" });
  assert.equal(patched.class, "fighter");
  assert.ok(patched.features.some((feature) => feature.name === "Second Wind"), "a class written in another case took the class features off");
});

await test("A03 A subclass language given 'or another if you already know it' becomes a pick of another for a character who speaks it (Path of the Giant's Giant, a Drakewarden's Draconic).", async () => {
  const subclassesJson = (await import("../src/lib/srd/subclasses.json", { with: { type: "json" } })).default;
  const problems = [];
  let walked = 0;
  for (const [classId, entries] of Object.entries(subclassesJson.classes)) {
    for (const entry of entries) {
      for (const [level, rows] of Object.entries(entry.levels)) {
        for (const row of rows) {
          const named = /\b(?:learn|speak, read and write)\s+(?:to speak, read and write\s+)?([A-Z][a-z]+),? or another language if you already (?:know|speak) it/.exec(row.d);
          if (!named) continue;
          walked += 1;
          const grants = training.subclassGrants([{ id: classId, subclass: entry.name, level: Number(level) }]).filter((grant) => grant.name === row.n);
          const settled = training.grantsForHeldTraining(grants, { skills: [], languages: ["Common", named[1]] });
          const spec = settled[0]?.spec;
          if (!spec || spec.fixedLanguages.includes(named[1]) || spec.languages !== 1) {
            problems.push(`${entry.name}: ${row.n} gives ${named[1]} again to one who speaks it`);
          }
        }
      }
    }
  }
  assert.ok(walked >= 2, `only ${walked} such features were walked`);
  assert.deepEqual(problems, []);
});

// SRD 5.1, Backgrounds: a proficiency gained twice is a different one of the
// same kind instead. A Peace cleric whose class, background and race already
// gave Insight, Performance and Persuasion owed Implement of Peace's skill
// with nothing on its list left (the merged builder sweep found it on a pack
// species that trains Performance).
await test("A training pick whose whole list is held already is a pick of any skill.", () => {
  const grants = training.subclassGrants([{ id: "cleric", subclass: "Peace Domain", level: 1 }]).filter((grant) => grant.name === "Implement of Peace");
  assert.equal(grants.length, 1);
  const full = training.grantsForHeldTraining(grants, { skills: ["insight", "performance", "persuasion", "religion"] });
  assert.deepEqual(full[0].spec.skillsFrom, [], "every listed skill held: any skill");
  const open = training.grantsForHeldTraining(grants, { skills: ["insight", "religion"] });
  assert.deepEqual(open[0].spec.skillsFrom, ["insight", "performance", "persuasion"], "one still open: the list stands");
});

// Black Flag's Metallurgist (Juggernaut, Mechanist 11): "While wearing the
// armor from your Mystic Metal feature, you have proficiency in the Athletics
// skill." Athletics while the suit is on and not otherwise: the derived sheet
// adds the proficiency only in it and lists the training as conditional, and
// it never lands in proficiencies.skills, where it would hold out of armor.
await test("The Metallurgist's Athletics holds while its armor is worn, and only then.", () => {
  const { computeSheetDerived, proficiencyBonus } = srd;
  const sheet = (equipped, transmuted = "Mystic Metal") => ({
    class: "mechanist",
    subclass: "Metallurgist",
    level: 11,
    abilities: { str: 16, dex: 12, con: 14, int: 16, wis: 10, cha: 10 },
    proficiencies: { saves: [], skills: [], expertise: [], languages: [], tools: [], armor: ["light", "medium", "heavy"], weapons: [] },
    features: [{ name: "Juggernaut", source: "class", classId: "mechanist" }],
    equipment: [{ name: "Chain Mail", qty: 1, equipped, ...(transmuted ? { transmuted } : {}) }],
    conditions: [],
  });
  const worn = computeSheetDerived(sheet(true));
  const bare = computeSheetDerived(sheet(false));
  assert.equal(worn.skills.athletics, 3 + proficiencyBonus(11), "in the suit: Strength and proficiency");
  assert.equal(bare.skills.athletics, 3, "out of it: Strength alone");
  const listed = (derived) => (derived.conditionalTraining ?? []).map((entry) => `${entry.skill}:${entry.by}:${entry.active}`);
  assert.deepEqual(listed(worn), ["athletics:Juggernaut:true"]);
  assert.deepEqual(listed(bare), ["athletics:Juggernaut:false"], "the sheet still lists the training, as conditional");
  assert.match(worn.conditionalTraining[0].while, /armor/i);
  const other = computeSheetDerived({ ...sheet(true), class: "fighter", features: [{ name: "Juggernaut", source: "class", classId: "fighter" }] });
  assert.equal(other.skills.athletics, 3, "another class's feature of the same name trains nothing");
  // "The armor from your Mystic Metal feature": a suit never transformed is
  // not it, worn or not.
  assert.equal(computeSheetDerived(sheet(true, null)).skills.athletics, 3, "an untransformed suit trains nothing");
});

// Mystic Metal is used on a suit (use_resource "Mystic Metal", an hour of
// focus outside a fight): that row carries the mark, a second use moves it,
// and Juggernaut reads the mark.
if (hasPack) {
  await test("Mystic Metal marks the suit it transforms, and Juggernaut reads that suit.", async () => {
    const { clauseRig, d20Faces } = await import("./lib/sweep-clauses-srd-rig.mjs");
    const t = await (await clauseRig()).table();
    const who = t.hero({
      class: "mechanist",
      subclass: "Metallurgist",
      level: 11,
      equipment: [{ name: "Chain Mail", qty: 1, equipped: true }, { name: "Scale Mail", qty: 1, equipped: false }],
      proficiencies: { saves: [], skills: [], expertise: [], languages: ["Common"], tools: [], armor: ["light", "medium", "heavy", "shields"], weapons: ["simple"] },
    });
    const marked = () => t.sheet(who).equipment.filter((item) => item.transmuted).map((item) => item.name);
    const athletics = () => t.derived(who).skills.athletics;
    assert.deepEqual(marked(), [], "no suit is transformed yet");
    assert.equal(athletics(), 3, "nothing applies before a suit is transformed");
    const out = await t.use(who, "Mystic Metal");
    assert.equal(out.ok, true, out.error);
    assert.deepEqual(marked(), ["Chain Mail"], "the suit worn is the one transformed");
    assert.equal(athletics(), 3 + srd.proficiencyBonus(11));
    const moved = await t.use(who, "Mystic Metal", { variant: "Scale Mail" });
    assert.equal(moved.ok, true, moved.error);
    assert.deepEqual(marked(), ["Scale Mail"], "a second use moves the transformation");
    assert.equal(athletics(), 3, "the chain mail worn is no longer the transformed suit");
    // Juggernaut's other half: advantage on a check to grapple or shove, and
    // on a weapon option's Strength check, in the transformed suit only.
    const d20s = async (equipment) => {
      t.patch(who, { equipment });
      const [foe] = await t.fight([who]);
      const grapple = await t.act(who, "grapple", { targetEnemyId: foe.id }, [12, 12, 5, 5]);
      assert.equal(grapple.ok, true, grapple.error);
      const check = t.lastRolls(6).find((roll) => /athletics to grapple/i.test(String(roll.detail ?? "")));
      const option = await t.roll(who, { kind: "ability_check", ability: "str", dc: 30, about: "weapon_option" }, [6, 6]);
      return { grapple: check ? d20Faces(check).length : "no roll", option: option.ok ? option.faces.length : option.error };
    };
    const suit = t.sheet(who).equipment;
    const inMystic = suit.map((item) => ({ ...item, equipped: item.name === "Scale Mail" }));
    const inPlain = suit.map((item) => ({ ...item, equipped: item.name === "Chain Mail" }));
    assert.deepEqual(await d20s(inMystic), { grapple: 2, option: 2 }, "in the mystic metal suit");
    assert.deepEqual(await d20s(inPlain), { grapple: 1, option: 1 }, "in another suit");
    await t.fight([who]);
    const busy = await t.use(who, "Mystic Metal", { variant: "Chain Mail" });
    assert.notEqual(busy.ok, true, "an hour of focus is not taken in a fight");
    assert.match(String(busy.error), /hour/);
    assert.deepEqual(marked(), ["Scale Mail"]);
  });
}

creation.world.close();
finish();
