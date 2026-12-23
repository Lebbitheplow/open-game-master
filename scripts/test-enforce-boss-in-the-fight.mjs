// The boss the party is fighting is in the fight (issue 1567). A storyteller
// registered a villain with set_npc, which writes no stat block, and fielded
// her with two rats: refused, "Unknown monster". Sent again without her it
// ran, the rats died, the fight was won, and the next blow at her brought the
// same two rats back, three times in one scene, until they killed the hero.
//
// ODM's own rules, pinned here (src/lib/dm/cast-foes.ts, repeated-wave.ts):
//   - A hostile Cast member with no stat block is fielded by name, at a
//     challenge fitted to the party and to whoever stands beside them.
//   - A target who is in the story and not in the fight is answered with how
//     to bring them in, never with a servant to hit instead.
//   - Who is hostile, here and out of the fight is said as it opens, while it
//     runs and as it is won.
//   - The storyteller's roster of the creatures that just fell is sent back
//     while such a person stands there. A person's own never is.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-boss-in-the-fight");
const world = await openWorld();
const kit = await combatKit(world);
const clock = await import("../src/lib/db/clock.ts");
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { applyEncounterCall } = await import("../src/lib/dm/encounter-tools.ts");
const { applyExtraEncounterCall } = await import("../src/lib/dm/encounter-tools-extra.ts");
const { handleSetNpc, npcRosterForPrompt } = await import("../src/lib/dm/social-tools.ts");
const { handleAoeDamage } = await import("../src/lib/dm/aoe-damage.ts");
const { hostilesNotInBlock } = await import("../src/lib/dm/cast-foes-scene.ts");
const { personIsHere, repeatsTheFallen, standInCr } = await import("../src/lib/dm/cast-foes-logic.ts");
const { evaluateEncounter } = await import("../src/lib/srd/encounter-math.ts");
const { takeOutOfFight } = await import("../src/lib/dm/fight-removal.ts");
const { listSheets } = await import("../src/lib/db/sheets.ts");
const { getNpcByName, setNpcState } = await import("../src/lib/db/npcs.ts");
const { upsertCurrentLocation } = await import("../src/lib/db/locations.ts");
const { insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");

const BOSS = "Weaver of Rot";
const RATS = { monster: "giant-rat", count: 2 };
const heroes = [1, 2, 3].map((n) =>
  world.addHero({
    name: `Hero ${n}`, class: "fighter", level: 3, abilities: { str: 16, dex: 12 }, proficiencies: TRAINED,
    equipment: [{ name: "Longsword", qty: 1 }],
  }),
);
const hero = heroes[0];

upsertCurrentLocation({ campaignId: world.campaignId, name: "The Rot Lair", description: "" });

// A call the AI GM makes, the way the turn loop runs it.
function ai(name, args) {
  const turn = createDmTurn(world.campaignId, [], "ai");
  const sheets = listSheets(world.campaignId);
  const byId = new Map(sheets.map((sheet) => [sheet.id, sheet]));
  const raw = JSON.stringify(args);
  return (
    applyExtraEncounterCall(world.campaign(), turn, name, raw, sheets, byId)?.result ??
    applyEncounterCall(world.campaign(), turn, name, raw, sheets, byId, { realDiceUserIds: new Set(), toolCallId: null }).result
  );
}

function setNpc(name, args = {}) {
  const out = handleSetNpc(world.campaign(), JSON.stringify({ name, attitude: "hostile", location: "The Rot Lair", gender: "Female", ...args }));
  assert.equal(out.ok, true, out.error);
}

// Every foe standing falls to the ceiling; the last one's result.
function fell() {
  let last = null;
  for (const enemy of world.enemies().filter((each) => each.status === "alive")) {
    kit.setEnemy(enemy.id, { currentHp: 1 });
    last = ai("damage_enemy", { enemyId: enemy.id, amount: 40, source: "hazard", reason: "the ceiling falls" });
    assert.equal(last.ok, true, last.error);
  }
  return last;
}

// A new boss and an hour gone by, so no test reads the last one's fight.
let cast = 0;
async function newBoss(args = {}) {
  await kit.endFight();
  if (cast) {
    setNpc(`${BOSS} ${cast}`, { location: "Far away" });
  }
  clock.advanceClock(world.campaignId, 2, "hours");
  cast += 1;
  const name = `${BOSS} ${cast}`;
  setNpc(name, args);
  return name;
}

await test("A hostile Cast member with no stat block takes the field by name beside her servants, fitted to the party and linked to her record", async () => {
  const boss = await newBoss();
  const out = ai("start_encounter", { enemies: [{ monster: boss, count: 2 }, RATS] });
  assert.equal(out.ok, true, out.error);
  assert.equal(out.enemies.length, 3, "one person, whatever the count");
  assert.match(out.enemies[0].fitted, /fitted to this party/);
  assert.equal(out.enemies[1].fitted, undefined);
  assert.equal(out.notInThisFight, undefined);
  const [row, rat] = world.enemies();
  assert.equal(row.displayName, boss);
  assert.equal(row.npcId, getNpcByName(world.campaignId, boss).id);
  assert.ok(row.cr > rat.cr, "weaker than her own rats");
  assert.doesNotMatch(out.difficulty, /deadly/);
  // Her servants' death does not end it.
  for (const enemy of world.enemies().slice(1)) {
    ai("damage_enemy", { enemyId: enemy.id, amount: 40, source: "hazard", reason: "the ceiling falls" });
  }
  assert.ok(world.encounter(), "the fight ended with her on her feet");
});

await test("Fielded again she is as the last fight left her, and once dead she is refused by name", async () => {
  const boss = await newBoss();
  assert.equal(ai("start_encounter", { enemies: [{ monster: boss }] }).ok, true);
  const [first] = world.enemies();
  kit.setEnemy(first.id, { currentHp: 5 });
  assert.equal(ai("end_encounter", { outcome: "truce" }).ok, true);
  assert.equal(ai("start_encounter", { enemies: [{ monster: boss }] }).ok, true);
  const [again] = world.enemies();
  assert.equal(again.carriedFrom, first.id);
  assert.equal(again.currentHp, 5);
  assert.equal(again.maxHp, first.maxHp);
  fell();
  clock.advanceClock(world.campaignId, 30, "hours");
  const dead = ai("start_encounter", { enemies: [{ monster: boss }] });
  assert.equal(dead.refused, "rules");
  assert.match(dead.error, /died in an earlier fight/);
});

await test("Someone who is not hostile is not made a boss of: the refusal says how to field them, and that the rest wait", async () => {
  await newBoss();
  setNpc("Old Marta", { attitude: "friendly" });
  const out = ai("start_encounter", { enemies: [{ monster: "Old Marta" }, RATS] });
  assert.equal(out.retry, true);
  assert.match(out.error, /Old Marta is in the Cast with no stat block: send \{"monster":"<the nearest creature.*"name":"Old Marta"\}/);
  assert.match(out.error, /send the whole list again/);
  assert.equal(world.encounter(), null);
  const partial = ai("start_encounter", { enemies: [{ monster: "Weaver of" }] });
  assert.match(partial.error, /Named with "Weaver of": .*Weaver of Rot/);
  assert.doesNotMatch(partial.error, /whole list/);
});

await test("A blow at her while only the rats are fielded is answered with how to bring her in, not with a rat", async () => {
  const boss = await newBoss();
  // The rats' one initiative, then the heroes': hero 1 is on their turn.
  world.clearDice();
  world.dice(1, 20, 10, 9);
  const opened = ai("start_encounter", { enemies: [RATS], summary: "Rats in the dark" });
  world.clearDice();
  assert.equal(opened.ok, true, opened.error);
  assert.match(opened.notInThisFight, new RegExp(`${boss}.*add_enemies`));
  assert.match(hostilesNotInBlock(world.campaign()), new RegExp(`NOT in this fight.*${boss}`));
  const swing = await world.invoke("pc_attack", { characterId: hero.id, targetEnemyId: boss, weapon: "Longsword" });
  assert.equal(swing.retry, true);
  assert.match(swing.error, new RegExp(`${boss} is not in this fight.*add_enemies.*"monster":"${boss}"`));
  assert.doesNotMatch(swing.error, /Giant Rat/);
  const sheets = listSheets(world.campaignId);
  const blast = handleAoeDamage(
    world.campaign(), createDmTurn(world.campaignId, [], "ai"),
    JSON.stringify({ enemyIds: [boss], damage: "8d6", damageType: "fire", saveAbility: "dex", dc: 14, reason: "a trap" }),
    sheets, new Map(sheets.map((sheet) => [sheet.id, sheet])),
  );
  assert.match(blast.error, /is not in this fight/);
  const hers = ai("enemy_attack", { enemyId: boss, targetCharacterId: hero.id });
  assert.match(hers.error, /is not in this fight/);
  // An id nobody has still lists who there is.
  const wrong = await world.invoke("pc_attack", { characterId: hero.id, targetEnemyId: "nobody", weapon: "Longsword" });
  assert.match(wrong.error, /Use one of: Giant Rat 1/);
  const joined = ai("add_enemies", { enemies: [{ monster: boss }] });
  assert.equal(joined.ok, true, joined.error);
  assert.match(joined.added[0].fitted, /fitted to this party/);
  assert.equal(hostilesNotInBlock(world.campaign()), "");
});

await test("The rats fall and she never fought: the end says so, the state says so, and the same rats are sent back until she is in it", async () => {
  const boss = await newBoss();
  assert.equal(ai("start_encounter", { enemies: [RATS] }).ok, true);
  const end = fell();
  assert.equal(end.outcome, "victory");
  assert.match(end.stillStanding, new RegExp(`Still standing.*${boss}.*start_encounter.*"monster":"${boss}"`));
  assert.match(hostilesNotInBlock(world.campaign()), new RegExp(`${boss}.*never in the fight just won`));
  const swing = await world.invoke("pc_attack", { characterId: hero.id, targetEnemyId: boss, weapon: "Longsword" });
  assert.match(swing.error, new RegExp(`Call start_encounter first\\. The fight is with ${boss}: \\{"enemies":\\[\\{"monster":"${boss}"\\}\\]\\}`));
  for (const roster of [[RATS], [{ monster: "giant rat", name: "Rotten Rat", count: 3 }]]) {
    const again = ai("start_encounter", { enemies: roster });
    assert.equal(again.retry, true, "the wave that just fell came back without her");
    assert.match(again.error, new RegExp(`Giant Rat 1 and Giant Rat 2 fell to the party, and.*${boss}`));
    assert.equal(world.encounter(), null);
  }
  const right = ai("start_encounter", { enemies: [{ monster: boss }, RATS] });
  assert.equal(right.ok, true, right.error);
});

await test("A fight whose last foe ran is a fight won: she is still named, and neither the fallen nor the fled come again without her (morale ends most fights so)", async () => {
  const boss = await newBoss();
  assert.equal(ai("start_encounter", { enemies: [RATS] }).ok, true);
  const [first, second] = world.enemies();
  kit.setEnemy(first.id, { currentHp: 1 });
  assert.equal(ai("damage_enemy", { enemyId: first.id, amount: 40, source: "hazard", reason: "the ceiling falls" }).ok, true);
  const end = ai("end_encounter", { outcome: "enemies_fled" });
  assert.match(end.stillStanding ?? "", new RegExp(`Still standing.*${boss}`), JSON.stringify(end));
  assert.match(hostilesNotInBlock(world.campaign()), new RegExp(`${boss}.*never in the fight`));
  const again = ai("start_encounter", { enemies: [RATS] });
  assert.equal(again.retry, true, "the same rats came back without her");
  assert.match(again.error, new RegExp(`Giant Rat 1 fell to the party and Giant Rat 2 ran from it, and ${boss}.*returning=<enemyId>`));
  assert.equal(world.encounter(), null);
  // The one that ran may turn back as itself.
  assert.equal(ai("start_encounter", { enemies: [{ monster: "giant-rat", returning: second.id }] }).ok, true);
});

await test("Taken out of the fight by hand, she is not asked straight back in, while it runs or once it is won", async () => {
  const boss = await newBoss();
  // Her initiative, the rats' one, then the heroes': hero 1 is on their turn.
  world.clearDice();
  world.dice(1, 1, 20, 10, 9);
  assert.equal(ai("start_encounter", { enemies: [{ monster: boss }, RATS] }).ok, true);
  world.clearDice();
  const hers = world.enemies().find((enemy) => enemy.displayName === boss);
  assert.ok(takeOutOfFight(world.campaign(), hers.id));
  assert.equal(hostilesNotInBlock(world.campaign()), "", "GAME STATE asks for her with add_enemies");
  for (const refused of [
    ai("enemy_attack", { enemyId: boss, targetCharacterId: hero.id }),
    await world.invoke("pc_attack", { characterId: hero.id, targetEnemyId: boss, weapon: "Longsword" }),
    ai("aoe_damage", { enemyIds: [boss], damage: "2d6", damageType: "fire", saveAbility: "dex", dc: 12, reason: "a trap" }),
  ]) {
    assert.match(refused.error, new RegExp(`${boss} was taken out of this fight and is not in it: go on without it`));
    assert.doesNotMatch(refused.error, /add_enemies/);
  }
  const end = fell();
  assert.equal(end.outcome, "victory");
  assert.equal(end.stillStanding, undefined);
  assert.equal(hostilesNotInBlock(world.campaign()), "");
  // The lead can still have her come back.
  assert.equal(ai("start_encounter", { enemies: [{ monster: boss }] }).ok, true);
});

await test("What the repeat guard leaves alone: other creatures, a person's own call, a prepared fight, a boss sent elsewhere, an hour later", async () => {
  await newBoss();
  const won = () => {
    assert.equal(ai("start_encounter", { enemies: [{ monster: "wolf" }] }).ok, true);
    fell();
  };
  won();
  assert.equal(ai("start_encounter", { enemies: [{ monster: "goblin" }] }).ok, true, "goblins are not the wolf");
  await kit.endFight();
  clock.advanceClock(world.campaignId, 2, "hours");
  won();
  const typed = await world.invoke("start_encounter", { enemies: "wolf" });
  assert.equal(typed.ok, true, typed.error);
  await kit.endFight();
  clock.advanceClock(world.campaignId, 2, "hours");
  insertEncounterTemplate({ campaignId: world.campaignId, name: "The second wolf", enemies: [{ monster: "wolf", count: 1 }], notes: "", battlefield: "", map: null, createdByUserId: world.owner.id });
  won();
  const prepared = ai("run_prepared_encounter", { name: "The second wolf" });
  assert.equal(prepared.ok, true, prepared.error);
  await kit.endFight();
  clock.advanceClock(world.campaignId, 2, "hours");
  won();
  clock.advanceClock(world.campaignId, 2, "hours");
  assert.equal(ai("start_encounter", { enemies: [{ monster: "wolf" }] }).ok, true, "an hour on it is another wolf");
  fell();
  setNpc(`${BOSS} ${cast}`, { location: "Far away" });
  const others = ai("start_encounter", { enemies: [{ monster: "wolf" }] });
  assert.equal(others.ok, true, others.error);
  assert.match(others.again, /these are others/);
});

await test("Only somebody free, living, hostile and here is said to be missing", async () => {
  const boss = await newBoss();
  const npc = () => getNpcByName(world.campaignId, boss);
  assert.equal(ai("start_encounter", { enemies: [RATS] }).ok, true);
  const missing = () => hostilesNotInBlock(world.campaign());
  const state = npc().state;
  assert.match(missing(), new RegExp(boss));
  for (const change of [{ condition: "dead" }, { condition: "unconscious" }, { custody: "captive", heldBy: "Hero 1" }, { withParty: true }]) {
    setNpcState(npc().id, { ...state, ...change });
    assert.equal(missing(), "", JSON.stringify(change));
  }
  setNpcState(npc().id, state);
  setNpc(boss, { attitude: "indifferent" });
  assert.equal(missing(), "");
  setNpc(boss, { location: "Ravenport" });
  assert.equal(missing(), "");
  // Registered with no place, the fight's own line puts her there.
  await newBoss({ location: undefined });
  const named = `${BOSS} ${cast}`;
  assert.equal(ai("start_encounter", { enemies: [{ monster: "wolf" }], summary: "A wolf in the dark" }).notInThisFight, undefined);
  await kit.endFight();
  assert.match(ai("start_encounter", { enemies: [{ monster: "goblin" }], summary: `The ${named} sends a goblin` }).notInThisFight, new RegExp(named));
});

await test("A roster past the ceiling keeps her and loses servants", async () => {
  const boss = await newBoss();
  const out = ai("start_encounter", { enemies: [{ monster: boss }, { monster: "ogre", count: 3 }] });
  assert.equal(out.retry, true);
  assert.match(out.error, new RegExp(`Too deadly.*Keep ${boss} in it: the ones to leave out are the others`));
  const plain = ai("start_encounter", { enemies: [{ monster: "ogre", count: 6 }] });
  assert.match(plain.error, /Too deadly/);
  assert.doesNotMatch(plain.error, /Keep/);
});

await test("GAME STATE's roster says a hostile person with no stat block can be fielded by name", async () => {
  const boss = await newBoss();
  const entry = (name) => npcRosterForPrompt(world.campaignId).find((npc) => npc.name === name);
  assert.equal(entry(boss).fitted, true);
  assert.equal(entry("Old Marta").fitted, false);
});

await test("The fitted challenge is the most this party can meet short of deadly, and never past the strongest hero by more than one", () => {
  const parties = [[1], [1, 1, 1, 1], [3, 3, 3], [5, 5, 5, 5], [10, 10, 10, 10], [20, 20, 20, 20, 20, 20]];
  for (const levels of parties) {
    for (const difficulty of ["easy", "normal", "hard", "deadly"]) {
      const cr = standInCr(levels, [], [], 1, difficulty);
      assert.ok(cr > 0 && cr <= Math.max(...levels) + 1, `${levels} ${difficulty}: ${cr}`);
      assert.doesNotMatch(evaluateEncounter(levels, [cr]).verdict, /deadly/);
    }
  }
  assert.ok(standInCr([3, 3, 3], [0.125, 0.125], [], 1, "normal") < standInCr([3, 3, 3], [], [], 1, "normal"), "servants beside them cost something");
  assert.ok(standInCr([3, 3, 3], [], [], 2, "normal") < standInCr([3, 3, 3], [], [], 1, "normal"), "two bosses share it");
});

await test("Who is here, and what is the same wave, by whole names in any table's language", () => {
  const who = (location, place, told = "") => personIsHere({ names: ["Ткачиха гнили", "Weaver"], location }, place, told);
  assert.equal(who("Логово Гнили", "логово гнили"), true);
  assert.equal(who("Ravenport", "The Rot Lair", "The Weaver waits"), false, "her own place is known, and it is not here");
  assert.equal(who("The Rot Lair, inner chamber", "The Rot Lair", "The Weaver waits"), true);
  assert.equal(who("", "The Rot Lair"), false);
  assert.equal(who("", "", "Ткачиха гнили и её крысы"), true);
  const rat = { kind: "giant-rat", known: false };
  assert.equal(repeatsTheFallen([rat, rat, rat], ["giant-rat"]), true);
  assert.equal(repeatsTheFallen([rat, { kind: "wolf", known: false }], ["giant-rat"]), false);
  assert.equal(repeatsTheFallen([{ ...rat, known: true }], ["giant-rat"]), false);
  assert.equal(repeatsTheFallen([], ["giant-rat"]), false);
});

finish();
