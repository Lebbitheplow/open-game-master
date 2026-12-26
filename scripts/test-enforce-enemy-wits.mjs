// Enemies fight with their own wits (issue 1501, step 4). Whom a creature
// goes for is read from the Intelligence on its stat block and whether its
// side's leader stands (src/lib/dm/intent.ts rankAims), and the three places
// the server picks an enemy's target ask that one reading: the badge on the
// board, the turn the server plays for an enemy the storyteller skipped, and
// the console's "run the monsters" (its prompt for the monster's model, and
// its fallback when that model gives no answer). So the badge never names one
// hero while the blow lands on another.
//
// As ruled on the issue: nothing of it is in the storyteller's prompt, no
// tool changes, and a target choice is never refused on these grounds.
import assert from "node:assert/strict";
import { clearDice, dice, diceLog, openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";
import { failure, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-enemy-wits");

const world = await openWorld({ campaign: { maxPlayers: 4 } });
const kit = await combatKit(world);
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { setEncounterSides, setEnemyBroken } = await import("../src/lib/db/encounters.ts");
const { listSheets } = await import("../src/lib/db/sheets.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { dispatchAdjudication } = await import("../src/lib/dm/invoke-dispatch.ts");
const { autoActSkippedEnemies } = await import("../src/lib/dm/encounter-tools.ts");
const { playMonsterTurns } = await import("../src/lib/dm/delegate.ts");
const { buildPlayerMapView } = await import("../src/lib/battlemap/view.ts");
const { WITS_WORDS } = await import("../src/lib/dm/intent.ts");
const { estimateTokens } = await import("../src/lib/dm/context-budget.ts");

const kara = world.addHero({
  name: "Kara", class: "fighter", level: 5, maxHp: 80, proficiencies: TRAINED,
  abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 },
  equipment: [{ name: "Longsword", qty: 1, equipped: true }],
});
const vex = world.addHero({
  name: "Vex", class: "rogue", level: 5, maxHp: 80, proficiencies: TRAINED,
  abilities: { str: 10, dex: 16, con: 14, int: 10, wis: 10, cha: 10 },
  equipment: [{ name: "Shortsword", qty: 1, equipped: true }],
});
const heroes = [kara, vex];

// The enemy's post, Kara two squares from it and unhurt, Vex four squares
// from it and hurt: within the dummy's walk of six squares and a step, so a
// creature that finishes the hurt goes for Vex and every other for Kara.
const POST = [8, 4];
const NEAR = [10, 4];
const HURT = [12, 4];
const AWAY = [2, 9];

// The dummy block with the Intelligence a test is about, or none at all.
const witted = (intelligence, more = {}) => ({
  stats: { ...more, abilities: intelligence === null ? undefined : { ...DUMMY.abilities, int: intelligence } },
});

// `count` enemies: the first at its post, the rest out of everyone's way.
// `blocks`: what each is, by its place in the list.
async function stage(count = 1, blocks = {}) {
  await kit.endFight();
  await kit.fight(count, { heroFaces: Object.fromEntries(heroes.map((hero, index) => [hero.id, 20 - index])) });
  kit.openField();
  const fielded = world.enemies();
  fielded.forEach((enemy, index) => {
    if (blocks[index]) {
      kit.setEnemy(enemy.id, blocks[index]);
    }
    kit.place(enemy.id, ...(index === 0 ? POST : [AWAY[0] + index * 2, AWAY[1]]));
  });
  kit.place(kara.id, ...NEAR);
  kit.place(vex.id, ...HURT);
  world.patch(vex.id, { currentHp: 30 });
  clearDice();
  diceLog();
  return fielded.map((enemy) => kit.enemy(enemy.id));
}

// Whom the board's badge says this creature goes for: a sheet's or an
// enemy's id, read from the view its token is in.
function badge(enemy) {
  const intent = buildPlayerMapView(world.campaignId, world.owner.id)?.intents?.find((entry) => entry.actorTokenId === kit.token(enemy.id).id);
  const marked = [...heroes, ...world.enemies()].find((entry) => kit.token(entry.id)?.id === intent?.targetTokenId);
  return marked?.id ?? null;
}
// The turn the storyteller skipped, played by the server: its line for the
// table. The d20 is a 2, so nobody is hurt by it and the board stays as staged.
function backstop(enemy) {
  const turn = createDmTurn(world.campaignId, [], "ai");
  const sheets = listSheets(world.campaignId);
  dice(2);
  autoActSkippedEnemies(world.campaign(), turn, world.encounter(), [enemy.id], sheets, new Map(sheets.map((sheet) => [sheet.id, sheet])));
  clearDice();
  return listRecentMessages(world.campaignId, 50).filter((message) => message.content.startsWith("Skipped enemy turns")).at(-1)?.content ?? "";
}
// Whom that line says it attacked.
const struck = (line, enemy) => line.match(new RegExp(`${enemy.displayName} attacks ([^ ]+(?: \\d+)?)`))?.[1] ?? line;

// The badge first, then the blow: they name the same creature.
function both(enemy, mark, why) {
  assert.equal(badge(enemy), mark.id, `the badge: ${why}`);
  assert.equal(struck(backstop(enemy), enemy), mark.displayName ?? world.sheet(mark.id).name, `the turn the server plays: ${why}`);
}

await test("a creature of ordinary sense finishes the hurt hero in its reach: the badge names them and the skipped turn strikes them", async () => {
  const [goblin] = await stage();
  assert.equal(goblin.stats.abilities.int, 10);
  both(goblin, vex, "Vex is hurt and four squares off, Kara unhurt and two");
  // Nobody hurt: the nearest, as before.
  const [next] = await stage();
  world.patch(vex.id, { currentHp: 80 });
  both(next, kara, "nobody is hurt");
});

await test("the first blow marks the target for the rest: a side of ordinary sense focuses its fire with nothing kept between turns", async () => {
  const [first, second] = await stage(2);
  world.patch(vex.id, { currentHp: 80 });
  // The second stands beside nobody, nearer to Vex than to Kara.
  kit.place(second.id, HURT[0] + 3, HURT[1]);
  assert.equal(badge(second), vex.id, "nobody is hurt yet: its nearest");
  // The first one's blow lands on Kara.
  const turn = createDmTurn(world.campaignId, [], "ai");
  const sheets = listSheets(world.campaignId);
  dice(18, 4);
  autoActSkippedEnemies(world.campaign(), turn, world.encounter(), [first.id], sheets, new Map(sheets.map((sheet) => [sheet.id, sheet])));
  clearDice();
  assert.ok(world.sheet(kara.id).currentHp < 80, "the first blow landed");
  both(second, kara, "Kara is hurt now, and in its reach");
});

await test("an animal mind, a dim one and a block with no Intelligence go for the nearest, whoever is hurt", async () => {
  for (const [intelligence, what] of [[3, "a wolf's 3"], [6, "a skeleton's 6"], [null, "no Intelligence on the block"]]) {
    const [enemy] = await stage(1, { 0: witted(intelligence) });
    both(enemy, kara, what);
  }
});

await test("two heroes as near as each other: the square settles it, the same for every fight on that board", async () => {
  // Mirror images of the post, so squares and the straight line both tie.
  // An id would settle it too, and differently in the next fight.
  const [left, right, up, down] = [[POST[0] - 1, POST[1] + 2], [POST[0] + 1, POST[1] + 2], [POST[0] + 2, POST[1] - 1], [POST[0] + 2, POST[1] + 1]];
  for (const [karaAt, vexAt, mark, why] of [[left, right, kara, "left before right"], [right, left, vex, "left before right, the heroes swapped"], [up, down, kara, "up before down"], [down, up, vex, "up before down, the heroes swapped"]]) {
    const [enemy] = await stage(1, { 0: witted(6) });
    kit.place(kara.id, ...karaAt);
    kit.place(vex.id, ...vexAt);
    both(enemy, mark, why);
  }
});

await test("Intelligence 8 and 9 fight as a rabble with no leader, and with ordinary sense while their side's leader stands", async () => {
  // A side of equals looks to nobody.
  const [alone, equal] = await stage(2, { 0: witted(8), 1: witted(8) });
  both(alone, kara, "a side of equals has no leader");
  assert.ok(equal);

  const led = () => stage(2, { 0: witted(8), 1: witted(12, { cr: 2, xp: 450 }) });
  const [follower, leader] = await led();
  both(follower, vex, "its leader stands");
  // Lower than 8, no leader's orders make it think.
  const [dull] = await stage(2, { 0: witted(7), 1: witted(12, { cr: 2, xp: 450 }) });
  both(dull, kara, "Intelligence 7 is lifted by nobody");

  // The leader's nerve broke: it gives no orders while it runs.
  const [second, broke] = await led();
  setEnemyBroken(broke.id, true);
  both(second, kara, "its leader broke");
  // Stunned, it gives none either.
  const [third, stunned] = await led();
  kit.setEnemy(stunned.id, { conditions: ["stunned"], conditionMeta: { stunned: { rounds: 3 } } });
  both(third, kara, "its leader is stunned");
  // Down, and the next highest does not take over.
  const [fourth, fallen] = await led();
  const killed = await world.invoke("damage_enemy", { enemyId: fallen.id, amount: 200, type: "bludgeoning", source: "hazard" });
  assert.equal(killed.ok, true, killed.error);
  both(fourth, kara, "its leader is down");
  // Turned to the party's side, it leads nobody, and stands too far to be the nearest.
  const [fifth, turned] = await led();
  setEncounterSides(world.encounter().id, { ...world.encounter().sides, [turned.id]: "party" });
  both(fifth, kara, "its leader fights for the party");
  assert.ok(follower && leader);
});

await test("a leader of Intelligence 8 or 9 is lifted with the side it leads", async () => {
  const [boss, grunt] = await stage(2, { 0: witted(9, { cr: 2, xp: 450 }), 1: witted(8) });
  both(boss, vex, "it leads, and it stands");
  assert.ok(grunt);
});

await test("ordinary sense does not walk away from a hero beside it to finish another", async () => {
  const [goblin] = await stage();
  kit.place(kara.id, POST[0] + 1, POST[1]);
  both(goblin, kara, "Kara stands beside it");
});

await test("a hurt hero its side has not found is never its mark", async () => {
  const [goblin] = await stage();
  // A low wall is seen over and gives the one behind it cover: a nook a Hide allows.
  kit.openField([[11, 3, "|"], [12, 3, "|"], [13, 3, "|"]]);
  kit.place(vex.id, 12, 2);
  world.patch(vex.id, { conditions: ["hidden"], conditionMeta: { hidden: { rounds: 10 } } });
  both(goblin, kara, "Vex is hurt, in reach and hidden");
  assert.equal(world.sheet(vex.id).conditions.includes("hidden"), true, "and stays hidden");
});

await test("a creature fighting for the party goes for the enemies, and the enemies for it: the badge and the blow agree on both sides", async () => {
  const [goblin, turned] = await stage(2);
  setEncounterSides(world.encounter().id, { ...world.encounter().sides, [turned.id]: "party" });
  // Beside the goblin, nearer than either hero and unhurt.
  kit.place(turned.id, POST[0], POST[1] + 1);
  both(turned, goblin, "the party's creature goes for the only foe");
  both(goblin, turned, "the goblin does not leave the creature beside it");
});

// ---- a target it cannot strike is no target to finish ----

await test("a Large creature measures from every square it fills: it does not leave the hero beside its far side for a hurt one", async () => {
  const [ogre] = await stage(1, { 0: witted(10, { size: "Large" }) });
  // It fills 8 and 9 across, so a hero at 10 stands against it.
  kit.place(kara.id, POST[0] + 2, POST[1]);
  kit.place(vex.id, POST[0] + 5, POST[1]);
  both(ogre, kara, "Kara stands beside its second square");
});

await test("a thrown weapon reaches as far as it is thrown, not across the board", async () => {
  const dagger = { name: "Dagger", toHit: 4, damage: "1d4+2", type: "piercing", mode: "both", reach: 5, range: { normal: 10, long: 20 } };
  const [thrower] = await stage(1, { 0: witted(10, { attacks: [dagger] }) });
  kit.place(thrower.id, 2, 4);
  kit.place(kara.id, 5, 4);
  // Six squares of walk and four of throw: ten.
  kit.place(vex.id, 14, 4);
  both(thrower, kara, "Vex is twelve squares off, past its walk and its throw");
  const [again] = await stage(1, { 0: witted(10, { attacks: [dagger] }) });
  kit.place(again.id, 2, 4);
  kit.place(kara.id, 5, 4);
  kit.place(vex.id, 11, 4);
  both(again, vex, "Vex is nine squares off, in its throw once it has walked");
});

await test("a creature charmed by the hurt hero, one that fears them, and one outside the belly they are in go for another", async () => {
  const [charmed] = await stage();
  kit.setEnemy(charmed.id, { conditions: ["charmed"], conditionMeta: { charmed: { source: vex.id } } });
  both(charmed, kara, "it is charmed by Vex");
  const [afraid] = await stage();
  kit.setEnemy(afraid.id, { conditions: ["frightened"], conditionMeta: { frightened: { source: vex.id } } });
  kit.place(vex.id, POST[0] - 4, POST[1]);
  both(afraid, kara, "it will not walk closer to Vex");
  const [nearestFeared] = await stage(1, { 0: witted(3) });
  kit.setEnemy(nearestFeared.id, { conditions: ["frightened"], conditionMeta: { frightened: { source: kara.id } } });
  kit.place(vex.id, POST[0], POST[1] + 3);
  both(nearestFeared, vex, "its nearest is the one it fears, out of its reach");
  const [outside, worm] = await stage(2);
  world.patch(vex.id, { conditions: ["swallowed"], conditionMeta: { swallowed: { source: worm.id } } });
  both(outside, kara, "Vex is inside another creature");
  // Nobody else to strike: it says so, and the badge promises nothing.
  const [alone] = await stage();
  kit.setEnemy(alone.id, { conditions: ["charmed"], conditionMeta: { charmed: { source: kara.id, others: [{ source: vex.id }] } } });
  assert.equal(badge(alone), null, "charmed by both");
  assert.match(backstop(alone), /charmed|nobody|no one|no target/i);
});

await test("a hurt hero it cannot get to this turn is not worth the turn: behind a wall, behind a line of others, or past what a prone creature has left", async () => {
  const [walled] = await stage();
  const box = [];
  for (let x = 11; x <= 13; x += 1) for (let y = 3; y <= 5; y += 1) if (x !== HURT[0] || y !== HURT[1]) box.push([x, y, "#"]);
  kit.openField(box);
  both(walled, kara, "walls all round Vex");
  const [prone] = await stage();
  kit.setEnemy(prone.id, { conditions: ["prone"], conditionMeta: {} });
  kit.place(vex.id, POST[0] + 6, POST[1]);
  both(prone, kara, "it stands up first, and three squares are left");
});

await test("the badge says what a creature that is held will do: a turned one runs, a stunned or calmed one strikes nobody, a dominated one goes where it was told", async () => {
  const intentOf = (enemy) => buildPlayerMapView(world.campaignId, world.owner.id)?.intents?.find((entry) => entry.actorTokenId === kit.token(enemy.id).id) ?? null;
  const [turned] = await stage();
  kit.setEnemy(turned.id, { conditions: ["turned"], conditionMeta: { turned: { source: kara.id } } });
  assert.equal(intentOf(turned)?.verb, "Flee");
  for (const held of ["stunned", "calmed"]) {
    const [enemy] = await stage();
    kit.setEnemy(enemy.id, { conditions: [held], conditionMeta: {} });
    assert.equal(intentOf(enemy), null, held);
  }
  const [ogre, near, far] = await stage(3);
  kit.place(near.id, POST[0] + 1, POST[1]);
  kit.place(far.id, POST[0], POST[1] + 3);
  kit.setEnemy(ogre.id, { conditions: ["charmed"], conditionMeta: { charmed: { source: kara.id, spell: "Dominate Monster", order: far.id } } });
  both(ogre, far, "its master sent it at the farther one");
});

// ---- the console's "run the monsters" (src/lib/dm/delegate.ts) ----

const model = await fakeModel();
model.pointAt(world);
const due = (enemy) => {
  const encounter = world.encounter();
  kit.saveEncounter({ ...encounter, legendary: { ...encounter.legendary, due: [enemy.id] } });
};
// The monster's own small call, as the model was sent it.
const monsterCall = () => model.requests.filter((body) => body.messages?.[0]?.content?.startsWith("You play one monster's turn")).at(-1);
const decision = (targetCharacterId) => reply({ text: JSON.stringify({ action: "enemy_attack", targetCharacterId, attack: "", why: "it is the closest" }) });

await test("the monster's model is told how the creature fights and whom the engine expects, and its own choice of target is played, never refused", async () => {
  const [goblin] = await stage();
  due(goblin);
  model.script([decision(kara.id)]);
  dice(2);
  const ran = await playMonsterTurns(world.campaign());
  clearDice();
  const sent = monsterCall();
  assert.ok(sent, "the monster's model was asked");
  const asked = sent.messages[1].content;
  const line = `How it fights: ${WITS_WORDS.ordinary} Likely target: Vex (id ${vex.id}).`;
  assert.ok(asked.includes(`\n\n${line}\n\nThe party it can see:\n`), asked);
  // The model chose the other hero: that is the blow, with no refusal and no second call.
  assert.match(ran.notes.join(" "), new RegExp(`${goblin.displayName} attacks Kara`), JSON.stringify(ran));
  assert.equal(model.requests.filter((body) => body.messages?.[0]?.content?.startsWith("You play one monster's turn")).length, 1);
  // What the line costs that small call, measured for the pull request.
  const before = estimateTokens(sent.messages[0].content) + estimateTokens(asked.replace(`${line}\n\n`, ""));
  const after = estimateTokens(sent.messages[0].content) + estimateTokens(asked);
  console.log(`  monster prompt, one goblin and two heroes: ${before} tokens before, ${after} with the line (${after - before} added, ${line.length} characters)`);
  assert.ok(after - before > 0 && after - before <= 60, `the line added ${after - before} tokens`);
});

await test("with no usable answer from the monster's model the engine plays the target its wits pick, the one the badge showed", async () => {
  const [goblin] = await stage();
  assert.equal(badge(goblin), vex.id);
  due(goblin);
  model.script([failure(500)]);
  dice(2);
  const ran = await playMonsterTurns(world.campaign());
  clearDice();
  assert.match(ran.notes.join(" "), new RegExp(`${goblin.displayName} attacks Vex`), JSON.stringify(ran));

  // An animal mind: the nearest, and its own sentence in the prompt.
  const [wolf] = await stage(1, { 0: witted(3) });
  due(wolf);
  model.script([reply({ text: "I am not sure." })]);
  dice(2);
  const bit = await playMonsterTurns(world.campaign());
  clearDice();
  assert.ok(monsterCall().messages[1].content.includes(`How it fights: ${WITS_WORDS.animal} Likely target: Kara (id ${kara.id}).`), monsterCall().messages[1].content);
  assert.match(bit.notes.join(" "), new RegExp(`${wolf.displayName} attacks Kara`), JSON.stringify(bit));

  // No Intelligence on the block: no sentence, only whom the engine expects.
  const [plain] = await stage(1, { 0: witted(null) });
  due(plain);
  model.script([failure(500)]);
  dice(2);
  await playMonsterTurns(world.campaign());
  clearDice();
  assert.ok(monsterCall().messages[1].content.includes(`\n\nHow it fights: Likely target: Kara (id ${kara.id}).\n\n`), monsterCall().messages[1].content);
});

await test("the monsters' pass reads sides as the rest does: a creature on the party's side strikes the enemies, and an enemy may be sent at it", async () => {
  const [goblin, ally] = await stage(2);
  setEncounterSides(world.encounter().id, { ...world.encounter().sides, [ally.id]: "party" });
  kit.place(ally.id, POST[0], POST[1] + 1);
  kit.saveEncounter({ ...world.encounter(), legendary: { ...world.encounter().legendary, due: [goblin.id, ally.id] } });
  model.script([failure(500), failure(500)]);
  dice(2, 2);
  const ran = await playMonsterTurns(world.campaign());
  clearDice();
  const said = ran.notes.join(" ");
  assert.match(said, new RegExp(`${goblin.displayName} attacks ${ally.displayName}`), said);
  assert.match(said, new RegExp(`${ally.displayName} attacks ${goblin.displayName}`), said);
  assert.ok(!monsterCall().messages[1].content.includes("Kara"), "a creature on the party's side is not shown its friends to strike");
});

// ---- never a refusal (the ruling's last sentence) ----

await test("the storyteller's own choice of target is never refused for wits: a wolf may go for the far hero, a goblin for the unhurt one", async () => {
  const ai = (turn, name, args) => {
    const sheets = listSheets(world.campaignId);
    return dispatchAdjudication(name, JSON.stringify(args), { campaign: world.campaign(), turn, sheets, sheetsById: new Map(sheets.map((sheet) => [sheet.id, sheet])), realDiceUserIds: new Set() });
  };
  const aiTurn = (enemy) => {
    const turn = createDmTurn(world.campaignId, [], "ai");
    const encounter = world.encounter();
    kit.saveEncounter({ ...encounter, legendary: { ...encounter.legendary, handoff: { turnId: turn.id, enemyIds: [enemy.id] } } });
    return turn;
  };
  const [wolf] = await stage(1, { 0: witted(3) });
  dice(2);
  const far = await ai(aiTurn(wolf), "enemy_attack", { enemyId: wolf.id, targetCharacterId: vex.id });
  clearDice();
  assert.equal(far.error, undefined, JSON.stringify(far));
  const [goblin] = await stage();
  dice(2);
  const unhurt = await ai(aiTurn(goblin), "enemy_attack", { enemyId: goblin.id, targetCharacterId: kara.id });
  clearDice();
  assert.equal(unhurt.error, undefined, JSON.stringify(unhurt));
});

model.close();
world.close();
finish();
