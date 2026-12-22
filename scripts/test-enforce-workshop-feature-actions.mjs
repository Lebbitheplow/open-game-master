// Workshop feature actions (research report "Feature actions composed from
// engine primitives"): an author gives a feat, a class or subclass feature,
// a species trait, an option pool's option or a magic item actions built from
// what the engine resolves for spells, and the table plays each through the
// spell tools by its name, with its own turn, cost and numbers
// (src/lib/srd/feature-actions.ts, src/lib/dm/feature-action-cast.ts).
// Before, a homebrew feature that did something was words for the GM, or one
// use with one effect (workshop-uses.ts).
//
//   - The workshop keeps an entry's actions as given, and refuses one the
//     table cannot run or would misread (dice it cannot roll, a spell's name).
//   - A save action rolls the target's save against 8 + proficiency + the
//     picked ability, halves on a success, lays its condition on a failure,
//     spends the feature's use and the bonus action it takes.
//   - An attack action rolls the picked ability and proficiency, adds the
//     ability to its damage and lays its condition and its pull on a hit,
//     the same on the player's own dice as on the app's.
//   - Only the feature's holders play it; a spent use refuses and spends nothing.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { call } from "./lib/enforce-campaign.mjs";

const { test, finish } = suite("test-enforce-workshop-feature-actions");
const world = await openWorld({ campaign: { maxPlayers: 16 }, gameSettings: { dicePolicy: "real_allowed" } });
const kit = await combatKit(world);
const homebrew = await world.route("homebrew");
const { setMemberRealDice } = await import("../src/lib/db/campaigns.ts");
const { listOpenPendingRolls } = await import("../src/lib/db/dm-turns.ts");
const submitRoute = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]");
const { heldFeatureActions } = await import("../src/lib/srd/workshop-actions.ts");
const { workshopUseId } = await import("../src/lib/srd/workshop-uses.ts");
const { forgetTableUses } = await import("../src/lib/db/table-uses.ts");

async function brew(kind, name, data) {
  world.signIn(world.owner);
  const response = await homebrew.POST(new Request("http://test/", { method: "POST", body: JSON.stringify({ kind, name, data }) }));
  const body = await response.json();
  forgetTableUses();
  return { status: response.status, body };
}

const USES = { count: 2, recharge: "short", action: "bonus", effect: { kind: "none" } };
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
    { kind: "condition", condition: "poisoned", rounds: 10 },
  ],
};

let feat;
await test("The workshop keeps a feat's actions as given, and refuses dice the table cannot roll and a spell's name.", async () => {
  const made = await brew("feat", "Ember Adept", { desc: "Fire answers you.", prerequisite: "", uses: USES, actions: [LASH, BITE] });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  feat = made.body.entry;
  assert.deepEqual(feat.data.actions.map((action) => action.name), ["Searing Lash", "Venom Bite"]);
  assert.deepEqual(feat.data.actions[0].steps[1], { kind: "damage", dice: "2d6", type: "fire" });
  const rolls = await brew("feat", "Bad Dice", { desc: "", prerequisite: "", actions: [{ ...LASH, steps: [LASH.steps[0], { kind: "damage", dice: "lots", type: "fire" }] }] });
  assert.equal(rolls.status, 400);
  assert.match(rolls.body.error, /not dice the table can roll/);
  const spell = await brew("feat", "Spell Thief", { desc: "", prerequisite: "", uses: USES, actions: [{ ...LASH, name: "Fireball" }] });
  assert.equal(spell.status, 400);
  assert.match(spell.body.error, /is a spell's name/);
  const unused = await brew("feat", "No Uses", { desc: "", prerequisite: "", actions: [LASH] });
  assert.equal(unused.status, 400);
  assert.match(unused.body.error, /spends a use of the feat, which has no limited uses/);
});

const hero = world.addHero({ class: "fighter", level: 5, maxHp: 44, abilities: { str: 16, dex: 14, cha: 16 }, proficiencies: TRAINED, feats: ["Ember Adept"] });
const stranger = world.addHero({ class: "fighter", level: 5, maxHp: 44, abilities: { str: 16 }, proficiencies: TRAINED });

await test("The feat's holder holds both actions and the feat's uses counter; another hero holds none.", () => {
  const sheet = world.sheet(hero.id);
  assert.deepEqual(heldFeatureActions(sheet).map((held) => held.action.name), ["Searing Lash", "Venom Bite"]);
  assert.deepEqual(sheet.resources[workshopUseId("Ember Adept", USES)], { max: 2, used: 0 });
  assert.deepEqual(heldFeatureActions(world.sheet(stranger.id)), []);
});

async function stage(attacker) {
  await kit.endFight();
  await kit.fight(1, { heroFaces: { [attacker.id]: 19, [attacker.id === hero.id ? stranger.id : hero.id]: 2 } });
  const [enemy] = world.enemies();
  kit.setEnemy(enemy.id, { maxHp: 200, currentHp: 200 });
  kit.place(attacker.id, 5, 5);
  kit.place(enemy.id, 5, 6);
  assert.equal(kit.current().characterId, attacker.id);
  return enemy;
}

await test("A save action: DC 8 + proficiency + Charisma, a failed save takes the dice and is knocked prone, and the use and the bonus action are spent.", async () => {
  const enemy = await stage(hero);
  world.dice(2, 3, 4);
  const out = await world.invoke("cast_at_enemy", { characterId: hero.id, targetEnemyId: enemy.id, spell: "Searing Lash" });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  assert.equal(out.result.dc, 14, JSON.stringify(out.result));
  const after = kit.enemy(enemy.id);
  assert.ok(after.currentHp < 200, `no damage: ${JSON.stringify(out.result)}`);
  assert.ok(after.conditions.includes("prone"), `not prone: ${after.conditions}`);
  assert.equal(world.sheet(hero.id).resources[workshopUseId("Ember Adept", USES)].used, 1);
  assert.equal(world.encounter().turnBudget.bonusUsed, true, "the bonus action was not spent");
  // The bonus action is gone: a second use this turn is refused, nothing spent.
  const again = await world.invoke("cast_at_enemy", { characterId: hero.id, targetEnemyId: enemy.id, spell: "Searing Lash" });
  assert.equal(again.ok, false);
  assert.equal(world.sheet(hero.id).resources[workshopUseId("Ember Adept", USES)].used, 1);
});

await test("A spent use refuses the action and spends nothing.", async () => {
  const enemy = await stage(hero);
  const id = workshopUseId("Ember Adept", USES);
  world.patch(hero.id, { resources: { ...world.sheet(hero.id).resources, [id]: { max: 2, used: 2 } } });
  const out = await world.invoke("cast_at_enemy", { characterId: hero.id, targetEnemyId: enemy.id, spell: "Searing Lash" });
  assert.equal(out.ok, false);
  assert.match(out.error, /0\/2 Ember Adept left/);
  assert.equal(kit.enemy(enemy.id).currentHp, 200);
  assert.equal(world.encounter().turnBudget?.bonusUsed ?? false, false, "the bonus action was spent on a refusal");
  world.patch(hero.id, { resources: { ...world.sheet(hero.id).resources, [id]: { max: 2, used: 0 } } });
});

await test("Only the feature's holder plays its action.", async () => {
  const enemy = await stage(stranger);
  const out = await world.invoke("cast_at_enemy", { characterId: stranger.id, targetEnemyId: enemy.id, spell: "Searing Lash" });
  assert.equal(out.ok, false);
  assert.equal(kit.enemy(enemy.id).currentHp, 200);
});

await test("An attack action rolls Strength and proficiency, adds Strength to its damage and poisons on a hit.", async () => {
  const enemy = await stage(hero);
  kit.setEnemy(enemy.id, { ac: 12 });
  const swing = await kit.swing(hero.id, enemy.id, [15, 5], { spell: "Venom Bite" });
  assert.equal(swing.ok, true, swing.error);
  assert.match(swing.toHit?.expression ?? "", /1d20\+6/, swing.toHit?.expression);
  assert.match(swing.damage?.expression ?? "", /1d8\+3/, swing.damage?.expression);
  assert.ok(kit.enemy(enemy.id).conditions.includes("poisoned"), `not poisoned: ${kit.enemy(enemy.id).conditions}`);
  assert.equal(world.encounter().turnBudget.actionUsed, true);
});

await test("On the player's own dice the attack action parks, and the entered dice land the same hit, damage and condition.", async () => {
  const enemy = await stage(hero);
  kit.setEnemy(enemy.id, { ac: 12 });
  setMemberRealDice(world.campaignId, hero.userId, true);
  try {
    const parked = await world.invoke("pc_attack", { characterId: hero.id, targetEnemyId: enemy.id, spell: "Venom Bite" });
    assert.equal(parked.ok, true, parked.error);
    const toHit = listOpenPendingRolls(world.campaignId).filter((entry) => entry.kind === "attack" && entry.userId === hero.userId).at(-1);
    assert.ok(toHit, "no attack roll is parked");
    assert.match(toHit.expression, /1d20\+6/);
    const hit = await call(submitRoute, "POST", { dice: [15] }, { campaignId: world.campaignId, pendingRollId: toHit.id });
    assert.equal(hit.status, 200, JSON.stringify(hit.json));
    const damage = listOpenPendingRolls(world.campaignId).filter((entry) => entry.kind === "damage" && entry.userId === hero.userId).at(-1);
    assert.ok(damage, "no damage roll is parked");
    assert.match(damage.expression, /1d8\+3/);
    const landed = await call(submitRoute, "POST", { dice: [5] }, { campaignId: world.campaignId, pendingRollId: damage.id });
    assert.equal(landed.status, 200, JSON.stringify(landed.json));
    assert.equal(kit.enemy(enemy.id).currentHp, 192);
    assert.ok(kit.enemy(enemy.id).conditions.includes("poisoned"));
  } finally {
    setMemberRealDice(world.campaignId, hero.userId, false);
  }
});

// ---- the Hand ----

const { actionCards } = await import("../src/lib/battlemap/hand-actions.ts");
const { featureCards } = await import("../src/lib/battlemap/hand-spells.ts");
const { directCardCall } = await import("../src/lib/dm/intent-logic.ts");
const { directContextFor } = await import("../src/lib/dm/direct-context.ts");
const { spellAuthorsFor } = await import("../src/lib/dm/spell-authors.ts");
const TURN = { myTurn: true, actionUsed: false, bonusUsed: false, reactionUsed: false, attacksMade: 0, table: null };

await test("Each action is a Hand card with the holder's numbers and its cost; the uses it spends are on the card, not a card of their own.", () => {
  const sheet = world.sheet(hero.id);
  const cards = actionCards(sheet, TURN);
  const lash = cards.find((card) => card.name === "Searing Lash");
  const bite = cards.find((card) => card.name === "Venom Bite");
  assert.ok(lash && bite, cards.map((card) => card.name).join(", "));
  assert.deepEqual([lash.cost, lash.save, lash.damage, lash.damageType, lash.resource, lash.target, lash.disabled], ["bonus", { ability: "DEX", dc: 14 }, "2d6", "fire", "Uses 2/2", "enemy", null]);
  assert.deepEqual([bite.cost, bite.toHit, bite.damage, bite.condition, bite.resource], ["action", 6, "1d8+3", "poisoned", "At will"]);
  assert.ok(lash.description.includes("The target makes a Dexterity save, DC 14; half damage on a success"), lash.description);
  const counter = workshopUseId("Ember Adept", USES);
  assert.equal(featureCards(sheet, TURN).some((card) => card.intent?.resourceId === counter), false, "the feat's uses were dealt as a card of their own");
  const spent = actionCards({ ...sheet, resources: { ...sheet.resources, [counter]: { max: 2, used: 2 } } }, TURN).find((card) => card.name === "Searing Lash");
  assert.equal(spent.spent, true);
  assert.match(spent.disabled, /0\/2 Ember Adept left/);
});

await test("Played from the Hand, the card is the spell tool its block names, aimed at the creature picked.", async () => {
  const enemy = await stage(hero);
  const authors = spellAuthorsFor(world.campaign());
  const lash = actionCards(world.sheet(hero.id), TURN).find((card) => card.name === "Searing Lash");
  const intent = { ...lash.intent, targetKind: "enemy", targetId: enemy.id, targetName: enemy.displayName };
  const call = directCardCall(intent, hero.id, directContextFor(world.campaignId, intent, authors, hero.id));
  assert.deepEqual(call, { name: "cast_at_enemy", args: { characterId: hero.id, targetEnemyId: enemy.id, spell: "Searing Lash" } });
  const bite = actionCards(world.sheet(hero.id), TURN).find((card) => card.name === "Venom Bite");
  const biteIntent = { ...bite.intent, targetKind: "enemy", targetId: enemy.id };
  assert.equal(directCardCall(biteIntent, hero.id, directContextFor(world.campaignId, biteIntent, authors, hero.id))?.name, "pc_attack");
});

// ---- a species trait's reaction ----

const SHELL_USES = { count: 1, recharge: "short", action: "reaction", effect: { kind: "none" } };
const SHELL = { name: "Cinder Shell", activation: "reaction", trigger: "damaged", cost: { kind: "use" }, range: { kind: "self" }, target: { kind: "self" }, steps: [{ kind: "temp_hp", dice: "1d10" }] };
let emberkin;
await test("A species trait's reaction is kept, and a reaction that summons is refused.", async () => {
  const made = await brew("race", "Emberkin", {
    asi: [{ attributes: ["Constitution"], value: 2 }],
    speed: { walk: 30 },
    size: "Medium",
    languages: ["Common"],
    traits: "**_Ember Skin._** Your skin flares when struck.",
    traitUses: [{ trait: "Ember Skin", ...SHELL_USES }],
    traitActions: [{ trait: "Ember Skin", actions: [SHELL] }],
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  emberkin = made.body.entry;
  assert.deepEqual(emberkin.data.traitActions, [{ trait: "Ember Skin", actions: [SHELL] }]);
  const area = await brew("race", "Bad Emberkin", { asi: [], speed: { walk: 30 }, size: "Medium", languages: ["Common"], traits: "**_Flare._** x", traitActions: [{ trait: "Flare", actions: [{ name: "Flare Call", activation: "reaction", trigger: "damaged", cost: { kind: "none" }, range: { kind: "feet", feet: 30 }, target: { kind: "point" }, steps: [{ kind: "summon", creature: "wolf", count: 1, rounds: 10 }] }] }] });
  assert.equal(area.status, 400);
  assert.match(area.body.error, /is a reaction: it answers on a creature, several creatures or an area/);
});

const { packRaceOptions } = await import("../src/lib/content/race-options.ts");
const kin = world.addHero({ class: "fighter", level: 5, maxHp: 44, abilities: { str: 14, con: 14 }, proficiencies: TRAINED });

await test("A reaction action is refused with nothing to answer, and taken when a creature has damaged its holder: the use and the reaction are spent and the temporary hit points land.", async () => {
  const raceId = `homebrew:${emberkin.id}`;
  const [option] = packRaceOptions([{ slug: raceId, name: "Emberkin", documentSlug: "homebrew", document: "Homebrew", data: emberkin.data }], [raceId]);
  world.patch(kin.id, { race: raceId, features: [...world.sheet(kin.id).features, ...option.traitNames.map((name) => ({ name, source: "race" }))] });
  const counter = workshopUseId("Ember Skin", SHELL_USES);
  assert.deepEqual(world.sheet(kin.id).resources[counter], { max: 1, used: 0 }, JSON.stringify(world.sheet(kin.id).resources));
  const enemy = await stage(hero);
  kit.place(kin.id, 5, 7);
  world.patch(kin.id, { ac: 10, acOverride: true, tempHp: 0 });
  const early = await world.invoke("use_reaction", { characterId: kin.id, feature: "Cinder Shell" });
  assert.equal(early.ok, false);
  assert.match(early.error, /damage a creature has just dealt them/);
  const asCast = await world.invoke("cast_buff", { characterId: kin.id, spell: "Cinder Shell", targetCharacterIds: [kin.id] });
  assert.equal(asCast.ok, false, "a reaction action was cast with no trigger");
  assert.match(asCast.error, /use_reaction/);
  kit.freshRound();
  world.dice(18, 4);
  const hit = await world.invoke("enemy_attack", { enemyId: enemy.id, targetCharacterId: kin.id });
  world.clearDice();
  assert.equal(hit.ok, true, hit.error);
  world.dice(7);
  const out = await world.invoke("use_reaction", { characterId: kin.id, feature: "Cinder Shell" });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  assert.equal(world.sheet(kin.id).tempHp, 7);
  assert.equal(world.sheet(kin.id).resources[counter].used, 1);
  assert.ok(world.encounter().reactionsUsed.includes(kin.id), "the reaction was not spent");
});

// ---- a class feature's area action, paid in points ----

const POOL = { count: 5, recharge: "long", action: "none", effect: { kind: "none" } };
const BURST = {
  name: "Cinder Burst",
  activation: "action",
  cost: { kind: "points", resource: workshopUseId("Ember Pool", POOL), amount: 2 },
  range: { kind: "self" },
  target: { kind: "area", shape: "cone", feet: 15 },
  steps: [{ kind: "save", ability: "dex", dc: { fixed: 13 }, onSuccess: "half" }, { kind: "damage", dice: "3d6", type: "fire" }],
};
let classId;
await test("A workshop class's area action spends points of another of its features and catches each creature in it.", async () => {
  const made = await brew("class", "Cinderwright", {
    desc: "",
    hitDie: 8,
    saves: ["dex", "con"],
    skillChoices: { count: 2, from: ["athletics", "nature", "perception"] },
    armor: ["light"],
    weapons: ["simple"],
    tools: [],
    casterType: "none",
    subclassLevel: 3,
    levels: { 1: [{ n: "Ember Pool", d: "Embers to spend.", uses: POOL }, { n: "Cinder Lore", d: "Fire leaps from you.", actions: [BURST] }] },
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const { workshopClassId } = await import("../src/lib/homebrew/class-data.ts");
  classId = workshopClassId(made.body.entry.id);
  const wright = world.addHero({ class: classId, level: 3, maxHp: 30, abilities: { dex: 14 }, proficiencies: TRAINED });
  await kit.endFight();
  await kit.fight(2, { heroFaces: { [wright.id]: 19, [hero.id]: 2, [stranger.id]: 2, [kin.id]: 2 } });
  const enemies = world.enemies();
  for (const enemy of enemies) kit.setEnemy(enemy.id, { maxHp: 100, currentHp: 100 });
  assert.equal(kit.current().characterId, wright.id);
  kit.place(wright.id, 5, 5);
  kit.place(enemies[0].id, 5, 6);
  kit.place(enemies[1].id, 5, 7);
  world.dice(4, 4, 4, 2, 2);
  const out = await world.invoke("aoe_damage", { casterCharacterId: wright.id, spell: "Cinder Burst", enemyIds: enemies.map((enemy) => enemy.id), towardX: 5, towardY: 8 });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  assert.ok(enemies.every((enemy) => kit.enemy(enemy.id).currentHp < 100), JSON.stringify(out.result));
  assert.equal(world.sheet(wright.id).resources[workshopUseId("Ember Pool", POOL)].used, 2);
});

// ---- an option pool's healing, an item's push, a summoning, a slot ----

await test("An option pool's option heals an ally it touches, adding the ability its author picked.", async () => {
  const pool = await brew("option_pool", "Ember Rites", {
    desc: "Rites of the coal.",
    noun: "Rite",
    options: [{ name: "Warm Hands", d: "You mend with heat.", actions: [{ name: "Mending Ember", activation: "action", cost: { kind: "none" }, range: { kind: "touch" }, target: { kind: "creature", count: 1 }, steps: [{ kind: "heal", dice: "1d8", addAbility: "wis" }] }] }],
  });
  assert.equal(pool.status, 201, JSON.stringify(pool.body));
  const { poolOptionFeatureName, readPoolDef } = await import("../src/lib/srd/workshop-pools.ts");
  const def = readPoolDef(pool.body.entry.id, pool.body.entry.name, pool.body.entry.data);
  const pick = poolOptionFeatureName(def, def.options[0]);
  const healer = world.addHero({ class: "fighter", level: 3, maxHp: 30, abilities: { wis: 16 }, proficiencies: TRAINED });
  world.patch(healer.id, { features: [...world.sheet(healer.id).features, { name: pick, source: "choice" }] });
  assert.deepEqual(heldFeatureActions(world.sheet(healer.id)).map((held) => held.action.name), ["Mending Ember"]);
  await kit.endFight();
  world.patch(stranger.id, { currentHp: 20 });
  world.dice(5);
  const out = await world.invoke("heal", { characterId: stranger.id, casterId: healer.id, spell: "Mending Ember" });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  assert.equal(world.sheet(stranger.id).currentHp, 28, "1d8 (5) + Wisdom (3)");
});

const GAUNTLET_ACTION = {
  name: "Thunder Clap",
  activation: "action",
  cost: { kind: "use" },
  range: { kind: "feet", feet: 30 },
  target: { kind: "creature", count: 1 },
  steps: [
    { kind: "save", ability: "con", dc: { fixed: 15 }, onSuccess: "half" },
    { kind: "damage", dice: "2d8", type: "thunder" },
    { kind: "move", direction: "push", feet: 10 },
  ],
};
await test("A magic item's action works while it is equipped and attuned, spends a charge and pushes on a failed save.", async () => {
  const made = await brew("item", "Thunder Gauntlet", { desc: "It booms.", itemKind: "magic_item", rarity: "rare", requiresAttunement: true, charges: { max: 3 }, actions: [GAUNTLET_ACTION] });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const noCharges = await brew("item", "Silent Gauntlet", { desc: "", itemKind: "magic_item", rarity: "rare", actions: [GAUNTLET_ACTION] });
  assert.equal(noCharges.status, 400);
  assert.match(noCharges.body.error, /spends a charge of the item, which has none/);
  const row = { name: "Thunder Gauntlet", qty: 1, slug: `homebrew:${made.body.entry.id}`, equipped: true };
  world.patch(stranger.id, { equipment: [...world.sheet(stranger.id).equipment, row] });
  assert.deepEqual(heldFeatureActions(world.sheet(stranger.id)).map((held) => held.action.name), [], "an item asking for attunement worked unattuned");
  world.patch(stranger.id, { equipment: world.sheet(stranger.id).equipment.map((entry) => (entry.name === "Thunder Gauntlet" ? { ...entry, attuned: true } : entry)) });
  assert.deepEqual(heldFeatureActions(world.sheet(stranger.id)).map((held) => held.action.name), ["Thunder Clap"]);
  const enemy = await stage(stranger);
  world.dice(2, 4, 4);
  const out = await world.invoke("cast_at_enemy", { characterId: stranger.id, targetEnemyId: enemy.id, spell: "Thunder Clap" });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  assert.equal(out.result.dc, 15);
  const gauntlet = world.sheet(stranger.id).equipment.find((entry) => entry.name === "Thunder Gauntlet");
  assert.equal(gauntlet.charges, 2, JSON.stringify(gauntlet));
  const token = kit.token(enemy.id);
  assert.equal(token.y, 8, `pushed to ${JSON.stringify(token)}`);
});

await test("An action that summons brings its bestiary creature, as many as it says.", async () => {
  const made = await brew("feat", "Packcaller", { desc: "Wolves answer.", prerequisite: "", uses: USES, actions: [{ name: "Call the Pack", activation: "action", cost: { kind: "use" }, range: { kind: "feet", feet: 30 }, target: { kind: "point" }, steps: [{ kind: "summon", creature: "wolf", count: 2, rounds: 100 }] }] });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.entry.data.actions[0].steps[0].creature, "Wolf", "the creature's name as the bestiary spells it");
  const bad = await brew("feat", "Dragoncaller", { desc: "", prerequisite: "", uses: USES, actions: [{ name: "Call the Dragon", activation: "action", cost: { kind: "use" }, range: { kind: "feet", feet: 30 }, target: { kind: "point" }, steps: [{ kind: "summon", creature: "Shadowfang Drake", count: 1, rounds: 100 }] }] });
  assert.equal(bad.status, 400);
  const caller = world.addHero({ class: "fighter", level: 3, maxHp: 30, proficiencies: TRAINED, feats: ["Packcaller"] });
  const enemy = await stage(caller);
  void enemy;
  const before = world.sheets().filter((sheet) => sheet.summon).length;
  const out = await world.invoke("cast_buff", { characterId: caller.id, spell: "Call the Pack", variant: "Wolf" });
  assert.equal(out.ok, true, out.error);
  const wolves = world.sheets().filter((sheet) => sheet.summon && /wolf/i.test(sheet.name));
  assert.equal(world.sheets().filter((sheet) => sheet.summon).length - before, 2, JSON.stringify(out.result));
  assert.equal(wolves.length, 2);
  assert.equal(world.sheet(caller.id).resources[workshopUseId("Packcaller", USES)].used, 1);
});

await test("An action that spends a spell slot spends the lowest it may, or the one named, and its dice grow with the slot.", async () => {
  const made = await brew("archetype", "Path of the Arc", { desc: "", classSlug: "fighter", levels: { 3: [{ n: "Arc Surge", d: "Lightning answers your slots.", actions: [{ name: "Arc Lash", activation: "action", cost: { kind: "slot", level: 1 }, range: { kind: "feet", feet: 60 }, target: { kind: "creature", count: 1 }, steps: [{ kind: "save", ability: "dex", dc: { from: "spell" }, onSuccess: "half" }, { kind: "damage", dice: "2d8", type: "lightning", perSlot: "1d8" }] }] }] } });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const knight = world.addHero({
    class: "fighter", subclass: "Path of the Arc", level: 3, maxHp: 30, abilities: { int: 16 }, proficiencies: TRAINED,
    spellcasting: { ability: "int", slots: { 1: { max: 2, used: 0 }, 2: { max: 1, used: 0 } }, prepared: [], known: [], cantrips: [] },
  });
  world.patch(knight.id, { features: [...world.sheet(knight.id).features, { name: "Arc Surge", source: "subclass" }] });
  assert.deepEqual(heldFeatureActions(world.sheet(knight.id)).map((held) => held.action.name), ["Arc Lash"]);
  const enemy = await stage(knight);
  world.dice(1, 1, 1, 1);
  const out = await world.invoke("cast_at_enemy", { characterId: knight.id, targetEnemyId: enemy.id, spell: "Arc Lash", level: 2 });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  assert.match(JSON.stringify(out.result), /3d8/, JSON.stringify(out.result));
  assert.equal(world.sheet(knight.id).spellcasting.slots["2"].used, 1);
  assert.equal(world.sheet(knight.id).spellcasting.slots["1"].used, 0);
});

// ---- the storyteller ----

await test("use_resource sent for an action, or for the uses its actions spend, names the spell tool that plays it and spends nothing.", async () => {
  const enemy = await stage(hero);
  void enemy;
  const byAction = await world.invoke("use_resource", { characterId: hero.id, resource: "Searing Lash" });
  assert.equal(byAction.ok, false);
  assert.match(byAction.error, /cast_at_enemy with spell "Searing Lash"/);
  const byFeature = await world.invoke("use_resource", { characterId: hero.id, resource: "Ember Adept" });
  assert.equal(byFeature.ok, false);
  assert.match(byFeature.error, /Searing Lash: cast_at_enemy/);
  assert.equal(world.sheet(hero.id).resources[workshopUseId("Ember Adept", USES)].used, 0);
});

await test("A companion who holds the feature plays its action as a hero does, through the same tool.", async () => {
  const pal = world.addHero({ class: "fighter", level: 5, maxHp: 44, abilities: { str: 16, cha: 16 }, proficiencies: TRAINED, feats: ["Ember Adept"] });
  const { markSheetAsCompanion } = await import("../src/lib/db/sheets.ts");
  markSheetAsCompanion(pal.id, "party", "steady");
  assert.equal(world.sheet(pal.id).isCompanion, true);
  const enemy = await stage(pal);
  world.dice(2, 3, 3);
  const out = await world.invoke("cast_at_enemy", { characterId: pal.id, targetEnemyId: enemy.id, spell: "Searing Lash" });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  assert.ok(kit.enemy(enemy.id).currentHp < 200);
});

world.close();
finish();
