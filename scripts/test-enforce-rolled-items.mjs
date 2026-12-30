// Magic items on enemies, step 2, in a real fight (issue 1500). A creature
// new to a fight may be found with one thing nobody placed on it: its lots
// are thrown by the server as it is fielded, after its group's initiative
// die and its own hit dice, and what it drew is put on it the way an
// author's pick is, so a rolled +1 weapon is the one it fights with, a
// rolled potion is drunk when it is badly hurt, and the rest is carried and
// named when it falls. The rule and its one table are
// src/lib/dm/rolled-items-logic.ts, and scripts/test-rolled-items-logic.mjs
// drives them alone.
//
// Every die thrown for it is named here, by its sides and in its order.
// With no content pack, as CI runs: a Potion of Healing is the one common
// thing, and above that a creature's own weapon with a bonus and the
// hoards' own list (hoard-logic.ts WONDERS).
import assert from "node:assert/strict";
import { openWorld, dice, clearDice, diceLog } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit } from "./lib/enforce-combat.mjs";

// The suites' worlds give nobody anything; this one is about the roll.
process.env.ENEMY_ITEMS = "rolled";
// And the lots are counted against the lists every server has, so an
// installed content pack, which adds hundreds of things, is not read.
process.env.CONTENT_DB_PATH = "/no/content/pack.sqlite";

const { test: run, finish } = suite("test-enforce-rolled-items");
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
const { insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
const { endEncounter, getEnemy, listEnemies, patchEnemyHp } = await import("../src/lib/db/encounters.ts");
const { createHomebrewMonster } = await import("../src/lib/bestiary/homebrew-monsters.ts");
const { draftFromCr } = await import("../src/lib/bestiary/monster-draft.ts");
const { autoActSkippedEnemies } = await import("../src/lib/dm/encounter-tools.ts");
const { deployTemplate } = await import("../src/lib/dm/encounter-templates.ts");
const { WONDERS } = await import("../src/lib/dm/hoard-logic.ts");
const { createHomebrew } = await import("../src/lib/db/homebrew.ts");
const npcs = await import("../src/lib/db/npcs.ts");

const world = await openWorld({ gameSettings: { dmMode: "ai" } });
const kit = await combatKit(world);
for (const [name, heroClass] of [["Sword", "fighter"], ["Shield", "cleric"], ["Bow", "ranger"], ["Staff", "wizard"]]) {
  world.addHero({ class: heroClass, level: 5, name });
}
// The whole party at one level: the band its fights are rolled in.
const partyAt = (level) => listSheets(world.campaignId).forEach((sheet) => world.patch(sheet.id, { level }));

const SCIMITAR = { name: "Scimitar", toHit: 4, damage: "1d6+2", type: "slashing", mode: "melee", reach: 5 };
const SHORTBOW = { name: "Shortbow", toHit: 4, damage: "1d6+2", type: "piercing", mode: "ranged", range: { normal: 80, long: 320 } };
const BITE = { name: "Bite", toHit: 4, damage: "2d4+2", type: "piercing", mode: "melee", reach: 5 };
const brew = (name, cr, type = "humanoid", attacks = [SCIMITAR, SHORTBOW]) => {
  const base = draftFromCr(name, cr);
  return createHomebrewMonster(world.owner.id, { ...base, stats: { ...base.stats, type, attacks } }, "");
};
// A side by its bands: challenge rating 0 to 4, 5 to 10, 11 to 16, 17 up.
brew("Road Knife", 0.25);
brew("Road Captain", 2);
brew("Road Marshal", 5);
brew("Road Reeve", 5);
brew("Road Warlord", 12);
brew("Road Tyrant", 18);
brew("Road Hound", 0.25, "beast", [BITE]);
brew("Hound Master", 2, "beast", [BITE]);

const context = () => {
  const sheets = listSheets(world.campaignId);
  return { campaign: world.campaign(), turn: createDmTurn(world.campaignId, [], "ai"), sheets, sheetsById: new Map(sheets.map((sheet) => [sheet.id, sheet])), realDiceUserIds: new Set() };
};
const call = (tool, args) => dispatchAdjudication(tool, JSON.stringify(args), context());
const side = () => listEnemies(world.encounter().id);
const named = (name) => side().find((enemy) => enemy.displayName === name);
function close() {
  const encounter = world.encounter();
  if (encounter) {
    endEncounter(encounter.id, "test");
  }
}
// A fight started with its dice named: one initiative die for each kind
// fielded, then `lots`, the faces of the lots the rule throws, in order (a
// 1 is the one chance in so many, and the first of a list). Returns the
// start's own answer and the sides of every forced die, in the order thrown.
async function start(enemies, lots, tool = "start_encounter") {
  clearDice();
  diceLog();
  dice(...enemies.map(() => 10), ...lots);
  const started = await call(tool, { enemies, ...(tool === "start_encounter" ? { summary: "They step out onto the road." } : {}) });
  assert.ok(!started.error, JSON.stringify(started).slice(0, 300));
  const thrown = diceLog().filter((die) => die.forced).map((die) => die.sides);
  assert.equal(clearDice(), 0, "every die named was thrown");
  return { started, thrown, lots: thrown.slice(enemies.length) };
}
const HEALING = { name: "Potion of Healing", use: "potion", heals: "2d4+2" };
const carried = (name) => named(name).stats.carried;
// The uncommon things a creature only carries, with no content pack.
const UNCOMMON = WONDERS.filter((wonder) => wonder.rarity === "uncommon").map((wonder) => wonder.name);
// The turn the storyteller skipped, played by the server; what it told the table.
function backstop(enemy) {
  const before = listRecentMessages(world.campaignId, 80).filter((message) => message.content.startsWith("Skipped enemy turns")).length;
  const { campaign, turn, sheets, sheetsById } = context();
  autoActSkippedEnemies(campaign, turn, world.encounter(), [enemy.id], sheets, sheetsById);
  const notes = listRecentMessages(world.campaignId, 80).filter((message) => message.content.startsWith("Skipped enemy turns"));
  return notes.length > before ? notes.at(-1).content : "";
}
const ROAD = [{ monster: "Road Captain", count: 1 }, { monster: "Road Knife", count: 2 }];

await test("levels 1 to 4: only the leader is rolled for, one chance in twenty, and it is a common thing", async () => {
  partyAt(3);
  // The leader's lot alone, and it misses: nobody carries anything.
  const missed = await start(ROAD, [7]);
  assert.deepEqual(missed.lots, [20]);
  assert.deepEqual(side().map((enemy) => "carried" in enemy.stats), [false, false, false]);
  close();
  // It hits: the one common thing there is with no pack, so no lot says which.
  const { started, lots } = await start(ROAD, [1]);
  assert.deepEqual(lots, [20]);
  assert.deepEqual(carried("Road Captain"), [HEALING]);
  assert.deepEqual(side().filter((enemy) => enemy.displayName !== "Road Captain").map((enemy) => "carried" in enemy.stats), [false, false]);
  // Its block is otherwise its own, and the start says nothing of it.
  assert.deepEqual(named("Road Captain").stats.attacks, [SCIMITAR, SHORTBOW]);
  assert.ok(!/carried|Potion/.test(JSON.stringify(started)), JSON.stringify(started).slice(0, 300));
});

await test("a rolled potion is drunk once, by the engine, when the creature is badly hurt", async () => {
  partyAt(3);
  await start(ROAD, [1]);
  const captain = named("Road Captain");
  kit.enemyTurn(captain.id);
  patchEnemyHp(captain.id, 1, "alive");
  dice(3, 3);
  assert.match(backstop(captain), /Road Captain drinks its Potion of Healing and regains 8 hit points\./);
  assert.equal("carried" in getEnemy(captain.id).stats, false);
  // Hurt again, it has nothing to drink.
  clearDice();
  kit.freshRound();
  patchEnemyHp(captain.id, 1, "alive");
  assert.ok(!/drinks/.test(backstop(captain)));
});

await test("levels 5 to 10: the rest are rolled for too, a rolled +1 weapon is the copy's own attack line, and a weak creature's thing stays common", async () => {
  partyAt(5);
  // The Marshal: one in six, the half it uses, the second of potion,
  // scimitar and shortbow. Knife 1: one in twenty, and a goblin's cap is a
  // common thing, the potion. Knife 2: its lot misses.
  const { started, lots } = await start([{ monster: "Road Marshal", count: 1 }, { monster: "Road Knife", count: 2 }], [1, 1, 2, 1, 9]);
  assert.deepEqual(lots, [6, 2, 3, 20, 20]);
  const marshal = named("Road Marshal");
  const [first, second] = marshal.stats.attacks;
  assert.deepEqual([first.name, first.toHit, first.damage.replace(/\s+/g, ""), first.type, first.magical], ["Scimitar +1", 5, "1d6+3", "slashing", true]);
  assert.deepEqual(second, SHORTBOW);
  assert.deepEqual(marshal.stats.carried, [{ name: "Scimitar +1", use: "weapon" }]);
  // A magic sword is not told by a label, and the start says nothing of it.
  assert.equal(marshal.displayName, "Road Marshal");
  assert.ok(!/carried|Scimitar \+1|Potion/.test(JSON.stringify(started)), JSON.stringify(started).slice(0, 300));
  assert.deepEqual(carried("Road Knife 1"), [HEALING]);
  assert.deepEqual(named("Road Knife 1").stats.attacks, [SCIMITAR, SHORTBOW]);
  assert.equal("carried" in named("Road Knife 2").stats, false);
  // The engine swings it as any attack: +5 to hit, the die and 3.
  kit.enemyTurn(marshal.id);
  const hero = listSheets(world.campaignId)[0];
  kit.openField();
  kit.place(hero.id, 5, 5);
  kit.place(marshal.id, 6, 5);
  dice(15, 4);
  const swung = await call("enemy_attack", { enemyId: marshal.id, targetCharacterId: hero.id, attack: "Scimitar +1" });
  assert.ok(!swung.error, JSON.stringify(swung).slice(0, 300));
  assert.match(JSON.stringify(swung), /\b20\b/, `15 on the die and 5: ${JSON.stringify(swung).slice(0, 400)}`);
});

await test("a rolled thing it cannot use is carried, named when it falls, and gone with one that got away", async () => {
  partyAt(5);
  // A kind of its own: the one that gets away below is found again by a
  // later fight of its kind, as it left, and is not rolled for a second time.
  const roster = [{ monster: "Road Reeve", count: 1 }, { monster: "Road Knife", count: 2 }];
  // The Reeve: the half it only carries, and the first of that list.
  const thing = async () => {
    const { lots } = await start(roster, [1, 2, 1, 9, 9]);
    assert.equal(lots[1], 2);
    const [item] = carried("Road Reeve");
    assert.equal(carried("Road Reeve").length, 1);
    assert.equal(item.use, undefined);
    assert.deepEqual(lots, [6, 2, UNCOMMON.length, 20, 20]);
    assert.equal(item.name, UNCOMMON[0]);
    return item.name;
  };
  const name = await thing();
  // Nothing of its block changed.
  assert.deepEqual(named("Road Reeve").stats.attacks, [SCIMITAR, SHORTBOW]);
  side().forEach((enemy) => patchEnemyHp(enemy.id, 0, "dead"));
  const ended = await call("end_encounter", { outcome: "victory" });
  assert.equal(ended.carried, `Among the fallen: Road Reeve carried ${name}. On no sheet: grant_item what a hero takes.`, JSON.stringify(ended).slice(0, 400));
  // The same fight again: the knives fall and the Reeve gets away with it.
  await thing();
  side().filter((enemy) => enemy.displayName !== "Road Reeve").forEach((enemy) => patchEnemyHp(enemy.id, 0, "dead"));
  assert.equal((await call("end_encounter", { outcome: "enemies_fled" })).carried, undefined);
});

await test("levels 11 to 16: a rare thing for one strong enough, and its own band for each of the rest", async () => {
  partyAt(12);
  // The Warlord: one in four, the half it uses, the scimitar: +2 at rare.
  // The Marshal: one in twelve, and its band is uncommon: the shortbow, +1.
  // The Knife: its lot misses.
  const { lots } = await start([{ monster: "Road Warlord", count: 1 }, { monster: "Road Marshal", count: 1 }, { monster: "Road Knife", count: 1 }], [1, 1, 2, 1, 1, 3, 5]);
  assert.deepEqual(lots, [4, 2, 3, 12, 2, 3, 12], JSON.stringify(lots));
  assert.deepEqual(carried("Road Warlord"), [{ name: "Scimitar +2", use: "weapon" }]);
  assert.deepEqual([named("Road Warlord").stats.attacks[0].name, named("Road Warlord").stats.attacks[0].toHit], ["Scimitar +2", 6]);
  assert.deepEqual(carried("Road Marshal"), [{ name: "Shortbow +1", use: "weapon" }]);
  assert.deepEqual(named("Road Marshal").stats.attacks.map((attack) => attack.name), ["Scimitar", "Shortbow +1"]);
  assert.equal("carried" in named("Road Knife").stats, false);
});

await test("levels 17 and up: a very rare thing for one strong enough, and still a common one for a goblin", async () => {
  partyAt(17);
  // The Tyrant: one in three, the half it uses, the scimitar: +3 at very
  // rare. Knife 1: one in ten, the potion. Knife 2: its lot misses.
  const { lots } = await start([{ monster: "Road Tyrant", count: 1 }, { monster: "Road Knife", count: 2 }], [1, 1, 2, 1, 4]);
  assert.deepEqual(lots, [3, 2, 3, 10, 10]);
  assert.deepEqual(carried("Road Tyrant"), [{ name: "Scimitar +3", use: "weapon" }]);
  assert.deepEqual(carried("Road Knife 1"), [HEALING]);
  assert.equal("carried" in named("Road Knife 2").stats, false);
});

await test("one who joins a fight under way is rolled for; one come back, and a Cast NPC, are not", async () => {
  partyAt(5);
  await start([{ monster: "Road Marshal", count: 1 }, { monster: "Road Knife", count: 1 }], [5, 5]);
  // The newcomer: a side of unequals has its leader already, so one in twenty.
  const joined = await start([{ monster: "Road Knife", count: 1 }], [1], "add_enemies");
  assert.deepEqual(joined.lots, [20]);
  const knife = side().find((enemy) => enemy.stats.carried);
  assert.deepEqual(knife.stats.carried, [HEALING]);
  // What was rolled is on its row: read again, it is the same block.
  assert.deepEqual(getEnemy(knife.id).stats, knife.stats);
  close();
  // Back in a later fight it is as that fight left it, and throws no lot.
  npcs.upsertNpc({ campaignId: world.campaignId, name: "Grub the Sly" });
  const again = await start([{ monster: "Road Knife", returning: knife.id }, { monster: "Road Marshal", name: "Grub the Sly" }, { monster: "Road Knife", count: 1 }], [9]);
  // The one lot is the new knife's: three kinds, three initiative dice, one lot.
  assert.deepEqual(again.lots, [20]);
  assert.deepEqual(getEnemy(side().find((enemy) => enemy.stats.carried).id).stats.carried, [HEALING]);
  assert.equal(side().filter((enemy) => enemy.stats.carried).length, 1);
  assert.equal("carried" in named("Grub the Sly").stats, false);
});

let plans = 0;
const plan = (extras) => {
  plans += 1;
  return insertEncounterTemplate({
    campaignId: world.campaignId,
    name: `Toll ${plans}`,
    enemies: [{ monster: "Road Marshal", count: 1 }, { monster: "Road Knife", count: 2 }],
    battlefield: "",
    map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null },
    notes: "",
    extras,
    createdByUserId: world.owner.id,
  });
};
// A prepared fight run with its dice named, as `start` names them. Its lots
// are thrown once its plan is laid, so after everything the start itself
// throws: the two kinds' initiative, and the four heroes' as the
// fight opens, by either door.
async function runPlan(template, lots, deploy = false) {
  const before = 6;
  clearDice();
  diceLog();
  dice(...new Array(before).fill(10), ...lots);
  if (deploy) {
    const outcome = await deployTemplate(world.campaign(), world.owner.id, template);
    assert.equal(outcome.ok, true, JSON.stringify(outcome).slice(0, 300));
  } else {
    const ran = await call("run_prepared_encounter", { name: template.name });
    assert.equal(ran.ok, true, JSON.stringify(ran).slice(0, 300));
  }
  const thrown = diceLog().filter((die) => die.forced).map((die) => die.sides);
  assert.equal(clearDice(), 0, "every die named was thrown");
  return thrown.slice(before);
}

await test("the author's word wins: a creature they placed anything on is not rolled for, and keeps three things at most", async () => {
  partyAt(5);
  const placed = [{ name: "Wand of Magic Missiles" }, { name: "Ring of Protection" }, { name: "Bag of Holding" }];
  // The Marshal carries what its author gave it and throws no lot; the two
  // knives throw theirs, and one draws the potion.
  const lots = await runPlan(plan({ overrides: [{ slot: 0, items: placed }] }), [9, 1]);
  assert.deepEqual(lots, [20, 20]);
  assert.deepEqual(carried("Road Marshal"), placed);
  assert.deepEqual(side().filter((enemy) => enemy.displayName !== "Road Marshal").map((enemy) => enemy.stats.carried), [undefined, [HEALING]]);
  assert.ok(side().every((enemy) => (enemy.stats.carried ?? []).length <= 3));
  close();
  // One thing placed is enough: no second thing is rolled on top of it.
  assert.deepEqual(await runPlan(plan({ overrides: [{ slot: 0, items: [{ name: "Potion of Healing" }] }] }), [9, 9]), [20, 20]);
  assert.deepEqual(carried("Road Marshal"), [HEALING]);
});

await test("a prepared fight is rolled once its plan is laid: the leader its author named is the leader, by either door", async () => {
  partyAt(5);
  // The plan names a knife (slot 1) to lead: it has the leader's chance,
  // and the stronger Marshal the others'.
  for (const deploy of [false, true]) {
    const lots = await runPlan(plan({ leader: { slot: 1 } }), [9, 9, 9], deploy);
    assert.deepEqual(lots, [20, 6, 20], `${deploy ? "the GM's Deploy" : "run_prepared_encounter"}: ${JSON.stringify(lots)}`);
    assert.deepEqual(side().map((enemy) => "carried" in enemy.stats), [false, false, false]);
    close();
  }
  // Rolled as its creatures were made, a placed creature would have thrown
  // the leader's lot before its author's things were on it.
  const lots = await runPlan(plan({ overrides: [{ slot: 0, items: [{ name: "Bag of Holding" }] }] }), [9, 9], true);
  assert.deepEqual(lots, [20, 20]);
  assert.deepEqual(carried("Road Marshal"), [{ name: "Bag of Holding" }]);
});

await test("a creature the rule passes over throws no die, and a fight where nothing is rolled is as it always was", async () => {
  partyAt(17);
  // Beasts have no pockets, leader or not.
  const hounds = await start([{ monster: "Hound Master", count: 1 }, { monster: "Road Hound", count: 2 }], []);
  assert.deepEqual(hounds.lots, []);
  assert.deepEqual(side().map((enemy) => "carried" in enemy.stats), [false, false, false]);
  close();
  // Levels 1 to 4, a side of equals: it has no leader, so nobody is rolled for.
  partyAt(3);
  assert.deepEqual((await start([{ monster: "Road Knife", count: 3 }], [])).lots, []);
  close();
  // ENEMY_ITEMS=none: nobody is, at any level, and the fight ends with no line of it.
  partyAt(17);
  process.env.ENEMY_ITEMS = "none";
  try {
    const none = await start([{ monster: "Road Tyrant", count: 1 }, { monster: "Road Knife", count: 2 }], []);
    assert.deepEqual(none.lots, []);
    for (const enemy of side()) {
      assert.equal("carried" in enemy.stats, false);
      assert.deepEqual(enemy.stats.attacks, [SCIMITAR, SHORTBOW]);
    }
    side().forEach((enemy) => patchEnemyHp(enemy.id, 0, "dead"));
    const ended = await call("end_encounter", { outcome: "victory" });
    assert.equal("carried" in ended, false, JSON.stringify(ended).slice(0, 300));
  } finally {
    process.env.ENEMY_ITEMS = "rolled";
  }
});

await test("a catalog of more things than a d100 has faces still says which one it is", async () => {
  // A content pack alone has some 180 common things and 400 uncommon ones;
  // the table's own shelf stands in for it here.
  for (let index = 1; index <= 120; index += 1) {
    createHomebrew(world.owner.id, { kind: "item", name: `Charm ${String(index).padStart(3, "0")}`, data: { itemKind: "magic_item", rarity: "common" } });
  }
  partyAt(3);
  const { lots } = await start(ROAD, [1, 2, 120]);
  assert.deepEqual(lots, [20, 2, 120]);
  assert.match(carried("Road Captain")[0].name, /^Charm \d{3}$/);
});

world.close();
finish();
