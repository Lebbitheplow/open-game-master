// Workshop feature actions, the second round (src/lib/srd/feature-actions.ts):
// what the first left out, each held to the table.
//
//   - A summoning brings a creature from the workshop's own Bestiary, found
//     on the table's GMs' shelves, and is refused, spending nothing, where
//     none of them holds it.
//   - A strike with the weapon in hand is a weapon attack in every rule:
//     Sneak Attack rides a finesse weapon's, Divine Smite a melee one's, on
//     the app's dice and the player's own. A weapon attack at the action's own
//     numbers takes Divine Smite; a spell attack takes neither.
//   - A reaction lays its area where its trigger happened, or reaches the
//     creatures nearest the one it answers.
//   - A situational bonus on a sheet the storyteller plays: the engine
//     applies one it can read off the table, and the GM settles the rest
//     with one tap.
//   - A bestiary creature takes a workshop feature's actions as its own
//     attacks and actions, which the table plays as it plays any creature's.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { call } from "./lib/enforce-campaign.mjs";

const { test, finish } = suite("test-enforce-feature-action-reach");
const world = await openWorld({ campaign: { maxPlayers: 16 }, gameSettings: { dicePolicy: "real_allowed" } });
const kit = await combatKit(world);
const homebrew = await world.route("homebrew");
const afterRoute = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]/after-roll");
const submitRoute = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]");
const { setMemberRealDice } = await import("../src/lib/db/campaigns.ts");
const { markSheetAsCompanion } = await import("../src/lib/db/sheets.ts");
const { listOpenPendingRolls, getPendingRoll } = await import("../src/lib/db/dm-turns.ts");
const { workshopUseId } = await import("../src/lib/srd/workshop-uses.ts");
const { forgetTableUses } = await import("../src/lib/db/table-uses.ts");
const { createHomebrewMonster, deleteHomebrewMonster } = await import("../src/lib/bestiary/homebrew-monsters.ts");
const { draftFromCr } = await import("../src/lib/bestiary/monster-draft.ts");
const { describeAction } = await import("../src/lib/srd/feature-action-words.ts");
const { checkFeatureAction } = await import("../src/lib/srd/feature-actions-check.ts");

async function brew(kind, name, data) {
  world.signIn(world.owner);
  const response = await homebrew.POST(new Request("http://test/", { method: "POST", body: JSON.stringify({ kind, name, data }) }));
  const body = await response.json();
  forgetTableUses();
  return { status: response.status, body };
}

const USES = { count: 3, recharge: "short", action: "none", effect: { kind: "none" } };

async function stage(attacker, foes = 1) {
  await kit.endFight();
  await kit.fight(foes, { heroFaces: { [attacker.id]: 19 } });
  const enemies = world.enemies();
  for (const enemy of enemies) kit.setEnemy(enemy.id, { maxHp: 200, currentHp: 200, ac: 10 });
  kit.giveTurn(attacker.id);
  kit.place(attacker.id, 5, 5);
  enemies.forEach((enemy, index) => kit.place(enemy.id, 5 + index, 6));
  return enemies;
}

// ---- 1. a summoning of the workshop's own creature ----

await test("A summoning brings the author's own Bestiary creature with its block, and is refused, spending nothing, once no GM of the table holds it.", async () => {
  const hound = createHomebrewMonster(world.owner.id, { ...draftFromCr("Ashen Hound", 1), name: "Ashen Hound" }, "A hound of cinders.");
  const made = await brew("feat", "Ashcaller", { desc: "", prerequisite: "", uses: USES, actions: [{ name: "Call the Ash", activation: "action", cost: { kind: "use" }, range: { kind: "feet", feet: 30 }, target: { kind: "point" }, steps: [{ kind: "summon", creature: "ashen hound", count: 2, rounds: 100 }] }] });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.entry.data.actions[0].steps[0].creature, "Ashen Hound", "the creature's name as the author's Bestiary spells it");
  const unknown = await brew("feat", "Nobodycaller", { desc: "", prerequisite: "", uses: USES, actions: [{ name: "Call Nobody", activation: "action", cost: { kind: "use" }, range: { kind: "feet", feet: 30 }, target: { kind: "point" }, steps: [{ kind: "summon", creature: "Glass Wyrm", count: 1, rounds: 100 }] }] });
  assert.equal(unknown.status, 400);
  assert.match(unknown.body.error, /no creature in the bestiary or in your workshop's Bestiary/);
  const caller = world.addHero({ class: "fighter", level: 3, maxHp: 30, proficiencies: TRAINED, feats: ["Ashcaller"] });
  await stage(caller);
  const before = world.sheets().filter((sheet) => sheet.summon).length;
  const out = await world.invoke("cast_buff", { characterId: caller.id, spell: "Call the Ash", variant: "Ashen Hound" });
  assert.equal(out.ok, true, out.error);
  const hounds = world.sheets().filter((sheet) => sheet.summon && /Ashen Hound/.test(sheet.name));
  assert.equal(world.sheets().filter((sheet) => sheet.summon).length - before, 2, JSON.stringify(out.result));
  assert.equal(hounds[0].maxHp, hound.draft.stats.maxHp, "the hound did not arrive with its own block");
  const counter = workshopUseId("Ashcaller", USES);
  assert.equal(world.sheet(caller.id).resources[counter].used, 1);
  // Gone from every shelf of the table: the action is refused by name.
  deleteHomebrewMonster(world.owner.id, hound.id, { purge: true });
  forgetTableUses();
  await stage(caller);
  const gone = await world.invoke("cast_buff", { characterId: caller.id, spell: "Call the Ash", variant: "Ashen Hound" });
  assert.equal(gone.ok, false);
  assert.match(gone.error, /no bestiary of this table's GMs holds a creature of that name/);
  assert.equal(world.sheet(caller.id).resources[counter].used, 1, "a refused summoning spent a use");
});

// ---- 4. the weapon in hand: Sneak Attack and Divine Smite ----

const FLOURISH = {
  name: "Gale Flourish",
  activation: "action",
  cost: { kind: "use" },
  range: { kind: "touch" },
  target: { kind: "creature", count: 1 },
  steps: [{ kind: "attack", reach: "melee", style: "weapon", ability: "str", proficient: true, wielded: true }, { kind: "damage", dice: "1d4", type: "thunder" }],
};
const CLAW = { name: "Raking Claw", activation: "action", cost: { kind: "none" }, range: { kind: "touch" }, target: { kind: "creature", count: 1 }, steps: [{ kind: "attack", reach: "melee", style: "weapon", ability: "str", proficient: true }, { kind: "damage", dice: "1d6", type: "slashing", addAbility: "str" }] };
const BOLT = { name: "Ember Bolt", activation: "action", cost: { kind: "none" }, range: { kind: "feet", feet: 5 }, target: { kind: "creature", count: 1 }, steps: [{ kind: "attack", reach: "melee", style: "spell", ability: "cha", proficient: true }, { kind: "damage", dice: "1d10", type: "fire" }] };

await test("The preview says which of Sneak Attack and Divine Smite ride each kind of strike.", async () => {
  const made = await brew("feat", "Gale Blade", { desc: "", prerequisite: "", uses: USES, actions: [FLOURISH, CLAW, BOLT] });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const lines = (action) => describeAction(checkFeatureAction(action).ok).join(" | ");
  assert.match(lines(FLOURISH), /Strikes with its user's melee weapon.*Sneak Attack \(a finesse or ranged weapon\) and Divine Smite \(a melee hit\) ride it/);
  assert.match(lines(CLAW), /Divine Smite rides it; Sneak Attack does not/);
  assert.match(lines(BOLT), /A spell attack, not a weapon attack: Sneak Attack and Divine Smite do not ride it/);
});

const rogue = world.addHero({ class: "rogue", level: 3, maxHp: 24, abilities: { dex: 16, str: 10 }, proficiencies: TRAINED, feats: ["Gale Blade"], equipment: [{ name: "Rapier", qty: 1, equipped: true }] });
const buddy = world.addHero({ class: "fighter", level: 3, maxHp: 30, proficiencies: TRAINED });

await test("A strike with a rapier in hand rolls the rapier, adds the action's dice, and takes Sneak Attack with an ally beside the target.", async () => {
  const [enemy] = await stage(rogue);
  kit.place(buddy.id, 6, 7);
  const swing = await kit.swing(rogue.id, enemy.id, [15, 3, 2, 2, 2], { spell: "Gale Flourish" });
  assert.equal(swing.ok, true, swing.error);
  assert.match(swing.toHit?.expression ?? "", /1d20\+5/, swing.toHit?.expression);
  assert.match(swing.damage?.expression ?? "", /1d8\+3.*1d4.*2d6|1d8\+3.*2d6.*1d4/, swing.damage?.expression);
  assert.equal(world.sheet(rogue.id).resources[workshopUseId("Gale Blade", USES)].used, 1);
  assert.equal(world.encounter().turnBudget.actionUsed, true);
});

const paladin = world.addHero({
  class: "paladin", level: 5, maxHp: 44, abilities: { str: 16, cha: 14 }, proficiencies: TRAINED, feats: ["Gale Blade"],
  equipment: [{ name: "Longsword", qty: 1, equipped: true }],
  spellcasting: { ability: "cha", slots: { 1: { max: 4, used: 0 }, 2: { max: 2, used: 0 } }, prepared: [], known: [], cantrips: [] },
});

await test("Divine Smite rides a melee strike with the weapon in hand and a claw at the action's own numbers, and never a spell attack.", async () => {
  let [enemy] = await stage(paladin);
  const flourish = await kit.swing(paladin.id, enemy.id, [15, 3, 2, 4, 4], { spell: "Gale Flourish", smite: 1 });
  assert.equal(flourish.ok, true, flourish.error);
  assert.match(flourish.damage?.expression ?? "", /2d8/, flourish.damage?.expression);
  assert.equal(world.sheet(paladin.id).spellcasting.slots["1"].used, 1);
  [enemy] = await stage(paladin);
  const claw = await kit.swing(paladin.id, enemy.id, [15, 3, 4, 4], { spell: "Raking Claw", smite: 1 });
  assert.equal(claw.ok, true, claw.error);
  assert.match(claw.damage?.expression ?? "", /1d6\+3.*2d8/, claw.damage?.expression);
  [enemy] = await stage(paladin);
  const bolt = await world.invoke("pc_attack", { characterId: paladin.id, targetEnemyId: enemy.id, spell: "Ember Bolt", smite: 1 });
  assert.equal(bolt.ok, false);
  assert.match(bolt.error, /Divine Smite rides on a melee weapon attack/);
});

await test("On the player's own dice the strike parks, and the smite's dice ride the damage they enter.", async () => {
  const [enemy] = await stage(paladin);
  setMemberRealDice(world.campaignId, paladin.userId, true);
  try {
    const parked = await world.invoke("pc_attack", { characterId: paladin.id, targetEnemyId: enemy.id, spell: "Gale Flourish", smite: 1 });
    assert.equal(parked.ok, true, parked.error);
    const toHit = listOpenPendingRolls(world.campaignId).filter((entry) => entry.kind === "attack" && entry.userId === paladin.userId).at(-1);
    assert.ok(toHit, "no attack roll is parked");
    world.signIn({ id: paladin.userId });
    const hit = await call(submitRoute, "POST", { dice: [16] }, { campaignId: world.campaignId, pendingRollId: toHit.id });
    assert.equal(hit.status, 200, JSON.stringify(hit.json));
    const damage = listOpenPendingRolls(world.campaignId).filter((entry) => entry.kind === "damage" && entry.userId === paladin.userId).at(-1);
    assert.ok(damage, "no damage roll is parked");
    assert.match(damage.expression, /2d8/, damage.expression);
  } finally {
    setMemberRealDice(world.campaignId, paladin.userId, false);
  }
});

// ---- 3. a reaction's area and its several creatures ----

const FLARE = { name: "Cinder Flare", activation: "reaction", trigger: "damaged", cost: { kind: "none" }, range: { kind: "self" }, target: { kind: "area", shape: "sphere", feet: 10 }, steps: [{ kind: "save", ability: "dex", dc: { fixed: 13 }, onSuccess: "half" }, { kind: "damage", dice: "2d6", type: "fire" }] };
const LASHES = { name: "Twin Lashes", activation: "reaction", trigger: "damaged", cost: { kind: "none" }, range: { kind: "feet", feet: 30 }, target: { kind: "creature", count: 2 }, steps: [{ kind: "save", ability: "wis", dc: { fixed: 13 }, onSuccess: "none" }, { kind: "damage", dice: "1d6", type: "psychic" }] };

await test("A reaction may lay an area or reach several creatures; one laying its area on a creature its trigger does not name is refused.", async () => {
  const made = await brew("feat", "Cinder Heart", { desc: "", prerequisite: "", actions: [FLARE, LASHES] });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const lost = await brew("feat", "Lost Heart", { desc: "", prerequisite: "", actions: [{ ...FLARE, name: "Grave Flare", trigger: "death_near", range: { kind: "feet", feet: 30 } }] });
  assert.equal(lost.status, 400);
  assert.match(lost.body.error, /names none it could be laid on/);
});

const ember = world.addHero({ class: "fighter", level: 5, maxHp: 60, proficiencies: TRAINED, feats: ["Cinder Heart"] });

await test("Struck, the reaction's sphere catches each foe beside its user, on the save the area rolls.", async () => {
  const enemies = await stage(buddy, 2);
  kit.place(ember.id, 8, 8);
  kit.place(enemies[0].id, 8, 9);
  kit.place(enemies[1].id, 9, 8);
  world.patch(ember.id, { ac: 5, acOverride: true });
  kit.freshRound();
  world.dice(18, 3);
  const hit = await world.invoke("enemy_attack", { enemyId: enemies[0].id, targetCharacterId: ember.id });
  world.clearDice();
  assert.equal(hit.ok, true, hit.error);
  world.dice(2, 2, 4, 4);
  const out = await world.invoke("use_reaction", { characterId: ember.id, feature: "Cinder Flare" });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  assert.ok(enemies.every((enemy) => kit.enemy(enemy.id).currentHp < 200), JSON.stringify(out.result));
  assert.ok(world.encounter().reactionsUsed.includes(ember.id));
});

await test("Struck, the reaction for two creatures takes the one that struck and the nearest other foe in range.", async () => {
  const enemies = await stage(buddy, 3);
  kit.place(ember.id, 8, 8);
  kit.place(enemies[0].id, 8, 9);
  kit.place(enemies[1].id, 10, 8);
  kit.place(enemies[2].id, 20, 20);
  world.patch(ember.id, { ac: 5, acOverride: true });
  kit.freshRound();
  world.dice(18, 3);
  const hit = await world.invoke("enemy_attack", { enemyId: enemies[0].id, targetCharacterId: ember.id });
  world.clearDice();
  assert.equal(hit.ok, true, hit.error);
  world.dice(2, 4, 2, 4);
  const out = await world.invoke("use_reaction", { characterId: ember.id, feature: "Twin Lashes" });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  assert.ok(kit.enemy(enemies[0].id).currentHp < 200 && kit.enemy(enemies[1].id).currentHp < 200, JSON.stringify(out.result));
  assert.equal(kit.enemy(enemies[2].id).currentHp, 200, "a foe out of range was caught");
});

// ---- 2. situational bonuses on a sheet the storyteller plays ----

await test("On a companion, a bonus the engine can read is applied as it holds, and one it cannot waits on the GM's tap.", async () => {
  const made = await brew("feat", "Pack Tactics Drill", {
    desc: "",
    prerequisite: "",
    effects: [
      { kind: "situational", applies: "attack", amount: "2", when: "the target is prone" },
      { kind: "situational", applies: "attack", amount: "3", when: "the moon is full" },
    ],
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const pal = world.addHero({ class: "fighter", level: 5, maxHp: 44, abilities: { str: 16 }, proficiencies: TRAINED, feats: ["Pack Tactics Drill"], equipment: [{ name: "Longsword", qty: 1, equipped: true }] });
  markSheetAsCompanion(pal.id, "party", "steady");
  assert.equal(world.sheet(pal.id).isCompanion, true);
  let [enemy] = await stage(pal);
  kit.setEnemy(enemy.id, { conditions: ["prone"], ac: 30 });
  // Both dice of the advantage a prone target gives are set: left to chance,
  // a second die of 19 came within the full moon's +3 of AC 30, the roll
  // waited on the GM instead, and this check found no roll (one run in ten).
  const prone = await kit.swing(pal.id, enemy.id, [2, 2], { weapon: "Longsword" });
  assert.match(prone.toHit?.expression ?? "", /\+8\b|\+8$/, `the prone +2 was not added: ${prone.toHit?.expression}`);
  // Standing, the full moon's +3 could turn a miss by 2: the roll waits on
  // the table's GM, who settles it with one tap.
  [enemy] = await stage(pal);
  kit.setEnemy(enemy.id, { ac: 17 });
  world.dice(9);
  const out = await world.invoke("pc_attack", { characterId: pal.id, targetEnemyId: enemy.id, weapon: "Longsword" });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  const waiting = listOpenPendingRolls(world.campaignId).find((entry) => entry.kind === "attack" && entry.thrown && entry.characterId === pal.id);
  assert.ok(waiting, "the companion's roll did not wait on the GM");
  assert.equal(waiting.thrown.gmSettles, true);
  const gm = world.campaign().dmUserId ?? world.campaign().leadUserId;
  assert.equal(waiting.userId, gm, "the roll waits on someone other than the table's GM");
  const option = waiting.thrown.options.find((entry) => entry.id === "situational");
  assert.ok(option && /the moon is full/.test(option.label), JSON.stringify(waiting.thrown.options));
  assert.equal(waiting.thrown.options.some((entry) => /prone/.test(entry.label)), false, "the engine's own check was asked");
  world.signIn(world.owner);
  world.dice(4);
  const chosen = await call(afterRoute, "POST", { use: "situational", pick: option.pick }, { campaignId: world.campaignId, pendingRollId: waiting.id });
  world.clearDice();
  assert.equal(chosen.status, 200, JSON.stringify(chosen.json));
  assert.ok(kit.enemy(enemy.id).currentHp < 200 || getPendingRoll(waiting.id)?.status !== "pending", "the GM's tap did not land the roll");
});

// ---- 6. a bestiary creature's workshop feature ----

const { featureKitRows, withFeatureKit } = await import("../src/lib/bestiary/feature-kit.ts");
const { resolveMonster } = await import("../src/lib/bestiary/index.ts");

await test("A creature takes a feature's actions as its own attack and save action at its own numbers, and is told what a block cannot hold.", async () => {
  const base = draftFromCr("Cinder Brute", 4);
  const stats = { ...base.stats, abilities: { str: 18, dex: 12, con: 16, int: 8, wis: 10, cha: 8 } };
  const burst = { name: "Brute Burst", activation: "action", cost: { kind: "use" }, range: { kind: "self" }, target: { kind: "area", shape: "cone", feet: 15 }, steps: [{ kind: "save", ability: "dex", dc: { from: "con" }, onSuccess: "half" }, { kind: "damage", dice: "3d6", type: "fire" }] };
  const mend = { name: "Brute Mend", activation: "bonus", cost: { kind: "none" }, range: { kind: "self" }, target: { kind: "self" }, steps: [{ kind: "heal", dice: "1d8" }] };
  const rows = featureKitRows(stats, [checkFeatureAction(CLAW).ok, checkFeatureAction(burst).ok, checkFeatureAction(mend).ok]);
  assert.deepEqual(rows.attacks.map((attack) => [attack.name, attack.toHit, attack.damage, attack.type]), [["Raking Claw", 6, "1d6+4", "slashing"]]);
  assert.deepEqual(rows.specials.map((special) => [special.name, special.save, special.dc, special.damage, special.halfOnSave, special.perDay]), [["Brute Burst", "dex", 13, "3d6", true, 1]]);
  assert.match(rows.traits[0], /^Action: Brute Burst \(1\/Day\)\. 15-foot cone/);
  assert.deepEqual(rows.left.map((left) => left.action), ["Brute Mend"]);
  const kitted = withFeatureKit(stats, rows);
  const again = withFeatureKit(kitted, rows);
  assert.equal(again.attacks.filter((attack) => attack.name === "Raking Claw").length, 1, "taking the feature twice doubled its attack");
  const brute = createHomebrewMonster(world.owner.id, { ...base, stats: kitted }, "");
  const resolved = resolveMonster(brute.slug, { genre: "high-fantasy" }, { userIds: [world.owner.id] });
  assert.ok(resolved?.stats.specials?.some((special) => special.name === "Brute Burst"), "the creature's block lost the action");
  // At the table the storyteller spends it as any creature's action.
  await kit.endFight();
  const fought = await world.invoke("start_encounter", { enemies: [{ monster: brute.slug, count: 1 }] });
  assert.equal(fought.ok, true, fought.error);
  const foe = world.enemies().find((enemy) => /Cinder Brute/.test(enemy.displayName));
  assert.ok(foe, "the creature did not take the field");
  // A fight started by the tool is laid on a generated board: its walls and
  // cover are cleared and everybody parked, as kit.fight does, so the cone
  // is judged on open ground.
  kit.openField();
  kit.scatter();
  kit.place(foe.id, 5, 5);
  kit.place(buddy.id, 5, 6);
  world.dice(2, 3, 3, 3);
  const blast = await world.invoke("aoe_damage", { casterEnemyId: foe.id, enemyAbility: "Brute Burst", characterIds: [buddy.id] });
  world.clearDice();
  assert.equal(blast.ok, true, blast.error);
  assert.equal(blast.result.dc ?? blast.result.saveDc ?? 13, 13, JSON.stringify(blast.result));
});

world.close();
finish();
