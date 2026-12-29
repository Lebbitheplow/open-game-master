// Backlog F7: "Level up" on a library character opens a sheet of only what
// the new level brings (hit points, new features, the subclass when due,
// the improvement or feat, class picks, new spells), with Choose for me
// filling the empty picks, instead of the whole builder one level up
// (src/app/characters/builder/LevelUpSheet.tsx, levelUpSections.ts). The
// sheet runs on the builder's own state and saves the sheet the builder
// would, through the same PATCH and rules check an edit uses. The clicks
// are walked in scripts/browser/scenarios/33-library-level-up.mjs, and a
// character of several classes in 180-library-level-up-split.mjs (issue 1589).
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { levelProgressionRows } = await import("../src/app/characters/builder/levelProgression.ts");
const {
  levelUpSections, castingGrows, splitOwed, SHEET_TARGETS, levelledClassOf, subclassesDue, heldProgression,
} = await import("../src/app/characters/builder/levelUpSections.ts");
const { openedExtraClasses, openedImprovements } = await import("../src/app/characters/builder/multiclassBuild.ts");
const { builderProgressionInput } = await import("../src/app/characters/builder/LevelProgressionTable.tsx");
const { fillRound } = await import("../src/app/characters/builder/quickBuild.ts");
const { classAndSubclassWords } = await import("../src/lib/characters/class-words.ts");
const { callingWords, buildWords } = await import("../src/lib/sheet-words.ts");
const { translate } = await import("../src/lib/messages-logic.ts");
const { openBuilder } = await import("./lib/enforce-builder.mjs");
const en = (key, vars) => translate("en", key, vars);

// Windows CI checks out with CRLF.
const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const scores = { str: 16, dex: 12, con: 15, int: 10, wis: 14, cha: 9 };
function sections({ classId, subclass = "", storedSubclass = subclass, held, slots = [], owed = [], casts = false }) {
  const rows = levelProgressionRows({
    classId,
    subclass,
    level: held + 1,
    baseAbilities: scores,
    asiSlotLevels: slots,
    asiChoices: slots.map(() => null),
  });
  return levelUpSections({
    classId,
    subclass,
    storedSubclass,
    heldLevel: held,
    nextLevel: held + 1,
    asiSlotLevels: slots,
    casts,
    heldRow: rows[held - 1],
    nextRow: rows[held],
    owed: new Set(owed),
  });
}

await test("A fighter reaching 4 is asked for the improvement and nothing else", () => {
  assert.deepEqual(sections({ classId: "fighter", subclass: "Champion", held: 3, slots: [4], owed: ["asi"] }), {
    subclass: false,
    asi: true,
    classPicks: false,
    spells: false,
  });
});

await test("The improvement stays on the sheet once it is picked, so the choice can be changed", () => {
  assert.equal(sections({ classId: "fighter", subclass: "Champion", held: 3, slots: [4], owed: [] }).asi, true);
});

await test("A fighter reaching 3 chooses its subclass, and keeps the picker while choosing", () => {
  assert.equal(sections({ classId: "fighter", held: 2, owed: ["subclass"] }).subclass, true);
  assert.equal(sections({ classId: "fighter", subclass: "Champion", storedSubclass: "", held: 2 }).subclass, true);
  assert.equal(sections({ classId: "fighter", subclass: "Champion", held: 4 }).subclass, false, "a subclass held is not asked again");
});

await test("A level that adds a fighting style, or expertise, shows the class picks", () => {
  assert.equal(sections({ classId: "fighter", subclass: "Champion", held: 9 }).classPicks, true, "Champion's Additional Fighting Style at 10");
  assert.equal(sections({ classId: "rogue", held: 5 }).classPicks, true, "a rogue's second expertise at 6");
  assert.equal(sections({ classId: "rogue", held: 6 }).classPicks, false);
  assert.equal(sections({ classId: "warlock", held: 4, owed: ["options"] }).classPicks, true, "an invocation slot owed");
  // Read off the tables too, so the picker stays while the pick is made.
  assert.equal(sections({ classId: "warlock", held: 4 }).classPicks, true, "a warlock's third invocation at 5, already picked");
  assert.equal(sections({ classId: "sorcerer", held: 9 }).classPicks, true, "a sorcerer's third metamagic at 10, already picked");
  assert.equal(sections({ classId: "warlock", held: 5 }).classPicks, false, "no invocation at 6");
});

await test("The table reads a level with no spells yet as none, not as 0 spells known", () => {
  const rows = levelProgressionRows({ classId: "ranger", subclass: "", level: 2, baseAbilities: scores, asiSlotLevels: [], asiChoices: [] });
  assert.equal(rows[0].spells, null);
  assert.equal(rows[1].spells?.count, 2);
});

await test("A caster's spells show when the level changes what it holds, never for a level that changes nothing", () => {
  assert.equal(sections({ classId: "cleric", subclass: "Life Domain", held: 1, casts: true }).spells, true);
  assert.equal(sections({ classId: "wizard", held: 4, casts: true }).spells, true, "a wizard's book grows every level");
  assert.equal(sections({ classId: "fighter", subclass: "Champion", held: 3 }).spells, false);
  // A sorcerer 1 to 2 gains a spell known and slots.
  const rows = levelProgressionRows({ classId: "sorcerer", subclass: "", level: 2, baseAbilities: scores, asiSlotLevels: [], asiChoices: [] });
  assert.equal(castingGrows(rows[0], rows[1]), true);
  assert.equal(castingGrows(rows[1], rows[1]), false);
});

await test("The sheet keeps its own picks and sends the rest to the whole build", () => {
  const owed = [
    { target: "asi", label: "Ability score improvement", message: "Choose what your hero gains at level 4." },
    { target: "tools", label: "Tools", message: "Pick 1 more gaming set." },
  ];
  const split = splitOwed(owed);
  assert.deepEqual(split.here.map((pick) => pick.target), ["asi"]);
  assert.deepEqual(split.elsewhere.map((pick) => pick.target), ["tools"]);
  assert.deepEqual([...SHEET_TARGETS], ["subclass", "asi", "styles", "expertise", "options", "spells", "racialCantrip"]);
});

await test("Level up opens the sheet; Edit the whole build opens the full builder one level up", () => {
  const page = read("src/app/characters/[characterId]/edit/page.tsx");
  assert.ok(page.includes('const wholeBuild = search.get("whole") === "1";'));
  assert.ok(
    page.includes("const slimSheet = Boolean(nextLevel) && !wholeBuild;"),
    "the sheet opens for one class or several, and not when the whole build was asked for",
  );
  assert.ok(page.includes("<LevelUpSheet"));
  assert.ok(page.includes("`/characters/${characterId}/edit?levelUp=1&whole=1${chosen ? `&class=${encodeURIComponent(chosen)}` : \"\"}`"));
  assert.ok(page.includes("levelClass={nextLevel ? levelClass : undefined}"), "the whole build puts the level in the class chosen on the sheet");
  // Saved through the same handler, so the same PATCH and rules check.
  assert.match(page, /<LevelUpSheet[\s\S]*?onSubmit=\{\(result\) => void save\(result\)\}/);
  assert.match(page, /<CharacterBuilder[\s\S]*?startLevel=\{nextLevel \?\? undefined\}/, "the whole build still opens one level up");
});

await test("The sheet builds the result the builder would and fills only its own empty picks", () => {
  const sheet = read("src/app/characters/builder/LevelUpSheet.tsx");
  assert.ok(sheet.includes("useBuilderState({ initial, initialFeatDescs, initialLevel, startLevel: nextLevel, levelClass, races, classes, backgrounds, rowsLoaded: loaded })"));
  assert.ok(sheet.includes("const check = validateBuilder(t, input);"), "the save check speaks the reader's language");
  assert.ok(sheet.includes("onSubmit(buildBuilderResult(input));"));
  assert.ok(sheet.includes("fill.start({ only: targets });"), "Choose for me runs the builder's fill on the sheet's picks");
  assert.ok(sheet.includes('t("Choose for me")'));
  assert.ok(sheet.includes('t("Edit the whole build")'));
  assert.ok(sheet.includes("<LevelProgressionTable rows={rows}"), "the level table, current and next marked");
  assert.ok(sheet.includes("{ current: initialLevel, next: nextLevel }"));
});

// ---- a character with levels in more than one class (issue 1589) ----

await test("The character page offers Level up to a character of several classes too", () => {
  const page = read("src/app/characters/[characterId]/page.tsx");
  assert.ok(page.includes('character.level < 20 && (!isSplit({ classes: sheet?.classes }) || hostOffers(capabilities, "builderMulticlass"))'));
  assert.ok(page.includes("href={`/characters/${characterId}/edit?levelUp=1`}"));
  const sheet = read("src/app/characters/builder/LevelUpSheet.tsx");
  assert.ok(sheet.includes("<LevelUpClassPicker"), "the sheet asks which class takes the level");
  assert.ok(sheet.includes("key={levelClass}"), "another class starts the sheet again from the stored character");
});

const builder = await openBuilder();
const nameOfClass = (id) => builder.classes.find((entry) => entry.id === id)?.name ?? id;

// A stored split one level up in the class named, as the sheet opens it.
function levelled(stored, levelClass, fields = {}) {
  const level = stored.reduce((sum, entry) => sum + entry.level, 0) + 1;
  const extraClasses = openedExtraClasses({ classes: stored }, level, levelClass);
  const opened = [{ id: stored[0].id, level: level - extraClasses.reduce((sum, entry) => sum + entry.level, 0) }, ...extraClasses.map((entry) => ({ id: entry.classId, level: entry.level }))];
  const improvements = openedImprovements(stored, opened, fields.recorded ?? []);
  const built = builder.build({
    race: "human",
    background: "soldier",
    class: stored[0].id,
    subclass: stored[0].subclass ?? "",
    level,
    scores: { str: 15, dex: 14, con: 13, int: 13, wis: 13, cha: 13 },
    extraClasses,
    asiChoices: improvements.choices,
    asiTaken: improvements.takenInPlay,
    ...fields.state,
  });
  const { derived, state } = built;
  const at = levelledClassOf(stored, derived.classList);
  const input = builderProgressionInput(state, derived, builder.classes.find((entry) => entry.id === stored[0].id), { next: at.at });
  const rows = levelProgressionRows(input);
  const held = levelProgressionRows(heldProgression(input, stored, at.at));
  const show = levelUpSections({
    classId: at.classId,
    subclass: derived.classList[at.index].subclass,
    storedSubclass: stored[at.index].subclass ?? "",
    heldLevel: at.from,
    nextLevel: at.to,
    slotAt: at.at,
    asiSlotLevels: derived.asiSlotLevels,
    casts: derived.casterDesks.some((desk) => desk.casts),
    heldRow: held[level - 2],
    nextRow: rows[level - 1],
    owed: new Set(fields.owed ?? []),
  });
  return { ...built, at, rows, held, show, due: subclassesDue(stored, derived.classList) };
}

const entry = (id, level, subclass = "") => ({ id, level, subclass });

await test("The level goes to the class chosen, the first class when none is", () => {
  const stored = { classes: [entry("fighter", 1), entry("paladin", 1)] };
  const levels = (chosen) => openedExtraClasses(stored, 3, chosen).map((held) => [held.classId, held.level]);
  assert.deepEqual(levels("paladin"), [["paladin", 2]]);
  assert.deepEqual(levels("fighter"), [["paladin", 1]]);
  assert.deepEqual(levels(undefined), [["paladin", 1]]);
  assert.deepEqual(levels("wizard"), [["paladin", 1]], "a class the character does not hold takes nothing");
  // Three classes, the last one raised; and nothing gained moves nothing.
  const three = { classes: [entry("fighter", 3), entry("rogue", 2), entry("wizard", 1)] };
  assert.deepEqual(openedExtraClasses(three, 7, "wizard").map((held) => held.level), [2, 2]);
  assert.deepEqual(openedExtraClasses(three, 6, "wizard").map((held) => held.level), [2, 1]);
  assert.deepEqual(openedExtraClasses(three, 5, "wizard").map((held) => held.classId), ["rogue"], "a table below the level sheds the last class first");
  assert.deepEqual(openedExtraClasses({ classes: [] }, 4, "fighter"), []);
});

await test("Fighter 1 / Paladin 1 to 3: each class brings its own second level", () => {
  const stored = [entry("fighter", 1), entry("paladin", 1)];
  const fighter = levelled(stored, "fighter");
  assert.deepEqual(fighter.at, { index: 0, classId: "fighter", from: 1, to: 2, at: 2 });
  assert.ok(fighter.rows[1].features.some((name) => /Action Surge/.test(name)));
  assert.deepEqual(fighter.show, { subclass: false, asi: false, classPicks: false, spells: false });
  // The paladin's 2nd: a fighting style, a Divine Smite, and its first spells.
  const paladin = levelled(stored, "paladin");
  assert.deepEqual(paladin.at, { index: 1, classId: "paladin", from: 1, to: 2, at: 3 });
  assert.equal(paladin.rows[2].mark, "next");
  assert.equal(paladin.rows[2].classLabel, "Paladin 2");
  assert.equal(paladin.show.classPicks, true);
  assert.equal(paladin.show.spells, true);
  assert.equal(paladin.sheet.hitDice.total, 3);
  assert.deepEqual(paladin.sheet.classes.map((held) => [held.id, held.level]), [["fighter", 1], ["paladin", 2]]);
});

await test("A subclass is asked of the class whose own level reaches it, and stays while it is chosen", () => {
  const stored = [entry("fighter", 3, "Champion"), entry("rogue", 2)];
  assert.deepEqual(levelled(stored, "rogue").due, [1]);
  assert.deepEqual(levelled(stored, "fighter").due, []);
  // The character reaches 3; neither class does.
  assert.deepEqual(levelled([entry("fighter", 1), entry("rogue", 1)], "fighter").due, []);
});

await test("An improvement comes at the class's own 4th level, not the character's", () => {
  assert.equal(levelled([entry("fighter", 2), entry("rogue", 1)], "fighter").show.asi, false, "character level 4, fighter 3");
  const split = [entry("fighter", 3, "Champion"), entry("rogue", 4, "Thief")];
  const reached = levelled(split, "fighter");
  assert.equal(reached.show.asi, true);
  // The rogue's, taken in play, is not asked for again; the fighter's is.
  assert.deepEqual(reached.derived.asiSlotLevels, [4, 8]);
  assert.deepEqual(reached.derived.asiTakenInPlay, [false, true]);
  // Character level 8, and the rogue's 5th brings none.
  assert.deepEqual(levelled(split, "rogue").derived.asiTakenInPlay, [true]);
  assert.equal(levelled(split, "rogue").show.asi, false);
});

await test("Spells show when the class taking the level changes what the character casts", () => {
  const stored = [entry("cleric", 3, "Life Domain"), entry("wizard", 2, "School of Evocation")];
  assert.equal(levelled(stored, "cleric").show.spells, true);
  assert.equal(levelled(stored, "wizard").show.spells, true);
  assert.equal(levelled([entry("wizard", 3, "School of Evocation"), entry("fighter", 1)], "fighter").show.spells, false);
  assert.equal(levelled([entry("fighter", 1), entry("wizard", 1)], "wizard").show.spells, true);
  // A warlock's pact slots sit apart, and count.
  assert.equal(levelled([entry("fighter", 1), entry("warlock", 1, "The Fiend")], "warlock").show.spells, true);
});

await test("The bonus and the held row read the whole character, not the class's place in the list", () => {
  // Fighter 1 / rogue 3 to character level 5: the fighter's 2nd level sits on row 2.
  const { rows, held, at } = levelled([entry("fighter", 1), entry("rogue", 3, "Thief")], "fighter");
  assert.equal(at.at, 2);
  assert.equal(held.length, 4);
  assert.equal(held[3].proficiency, 2);
  assert.equal(rows[4].proficiency, 3);
});

await test("Choose for me picks an added class's subclass only where the sheet names it", () => {
  const { state, derived } = levelled([entry("fighter", 3, "Champion"), entry("rogue", 2)], "rogue");
  const context = {
    t: en,
    fields: state,
    derived,
    race: builder.races.find((row) => row.id === "human"),
    klass: builder.classes.find((row) => row.id === "fighter"),
    background: builder.backgrounds.find((row) => row.id === "soldier"),
    offered: { classes: builder.classes, races: builder.races, backgrounds: builder.backgrounds },
  };
  const named = fillRound({ ...context, only: [...SHEET_TARGETS, "multiclass"] });
  assert.equal(named.patch.extraClasses[0].classId, "rogue");
  assert.ok(named.patch.extraClasses[0].subclass, "a rogue's subclass");
  assert.ok(named.filled.some((pick) => pick.target === "multiclass" && pick.value === named.patch.extraClasses[0].subclass));
  assert.equal(fillRound({ ...context, only: [...SHEET_TARGETS] }).patch.extraClasses, undefined);
  assert.equal(fillRound(context).patch.extraClasses, undefined, "the whole build's fill leaves it to the player, as before");
});

await test("An added class's owed subclass is asked here, and its owed skill in the whole build", () => {
  const owed = [{ target: "multiclass", label: "Second class", message: "" }];
  assert.equal(splitOwed(owed, [...SHEET_TARGETS, "multiclass"]).here.length, 1);
  assert.equal(splitOwed(owed).elsewhere.length, 1);
});

await test("Each class is named with its own subclass", () => {
  const split = { class: "fighter", subclass: "Champion", level: 5, classes: [entry("fighter", 3, "Champion"), entry("rogue", 2)] };
  assert.equal(classAndSubclassWords(split, nameOfClass), "Fighter 3 (Champion) / Rogue 2");
  assert.equal(classAndSubclassWords({ ...split, classes: [entry("fighter", 3, "Champion"), entry("cleric", 2, "Life Domain")] }, nameOfClass), "Fighter 3 (Champion) / Cleric 2 (Life Domain)");
  const one = { class: "fighter", subclass: "Champion", level: 5, classes: [] };
  assert.equal(classAndSubclassWords(one, nameOfClass), "Fighter (Champion)");
  assert.equal(classAndSubclassWords({ ...one, subclass: "" }, nameOfClass), "Fighter");
  // The planners read a split's levels too, and one class as before.
  assert.equal(callingWords(split), "fighter 3 (Champion) / rogue 2");
  assert.equal(callingWords(one), "fighter (Champion)");
  assert.equal(buildWords(split), "fighter 3 (Champion) / rogue 2");
  assert.equal(buildWords(one), "Champion fighter");
});

console.log(`\n${passed} passed`);
