// The feats' moves as Hand cards (src/lib/battlemap/hand-feats.ts). A player
// with Polearm Master could make the butt-end strike by typing it in the
// chat, as pc_attack resolved it, but the Hand dealt no card for it; nor for
// Crossbow Expert's hand crossbow shot, Charger's attack and shove after a
// Dash, Great Weapon Master's attack after a crit, Tavern Brawler's grapple,
// Shield Master's shove, or the power attack, Lucky and Stunning Sniper
// choices on a swing. Each card here is dealt from the engine's own turn
// (the public encounter, as the table reads it), shut until the turn opens
// it, and played through the direct card call the table makes.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { abilityMod, proficiencyBonus, suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-hand-feats");
const world = await openWorld({ campaign: { maxPlayers: 30 } });
const kit = await combatKit(world);
const { deriveHand } = await import("../src/lib/battlemap/hand.ts");
const { turnFromEncounter } = await import("../src/lib/battlemap/hand-table.ts");
const { composeSentence, intentBody, previewRows } = await import("../src/lib/battlemap/hand-play.ts");
const { publicEncounter } = await import("../src/lib/db/encounter-view.ts");
const { directCardCall } = await import("../src/lib/dm/intent-logic.ts");
const { FEAT_BONUS_ATTACK_RULES, FEAT_BONUS_ROUTES } = await import("../src/lib/srd/feat-combat.ts");

const hero = (feats, equipment, abilities = { str: 16, dex: 12 }) =>
  world.addHero({ class: "fighter", level: 5, maxHp: 44, abilities, proficiencies: TRAINED, equipment, feats });
const held = (name, extra = {}) => ({ name, qty: 1, equipped: true, ...extra });

const polearm = hero(["Polearm Master"], [held("Glaive")]);
const crossbow = hero(["Crossbow Expert"], [held("Shortsword"), held("Hand Crossbow"), { name: "Crossbow bolts", qty: 20 }], { str: 10, dex: 16 });
const charger = hero(["Charger"], [held("Longsword")]);
const greatWeapon = hero(["Great Weapon Master"], [held("Greatsword"), { name: "Longsword", qty: 1 }]);
const brawler = hero(["Tavern Brawler"], []);
const shieldMaster = hero(["Shield Master"], [held("Longsword"), held("Shield")]);
const lucky = hero(["Lucky"], [held("Longsword")]);
const sharpshooter = hero(["Sharpshooter"], [held("Longbow"), { name: "Arrows", qty: 20 }, { name: "Shortsword", qty: 1 }], { str: 10, dex: 16 });
const plain = hero([], [held("Glaive")]);

async function stage(who) {
  await kit.endFight();
  await kit.fight(1);
  const [enemy] = world.enemies();
  kit.setEnemy(enemy.id, { maxHp: 400, ac: 10 });
  kit.giveTurn(who.id);
  kit.place(who.id, 5, 5);
  kit.place(enemy.id, 5, 6);
  return enemy;
}

// The Hand as the table deals it now, from the engine's own turn.
const handOf = (who) => {
  const sheet = world.sheet(who.id);
  return deriveHand(sheet, turnFromEncounter(publicEncounter(world.encounter(), world.enemies(), {}), sheet, { myTurn: true }));
};
const card = (who, name) => handOf(who).find((entry) => entry.name === name);
const aimAt = (enemy) => ({ id: enemy.id, name: enemy.displayName ?? enemy.name ?? "the goblin", kind: "enemy" });

// Plays a card as the table does: the intent the Hand sends, the engine call
// it stands for, with the dice forced.
async function play(who, played, enemy, faces, choices = {}) {
  const call = directCardCall(intentBody(played, aimAt(enemy), [], choices), who.id);
  assert.ok(call, `the ${played.name} card makes a direct call`);
  world.dice(...faces);
  const out = await world.invoke(call.name, call.args);
  world.clearDice();
  return { call, out };
}
const budget = () => world.encounter().turnBudget ?? {};
const PB = proficiencyBonus(5);

await test("Polearm Master's butt-end strike is a card: shut before the Attack action, open after a glaive swing, 1d4 bludgeoning, played as the bonus action", async () => {
  const enemy = await stage(polearm);
  const before = card(polearm, "Polearm Master attack");
  assert.ok(before, handOf(polearm).map((entry) => entry.name).join(", "));
  assert.equal(before.cost, "bonus");
  assert.equal(before.disabled, FEAT_BONUS_ATTACK_RULES["Polearm Master"], "shut in the feat's own words");
  assert.equal(before.glyph, "bludgeoning");
  assert.equal(before.dice, `1d4+${abilityMod(16)} bludgeoning`, "the butt end, not the glaive's head");
  assert.equal((await kit.swing(polearm.id, enemy.id, [15, 5, 5], { weapon: "Glaive" })).ok, true);
  const open = card(polearm, "Polearm Master attack");
  assert.equal(open.disabled, null, "the glaive swing opens it");
  assert.match(composeSentence(open, aimAt(enemy)), /with my Glaive as a bonus action \(Polearm Master\)\.$/);
  const { call, out } = await play(polearm, open, enemy, [15, 2]);
  assert.deepEqual(call.args.bonusAttack, "feature");
  assert.equal(out.ok, true, out.error);
  assert.equal(out.result.damageType, "bludgeoning");
  assert.equal(budget().bonusUsed, true);
  assert.ok(card(polearm, "Polearm Master attack").disabled, "spent with the bonus action");
});

await test("A sheet without the feat, or without a polearm, gets no butt-end card", async () => {
  await stage(plain);
  assert.equal(card(plain, "Polearm Master attack"), undefined);
  world.patch(polearm.id, { equipment: [held("Longsword")] });
  await stage(polearm);
  assert.equal(card(polearm, "Polearm Master attack"), undefined, "no polearm in the pack");
  world.patch(polearm.id, { equipment: [held("Glaive")] });
});

await test("Crossbow Expert's hand crossbow shot opens after an Attack action with a one-handed weapon", async () => {
  const enemy = await stage(crossbow);
  assert.equal(card(crossbow, "Crossbow Expert attack").disabled, FEAT_BONUS_ATTACK_RULES["Crossbow Expert"]);
  assert.equal((await kit.swing(crossbow.id, enemy.id, [15, 3], { weapon: "Shortsword" })).ok, true);
  const open = card(crossbow, "Crossbow Expert attack");
  assert.equal(open.disabled, null);
  assert.equal(open.intent.weapon, "Hand Crossbow");
  const { out } = await play(crossbow, open, enemy, [15, 3]);
  assert.equal(out.ok, true, out.error);
  assert.equal(budget().bonusUsed, true);
});

await test("Charger's attack and shove open after a Dash, which the Hand now reads from the turn", async () => {
  const enemy = await stage(charger);
  assert.equal(card(charger, "Charger attack").disabled, FEAT_BONUS_ATTACK_RULES.Charger);
  const shove = card(charger, "Charger: Shove");
  assert.ok(shove, handOf(charger).map((entry) => entry.name).join(", "));
  assert.equal(shove.disabled, FEAT_BONUS_ROUTES.find((entry) => entry.feat === "Charger").rule);
  const dash = await world.invoke("take_action", { characterId: charger.id, action: "dash" });
  assert.equal(dash.ok, true, dash.error);
  assert.equal(card(charger, "Charger: Shove").disabled, null);
  const open = card(charger, "Charger attack");
  assert.equal(open.disabled, null);
  const { out } = await play(charger, open, enemy, [15, 4]);
  assert.equal(out.ok, true, out.error);
  assert.equal(budget().bonusUsed, true);
});

await test("Great Weapon Master: the -5/+10 chip rides the greatsword alone, and its bonus attack opens on a crit", async () => {
  const enemy = await stage(greatWeapon);
  const sword = handOf(greatWeapon).find((entry) => entry.id === "attack:greatsword");
  const chip = sword.options.find((option) => option.id === "powerAttack");
  assert.ok(chip, sword.options.map((option) => option.id).join(", "));
  assert.equal(chip.label, "Great Weapon Master");
  const longsword = handOf(greatWeapon).find((entry) => entry.id === "attack:longsword");
  assert.equal(longsword.options.some((option) => option.id === "powerAttack"), false, "no trade on a weapon that is not heavy");
  // The preview reads the trade.
  const rows = previewRows(sword, { ...aimAt(enemy), ac: 10 }, [], { options: ["powerAttack"] });
  const toHit = rows.find((row) => row.key === "To hit");
  assert.match(toHit.value, new RegExp(`^\\+${abilityMod(16) + PB - 5} vs AC 10`), toHit.value);
  const { call, out } = await play(greatWeapon, sword, enemy, [15, 3, 3], { options: ["powerAttack"] });
  assert.equal(call.args.powerAttack, true);
  assert.equal(out.ok, true, out.error);
  const bonus = card(greatWeapon, "Great Weapon Master attack");
  assert.equal(bonus.disabled, FEAT_BONUS_ATTACK_RULES["Great Weapon Master"], "a plain hit does not open it");
  assert.equal((await kit.swing(greatWeapon.id, enemy.id, [20, 3, 3, 3, 3], { weapon: "Greatsword" })).ok, true);
  const open = card(greatWeapon, "Great Weapon Master attack");
  assert.equal(open.disabled, null, "the crit opens it");
  const played = await play(greatWeapon, open, enemy, [15, 3, 3]);
  assert.equal(played.out.ok, true, played.out.error);
  assert.equal(budget().bonusUsed, true);
});

await test("Tavern Brawler's grapple and Shield Master's shove are bonus-action cards once the turn opens them", async () => {
  const enemy = await stage(brawler);
  const grab = card(brawler, "Tavern Brawler: Grapple");
  assert.ok(grab, handOf(brawler).map((entry) => entry.name).join(", "));
  assert.equal(grab.cost, "bonus");
  assert.ok(grab.disabled, "shut before an unarmed hit");
  assert.equal((await kit.swing(brawler.id, enemy.id, [15, 3], { weapon: "unarmed strike" })).ok, true);
  const open = card(brawler, "Tavern Brawler: Grapple");
  assert.equal(open.disabled, null);
  assert.match(composeSentence(open, aimAt(enemy)), /as a bonus action \(Tavern Brawler\)\.$/);
  const grabbed = await play(brawler, open, enemy, [18, 2]);
  assert.equal(grabbed.call.args.bonus, true);
  assert.equal(grabbed.out.ok, true, grabbed.out.error);
  assert.equal(budget().bonusUsed, true);

  const foe = await stage(shieldMaster);
  assert.ok(card(shieldMaster, "Shield Master: Shove").disabled, "shut before the Attack action");
  assert.equal((await kit.swing(shieldMaster.id, foe.id, [15, 3], { weapon: "Longsword" })).ok, true);
  const shove = card(shieldMaster, "Shield Master: Shove");
  assert.equal(shove.disabled, null);
  const shoved = await play(shieldMaster, shove, foe, [18, 2]);
  assert.equal(shoved.out.ok, true, shoved.out.error);
  assert.equal(budget().bonusUsed, true);
});

await test("Lucky's chip spends a point on the swing and shuts when none is left; Sharpshooter's trade rides the bow alone", async () => {
  const enemy = await stage(lucky);
  const sword = handOf(lucky).find((entry) => entry.id === "attack:longsword");
  const chip = sword.options.find((option) => option.id === "luck");
  assert.ok(chip);
  assert.equal(chip.disabled, null);
  const { call, out } = await play(lucky, sword, enemy, [4, 17, 5], { options: ["luck"] });
  assert.equal(call.args.luck, true);
  assert.equal(out.ok, true, out.error);
  assert.equal(world.sheet(lucky.id).resources.luck_points.used, 1);
  world.patch(lucky.id, { resources: { ...world.sheet(lucky.id).resources, luck_points: { max: 3, used: 3 } } });
  const spent = handOf(lucky).find((entry) => entry.id === "attack:longsword").options.find((option) => option.id === "luck");
  assert.ok(spent.disabled, "no point left");

  await stage(sharpshooter);
  const hand = handOf(sharpshooter);
  assert.ok(hand.find((entry) => entry.id === "attack:longbow").options.some((option) => option.id === "powerAttack"));
  assert.equal(hand.find((entry) => entry.id === "attack:shortsword").options.some((option) => option.id === "powerAttack"), false);
});

world.close();
finish();
