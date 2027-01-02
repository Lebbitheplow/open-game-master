// The sheet explains its numbers, so they have to be the numbers the dice
// use: every skill, save and initiative of derivedAsRolled
// (src/lib/srd/derived-as-rolled.ts) is held to what the roll resolver adds
// for the same character, its working has to add up to it, and a filled
// diamond has to mean the proficiency bonus is in it. Swept over every
// authored feature and every item that rides a check, one at a time.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-sheet-numbers-as-rolled");
await openWorld();
const { derivedAsRolled } = await import("../src/lib/srd/derived-as-rolled.ts");
const { SRD_SKILLS } = await import("../src/lib/srd/index.ts");
const { resolveRollExpression } = await import("../src/lib/dm/rolls.ts");
const { AUTHORED_TABLE } = await import("../src/lib/srd/authored-effects.ts");
const { checkRidersNamed } = await import("../src/lib/srd/item-check-riders.ts");
const { default: magicItems } = await import("../src/lib/classes/magic-items.json", { with: { type: "json" } });

const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"];
const hero = {
  id: "hero", name: "Hero", race: "human", class: "fighter", level: 9, speed: 30,
  abilities: { str: 14, dex: 16, con: 12, int: 13, wis: 18, cha: 8 },
  proficiencies: {
    saves: ["str"], skills: ["arcana", "persuasion", "stealth"], expertise: ["stealth"],
    languages: [], tools: [], weapons: [], armor: ["light", "medium", "heavy", "shields"],
  },
  features: [], feats: [], equipment: [], conditions: [], conditionMeta: {}, resources: {},
  currentHp: 50, maxHp: 50, exhaustion: 0,
};
// The flat number a roll's expression adds, its dice left out.
const flatOf = (expression) =>
  [...expression.replace(/\d*d\d+[a-z0-9]*/g, "0").matchAll(/([+-]?)(\d+)/g)].reduce((total, [, sign, digits]) => total + (sign === "-" ? -1 : 1) * Number(digits), 0);
const sum = (parts) => parts.reduce((total, part) => total + part.value, 0);

// What is wrong with one character's numbers, each in a line.
function faults(sheet) {
  const out = [];
  const shown = derivedAsRolled(sheet);
  const held = (what, got, want) => got === want || out.push(`${what}: the sheet has ${got}, not ${want}`);
  const rolled = (what, args, number) => {
    const roll = resolveRollExpression({ characterId: sheet.id, ...args }, sheet);
    if (roll.expression) held(`${what} as rolled`, number, flatOf(roll.expression));
  };
  for (const { id } of SRD_SKILLS) {
    const parts = shown.parts.skills[id];
    held(`${id}'s working`, sum(parts), shown.skills[id]);
    held(`${id}'s diamond`, shown.skillProficiencies.includes(id), parts.some((part) => part.label === "proficiency" || part.label === "expertise" || part.label.endsWith("stat block")));
    rolled(id, { kind: "skill_check", skill: id }, shown.skills[id]);
  }
  for (const ability of ABILITIES) {
    const parts = shown.parts.saves[ability];
    held(`${ability} save's working`, sum(parts), shown.saves[ability]);
    held(`${ability} save's diamond`, shown.saveProficiencies.includes(ability), parts.some((part) => part.label === "proficiency"));
    rolled(`${ability} save`, { kind: "saving_throw", ability }, shown.saves[ability]);
  }
  held("initiative's working", sum(shown.parts.initiative), shown.initiative);
  rolled("initiative", { kind: "initiative" }, shown.initiative);
  held("passive Perception's working", sum(shown.parts.passivePerception), shown.passivePerception);
  return out;
}
const sound = (sheets) => {
  const wrong = sheets.flatMap(([label, sheet]) => faults({ ...hero, ...sheet }).map((line) => `${label}, ${line}`));
  assert.deepEqual(wrong, [], `${wrong.length} numbers differ`);
};

await test("every authored feature", () => {
  const rows = Object.entries(AUTHORED_TABLE);
  assert.ok(rows.length > 100, `${rows.length} features`);
  sound(rows.map(([key, row]) => {
    const [classId, name] = key.split("::");
    return [key, { class: classId, level: 20, subclass: row.subclass, classes: [{ id: classId, level: 20, subclass: row.subclass }], features: [{ name, source: "class", classId }] }];
  }));
});

const itemNames = magicItems.items.map((item) => item.name).concat("Stone of Good Luck (Luckstone)", "Gloves of Thievery", "Cloak of Elvenkind", "Eyes of the Eagle");
await test("every published item that rides a check, and the ones that ride saves", () => {
  const riding = itemNames.filter((name) => checkRidersNamed(name));
  assert.ok(riding.length > 20, `${riding.length} items`);
  sound([...riding, "Ring of Protection", "Cloak of Protection", "Headband of Intellect", "Gauntlets of Ogre Power", "Ioun Stone of Mastery"]
    .map((name) => [name, { equipment: [{ name, equipped: true, attuned: true, quantity: 1 }] }]));
});

const feature = (name, classId = "fighter") => ({ name, source: "class", classId });
const wolf = { kind: "wildshape", form: "Wolf", abilities: { str: 12, dex: 15, con: 12 }, skills: { perception: 11, stealth: 4 }, saves: ["dex"], beastHp: 11, beastMaxHp: 11 };
await test("half proficiency, expertise, lent training, forms, conditions and exhaustion", () => {
  sound([
    ["a plain sheet", {}],
    ["level 1", { level: 1 }],
    ["level 20", { level: 20 }],
    ["Jack of All Trades", { class: "bard", features: [feature("Jack of All Trades", "bard")] }],
    ["Remarkable Athlete", { features: [feature("Remarkable Athlete")] }],
    ["both halves", { features: [feature("Jack of All Trades", "bard"), feature("Remarkable Athlete")] }],
    ["Reliable Talent", { class: "rogue", level: 11, features: [feature("Reliable Talent", "rogue")] }],
    ["expertise in a skill the sheet does not list", { proficiencies: { ...hero.proficiencies, expertise: ["stealth", "nature", "thieves' tools"] } }],
    ["Beguiling Influence", { class: "warlock", features: [feature("Invocation: Beguiling Influence", "warlock")] }],
    ["Knowledge of the Ages", { conditions: ["knowledge of the ages (medicine)"] }],
    ["Diamond Soul", { class: "monk", level: 14, features: [feature("Diamond Soul", "monk")] }],
    ["Slippery Mind", { class: "rogue", level: 15, features: [feature("Slippery Mind", "rogue")] }],
    ["Forbidden Lore", { class: "occultist", features: [feature("Forbidden Lore", "occultist")] }],
    ["Forbidden Lore untrained", { class: "occultist", features: [feature("Forbidden Lore", "occultist")], proficiencies: { ...hero.proficiencies, skills: [] } }],
    ["Desperate Strength below half", { class: "survivor", currentHp: 10, features: [feature("Desperate Strength", "survivor")] }],
    ["Observant and Alert", { feats: ["Observant", "Alert"] }],
    ["Wild Shape", { class: "druid", wildShape: wolf }],
    ["Polymorph", { wildShape: { ...wolf, kind: "polymorph", cr: 0.25, abilities: { str: 12, dex: 15, con: 12, int: 3, wis: 12, cha: 6 } } }],
    ["poisoned, frightened and tired", { conditions: ["poisoned", "frightened"], exhaustion: 3 }],
    ["a skill of the table's own", { proficiencies: { ...hero.proficiencies, skills: ["arcana", "Starship Piloting"] } }],
    ["a workshop item's own bonuses", { equipment: [{ name: "Scout's Hood", equipped: true, attuned: true, quantity: 1, homebrewId: "x", gear: { checks: { bonus: 1, skillBonus: { perception: 2, stealth: -1 } } } }] }],
  ]);
});

await test("the diamonds: half is not proficient, and an item worn by nobody adds nothing", () => {
  const bard = derivedAsRolled({ ...hero, class: "bard", features: [feature("Jack of All Trades", "bard")] });
  assert.ok(!bard.skillProficiencies.includes("nature"));
  assert.equal(bard.skills.nature, 3);
  const lucky = (attuned) => derivedAsRolled({ ...hero, equipment: [{ name: "Stone of Good Luck (Luckstone)", attuned, quantity: 1 }] });
  assert.equal(lucky(true).skills.nature, 2);
  assert.deepEqual(lucky(true).parts.skills.nature.at(-1), { label: "magic items", value: 1 });
  assert.equal(lucky(true).passivePerception, lucky(false).passivePerception + 1);
  assert.equal(lucky(false).skills.nature, 1);
  // Advantage is no number on the skill, and 5 on the passive score.
  const eagle = derivedAsRolled({ ...hero, equipment: [{ name: "Eyes of the Eagle", equipped: true, attuned: true, quantity: 1 }] });
  assert.equal(eagle.skills.perception, 4);
  assert.equal(eagle.passivePerception, 19);
});

finish();
