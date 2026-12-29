// The Level Up add-on at a table (issue #1586), through the doors play uses:
// laid and eased on heroes and creatures, what the levels stop, rests, the
// way back from the dead and a doom's end; refused where the add-on is off;
// and the switch, which deletes nothing. Every check reads a stored row or a
// handler's refusal. Dice forced.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { combatKit } from "./lib/enforce-combat.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-level-up-addon");
const { RATTLED, DOOMED } = await import("../src/lib/srd/level-up-logic.ts");
const encounters = await import("../src/lib/db/encounters.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { settleDoom } = await import("../src/lib/dm/level-up-tracks.ts");
const { returnToLife } = await import("../src/lib/dm/heal-spell.ts");
const { renderVariantRules } = await import("../src/lib/dm/rules-logic.ts");

const world = await openWorld({ gameSettings: { levelUp: true }, campaign: { maxPlayers: 8, startingLevel: 11 } });
const plain = await openWorld();
const mage = {
  name: "Mira", class: "wizard", level: 11, maxHp: 60,
  abilities: { str: 10, dex: 14, con: 14, int: 18, wis: 12, cha: 10 },
  spellcasting: { ability: "int", spells: ["Fireball", "Hold Person"], cantrips: ["Fire Bolt"], slots: { 1: { max: 4, used: 0 }, 3: { max: 3, used: 0 } } },
};
const mira = world.addHero(mage);
const kara = world.addHero({ name: "Kara", class: "fighter", level: 5, maxHp: 50, abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 } });

const kit = await combatKit(world);
const lay = (who, condition, extra = {}) => world.invoke("set_condition", { ...who, condition, reason: "a hard road", ...extra });
const ease = (who, condition) => world.invoke("clear_condition", { ...who, condition, reason: "rested" });
const of = (id) => world.sheet(id).conditions;
const clean = (id) => world.patch(id, { conditions: [], conditionMeta: {}, exhaustion: 0 });
const storedOn = (id) => JSON.parse(getDatabase().prepare("SELECT conditions_json FROM character_sheets WHERE id = ?").get(id).conditions_json);

await test("each call adds one level, beside exhaustion and never into it", async () => {
  clean(kara.id);
  for (const level of [1, 2, 3]) {
    const out = await lay({ characterId: kara.id }, "fatigue");
    assert.equal(out.ok, true, out.error);
    assert.deepEqual(of(kara.id), [`fatigue ${level}`]);
  }
  const tired = await lay({ characterId: kara.id }, "exhaustion");
  assert.equal(tired.ok, true, tired.error);
  assert.equal(world.sheet(kara.id).exhaustion, 1);
  assert.deepEqual(of(kara.id), ["fatigue 3"], "exhaustion touched the fatigue");
  const better = await ease({ characterId: kara.id }, "fatigue");
  assert.equal(better.ok, true, better.error);
  assert.deepEqual(of(kara.id), ["fatigue 2"]);
});

await test("strife 5 brings a madness, fatigue 7 a doom with its hours", async () => {
  clean(kara.id);
  world.patch(kara.id, { conditions: ["strife 4"] });
  const mad = await lay({ characterId: kara.id }, "strife");
  assert.equal(mad.ok, true, mad.error);
  assert.ok(mad.result.madness, JSON.stringify(mad.result));
  clean(kara.id);
  world.patch(kara.id, { conditions: ["fatigue 6"] });
  const last = await lay({ characterId: kara.id }, "fatigue");
  assert.equal(last.ok, true, last.error);
  assert.deepEqual(of(kara.id), ["fatigue 7", DOOMED]);
  const { rounds } = world.sheet(kara.id).conditionMeta[DOOMED];
  assert.ok(rounds >= 2 * 600 && rounds <= 24 * 600, `${rounds} rounds is not 2d12 hours`);
});

await test("a doom that runs out kills", () => {
  settleDoom(world.campaign(), null, kara.id);
  assert.equal(world.sheet(kara.id).deathSaves?.dead, true);
  world.patch(kara.id, { currentHp: 50, deathSaves: null });
  clean(kara.id);
});

await test("a long rest eases each track by one", async () => {
  world.patch(kara.id, { conditions: ["fatigue 3", "strife 1"], exhaustion: 2 });
  const rest = await world.invoke("take_rest", { kind: "long" });
  assert.equal(rest.ok, true, rest.error);
  assert.deepEqual(of(kara.id), ["fatigue 2"]);
  assert.equal(world.sheet(kara.id).exhaustion, 1);
});

await test("the weary hold the march to what they can keep", async () => {
  clean(kara.id);
  world.patch(kara.id, { conditions: ["fatigue 4"] });
  const brisk = await world.invoke("travel", { hours: 2, pace: "normal" });
  assert.equal(brisk.ok, false, JSON.stringify(brisk.result));
  assert.match(brisk.error, /fatigue 4/);
  const slow = await world.invoke("travel", { hours: 2, pace: "slow" });
  assert.equal(slow.ok, true, slow.error);
  clean(kara.id);
});

await test("in a fight: no Dash, no leveled spell, one act a turn, and a creature's own levels", async () => {
  await world.beginFight([{ monster: "goblin", count: 1 }], { heroFaces: { [mira.id]: 20 } });
  const [goblin] = world.enemies();
  world.patch(mira.id, { conditions: ["fatigue 1"] });
  const dash = await world.invoke("take_action", { characterId: mira.id, action: "dash" });
  assert.equal(dash.ok, false, JSON.stringify(dash.result));
  assert.match(dash.error, /fatigue 1/);
  world.patch(mira.id, { conditions: ["strife 6"] });
  const big = await world.invoke("cast_at_enemy", { characterId: mira.id, targetEnemyId: goblin.id, spell: "Hold Person", level: 3 });
  assert.equal(big.ok, false, JSON.stringify(big.result));
  assert.match(big.error, /strife 6/);
  assert.equal(world.sheet(mira.id).spellcasting.slots["3"].used, 0, "the refused spell cost its slot");
  clean(mira.id);

  const set = await lay({ enemyId: goblin.id }, "fatigue 3");
  assert.equal(set.ok, true, set.error);
  assert.deepEqual(encounters.getEnemy(goblin.id).conditions, ["fatigue 3"]);
  const rattled = await lay({ enemyId: goblin.id }, "rattled");
  assert.equal(rattled.ok, true, rattled.error);
  assert.ok(encounters.getEnemy(goblin.id).conditions.includes(RATTLED));
});

await test("a block's failed save lays a level of strife here", async () => {
  const [goblin] = world.enemies();
  const dread = { name: "Dread Gaze", save: "wis", dc: 30, halfOnSave: false, strain: [{ name: "strife", levels: 1 }] };
  kit.setEnemy(goblin.id, { stats: { specials: [dread] }, conditions: [], conditionMeta: {} });
  clean(kara.id);
  const gaze = await world.invoke("cast_at_player", { casterEnemyId: goblin.id, enemyAbility: "Dread Gaze", characterId: kara.id });
  assert.equal(gaze.ok, true, gaze.error);
  assert.deepEqual(of(kara.id), ["strife 1"], JSON.stringify(gaze.result));
});

await test("the same dread as an area lays it on everyone it catches", async () => {
  clean(kara.id);
  kit.freshRound();
  const [goblin] = world.enemies();
  const wave = await world.invoke("aoe_damage", { casterEnemyId: goblin.id, enemyAbility: "Dread Gaze", characterIds: [kara.id, mira.id] });
  assert.equal(wave.ok, true, wave.error);
  assert.deepEqual([of(kara.id), of(mira.id)], [["strife 1"], ["strife 1"]], JSON.stringify(wave.result));
  clean(kara.id);
  clean(mira.id);
});

await test("the way back from the dead eases each track by one and ends the doom", () => {
  world.patch(kara.id, { currentHp: 0, conditions: ["fatigue 7", DOOMED, "strife 2"], conditionMeta: { [DOOMED]: { rounds: 600 } }, deathSaves: { successes: 0, failures: 3, stable: false, dead: true } });
  returnToLife(world.campaign(), null, world.sheet(kara.id), { hp: 1, ordeal: false, name: "Revivify", reason: "Revivify" });
  assert.deepEqual(of(kara.id), ["fatigue 6", "strife 1"]);
  world.patch(kara.id, { currentHp: 50 });
  clean(kara.id);
});

await test("strife 6 leaves a creature its cantrips", async () => {
  const [goblin] = world.enemies();
  kit.setEnemy(goblin.id, {
    stats: { spellcasting: { ability: "cha", dc: 15, attack: 7, casterLevel: 5, slots: { 3: 2 }, spells: [{ name: "Fireball", level: 3 }] } },
    conditions: ["strife 6", "fatigue 3"],
  });
  const cast = await world.invoke("cast_at_player", { casterEnemyId: goblin.id, spell: "Fireball", characterId: kara.id });
  assert.equal(cast.ok, false, JSON.stringify(cast.result));
  assert.match(cast.error, /strife 6/);
});

await test("off: refused with the reason, and a story word stays a story word", async () => {
  const hero = plain.addHero({ name: "Osk" });
  const no = await plain.invoke("set_condition", { characterId: hero.id, condition: "fatigue 2", reason: "x" });
  assert.equal(no.ok, false, JSON.stringify(no.result));
  const story = await plain.invoke("set_condition", { characterId: hero.id, condition: "rattled", reason: "x" });
  assert.equal(story.ok, true, story.error);
  assert.deepEqual(plain.sheet(hero.id).conditions, ["rattled"]);
});

await test("a deep fatigue halves the hit dice everywhere they are counted or spent", async () => {
  const { hitDiceLeft, hitDicePoolsLeft } = await import("../src/lib/srd/hit-dice-left.ts");
  const { defaultShortRestDice } = await import("../src/lib/dm/rest-logic.ts");
  const { hitDiceLine } = await import("../src/components/sheet/sheet-state.ts");
  world.patch(kara.id, { currentHp: 5, conditions: ["fatigue 5"], hitDice: { die: "d10", total: 5, spent: 2 } });
  const worn = world.sheet(kara.id);
  assert.equal(hitDiceLeft(worn), 0, "half of five is two, and two are spent");
  assert.equal(defaultShortRestDice(worn, 2), 0, "the rest plans dice that cannot be spent");
  assert.equal(hitDiceLine(worn), "0/5d10");
  const split = { conditions: ["fatigue 5"], hitDice: { die: "d10", total: 7, spent: 0 }, hitDicePools: [{ classId: "wizard", die: "d6", total: 5, spent: 0 }, { classId: "fighter", die: "d10", total: 2, spent: 0 }] };
  assert.deepEqual(hitDicePoolsLeft(split).map((row) => row.left), [1, 2], "the biggest dice first, three in all");
  assert.deepEqual(hitDicePoolsLeft({ ...split, conditions: [] }).map((row) => row.left), [5, 2]);
  world.patch(kara.id, { currentHp: 50, hitDice: { die: "d10", total: 5, spent: 0 } });
  clean(kara.id);
});

await test("strife 2 weighs on every save to keep concentration, not only a blow's", async () => {
  const { rollCharacterSave, rollEnemySave } = await import("../src/lib/dm/forced-save.ts");
  const { saveSaid } = await import("../src/lib/roll-parts.ts");
  const withDice = (faces, roll) => {
    world.clearDice();
    world.dice(...faces);
    const out = roll();
    world.clearDice();
    return out;
  };
  world.patch(mira.id, { conditions: ["strife 2"] });
  const save = (claim, purpose) => withDice([18, 3], () => rollCharacterSave(world.campaign(), null, world.sheet(mira.id), "con", 10, saveSaid("keep", null, { named: true }), undefined, null, claim, false, purpose ? { purpose } : {}));
  assert.equal(save(null, "concentration").success, false, "the lower die was not taken");
  assert.equal(save(null).success, true, "a save against anything else is no worse");
  assert.equal(save({ advantage: "advantage", reason: "War Caster" }, "concentration").success, true, "one of each is a single die");
  clean(mira.id);
  const [goblin] = world.enemies();
  kit.setEnemy(goblin.id, { conditions: ["strife 2"] });
  const foe = withDice([18, 1], () => rollEnemySave(world.campaignId, encounters.getEnemy(goblin.id), "con", 10, { record: { save: saveSaid("keep"), purpose: "concentration" } }));
  assert.equal(foe.success, false);
  kit.setEnemy(goblin.id, { conditions: [] });
});

await test("a creature's spell attack is the mind's, its blow the body's", async () => {
  const { castAbility } = await import("../src/lib/dm/spell-retort.ts");
  const { conditionRollRiders } = await import("../src/lib/srd/condition-effects.ts");
  const worse = (conditions, attack) => conditionRollRiders(conditions, "attack", castAbility(attack, { spellcasting: { ability: "wis" } })).advantageSources.includes("disadvantage");
  assert.equal(worse(["strife 4"], { spellAttack: true }), true);
  assert.equal(worse(["fatigue 4"], { spellAttack: true }), false);
  assert.equal(worse(["strife 4"], {}), false);
  assert.equal(worse(["fatigue 4"], {}), true);
});

// The first swing's ability was read for the whole routine, so a claw after a
// fire ray was swung at disadvantage by strife 4 and free of fatigue 4.
await test("a routine that mixes a blow and a spell attack weighs each by its own", async () => {
  const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
  const { enemyStrikesEnemy } = await import("../src/lib/dm/enemy-strike.ts");
  const routine = {
    attacks: [
      { name: "Fire Ray", toHit: 6, damage: "1d6", type: "fire", mode: "melee", reach: 5, spellAttack: true },
      { name: "Claw", toHit: 6, damage: "1d6", type: "slashing", mode: "melee", reach: 5 },
    ],
    attacksPerTurn: 2,
    routines: [[{ attack: "Fire Ray", count: 1 }, { attack: "Claw", count: 1 }]],
    traits: ["Multiattack: The goblin makes one attack with its fire ray and one with its claw."],
  };
  const den = await openWorld({ gameSettings: { levelUp: true } });
  const hero = den.addHero({ name: "Odo", class: "fighter", level: 5, maxHp: 200 });
  const dog = await den.invoke("summon_pet", { characterId: hero.id, kind: "other", form: "Mastiff", name: "Brute" });
  assert.equal(dog.ok, true, dog.error);
  const arena = await combatKit(den);
  await arena.fight(2);
  const [goblin, other] = den.enemies();
  arena.place(hero.id, 2, 2);
  arena.place(goblin.id, 3, 2);
  arena.place(other.id, 4, 2);
  const seen = new Set();
  const weighed = () => {
    const fresh = arena.lastRolls(40).filter((roll) => roll.kind === "attack" && !seen.has(roll.id));
    fresh.forEach((roll) => seen.add(roll.id));
    assert.equal(fresh.length, 2, "the routine did not make both its attacks");
    return fresh.filter((roll) => roll.expression.startsWith("2d20")).map((roll) => /Fire Ray|Claw/.exec(roll.detail)?.[0]);
  };
  for (const [condition, swing] of [["strife 4", "Fire Ray"], ["fatigue 4", "Claw"]]) {
    arena.setEnemy(goblin.id, { stats: { ...goblin.stats, ...routine }, conditions: [condition], conditionMeta: {} });
    arena.freshRound();
    const out = await den.invoke("enemy_attack", { enemyId: goblin.id, targetCharacterId: hero.id });
    assert.equal(out.ok, true, out.error);
    assert.deepEqual(weighed(), [swing], `${condition} at a hero`);
    arena.freshRound();
    const sheets = [den.sheet(hero.id)];
    enemyStrikesEnemy(den.campaign(), createDmTurn(den.campaignId, [], "ai"), arena.enemy(goblin.id), arena.enemy(other.id), { sheets, sheetsById: new Map([[hero.id, sheets[0]]]) });
    assert.deepEqual(weighed(), [swing], `${condition} at a creature`);
    arena.freshRound();
    den.patch(hero.id, { pets: den.sheet(hero.id).pets.map((pet) => ({ ...pet, hp: 90, maxHp: 90 })) });
    const bitten = await den.invoke("enemy_attack", { enemyId: goblin.id, targetCharacterId: hero.id, targetPet: "Brute" });
    assert.equal(bitten.ok, true, bitten.error);
    assert.deepEqual(weighed(), [swing], `${condition} at a pet`);
  }
});

await test("strife holds a turn to one act only while it stands", async () => {
  const { budgetFor, currentCombatantId } = await import("../src/lib/dm/turn-budget.ts");
  const { conditionTurnShape } = await import("../src/lib/srd/condition-effects.ts");
  const fight = { ...world.encounter(), orderReady: true };
  const place = fight.order.findIndex((_, turnIndex) => currentCombatantId({ ...fight, turnIndex }) === kara.id);
  const encounter = { ...fight, order: [fight.order[place]], turnIndex: 0, turnBudget: null };
  const strained = budgetFor(encounter, kara.id, 2, conditionTurnShape(["strife 3"]));
  assert.equal(strained.either, true);
  const later = { ...encounter, turnBudget: strained };
  assert.equal(budgetFor(later, kara.id, 2, conditionTurnShape([])).either, undefined, "the rest of the turn is still held");
  assert.equal(budgetFor(later, kara.id, 2).either, true, "a caller that read no conditions loses it");
});

await test("the switch: levels vanish and stop applying, outlive a write, and come back as they were", async () => {
  clean(kara.id);
  world.patch(kara.id, { conditions: ["fatigue 3", RATTLED], conditionMeta: { [RATTLED]: { rounds: 7 } } });
  const [goblin] = world.enemies();
  const foeBefore = encounters.getEnemy(goblin.id).conditions;
  world.signIn(world.owner);
  const settings = await world.route("campaigns/[campaignId]/settings");
  const flip = async (levelUp) => {
    const answer = await settings.PATCH(
      new Request("http://localhost/x", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ levelUp }) }),
      { params: Promise.resolve({ campaignId: world.campaignId }) },
    );
    assert.equal(answer.status, 200, JSON.stringify(await answer.clone().json()));
    assert.equal(world.campaign().gameSettings.levelUp, levelUp);
  };
  const rules = await world.route("campaigns/[campaignId]/rules");
  const told = await (await rules.GET(new Request("http://localhost/x"), { params: Promise.resolve({ campaignId: world.campaignId }) })).json();
  assert.equal(told.levelUpOffered, true);
  assert.deepEqual(told.levelUpHeld, [`Kara: fatigue 3, ${RATTLED}`]);

  clean(mira.id);
  await lay({ characterId: mira.id }, "fatigue");
  await lay({ characterId: mira.id }, "strife");

  await flip(false);
  assert.deepEqual(of(kara.id), []);
  assert.deepEqual(world.sheet(kara.id).conditionMeta, {});
  assert.deepEqual(encounters.getEnemy(goblin.id).conditions, []);
  assert.equal(renderVariantRules(world.campaign().gameSettings.variantRules, world.campaign().gameSettings.levelUp), "");
  // Play goes on and writes the row.
  const prone = await lay({ characterId: kara.id }, "prone");
  assert.equal(prone.ok, true, prone.error);
  await ease({ characterId: kara.id }, "prone");
  await lay({ enemyId: goblin.id }, "prone");
  assert.deepEqual(of(kara.id), []);
  assert.deepEqual(storedOn(kara.id), ["fatigue 3", RATTLED], "the levels left the row");
  // The way back is still there, content pack or none, and a table that never
  // had the add-on is offered it only by the pack's books.
  const offered = async (at) => {
    at.signIn(at.owner);
    const route = await at.route("campaigns/[campaignId]/rules");
    return (await (await route.GET(new Request("http://localhost/x"), { params: Promise.resolve({ campaignId: at.campaignId }) })).json()).levelUpOffered;
  };
  const { levelUpInstalled } = await import("../src/lib/content/levelup.ts");
  assert.equal(await offered(plain), levelUpInstalled());
  assert.equal(await offered(world), true, "the levels wait behind a switch nobody can see");
  world.signIn(world.owner);
  // A level taken back while the add-on is off is gone, not waiting; one the
  // undone change never touched still waits.
  const { listRecentAudit } = await import("../src/lib/db/sheet-audit.ts");
  const { revertAuditEntry } = await import("../src/lib/sheet-undo.ts");
  const laid = listRecentAudit(world.campaignId).find((entry) => entry.characterId === mira.id && entry.delta.condition === "strife 1" && !entry.revertedAt);
  assert.equal(revertAuditEntry(world.campaign(), laid).ok, true);
  assert.deepEqual(storedOn(mira.id), ["fatigue 1"], "the undone strife still waits on the row");
  // The creature leaves this fight and comes to the next one while it is off.
  const { arrivalsFor } = await import("../src/lib/dm/foe-return.ts");
  encounters.getEnemy(goblin.id);
  getDatabase().prepare("UPDATE encounter_enemies SET status = 'fled' WHERE id = ?").run(goblin.id);
  const { carries } = arrivalsFor(world.campaign(), [{ name: "Goblin", returning: goblin.id }], null);
  assert.deepEqual(carries[0].arrives.conditions.filter((name) => name !== "prone").sort(), [...foeBefore].sort(), "the creature's levels stayed on the old row");
  getDatabase().prepare("UPDATE encounter_enemies SET status = 'alive' WHERE id = ?").run(goblin.id);

  await flip(true);
  assert.deepEqual(of(kara.id), ["fatigue 3", RATTLED]);
  assert.deepEqual(world.sheet(kara.id).conditionMeta, { [RATTLED]: { rounds: 7 } });
  assert.deepEqual([...encounters.getEnemy(goblin.id).conditions].sort(), [...foeBefore, "prone"].sort());
});

finish();
world.close();
