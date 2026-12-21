// A workshop feature's actions as the author composes them
// (src/lib/srd/feature-actions.ts): what a save keeps and refuses, the one
// spell block an action compiles to, the holder's numbers, and the lines
// "What the table resolves" shows. Pure: no database, no server.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { actionMech, actionNumbers, actionSpellData, ACTION_ALLY_CONDITIONS, ACTION_TRIGGERS } = await import("../src/lib/srd/feature-actions.ts");
const { checkFeatureAction, checkFeatureActions, readFeatureActions, actionDiceProblem } = await import("../src/lib/srd/feature-actions-check.ts");
const { describeAction, actionSummary } = await import("../src/lib/srd/feature-action-words.ts");
const { checkSpellMech } = await import("../src/lib/homebrew/spell-mech-schema.ts");
const { conditionEffectsFor } = await import("../src/lib/srd/condition-effects.ts");

const LASH = {
  name: "Searing Lash",
  activation: "bonus",
  cost: { kind: "use" },
  range: { kind: "feet", feet: 30 },
  target: { kind: "creature", count: 1 },
  steps: [
    { kind: "save", ability: "dex", dc: { from: "cha" }, onSuccess: "half" },
    { kind: "damage", dice: "2d6", type: "fire" },
    { kind: "condition", condition: "prone", rounds: 1 },
  ],
};
const BITE = {
  name: "Venom Bite",
  activation: "action",
  cost: { kind: "none" },
  range: { kind: "touch" },
  target: { kind: "creature", count: 1 },
  steps: [
    { kind: "attack", reach: "melee", style: "weapon", ability: "str", proficient: true },
    { kind: "damage", dice: "1d8", type: "piercing", addAbility: "str" },
    { kind: "condition", condition: "poisoned", rounds: 10, saveEnds: false },
    { kind: "move", direction: "pull", feet: 10 },
  ],
};
const MEND = {
  name: "Mending Word",
  activation: "bonus",
  cost: { kind: "slot", level: 1 },
  range: { kind: "feet", feet: 60 },
  target: { kind: "creature", count: 1 },
  steps: [{ kind: "heal", dice: "1d4", addAbility: "wis", perSlot: "1d4" }, { kind: "end_condition", conditions: ["poisoned"] }],
};

const failures = [];
const pending = [];
function test(name, body) {
  try {
    const ran = body();
    if (ran instanceof Promise) pending.push(ran.catch((error) => failures.push(`${name}\n  ${error.message}`)));
  } catch (error) {
    failures.push(`${name}\n  ${error.message}`);
  }
}

test("A save keeps every pick an action makes, and the block it compiles to is one the spell schema keeps whole.", () => {
  for (const action of [LASH, BITE, MEND]) {
    const checked = checkFeatureAction(action);
    assert.ok("ok" in checked, JSON.stringify(checked));
    const mech = actionMech(checked.ok);
    const kept = checkSpellMech(mech);
    assert.ok("mech" in kept, `${action.name}: ${JSON.stringify(kept)}`);
    assert.deepEqual(kept.mech, mech, `${action.name}'s block lost a field through the spell schema`);
  }
});

test("A save-for-half action with a condition plays as a save block; an attack with a pull as an attack block.", () => {
  const lash = actionMech(checkFeatureAction(LASH).ok);
  assert.deepEqual(
    [lash.resolution, lash.save, lash.halfOnSave, lash.dice?.base, lash.damageType, lash.condition?.name, lash.condition?.rounds],
    ["save", "dex", true, "2d6", "fire", "prone", 1],
  );
  const bite = actionMech(checkFeatureAction(BITE).ok);
  assert.deepEqual([bite.resolution, bite.attack, bite.dice?.base, bite.condition?.name, bite.riders?.pullFeet], ["attack", "melee", "1d8", "poisoned", 10]);
  const mend = actionMech(checkFeatureAction(MEND).ok);
  assert.deepEqual([mend.resolution, mend.dice?.base, mend.dice?.perSlotLevel, mend.dice?.baseLevel, mend.cures?.conditions, mend.healNoModifier], ["heal", "1d4", "1d4", 1, ["poisoned"], undefined]);
});

test("An area save is an area block; temporary hit points and a friendly condition are buffs; a summoning summons.", () => {
  const cone = actionMech(
    checkFeatureAction({ ...LASH, range: { kind: "self" }, target: { kind: "area", shape: "cone", feet: 15 }, steps: LASH.steps.slice(0, 2) }).ok,
  );
  assert.deepEqual([cone.area, cone.areaFeet, cone.areaShape], [true, 15, "cone"]);
  const ward = actionMech(checkFeatureAction({ name: "Ash Ward", activation: "reaction", trigger: "damaged", cost: { kind: "use" }, range: { kind: "self" }, target: { kind: "self" }, steps: [{ kind: "temp_hp", dice: "1d10" }] }).ok);
  assert.deepEqual([ward.resolution, ward.buff?.target, ward.buff?.tempHp?.dice], ["buff", "self", "1d10"]);
  const fade = actionMech(checkFeatureAction({ name: "Fade", activation: "bonus", cost: { kind: "use" }, range: { kind: "self" }, target: { kind: "self" }, steps: [{ kind: "condition", condition: "invisible", rounds: 10 }] }).ok);
  assert.deepEqual([fade.resolution, fade.buff?.condition, fade.buff?.rounds], ["buff", "invisible", 10]);
  const wolf = actionMech(checkFeatureAction({ name: "Call the Pack", activation: "action", cost: { kind: "use" }, range: { kind: "feet", feet: 30 }, target: { kind: "point" }, steps: [{ kind: "summon", creature: "Wolf", count: 2, rounds: 600 }] }).ok);
  assert.equal(wolf.resolution, "summon");
});

test("Damage the dice engine cannot roll is refused at save, as a workshop weapon's is.", () => {
  for (const dice of ["lots", "2d100", "1d20", "60d6", "0"]) {
    const checked = checkFeatureAction({ ...LASH, steps: [LASH.steps[0], { kind: "damage", dice, type: "fire" }] });
    assert.ok("error" in checked, `${dice} was kept`);
  }
  assert.equal(actionDiceProblem("2d6+3"), null);
  assert.equal(actionDiceProblem("40d6"), null);
});

test("Steps that make no one thing the engine resolves are refused in words that say why.", () => {
  const refuse = (patch, pattern) => {
    const checked = checkFeatureAction({ ...LASH, ...patch });
    assert.ok("error" in checked, `kept: ${JSON.stringify(patch)}`);
    assert.match(checked.error, pattern);
  };
  refuse({ steps: [] }, /does nothing yet/);
  refuse({ steps: [LASH.steps[1], LASH.steps[0]] }, /comes first/);
  refuse({ steps: [LASH.steps[0], BITE.steps[0]] }, /one roll/);
  refuse({ steps: [LASH.steps[0], { kind: "heal", dice: "1d8" }] }, /harms and helps/);
  refuse({ steps: [{ kind: "condition", condition: "stunned", rounds: 1 }] }, /fails a save or is hit/);
  refuse({ steps: [{ kind: "move", direction: "push", feet: 10 }] }, /push|pull/);
  refuse({ target: { kind: "self" } }, /targets its user/);
  refuse({ activation: "reaction" }, /pick what it answers/);
  refuse({ name: "" }, /needs a name/);
  refuse({ name: "Lash: Fire" }, /colon/);
  refuse({ target: { kind: "area", shape: "sphere", feet: 10 }, steps: [BITE.steps[0], BITE.steps[1]] }, /attacks one creature/);
  const twice = checkFeatureActions([LASH, { ...BITE, name: "searing lash" }]);
  assert.match(twice.error, /Two actions are named/);
});

test("A stored row that no longer checks is dropped whole by the reader, never half kept.", () => {
  assert.deepEqual(readFeatureActions([LASH, { ...BITE, steps: [{ kind: "damage", dice: "lots", type: "fire" }] }]).map((action) => action.name), ["Searing Lash"]);
  assert.deepEqual(readFeatureActions("nope"), []);
});

test("The holder's numbers: 8 + proficiency + the ability for a DC, the ability and proficiency for an attack, a fixed DC as written.", () => {
  const input = { abilityMods: { str: 3, dex: 2, con: 1, int: 0, wis: 2, cha: 4 }, proficiencyBonus: 3, spellSaveDc: 15, spellAttack: 7 };
  assert.deepEqual(actionNumbers(checkFeatureAction(LASH).ok, input).saveDc, 15);
  const bite = actionNumbers(checkFeatureAction(BITE).ok, input);
  assert.deepEqual([bite.attackBonus, bite.damageBonus], [6, 3]);
  const fixed = actionNumbers(checkFeatureAction({ ...LASH, steps: [{ ...LASH.steps[0], dc: { fixed: 13 } }, LASH.steps[1]] }).ok, input);
  assert.equal(fixed.saveDc, 13);
  const unskilled = actionNumbers(checkFeatureAction({ ...BITE, steps: [{ ...BITE.steps[0], proficient: false }, BITE.steps[1]] }).ok, input);
  assert.equal(unskilled.attackBonus, 3);
  const spell = actionNumbers(checkFeatureAction({ ...BITE, steps: [{ ...BITE.steps[0], ability: "spell", style: "spell" }, BITE.steps[1]] }).ok, input);
  assert.equal(spell.attackBonus, 7);
});

test("What the table resolves reads the block: the turn, the cost, the target and each step in order.", () => {
  const lines = describeAction(checkFeatureAction(LASH).ok, { numbers: { saveDc: 15 } });
  assert.deepEqual(lines, [
    "Takes a bonus action",
    "Spends one of the feature's uses",
    "One creature within 30 feet",
    "The target makes a Dexterity save, DC 15; half damage on a success",
    "Deals 2d6 fire damage",
    "Lays prone for a round",
    "On a failed save, the condition lands too.",
  ]);
  const workshop = describeAction(checkFeatureAction(BITE).ok);
  assert.ok(workshop.includes("Rolls a melee weapon attack with Strength, proficient"), workshop.join(" | "));
  assert.ok(workshop.includes("Deals 1d8 + Strength piercing damage"), workshop.join(" | "));
  assert.ok(workshop.includes("Pulls the target 10 feet closer"));
  assert.match(actionSummary(checkFeatureAction(LASH).ok, { saveDc: 15 }), /^Searing Lash: One creature within 30 feet; The target makes a Dexterity save, DC 15/);
});

test("Every reaction trigger and friendly condition is one the engine runs.", () => {
  for (const condition of ACTION_ALLY_CONDITIONS.filter((entry) => entry !== "invisible")) {
    assert.ok(conditionEffectsFor(condition), `${condition} has no engine row`);
  }
  for (const [id, trigger] of Object.entries(ACTION_TRIGGERS)) {
    assert.ok(trigger.on.kind, id);
  }
});

test("The action's spell row has no components, no school and no class, and casts in its activation's time.", () => {
  const data = actionSpellData(checkFeatureAction(LASH).ok, "words");
  assert.deepEqual([data.components, data.casting_time, data.range, data.featureAction], ["", "1 bonus action", "30 feet", true]);
});

test("In the browser, with no table of the workshop's uses, an action spending its feat's use finds the counter by its id's tag, and the feat's own uses card is left to the action.", async () => {
  const { actionPrice, countersSpentByActions } = await import("../src/lib/srd/action-cost.ts");
  const { workshopUseId } = await import("../src/lib/srd/workshop-uses.ts");
  const id = workshopUseId("Ember Adept", { count: 2, recharge: "short", action: "bonus", effect: { kind: "none" } });
  const sheet = { name: "Tamsin", resources: { [id]: { max: 2, used: 1 }, second_wind: { max: 1, used: 0 } }, equipment: [] };
  const held = { action: checkFeatureAction(LASH).ok, source: "Ember Adept", item: false, owner: { kind: "feat" } };
  assert.deepEqual(actionPrice(sheet, held), { kind: "counter", id, name: "Ember Adept", need: 1, left: 1, max: 2 });
  assert.deepEqual([...countersSpentByActions(sheet, [held])], [id]);
  assert.ok("error" in actionPrice(sheet, { ...held, source: "Ember Adepts" }), "another feature's name finds no counter");
});

await Promise.all(pending);
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("test-feature-actions: all passed");
