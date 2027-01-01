// What a swing in a fight is held to, by the book (arc run 2027-01-01, acts I
// to III; SRD 5.1): a gale is on weapons and at any range, a creature has
// advantage only from something the server reads, a tool is an improvised
// weapon whatever it is swung at, water has to be over your head to fight
// under it, and a friend is listed as one.
import assert from "node:assert/strict";
import { combatKit, d20Faces, TRAINED } from "./lib/enforce-combat.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { d20Count, monsterKit } from "./lib/enforce-monsters.mjs";
import { openWorld } from "./lib/enforce-world.mjs";

const { test, finish } = suite("test-enforce-fight-rules-book");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const kit = await combatKit(world);
const mk = await monsterKit(world, kit);
const { getDatabase } = await import("../src/lib/db/core.ts");
const { setClock } = await import("../src/lib/db/clock.ts");
const { normalizeClock } = await import("../src/lib/dm/calendar.ts");
const { distancesFrom } = await import("../src/lib/dm/token-rules.ts");
const { moveToSide } = await import("../src/lib/dm/combat-sides.ts");
const { UNREAD_ADVANTAGE } = await import("../src/lib/dm/first-strike.ts");

const spells = { ability: "int", slots: { 1: { max: 2, used: 0 } }, prepared: [], known: [], cantrips: ["Fire Bolt"] };
const ode = world.addHero({
  name: "Ode", class: "wizard", level: 5, abilities: { str: 16, dex: 14, int: 16 }, proficiencies: TRAINED, maxHp: 200, spellcasting: spells,
  equipment: [{ name: "Longsword", qty: 1 }, { name: "Longbow", qty: 1 }, { name: "Crowbar", qty: 1 }, { name: "Dagger", qty: 1 }],
});
const isk = world.addHero({ name: "Isk", class: "fighter", level: 5, abilities: { str: 16 }, proficiencies: TRAINED, maxHp: 200 });

async function stage(count = 1) {
  await kit.endFight();
  for (const hero of [ode, isk]) {
    world.patch(hero.id, { currentHp: 200, conditions: [], conditionMeta: {} });
  }
  await kit.fight(count, { heroFaces: { [ode.id]: 19, [isk.id]: 18 } });
  kit.giveTurn(ode.id);
  kit.scatter();
  kit.place(ode.id, 5, 5);
  return world.enemies();
}
const due = (enemyId) => kit.enemyTurn(enemyId);
const strike = (enemyId, faces, args = {}) => mk.forced(faces, () => mk.ai(mk.aiTurn(), "enemy_attack", { enemyId, targetCharacterId: ode.id, ...args }));
const d20s = (call) => d20Count(call.rolled);

await test("A gale puts a bow at disadvantage at any range, on both sides, and never a spell or a swing (SRD 5.1, Strong Wind)", async () => {
  const [foe] = await stage();
  getDatabase().prepare("UPDATE battle_maps SET outdoors = 1 WHERE encounter_id = ?").run(world.encounter().id);
  const clock = normalizeClock(world.campaign().clock);
  const wind = (kind) => setClock(world.campaignId, { ...clock, weather: { ...clock.weather, sky: "clear", temperature: "mild", wind: kind } });
  wind("gale");
  // Fifteen feet: inside the thirty the wind used to begin past.
  kit.place(foe.id, 8, 5);
  const shot = await kit.swing(ode.id, foe.id, [15, 14, 3], { weapon: "Longbow" });
  assert.equal(shot.ok, true, shot.error);
  assert.equal(d20Faces(shot.toHit).length, 2, "an arrow 15 ft through a gale flew straight");
  kit.freshTurn();
  const bolt = await kit.swing(ode.id, foe.id, [15, 3, 3], { spell: "Fire Bolt", damage: "1d10" });
  assert.equal(bolt.ok, true, bolt.error);
  assert.equal(d20Faces(bolt.toHit).length, 1, "wind blew a spell aside");
  kit.place(foe.id, 6, 5);
  kit.freshTurn();
  const cut = await kit.swing(ode.id, foe.id, [15, 3], { weapon: "Longsword" });
  assert.equal(d20Faces(cut.toHit).length, 1, "wind blew a sword aside");
  kit.setEnemy(foe.id, { stats: { attacks: [{ name: "Shortbow", toHit: 4, damage: "1d6+2", type: "piercing", ranged: true, rangeFt: 80, longRangeFt: 320 }] } });
  kit.place(foe.id, 8, 5);
  due(foe.id);
  const theirs = await strike(foe.id, [12, 11, 3]);
  assert.equal(theirs.ok, true, theirs.error);
  assert.equal(d20s(theirs), 2, "the foe's arrow flew straight");
  wind("calm");
});

await test("The GM's own reason gives a creature no advantage, and the roll says so; what the server reads still does", async () => {
  const [foe] = await stage();
  kit.place(foe.id, 6, 5);
  due(foe.id);
  // The run's own call.
  const claimed = await strike(foe.id, [12, 3], { advantage: "advantage", advantageSource: "other", advantageReason: "the wizard with a crowbar is standing in the open" });
  assert.equal(claimed.ok, true, claimed.error);
  assert.equal(d20s(claimed), 1, "a reason nobody can check rolled two dice");
  assert.ok(JSON.stringify(claimed.result).includes(UNREAD_ADVANTAGE), JSON.stringify(claimed.result));
  assert.match(UNREAD_ADVANTAGE, /set_condition/, "the note names the way a real circumstance counts");
  kit.freshRound();
  due(foe.id);
  // Without a source it used to be asked for one; there is none to name.
  const bare = await strike(foe.id, [12, 3], { advantage: "advantage", advantageReason: "it has the high ground" });
  assert.equal(bare.ok, true, bare.error);
  assert.equal(d20s(bare), 1);
  world.patch(ode.id, { conditions: ["prone"] });
  kit.freshRound();
  due(foe.id);
  const prone = await strike(foe.id, [12, 11, 3]);
  assert.equal(d20s(prone), 2, "a hero on the ground");
  world.patch(ode.id, { conditions: [] });
  // A disadvantage the GM rules is a kindness to the table and stands.
  kit.freshRound();
  due(foe.id);
  const slipped = await strike(foe.id, [12, 11, 3], { advantage: "disadvantage", advantageSource: "other", advantageReason: "it swings through a hanging net" });
  assert.equal(d20s(slipped), 2);
});

await test("A person at the console still rules a creature's advantage", async () => {
  const [foe] = await stage();
  kit.place(foe.id, 6, 5);
  const ruled = await mk.forced([12, 11, 3], () => world.invoke("enemy_attack", { enemyId: foe.id, targetCharacterId: ode.id, advantage: "advantage", advantageReason: "the floor is oiled" }));
  assert.equal(ruled.ok, true, ruled.error);
  assert.equal(d20s(ruled), 2);
});

await test("A creature helps a friend's attack: its action, beside the target, and the friend's first roll has it (SRD 5.1, Help)", async () => {
  const [one, two] = await stage(2);
  kit.place(one.id, 6, 5);
  kit.place(two.id, 5, 9);
  due(one.id);
  const far = await mk.ai(mk.aiTurn(), "take_action", { enemyId: one.id, action: "help" });
  assert.match(far.error, /name it in targetEnemyId/);
  const helped = await mk.ai(mk.aiTurn(), "take_action", { enemyId: one.id, action: "help", targetEnemyId: two.id, targetCharacterId: ode.id });
  assert.equal(helped.ok, true, helped.error);
  const again = await strike(one.id, [12, 3]);
  assert.match(again.error ?? "", /action/, "the helper's action is spent");
  kit.place(two.id, 4, 5);
  due(two.id);
  const first = await strike(two.id, [12, 11, 3]);
  assert.equal(first.ok, true, first.error);
  assert.equal(d20s(first), 2);
  assert.match(JSON.stringify(first.result), /helped by another creature/);
  assert.ok(!kit.enemy(two.id).conditions.includes("helped"), "the help rode one roll");
  // Not beside the hero: nobody to distract.
  kit.freshRound();
  kit.place(one.id, 12, 5);
  due(one.id);
  const away = await mk.ai(mk.aiTurn(), "take_action", { enemyId: one.id, action: "help", targetEnemyId: two.id, targetCharacterId: ode.id });
  assert.match(away.error, /not within 5 feet of Ode/);
});

await test("A crowbar is the same improvised weapon against a man and a door: 1d4 and Strength, with no training in it", async () => {
  const [foe] = await stage();
  kit.place(foe.id, 6, 5);
  const blow = await kit.swing(ode.id, foe.id, [15, 3], { weapon: "Crowbar" });
  assert.equal(blow.ok, true, blow.error);
  assert.equal(blow.toHit.total, 15 + 3, `Strength alone: ${blow.toHit.total}`);
  assert.equal(blow.damage.total, 3 + 3);
  assert.match(blow.damage.expression ?? JSON.stringify(blow.damage), /1d4/);
  kit.freshTurn();
  const sword = await kit.swing(ode.id, foe.id, [15, 3], { weapon: "Longsword" });
  assert.equal(sword.toHit.total, 15 + 3 + 3, "a trained weapon keeps its training");
});

await test("Water fights like water only where it is over your head: wading is not under it", async () => {
  const [foe] = await stage();
  // A ford: two squares of water with the bank beside them.
  kit.openField([[5, 5, "~"], [5, 6, "~"]]);
  kit.place(ode.id, 5, 5);
  kit.place(foe.id, 6, 5);
  const ford = await kit.swing(ode.id, foe.id, [15, 3], { weapon: "Longsword" });
  assert.equal(ford.ok, true, ford.error);
  assert.equal(d20Faces(ford.toHit).length, 1, "a wader swung as if sunk");
  await world.invoke("apply_damage", { characterId: ode.id, amount: 10, type: "fire" });
  assert.equal(world.sheet(ode.id).currentHp, 190, "fire halved at a ford");
  const lake = [];
  for (let x = 3; x <= 8; x += 1) for (let y = 3; y <= 7; y += 1) lake.push([x, y, "~"]);
  kit.openField(lake);
  kit.freshTurn();
  const sunk = await kit.swing(ode.id, foe.id, [15, 14, 3], { weapon: "Longsword" });
  assert.equal(d20Faces(sunk.toHit).length, 2, "a longsword under a lake");
  kit.freshTurn();
  const dagger = await kit.swing(ode.id, foe.id, [15, 3], { weapon: "Dagger" });
  assert.equal(d20Faces(dagger.toHit).length, 1);
  await world.invoke("apply_damage", { characterId: ode.id, amount: 10, type: "fire" });
  assert.equal(world.sheet(ode.id).currentHp, 185);
});

await test("A friend on the board is listed as a friend after a move, never among the enemies", async () => {
  const [foe, friend] = await stage(2);
  moveToSide(world.campaign(), friend.id, "party", { quiet: true });
  const board = kit.map();
  const { listTokens } = await import("../src/lib/db/battle-maps.ts");
  const tokens = listTokens(board.id);
  const words = JSON.stringify(distancesFrom(tokens, tokens.find((token) => token.refId === ode.id), { x: 5, y: 5 }));
  const [enemies, allies] = [words.match(/Enem[^:]*:([^.]*)/)?.[1] ?? "", words.match(/Allies[^:]*:([^.]*)/)?.[1] ?? ""];
  assert.ok(enemies.includes(kit.enemy(foe.id).displayName), words);
  assert.ok(allies.includes(kit.enemy(friend.id).displayName), words);
  assert.ok(!enemies.includes(kit.enemy(friend.id).displayName), words);
});

await finish();
world.close();
