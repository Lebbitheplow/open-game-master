// A hero the enemies have not found is out of their reach (issue 1501, step
// 2). The AI's aimed calls (enemy_attack, cast_at_player, a creature's
// one-target ability through aoe_damage) are refused with a retry that names
// who the side has found; an area still catches whoever stands in it; a
// clear view from anyone on the side ends the hiding; and the turns the
// server plays for an enemy never pick a hero it could not be told to attack
// (src/lib/dm/enemy-found.ts, the rules in enemy-found-logic.ts).
//
// SRD 5.1, Hiding and Unseen Attackers and Targets: a hidden creature is
// unseen and unheard, so its place is not known; one merely unseen (dark,
// fog, invisible) is attacked at disadvantage where it stands.
import assert from "node:assert/strict";
import { clearDice, dice, diceLog, openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { monsterKit, ROWS } from "./lib/enforce-monsters.mjs";

const { test, finish } = suite("test-enforce-enemy-found");

const world = await openWorld({ campaign: { maxPlayers: 4 } });
const kit = await combatKit(world);
const mk = await monsterKit(world, kit);
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { setEncounterSides } = await import("../src/lib/db/encounters.ts");
const { listSheets } = await import("../src/lib/db/sheets.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { dispatchAdjudication } = await import("../src/lib/dm/invoke-dispatch.ts");
const { autoActSkippedEnemies } = await import("../src/lib/dm/encounter-tools.ts");
const { playMonsterTurns } = await import("../src/lib/dm/delegate.ts");
const { buildPlayerMapView } = await import("../src/lib/battlemap/view.ts");
const { sightedLine, sightedNote, unfoundRefusal } = await import("../src/lib/dm/enemy-found-logic.ts");

const vex = world.addHero({
  name: "Vex", class: "rogue", level: 5, maxHp: 80, proficiencies: TRAINED,
  abilities: { str: 10, dex: 16, con: 14, int: 10, wis: 10, cha: 10 },
  equipment: [{ name: "Shortsword", qty: 1, equipped: true }],
});
const kara = world.addHero({
  name: "Kara", class: "fighter", level: 5, maxHp: 80, proficiencies: TRAINED,
  abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 },
  equipment: [{ name: "Longsword", qty: 1, equipped: true }],
});
const heroes = [vex, kara];

// Where everyone stands. A low wall is seen over and gives the one directly
// behind it half cover (src/lib/battlemap/los.ts), so a hero in a NOOK is in
// reach of an attack and in nobody's clear view: the board a Hide allows.
const NOOK = { [vex.id]: [5, 2], [kara.id]: [12, 2] };
const WALLS = [[4, 3, "|"], [5, 3, "|"], [6, 3, "|"], [11, 3, "|"], [12, 3, "|"], [13, 3, "|"]];
const POST = [8, 4];

const hidden = (hero) => world.sheet(hero.id).conditions.includes("hidden");
const hide = (hero) => world.patch(hero.id, { conditions: ["hidden"], conditionMeta: { hidden: { rounds: 10 } } });
const d20s = () => diceLog().filter((die) => die.sides === 20).length;

// `count` enemies (dummies, or `row`'s block) at their post south of the low
// walls, Vex hidden in his nook, Kara in the open beside the first of them.
async function stage(count = 1, row = null) {
  await kit.endFight();
  await kit.fight(count, { heroFaces: Object.fromEntries(heroes.map((hero, index) => [hero.id, 20 - index])) });
  kit.openField(WALLS);
  const fielded = world.enemies();
  fielded.forEach((enemy, index) => {
    if (row) {
      mk.stage(enemy.id, row);
    }
    kit.place(enemy.id, POST[0], POST[1] + index * 2);
  });
  kit.place(vex.id, ...NOOK[vex.id]);
  kit.place(kara.id, POST[0] + 1, POST[1]);
  for (const hero of heroes.slice(2)) {
    kit.place(hero.id, 1, 9);
  }
  hide(vex);
  clearDice();
  diceLog();
  return fielded.map((enemy) => kit.enemy(enemy.id));
}

// The model's call on a DM turn of the AI's own, the enemy its to play.
function aiTurn(enemy) {
  const turn = createDmTurn(world.campaignId, [], "ai");
  const encounter = world.encounter();
  kit.saveEncounter({ ...encounter, legendary: { ...encounter.legendary, handoff: { turnId: turn.id, enemyIds: [enemy.id] } } });
  return turn;
}
function ai(turn, name, args) {
  const sheets = listSheets(world.campaignId);
  return dispatchAdjudication(name, JSON.stringify(args), { campaign: world.campaign(), turn, sheets, sheetsById: new Map(sheets.map((sheet) => [sheet.id, sheet])), realDiceUserIds: new Set() });
}
// The turn the storyteller skipped, played by the server.
function backstop(enemy) {
  // The handoff is off the encounter by the time the server plays (it is the
  // close of the turn that took it), and the pointer is on a character.
  const turn = createDmTurn(world.campaignId, [], "ai");
  const sheets = listSheets(world.campaignId);
  autoActSkippedEnemies(world.campaign(), turn, world.encounter(), [enemy.id], sheets, new Map(sheets.map((sheet) => [sheet.id, sheet])));
  return listRecentMessages(world.campaignId, 50).filter((message) => message.content.startsWith("Skipped enemy turns")).at(-1)?.content ?? "";
}
// The refusal an enemy's call at Vex gets, word for word.
const notFound = (enemy, found) =>
  unfoundRefusal({ attacker: enemy.displayName, target: "Vex", found: found.map((hero) => ({ id: hero.id, name: world.sheet(hero.id).name })), board: true }).error;

await test("the AI's attack on a hero the enemy's side has not found is refused as a retry, with who it has found, and nothing is spent", async () => {
  const [goblin] = await stage();
  const before = kit.token(goblin.id);
  const turn = aiTurn(goblin);
  const out = await ai(turn, "enemy_attack", { enemyId: goblin.id, targetCharacterId: vex.id });
  assert.equal(out.error, notFound(goblin, [kara]), JSON.stringify(out));
  assert.match(out.error, new RegExp(`^${goblin.displayName}'s side has not found Vex: Vex is hidden`));
  assert.ok(out.error.includes(`Kara (${kara.id})`), "the retry needs no search of the state");
  assert.equal(out.retry, true, "aimed again, not narrated as a ruling");
  assert.equal(out.refused, undefined);
  assert.equal(out.stop, "target");
  assert.equal(diceLog().length, 0, "no die was rolled");
  assert.deepEqual([kit.token(goblin.id).x, kit.token(goblin.id).y], [before.x, before.y], "it did not walk in");
  assert.equal(hidden(vex), true);
  // The same turn, aimed at the one it has found: its action is still its own.
  dice(10, 3);
  const swung = await ai(turn, "enemy_attack", { enemyId: goblin.id, targetCharacterId: kara.id });
  assert.equal(swung.error, undefined, JSON.stringify(swung));
  assert.equal(clearDice(), 0);
});

await test("a person running the table at the console keeps a free hand: the attack on a hidden hero is rolled, at disadvantage", async () => {
  const [goblin] = await stage();
  kit.place(vex.id, POST[0] - 1, POST[1]);
  // Two d20s for the disadvantage, the lower one a miss.
  dice(15, 3);
  const out = await world.invoke("enemy_attack", { enemyId: goblin.id, targetCharacterId: vex.id });
  assert.equal(out.ok, true, out.error);
  assert.equal(d20s(), 2);
  assert.equal(clearDice(), 0);
});

await test("a clear view ends the hiding: the creature that sees the hero attacks, with no disadvantage, and the result says why", async () => {
  const [goblin] = await stage();
  // Out of the nook and beside the goblin, in the open.
  kit.place(vex.id, POST[0] - 1, POST[1]);
  dice(10, 3);
  const out = await ai(aiTurn(goblin), "enemy_attack", { enemyId: goblin.id, targetCharacterId: vex.id });
  assert.equal(out.error, undefined, JSON.stringify(out));
  assert.equal(out.conditionEffects?.[0], sightedNote("Vex", goblin.displayName), JSON.stringify(out.conditionEffects));
  assert.equal(d20s(), 1, "one d20: the target is no longer unseen");
  assert.equal(clearDice(), 0);
  assert.equal(hidden(vex), false);
});

await test("what one of them sees, the side has found: another's clear view opens the attack to all of them", async () => {
  const [goblin, lookout] = await stage(2);
  // The lookout stands beside Vex, behind the low wall with him.
  kit.place(lookout.id, NOOK[vex.id][0], NOOK[vex.id][1] - 1);
  dice(10, 3);
  const out = await ai(aiTurn(goblin), "enemy_attack", { enemyId: goblin.id, targetCharacterId: vex.id });
  assert.equal(out.error, undefined, JSON.stringify(out));
  assert.equal(out.conditionEffects?.[0], sightedNote("Vex", lookout.displayName));
  assert.equal(hidden(vex), false);
  clearDice();
});

await test("a creature turned to the party's side finds nobody for the enemies: its clear view ends no hiding, and it is one they may aim at", async () => {
  const [goblin, turned] = await stage(2);
  // Beside Vex behind the low wall, where its view found him a test ago.
  kit.place(turned.id, NOOK[vex.id][0], NOOK[vex.id][1] - 1);
  setEncounterSides(world.encounter().id, { ...world.encounter().sides, [turned.id]: "party" });
  const out = await ai(aiTurn(goblin), "enemy_attack", { enemyId: goblin.id, targetCharacterId: vex.id });
  assert.match(String(out.error), new RegExp(`^${goblin.displayName}'s side has not found Vex: Vex is hidden`), JSON.stringify(out));
  assert.equal(out.retry, true);
  assert.ok(out.error.includes(`Kara (${kara.id})`) && out.error.includes(`${turned.displayName} (${turned.id})`), out.error);
  assert.equal(diceLog().length, 0);
  assert.equal(hidden(vex), true);
});

await test("unseen is not hidden: an invisible hero who has not hidden is attacked where they stand, at disadvantage", async () => {
  const [goblin] = await stage();
  world.patch(vex.id, { conditions: ["invisible"], conditionMeta: {} });
  kit.place(vex.id, POST[0] - 1, POST[1]);
  dice(15, 3);
  const out = await ai(aiTurn(goblin), "enemy_attack", { enemyId: goblin.id, targetCharacterId: vex.id });
  assert.equal(out.error, undefined, JSON.stringify(out));
  assert.equal(d20s(), 2);
  assert.equal(clearDice(), 0);
});

await test("with no board the fiction decides who is seen: the hidden hero stays out of reach until they attack", async () => {
  const { beginBoardlessFight } = await import("./lib/enforce-resources.mjs");
  await kit.endFight();
  await beginBoardlessFight(world, [{ monster: "goblin", count: 1 }], { heroFaces: { [vex.id]: 20, [kara.id]: 19 } });
  const [goblin] = world.enemies();
  hide(vex);
  diceLog();
  const out = await ai(aiTurn(goblin), "enemy_attack", { enemyId: goblin.id, targetCharacterId: vex.id });
  assert.equal(
    out.error,
    unfoundRefusal({ attacker: goblin.displayName, target: "Vex", found: [{ id: kara.id, name: "Kara" }], board: false }).error,
    JSON.stringify(out),
  );
  assert.equal(out.retry, true);
  assert.equal(diceLog().length, 0);
});

// A creature whose one special action picks its creature: a spit, a gaze.
const SPITTER = {
  name: "Spitter", size: "Medium", type: "Monstrosity", armor_class: 12, hit_points: 60, cr: 2,
  actions: [
    { name: "Claw", desc: "Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.", attack_bonus: 4, damage_dice: "1d6", damage_bonus: 2 },
    { name: "Poison Spit", desc: "The spitter spits at one creature it can see within 30 ft. of it. The target must make a DC 13 Constitution saving throw, taking 10 (3d6) poison damage on a failed save, or half as much damage on a successful one." },
  ],
};

await test("an ability aimed at one hero is the same act by either tool: refused for the AI, rolled for a person, and rolled once the hero is in view", async () => {
  const [spitter] = await stage(1, SPITTER);
  const spit = { casterEnemyId: spitter.id, enemyAbility: "Poison Spit" };
  const turn = aiTurn(spitter);
  const aimed = await ai(turn, "cast_at_player", { characterId: vex.id, ...spit });
  assert.equal(aimed.error, notFound(spitter, [kara]), JSON.stringify(aimed));
  assert.equal(aimed.retry, true);
  assert.equal(aimed.stop, "target");
  // The same use named through the area tool, with no area on its block.
  const listed = await ai(turn, "aoe_damage", { characterIds: [vex.id], ...spit });
  assert.equal(listed.error, notFound(spitter, [kara]), JSON.stringify(listed));
  assert.equal(listed.retry, true);
  assert.equal(diceLog().length, 0, "no save was rolled, and the spit is not spent");
  assert.equal(hidden(vex), true);
  // The console, the same spit: it lands.
  const byHand = await mk.forced([1, 2, 2, 2], () => world.invoke("cast_at_player", { characterId: vex.id, ...spit }));
  assert.equal(byHand.ok, true, byHand.error);

  // In the open the spitter sees him: the hiding ends and the AI's spit is rolled.
  const [again] = await stage(1, SPITTER);
  kit.place(vex.id, POST[0] - 1, POST[1]);
  dice(1, 2, 2, 2);
  const seen = await ai(aiTurn(again), "cast_at_player", { characterId: vex.id, casterEnemyId: again.id, enemyAbility: "Poison Spit" });
  clearDice();
  assert.equal(seen.error, undefined, JSON.stringify(seen));
  assert.equal(seen.found, sightedNote("Vex", again.displayName));
  assert.equal(hidden(vex), false);
});

await test("a spell that picks its creature is held, and an area catches whoever stands in it, found or not", async () => {
  const [lich] = await stage(1, ROWS.lich);
  const blight = await ai(aiTurn(lich), "cast_at_player", { characterId: vex.id, casterEnemyId: lich.id, spell: "Blight" });
  assert.equal(blight.error, notFound(lich, [kara]), JSON.stringify(blight));
  assert.equal(blight.retry, true);
  assert.equal(diceLog().length, 0, "no save, and no slot spent on it");
  // Fireball needs to have found nobody.
  dice(1, ...new Array(8).fill(1));
  const fireball = await ai(aiTurn(lich), "aoe_damage", { characterIds: [vex.id], casterEnemyId: lich.id, spell: "Fireball" });
  clearDice();
  assert.equal(fireball.error, undefined, JSON.stringify(fireball));
  assert.ok(world.sheet(vex.id).currentHp < 80, "the blast reached him behind the wall");

  // The same for a creature's own area: a dragon breathes over the nook.
  const [dragon] = await stage(1, ROWS.adultRedDragon);
  dice(...new Array(19).fill(1));
  const breath = await ai(aiTurn(dragon), "aoe_damage", { characterIds: [vex.id], casterEnemyId: dragon.id, enemyAbility: "Fire Breath" });
  clearDice();
  assert.equal(breath.error, undefined, JSON.stringify(breath));
  // And its bite, which picks him, is not: one of them has to find him first.
  kit.freshRound();
  const bite = await ai(aiTurn(dragon), "enemy_attack", { enemyId: dragon.id, targetCharacterId: vex.id });
  assert.equal(bite.error, notFound(dragon, [kara]), JSON.stringify(bite));
});

await test("a turn the server plays for an enemy goes for one its side has found, and looks for them when it has found nobody", async () => {
  const [goblin] = await stage();
  // Vex is the nearer; Kara is across the field, in the open.
  kit.place(kara.id, POST[0] + 5, POST[1]);
  dice(10, 3);
  const swung = backstop(goblin);
  clearDice();
  assert.match(swung, new RegExp(`${goblin.displayName}.*Kara`), swung);
  assert.doesNotMatch(swung, /Vex/);
  assert.equal(hidden(vex), true);

  // Both in their nooks: there is nobody for it to pick.
  const [alone] = await stage();
  kit.place(kara.id, ...NOOK[kara.id]);
  hide(kara);
  dice(1);
  const stood = backstop(alone);
  clearDice();
  assert.ok(stood.includes(`${alone.displayName} searches and finds no one.`), stood);
  assert.equal(d20s(), 1, "one look round, and no attack");
  assert.equal(hidden(vex) && hidden(kara), true);

  // One of them walks out beside it: found by its clear view, and attacked.
  const [watcher] = await stage();
  kit.place(kara.id, ...NOOK[kara.id]);
  hide(kara);
  kit.place(vex.id, POST[0] - 1, POST[1]);
  dice(10, 3);
  const caught = backstop(watcher);
  clearDice();
  assert.ok(caught.includes(sightedLine("Vex")), caught);
  assert.match(caught, new RegExp(`${watcher.displayName}.*Vex`), caught);
  assert.equal(hidden(vex), false);
  assert.equal(hidden(kara), true);
});

await test("the console's run-the-monsters pass picks among the heroes the side has found too", async () => {
  const due = (enemy) => {
    const encounter = world.encounter();
    kit.saveEncounter({ ...encounter, legendary: { ...encounter.legendary, due: [enemy.id] } });
  };
  const [goblin] = await stage();
  kit.place(kara.id, ...NOOK[kara.id]);
  hide(kara);
  due(goblin);
  dice(1);
  const none = await playMonsterTurns(world.campaign());
  clearDice();
  assert.deepEqual(none.notes, [`${goblin.displayName} searches and finds no one.`], JSON.stringify(none));
  assert.equal(d20s(), 1);

  // Vex is the nearest, and not found: it goes for Kara, in the open.
  const [next] = await stage();
  due(next);
  dice(10, 3);
  const ran = await playMonsterTurns(world.campaign());
  clearDice();
  assert.match(ran.notes.join(" "), /Kara/, JSON.stringify(ran));
  assert.doesNotMatch(ran.notes.join(" "), /Vex/);
  assert.equal(hidden(vex), true);
});

await test("the board's likely intent passes over a hero the enemies have not found, and reading it ends no hiding", async () => {
  const [goblin] = await stage();
  kit.place(kara.id, POST[0] + 5, POST[1]);
  const guess = () => buildPlayerMapView(world.campaignId, world.owner.id)?.intents?.find((intent) => intent.actorTokenId === kit.token(goblin.id).id);
  assert.equal(guess()?.targetTokenId, kit.token(kara.id).id, JSON.stringify(guess()));
  // Found, the nearer one is its mark again.
  world.patch(vex.id, { conditions: [], conditionMeta: {} });
  assert.equal(guess()?.targetTokenId, kit.token(vex.id).id, JSON.stringify(guess()));
  // In plain view and still marked hidden: the badge says where it would go,
  // and drawing the board changes nobody's sheet.
  hide(vex);
  kit.place(vex.id, POST[0] - 1, POST[1]);
  assert.equal(guess()?.targetTokenId, kit.token(vex.id).id);
  assert.equal(hidden(vex), true);
});

// ---- the enemies' answer: Search (src/lib/dm/enemy-search.ts) ----

const hidWith = (hero, stealth) => world.patch(hero.id, { conditions: ["hidden"], conditionMeta: { hidden: { rounds: 10, stealth } } });
const search = (enemy, turn = aiTurn(enemy)) => ai(turn, "take_action", { enemyId: enemy.id, action: "search" });

await test("an enemy's Search is one Perception check against each hider's own Stealth: beaten finds them, a tie keeps them hidden, and it costs the action", async () => {
  const [goblin] = await stage();
  const skill = goblin.stats.skills?.perception ?? (goblin.stats.senses?.passivePerception ?? 10) - 10;
  hidWith(vex, 12 + skill);
  kit.place(kara.id, ...NOOK[kara.id]);
  hidWith(kara, 11 + skill);
  dice(12);
  const turn = aiTurn(goblin);
  const out = await search(goblin, turn);
  clearDice();
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(d20s(), 1, "one check for the whole look round");
  assert.equal(hidden(vex), true, "a tie keeps the hider hidden");
  assert.equal(hidden(kara), false);
  assert.match(out.applied, new RegExp(`Perception ${12 + skill}\\. It finds Kara \\(Stealth ${11 + skill}\\).*Vex \\(Stealth ${12 + skill}\\) stays hidden`), out.applied);
  // Its action is gone: no attack on the one it found.
  const after = await ai(turn, "enemy_attack", { enemyId: goblin.id, targetCharacterId: kara.id });
  assert.match(String(after.error), /search/i, JSON.stringify(after));
});

await test("Hide keeps the Stealth it was rolled with, and a hiding laid by hand is searched against the passive score", async () => {
  const [goblin] = await stage();
  world.patch(vex.id, { conditions: [], conditionMeta: {} });
  kit.giveTurn(vex.id);
  dice(15);
  const hid = await world.invoke("take_action", { characterId: vex.id, action: "hide" });
  clearDice();
  assert.equal(hid.result?.hidden, true, JSON.stringify(hid));
  assert.equal(world.sheet(vex.id).conditionMeta.hidden.stealth, hid.result.stealth);

  const [other] = await stage();
  dice(20);
  const out = await search(other);
  clearDice();
  assert.match(out.applied, /Vex \(Stealth 1\d\)/, JSON.stringify(out));
  assert.ok(goblin);
});

await test("nobody hidden, nobody to search for: refused by the rules, and nothing is spent", async () => {
  const [goblin] = await stage();
  world.patch(vex.id, { conditions: [], conditionMeta: {} });
  const turn = aiTurn(goblin);
  const out = await search(goblin, turn);
  assert.equal(out.refused, "rules", JSON.stringify(out));
  assert.match(out.error, /Nothing was spent\.$/);
  dice(10, 3);
  const swung = await ai(turn, "enemy_attack", { enemyId: goblin.id, targetCharacterId: vex.id });
  clearDice();
  assert.ok(!swung.error, JSON.stringify(swung));
});

await test("a lone hidden hero does not hold the enemies still: the skipped turn searches, and the next one attacks who it found", async () => {
  const [goblin, second] = await stage(2);
  kit.place(kara.id, ...NOOK[kara.id]);
  hidWith(vex, 5);
  hidWith(kara, 40);
  dice(15);
  const looked = backstop(goblin);
  clearDice();
  assert.ok(looked.includes(`${goblin.displayName} searches and finds Vex.`), looked);
  assert.equal(hidden(vex), false);
  dice(10, 3);
  const hit = backstop(second);
  clearDice();
  assert.match(hit, new RegExp(`${second.displayName}.*Vex`), hit);
});

await test("a grifter who vanished in plain sight is not found by standing in view", async () => {
  const slip = world.addHero({ name: "Slip", class: "grifter", level: 18, maxHp: 80, abilities: { dex: 16 } });
  heroes.push(slip);
  const [goblin] = await stage();
  world.patch(vex.id, { conditions: [], conditionMeta: {} });
  kit.place(slip.id, POST[0] - 1, POST[1]);
  hide(slip);
  const out = await ai(aiTurn(goblin), "enemy_attack", { enemyId: goblin.id, targetCharacterId: slip.id });
  assert.match(String(out.error), new RegExp(`^${goblin.displayName}'s side has not found Slip: Slip is hidden`), JSON.stringify(out));
  assert.equal(out.retry, true);
  assert.equal(hidden(slip), true);
  assert.equal(diceLog().length, 0);
});

world.close();
finish();
