// Magic items on enemies, step 1, in a real fight (issue 1500). An author
// places catalog items on one creature of a prepared fight. As the fight is
// made, a +N weapon is written into that copy's own stored attack line; a
// healing potion waits for the engine to drink it when the creature is
// badly hurt and nobody plays its turn; anything else is carried and used
// by nobody. What a beaten creature still has is one line of the fight's
// end. The rule is src/lib/dm/carried-logic.ts, and
// scripts/test-carried-logic.mjs drives it alone.
//
// As ruled on the issue: the server decides, the model sees no new tool and
// no new field, and gets a word only when something happens.
import assert from "node:assert/strict";
import { openWorld, dice, clearDice } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit } from "./lib/enforce-combat.mjs";

const { test: run, finish } = suite("test-enforce-carried-items");
// Every test leaves the table with no fight running, pass or fail.
const test = (name, body) =>
  run(name, async () => {
    try {
      await body();
    } finally {
      clearDice();
      close();
    }
  });
const { dispatchAdjudication } = await import("../src/lib/dm/invoke-dispatch.ts");
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { listSheets } = await import("../src/lib/db/sheets.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { getEncounterTemplate, insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
const { endEncounter, getEnemy, listEnemies, patchEnemyConditions, patchEnemyHp } = await import("../src/lib/db/encounters.ts");
const { getBattleMapForEncounter, listTokens } = await import("../src/lib/db/battle-maps.ts");
const { createHomebrewMonster } = await import("../src/lib/bestiary/homebrew-monsters.ts");
const { createHomebrew } = await import("../src/lib/db/homebrew.ts");
const { draftFromCr } = await import("../src/lib/bestiary/monster-draft.ts");
const { keepFit } = await import("../src/lib/dm/fit-encounter.ts");
const { autoActSkippedEnemies } = await import("../src/lib/dm/encounter-tools.ts");
const { autoEndOnVictory } = await import("../src/lib/dm/enemy-damage.ts");
const { sideLines } = await import("../src/lib/dm/enemy-blow.ts");
const { enemyActionsView } = await import("../src/lib/dm/enemy-actions-view.ts");
const { lastFightBlock } = await import("../src/lib/dm/foe-return.ts");

const world = await openWorld({ gameSettings: { dmMode: "ai" } });
const kit = await combatKit(world);
for (const [name, heroClass] of [["Sword", "fighter"], ["Shield", "cleric"], ["Bow", "ranger"], ["Staff", "wizard"]]) {
  world.addHero({ class: heroClass, level: 5, name });
}

const SCIMITAR = { name: "Scimitar", toHit: 4, damage: "1d6+2", type: "slashing", mode: "melee", reach: 5 };
const SHORTBOW = { name: "Shortbow", toHit: 4, damage: "1d6+2", type: "piercing", mode: "ranged", range: { normal: 80, long: 320 } };
const brew = (name, cr, tactics, attacks = [SCIMITAR, SHORTBOW]) => {
  const base = draftFromCr(name, cr);
  return createHomebrewMonster(world.owner.id, { ...base, stats: { ...base.stats, attacks, ...(tactics ? { tactics } : {}) } }, "");
};
brew("Road Captain", 2, "");
brew("Road Knife", 0.25, "");
brew("Ash Raider", 0.25, "Armed with what came to hand: clubs, spears, and one longsword.");
// A workshop item of the table's own: a draught that heals by its entry.
const tonic = createHomebrew(world.owner.id, { kind: "item", name: "Ashroot Tonic", data: { heals: "3d4" } });

const context = () => {
  const sheets = listSheets(world.campaignId);
  return { campaign: world.campaign(), turn: createDmTurn(world.campaignId, [], "ai"), sheets, sheetsById: new Map(sheets.map((sheet) => [sheet.id, sheet])), realDiceUserIds: new Set() };
};
const call = (tool, args) => dispatchAdjudication(tool, JSON.stringify(args), context());
const side = () => listEnemies(world.encounter().id);
const fresh = (enemy) => getEnemy(enemy.id);
function close() {
  const encounter = world.encounter();
  if (encounter) {
    endEncounter(encounter.id, "test");
  }
}
let plans = 0;
// A prepared fight of a captain (slot 0) and two knives, run by the
// storyteller's own tool; `overrides` is what the author placed.
async function run_plan(overrides, enemies = [{ monster: "Road Captain", count: 1 }, { monster: "Road Knife", count: 2 }], more = {}) {
  plans += 1;
  const template = insertEncounterTemplate({
    campaignId: world.campaignId,
    name: `Toll ${plans}`,
    enemies,
    battlefield: "",
    map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null },
    notes: "",
    extras: { overrides, ...more },
    createdByUserId: world.owner.id,
  });
  const ran = await call("run_prepared_encounter", { name: template.name });
  assert.equal(ran.ok, true, JSON.stringify(ran).slice(0, 300));
  return { ran, template: getEncounterTemplate(template.id) };
}
const captain = () => side().find((enemy) => enemy.displayName.startsWith("Road Captain"));
// The turn the storyteller skipped, played by the server; what it told the table.
function backstop(enemy) {
  const before = listRecentMessages(world.campaignId, 80).filter((message) => message.content.startsWith("Skipped enemy turns")).length;
  const { campaign, turn, sheets, sheetsById } = context();
  autoActSkippedEnemies(campaign, turn, world.encounter(), [enemy.id], sheets, sheetsById);
  const notes = listRecentMessages(world.campaignId, 80).filter((message) => message.content.startsWith("Skipped enemy turns"));
  return notes.length > before ? notes.at(-1).content : "";
}
const hurtTo = (enemy, hp) => patchEnemyHp(enemy.id, hp, "alive");

await test("a placed +1 weapon is the copy's own attack line, and only that copy's", async () => {
  const { ran } = await run_plan([{ slot: 0, items: [{ name: "Scimitar +1" }] }]);
  const leader = captain();
  const [first, second] = leader.stats.attacks;
  assert.deepEqual([first.name, first.toHit, first.damage.replace(/\s+/g, ""), first.type, first.magical], ["Scimitar +1", 5, "1d6+3", "slashing", true]);
  assert.deepEqual(second, SHORTBOW);
  assert.deepEqual(leader.stats.carried, [{ name: "Scimitar +1", use: "weapon" }]);
  // Its name is its own: a magic sword is not told by a label.
  assert.equal(leader.displayName, "Road Captain");
  for (const knife of side().filter((enemy) => enemy.id !== leader.id)) {
    assert.deepEqual(knife.stats.attacks, [SCIMITAR, SHORTBOW]);
    assert.equal("carried" in knife.stats, false);
  }
  // The storyteller's start says nothing of it.
  assert.ok(!/carried|"items"|Scimitar \+1/.test(JSON.stringify(ran)), JSON.stringify(ran).match(/.{0,200}(carried|"items"|Scimitar \+1).{0,200}/)?.[0]);
  // And the engine swings it as any attack: +5 to hit, the die and 3.
  kit.enemyTurn(leader.id);
  const hero = listSheets(world.campaignId)[0];
  kit.openField();
  kit.place(hero.id, 5, 5);
  kit.place(leader.id, 6, 5);
  dice(15, 4);
  const swung = await call("enemy_attack", { enemyId: leader.id, targetCharacterId: hero.id, attack: "Scimitar +1" });
  assert.ok(!swung.error, JSON.stringify(swung).slice(0, 300));
  assert.match(JSON.stringify(swung), /Scimitar \+1/);
  assert.match(JSON.stringify(swung), /\b20\b/, `15 on the die and 5: ${JSON.stringify(swung).slice(0, 400)}`);
});

await test("the weapon answers to its plain name, and to the full one", async () => {
  await run_plan([{ slot: 0, items: [{ name: "Scimitar +1" }] }]);
  const leader = captain();
  const hero = listSheets(world.campaignId)[0];
  kit.openField();
  kit.place(hero.id, 5, 5);
  kit.place(leader.id, 6, 5);
  for (const attack of ["Scimitar", "scimitar +1", "+1 Scimitar"]) {
    kit.freshRound();
    kit.enemyTurn(leader.id);
    dice(15, 1);
    const swung = await call("enemy_attack", { enemyId: leader.id, targetCharacterId: hero.id, attack });
    assert.ok(!swung.error, `${attack}: ${JSON.stringify(swung).slice(0, 300)}`);
    assert.match(JSON.stringify(swung), /Scimitar \+1/);
    clearDice();
  }
  // A weapon it does not have is still refused by name.
  kit.freshRound();
  kit.enemyTurn(leader.id);
  assert.match((await call("enemy_attack", { enemyId: leader.id, targetCharacterId: hero.id, attack: "Longsword" })).error, /has no attack called/);
});

await test("a weapon of another kind is swapped in as the kit swaps one, with the bonus on top", async () => {
  await run_plan([{ slot: 0, items: [{ name: "Longsword +2" }, { name: "Longbow +1" }] }]);
  const [first, second] = captain().stats.attacks;
  assert.deepEqual([first.name, first.toHit, first.damage.replace(/\s+/g, ""), first.type], ["Longsword +2", 6, "1d8+4", "slashing"]);
  // One weapon in hand: the bow is on its back.
  assert.deepEqual(second, SHORTBOW);
  assert.deepEqual(captain().stats.carried, [{ name: "Longsword +2", use: "weapon" }, { name: "Longbow +1" }]);
});

await test("a copy armed from a kit shows the placed weapon in its name, on the order and the board", async () => {
  await run_plan([{ slot: 1, items: [{ name: "Longsword +1" }] }], [{ monster: "Ash Raider", count: 3 }]);
  const holder = side().find((enemy) => enemy.stats.carried);
  assert.ok(holder, "one raider carries it");
  assert.equal(holder.stats.attacks[0].name, "Longsword +1");
  assert.match(holder.displayName, /^Ash Raider \d, longsword \+1$/);
  assert.deepEqual(holder.stats.kit, { weapon: "Longsword +1" });
  const names = side().map((enemy) => enemy.displayName).sort();
  assert.deepEqual(world.encounter().order.filter((entry) => entry.kind === "enemy").map((entry) => entry.name).sort(), names);
  const map = getBattleMapForEncounter(world.encounter().id);
  if (map) {
    assert.deepEqual(listTokens(map.id).filter((token) => side().some((enemy) => enemy.id === token.refId)).map((token) => token.name).sort(), names);
  }
  // A plan that names the creature has the last word on its name.
  await close();
  await run_plan([{ slot: 1, name: "Red Mara", items: [{ name: "Longsword +1" }] }], [{ monster: "Ash Raider", count: 3 }]);
  const mara = side().find((enemy) => enemy.stats.carried);
  assert.equal(mara.displayName, "Red Mara");
  assert.equal(mara.stats.attacks[0].name, "Longsword +1");
});

await test("the healing potion is drunk once, by a badly hurt creature the engine plays, as its action", async () => {
  await run_plan([{ slot: 0, items: [{ name: "Potion of Healing" }] }]);
  const leader = captain();
  assert.deepEqual(leader.stats.carried, [{ name: "Potion of Healing", use: "potion", heals: "2d4+2" }]);
  const max = leader.maxHp;
  // Whole, then bloodied, it fights on with the potion at its belt.
  for (const hp of [max, Math.floor(max / 2), Math.floor(max / 4) + 1]) {
    hurtTo(leader, hp);
    kit.freshRound();
    const told = backstop(leader);
    assert.ok(!/drinks/.test(told), `at ${hp} of ${max}: ${told}`);
    assert.equal(fresh(leader).stats.carried.length, 1);
    clearDice();
  }
  // At a quarter of its hit points it drinks: 2d4+2 with a 3 and a 4.
  const low = Math.floor(max / 4);
  hurtTo(leader, low);
  kit.freshRound();
  dice(3, 4);
  const told = backstop(leader);
  assert.match(told, /^Skipped enemy turns resolve automatically: Road Captain drinks its Potion of Healing and regains 9 hit points\.$/, told);
  assert.equal(fresh(leader).currentHp, low + 9);
  assert.equal("carried" in fresh(leader).stats, false, "the potion is gone");
  // Its action: nothing more this round, whoever asks.
  assert.equal(backstop(leader), "");
  const hero = listSheets(world.campaignId)[0];
  kit.enemyTurn(leader.id);
  assert.ok((await call("enemy_attack", { enemyId: leader.id, targetCharacterId: hero.id })).error, "it has no action left this round");
  // Badly hurt again next round, there is nothing left to drink: it attacks.
  hurtTo(leader, 1);
  kit.freshRound();
  const next = backstop(leader);
  assert.ok(next && !/drinks/.test(next), next);
  assert.equal(fresh(leader).currentHp, 1);
});

await test("a creature the storyteller plays itself is not made to drink, and a workshop draught heals by its own entry", async () => {
  await run_plan([{ slot: 0, items: [{ name: tonic.name, slug: `homebrew:${tonic.id}` }] }]);
  const leader = captain();
  assert.deepEqual(leader.stats.carried, [{ name: "Ashroot Tonic", slug: `homebrew:${tonic.id}`, use: "potion", heals: "3d4" }]);
  hurtTo(leader, 2);
  const hero = listSheets(world.campaignId)[0];
  kit.enemyTurn(leader.id);
  dice(2, 1);
  const swung = await call("enemy_attack", { enemyId: leader.id, targetCharacterId: hero.id });
  assert.ok(!swung.error, JSON.stringify(swung).slice(0, 300));
  assert.ok(!/drink|Tonic/.test(JSON.stringify(swung)));
  assert.equal(fresh(leader).stats.carried.length, 1);
  assert.equal(fresh(leader).currentHp, 2);
  clearDice();
  // Left to the engine the round after, it drinks: 3d4 with 4, 4 and 2.
  kit.freshRound();
  dice(4, 4, 2);
  assert.match(backstop(leader), /Road Captain drinks its Ashroot Tonic and regains 10 hit points\./);
  assert.equal(fresh(leader).currentHp, 12);
});

await test("attunement, charges and spells are carried and never used; the fallen leave them, and a drunk potion is gone", async () => {
  await run_plan([
    { slot: 0, items: [{ name: "Wand of Magic Missiles" }, { name: "Ring of Protection" }, { name: "Potion of Healing" }] },
    { slot: 2, items: [{ name: "Dagger +1" }] },
  ]);
  const leader = captain();
  // Nothing of the block changed: no attack, no armour, no spell.
  assert.deepEqual(leader.stats.attacks, [SCIMITAR, SHORTBOW]);
  assert.equal(leader.ac, leader.stats.ac);
  assert.deepEqual(leader.stats.carried, [{ name: "Wand of Magic Missiles" }, { name: "Ring of Protection" }, { name: "Potion of Healing", use: "potion", heals: "2d4+2" }]);
  // Played by the engine round after round, it only ever swings or drinks.
  hurtTo(leader, 1);
  dice(1, 1);
  assert.match(backstop(leader), /drinks its Potion of Healing/);
  clearDice();
  for (let round = 0; round < 3; round += 1) {
    kit.freshRound();
    const told = backstop(leader);
    assert.ok(!/Wand|Ring|Missile/.test(told), told);
    clearDice();
  }
  assert.deepEqual(fresh(leader).stats.carried, [{ name: "Wand of Magic Missiles" }, { name: "Ring of Protection" }]);
  // The captain falls; the knife with the dagger still stands and yields.
  patchEnemyHp(leader.id, 0, "dead");
  const ended = await call("end_encounter", { outcome: "enemies_fled" });
  assert.equal(ended.carried, "Among the fallen: Road Captain carried Wand of Magic Missiles, Ring of Protection. On no sheet: grant_item what a hero takes.", JSON.stringify(ended).slice(0, 400));
});

await test("won by the last blow, the end names what every fallen creature carried", async () => {
  await run_plan([{ slot: 0, items: [{ name: "Scimitar +1" }] }, { slot: 1, items: [{ name: "Potion of Healing" }] }]);
  side().forEach((enemy) => patchEnemyHp(enemy.id, 0, "dead"));
  const { campaign, turn, sheets, sheetsById } = context();
  const ended = autoEndOnVictory(campaign, turn, world.encounter(), sheets, sheetsById);
  assert.match(ended.carried ?? "", /^Among the fallen: Road Captain carried Scimitar \+1; Road Knife 1 carried Potion of Healing\. On no sheet: grant_item what a hero takes\.$/, JSON.stringify(ended).slice(0, 400));
});

await test("won by a blast over all of them, or by a player's own dice, the end names it too", async () => {
  await run_plan([{ slot: 0, items: [{ name: "Scimitar +1" }] }]);
  side().forEach((enemy) => hurtTo(enemy, 1));
  const blast = await call("aoe_damage", { enemyIds: side().map((enemy) => enemy.id), damage: "20d6", damageType: "fire", saveAbility: "dex", dc: 30, reason: "the powder store goes up" });
  assert.equal(blast.encounterOver, true, JSON.stringify(blast).slice(0, 400));
  assert.match(blast.carried ?? "", /Road Captain carried Scimitar \+1/);
  // The words a landed roll of the player's own dice is told in.
  assert.deepEqual(sideLines({ prize: "the prize.", carried: "what they carried." }), ["the prize.", "what they carried."]);
});

await test("an end no call reports is told by the scenes after it, until a hero is granted what was found", async () => {
  await run_plan([{ slot: 0, items: [{ name: "Scimitar +1" }, { name: "Potion of Healing" }] }]);
  side().forEach((enemy) => patchEnemyHp(enemy.id, 0, "dead"));
  const { campaign, turn, sheets, sheetsById } = context();
  autoEndOnVictory(campaign, turn, world.encounter(), sheets, sheetsById);
  const left = () => lastFightBlock(world.campaign(), false).split("\n").at(-1);
  assert.equal(left(), "Left on the beaten of the last fight (GM only), granted to nobody yet: Road Captain: Scimitar +1, Potion of Healing. If a hero takes one, grant_item it.");
  const hero = listSheets(world.campaignId)[0];
  const granted = await call("grant_item", { characterId: hero.id, item: "+1 Scimitar", reason: "from the captain's hand" });
  assert.ok(!granted.error, JSON.stringify(granted).slice(0, 300));
  assert.match(left(), /: Road Captain: Potion of Healing\. If/);
  await call("grant_item", { characterId: hero.id, item: "Potion of Healing", reason: "from the captain's belt" });
  assert.match(left(), /^Fell in the last fight/);
  // Nothing of one that ran, nor on a field the party ran from.
  await run_plan([{ slot: 0, items: [{ name: "Scimitar +1" }] }]);
  patchEnemyHp(captain().id, 0, "dead");
  await call("end_encounter", { outcome: "party_fled" });
  assert.ok(!/Left on the beaten/.test(lastFightBlock(world.campaign(), false)));
});

await test("a person who plays the captain sees what it carries beside its weapon", async () => {
  await run_plan([{ slot: 0, items: [{ name: "Scimitar +1" }, { name: "Potion of Healing" }] }]);
  const view = enemyActionsView(world.encounter(), captain());
  assert.deepEqual(view.manual, ["Potion of Healing"]);
  assert.equal(view.attacks[0].name, "Scimitar +1");
});

await test("a magic sword knocked from its hand lies on the ground as itself, and is not found on it again", async () => {
  await run_plan([{ slot: 0, items: [{ name: "Scimitar +1" }, { name: "Potion of Healing" }] }]);
  const leader = captain();
  const dropped = await call("handle_item", { enemyId: leader.id, action: "drop", item: "Scimitar" });
  assert.equal(dropped.ok, true, JSON.stringify(dropped).slice(0, 300));
  assert.deepEqual(captain().stats.carried.map((item) => item.name), ["Potion of Healing"]);
  assert.deepEqual([captain().stats.attacks[0].name, captain().stats.attacks[0].toHit], ["Scimitar", 4]);
  side().forEach((enemy) => patchEnemyHp(enemy.id, 0, "dead"));
  const ended = await call("end_encounter", { outcome: "victory" });
  assert.match(ended.itemsLeft ?? "", /Scimitar \+1/, JSON.stringify(ended).slice(0, 400));
  assert.match(ended.carried, /Road Captain carried Potion of Healing\./);
});

await test("one that got away took its things along, and a field the party left is nobody's to search", async () => {
  await run_plan([{ slot: 0, items: [{ name: "Scimitar +1" }, { name: "Wand of Magic Missiles" }] }]);
  side().filter((enemy) => enemy.id !== captain().id).forEach((enemy) => patchEnemyHp(enemy.id, 0, "dead"));
  assert.equal((await call("end_encounter", { outcome: "enemies_fled" })).carried, undefined);
  await run_plan([{ slot: 0, items: [{ name: "Scimitar +1" }] }]);
  patchEnemyHp(captain().id, 0, "dead");
  assert.equal((await call("end_encounter", { outcome: "party_fled" })).carried, undefined);
});

await test("a plan saved and read again places the same things, and the fight's rows keep them", async () => {
  const placed = [{ slot: 0, items: [{ name: "Scimitar +1" }, { name: "Potion of Healing" }, { name: tonic.name, slug: `homebrew:${tonic.id}` }] }];
  const { template } = await run_plan(placed);
  // As stored: read back from the database, the plan says what was written.
  assert.deepEqual(template.extras.overrides, placed);
  // And each read of the fight's rows is the block as it was written.
  const first = captain();
  assert.equal(first.stats.carried.length, 3);
  assert.deepEqual(captain().stats, first.stats);
  assert.equal(captain().stats.attacks[0].name, "Scimitar +1");
  // Run again, the same plan makes the same captain.
  close();
  assert.equal((await call("run_prepared_encounter", { name: template.name })).ok, true);
  assert.deepEqual(captain().stats.carried, first.stats.carried);
  assert.deepEqual(captain().stats.attacks, first.stats.attacks);
});

await test("a plan that places nothing, and a fight with no plan, are as they always were", async () => {
  await run_plan([{ slot: 0, name: "Old Hask", hp: 30 }]);
  const planned = side();
  for (const enemy of planned) {
    assert.equal("carried" in enemy.stats, false);
    assert.deepEqual(enemy.stats.attacks, [SCIMITAR, SHORTBOW]);
  }
  assert.equal(planned.find((enemy) => enemy.displayName === "Old Hask").maxHp, 30);
  // Badly hurt with nothing to drink, the engine's turn is the attack it always was.
  const hask = planned.find((enemy) => enemy.displayName === "Old Hask");
  hurtTo(hask, 1);
  const told = backstop(hask);
  assert.ok(told && !/drinks/.test(told), told);
  clearDice();
  planned.forEach((enemy) => patchEnemyHp(enemy.id, 0, "dead"));
  const ended = await call("end_encounter", { outcome: "victory" });
  assert.equal("carried" in ended, false, JSON.stringify(ended).slice(0, 300));
  // The storyteller's own start_encounter places nothing.
  const started = await call("start_encounter", { enemies: [{ monster: "Road Captain", count: 1 }, { monster: "Road Knife", count: 2 }], summary: "They step out onto the road." });
  assert.equal(started.ok, true);
  assert.ok(!/carried/.test(JSON.stringify(started)));
  assert.deepEqual(side().map((enemy) => "carried" in enemy.stats), [false, false, false]);
});

await test("a fight fitted to a party keeps what was placed, on the creature made over for it too", async () => {
  const items = [{ name: "Scimitar +1" }, { name: "Potion of Healing" }];
  const { template } = await run_plan([{ slot: 0, name: "Hask", hp: 30, items }]);
  const kept = keepFit(world.campaign(), world.owner.id, template, [9, 9, 9, 9], "hard", "Fitted");
  assert.ok(!("error" in kept), JSON.stringify(kept));
  assert.notEqual(kept.enemies[0].monster, template.enemies[0].monster, "a party of ninth level meets a tougher captain");
  // The hit points were the old captain's; his name and his things are his.
  assert.deepEqual(kept.extras.overrides, [{ slot: 0, name: "Hask", items }]);
});

await test("a foe spared with its things told leaves nothing a second time when it is back in a later fight", async () => {
  const spared = async () => {
    const leader = captain();
    patchEnemyHp(leader.id, 0, "alive");
    patchEnemyConditions(leader.id, ["unconscious", "prone"], { unconscious: { source: "knocked out", wakeAfterHours: 1 } });
    side().filter((enemy) => enemy.id !== leader.id).forEach((enemy) => patchEnemyHp(enemy.id, 0, "dead"));
    const ended = await call("end_encounter", { outcome: "victory" });
    assert.match(ended.spared ?? "", /Road Captain/, JSON.stringify(ended).slice(0, 400));
    return { ended, id: leader.id };
  };
  await run_plan([{ slot: 0, items: [{ name: "Scimitar +1" }, { name: "Potion of Healing" }] }]);
  const first = await spared();
  assert.match(first.ended.carried, /Road Captain carried Scimitar \+1, Potion of Healing/);
  assert.match(lastFightBlock(world.campaign(), false), /Left on the beaten[^:]*: Road Captain: Scimitar \+1, Potion of Healing\./);
  const back = await call("start_encounter", { enemies: [{ monster: "Road Captain", returning: first.id }, { monster: "Road Knife", count: 1 }], summary: "He is back." });
  assert.equal(back.ok, true, JSON.stringify(back).slice(0, 300));
  assert.equal("carried" in captain().stats, false);
  assert.deepEqual(captain().stats.attacks.map((attack) => [attack.name, attack.toHit]), [["Scimitar", 4], ["Shortbow", 4]]);
  assert.equal((await spared()).ended.carried, undefined);
});

world.close();
finish();
