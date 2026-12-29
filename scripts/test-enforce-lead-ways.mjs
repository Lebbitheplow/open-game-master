// What a creature's author, or a prepared fight's, says of how a side is led
// (issue 1500, step 4: "the leader and nerve facts feed the engine-run
// morale planned on #1501. The model never sees them";
// src/lib/dm/lead-ways-logic.ts). Three answers, each unset until somebody
// gives it: whether the leader is plain to see, where it stands as the fight
// opens, and what its fall does to the others. The engine reads them where
// it already read the creature's kind and size; the fight's own word wins
// over the creature's, one answer at a time.
import assert from "node:assert/strict";
import { clearDice, dice, diceLog, openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-lead-ways");

// The suites' worlds field enemies of steady nerve; this one is about the
// save.
process.env.ENEMY_MORALE = "rolled";

const world = await openWorld({ campaign: { maxPlayers: 4 } });
const kit = await combatKit(world);
const encounters = await import("../src/lib/db/encounters.ts");
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { listSheets } = await import("../src/lib/db/sheets.ts");
const { activePublicEncounter } = await import("../src/lib/db/encounter-view.ts");
const { getBattleMapForEncounter, listTokens } = await import("../src/lib/db/battle-maps.ts");
const { insertEncounterTemplate, getEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
const { deployTemplate } = await import("../src/lib/dm/encounter-templates.ts");
const { normalizeTemplateExtras } = await import("../src/lib/dm/encounter-template-logic.ts");
const { dispatchAdjudication } = await import("../src/lib/dm/invoke-dispatch.ts");
const { createHomebrewMonster } = await import("../src/lib/bestiary/homebrew-monsters.ts");
const { draftFromCr } = await import("../src/lib/bestiary/monster-draft.ts");
const { leaderOfFoes } = await import("../src/lib/dm/wits.ts");
const { sideLeadWays } = await import("../src/lib/dm/lead-ways.ts");
const { LEADER_DC } = await import("../src/lib/dm/leader-logic.ts");
const { RALLY_DC } = await import("../src/lib/dm/rally-logic.ts");
const { MORALE_DC, MORALE_DC_LEADER_FELL } = await import("../src/lib/dm/morale-logic.ts");

const hero = world.addHero({
  name: "Kara", class: "fighter", level: 5, maxHp: 80, proficiencies: TRAINED,
  abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 },
  equipment: [{ name: "Longsword", qty: 1, equipped: true }],
});
const friend = world.addHero({
  name: "Orin", class: "fighter", level: 5, maxHp: 80, proficiencies: TRAINED,
  abilities: { str: 16, dex: 10, con: 14, int: 10, wis: 10, cha: 10 },
  equipment: [{ name: "Mace", qty: 1, equipped: true }],
});

// A captain over the dummies: challenge 1 where theirs is 1/4, the same kind
// and size as they are, so by its looks nothing about it shows.
const captain = (leadWays, more = {}) => ({ stats: { cr: 1, abilities: { ...DUMMY.abilities, cha: 14 }, ...more, ...(leadWays ? { leadWays } : {}) } });
const SECOND = { stats: { cr: 0.5 } };

// `count` dummies (AC 13, 40 hit points, Wisdom save +0, challenge 1/4) on
// an open field, the heroes far off; `patches` changes one by its place.
async function stage(count, patches = {}) {
  await kit.endFight();
  await kit.fight(count, { heroFaces: { [hero.id]: 20, [friend.id]: 18 } });
  const fielded = world.enemies();
  fielded.forEach((enemy, index) => {
    if (patches[index]) {
      kit.setEnemy(enemy.id, { ...patches[index], stats: { ...DUMMY, ...(patches[index].stats ?? {}) } });
    }
    kit.place(enemy.id, 8 + index, 7);
  });
  kit.place(hero.id, 1, 1);
  kit.place(friend.id, 1, 3);
  clearDice();
  diceLog();
  return fielded.map((enemy) => kit.enemy(enemy.id));
}

const fresh = (enemy) => encounters.getEnemy(enemy.id);
const rows = () => encounters.listEnemies(world.encounter().id);
// What the fight itself says, as a prepared fight's author would have.
const fightSays = (ways) => encounters.setEncounterLeadWays(world.encounter().id, ways);
// Harm that is no attack: the damage code alone, with no die of its own.
const hurt = async (enemy, amount = 100) => {
  const out = await world.invoke("damage_enemy", { enemyId: enemy.id, amount, type: "bludgeoning", source: "hazard" });
  assert.equal(out.ok, true, out.error);
  return out.result;
};
const d20s = () => diceLog().filter((die) => die.sides === 20).length;
// The fight as a player's screen is sent it, and as the GM's is.
const seen = () => activePublicEncounter(world.campaignId);
const run = () => activePublicEncounter(world.campaignId, { enemyNumbers: true });
const marked = (view) => view.enemies.filter((enemy) => enemy.leader).map((enemy) => enemy.id);
const context = () => {
  const sheets = listSheets(world.campaignId);
  return { campaign: world.campaign(), turn: createDmTurn(world.campaignId, [], "ai"), sheets, sheetsById: new Map(sheets.map((sheet) => [sheet.id, sheet])), realDiceUserIds: new Set() };
};
function aiRally(enemy) {
  const ctx = context();
  const encounter = world.encounter();
  kit.saveEncounter({ ...encounter, legendary: { ...encounter.legendary, handoff: { turnId: ctx.turn.id, enemyIds: [enemy.id] } } });
  return dispatchAdjudication("take_action", JSON.stringify({ enemyId: enemy.id, action: "rally" }), ctx);
}
// Never a word of it where a model or a player reads.
const SECRET = /leadWays|lead_ways|"shows"|"stands"|"falls"/;

// ---- with nothing said ----

await test("a fight nobody spoke for is led as before: no answers stored, and the leader's fall is the harder save", async () => {
  const [boss, a, b] = await stage(3, { 0: captain() });
  assert.deepEqual(encounters.getEncounterLeadWays(world.encounter().id), {});
  assert.deepEqual(sideLeadWays(world.encounter(), rows()), {});
  assert.deepEqual(marked(seen()), [], "nothing about it shows");
  dice(14, 15);
  const out = await hurt(boss);
  assert.match(out.morale, new RegExp(`^Morale, DC ${MORALE_DC_LEADER_FELL}: their leader is down\\.`), out.morale);
  assert.equal(fresh(a).broken, true);
  assert.equal(fresh(b).broken, undefined);
  assert.equal(clearDice(), 0);
});

// ---- when the leader falls ----

await test("\"they fight on\": the leader's fall tests nobody, and still counts toward half the side", async () => {
  const [boss, a, b, c] = await stage(4, { 0: captain({ falls: "hold" }) });
  const fell = await hurt(boss);
  assert.equal(fell.dead, true);
  assert.equal(fell.morale, undefined, "no save for the leader");
  assert.equal(d20s(), 0, "and no die");
  // The second of four down is half of them: the ordinary save.
  dice(3, 15);
  const half = await hurt(a);
  assert.match(half.morale, new RegExp(`^Morale, DC ${MORALE_DC}: half of them are down\\.`), half.morale);
  assert.equal(fresh(b).broken, true);
  assert.equal(fresh(c).broken, undefined);
  assert.equal(clearDice(), 0);
});

await test("\"the next one takes over\": no save, and the strongest left leads, rallies and is the one a rally is refused without", async () => {
  const [boss, second, b, c] = await stage(4, { 0: captain({ falls: "next" }), 1: SECOND });
  assert.equal(leaderOfFoes(world.encounter(), rows())?.id, boss.id);
  const fell = await hurt(boss);
  assert.equal(fell.morale, undefined);
  assert.equal(d20s(), 0);
  assert.equal(leaderOfFoes(world.encounter(), rows())?.id, second.id, "the side's wits follow the one who took over");
  // Half are down: the new leader holds on 15, the last breaks on 3.
  dice(15, 3);
  const half = await hurt(b);
  clearDice();
  assert.match(half.morale, new RegExp(`^Morale, DC ${MORALE_DC}: half of them are down\\.`), half.morale);
  assert.ok(half.morale.endsWith(`${second.displayName} can rally it with its action (take_action rally).`), half.morale);
  assert.equal(fresh(c).broken, true);
  dice(RALLY_DC);
  const rallied = await aiRally(second);
  clearDice();
  assert.equal(rallied.error, undefined, JSON.stringify(rallied).slice(0, 300));
  assert.notEqual(fresh(c).broken, true, "and its rally turns the broken one back");
});

await test("the one who took over is the leader the party's board marks", async () => {
  const [boss, second] = await stage(4, { 0: captain({ falls: "next", shows: "plain" }), 1: SECOND });
  assert.deepEqual(marked(seen()), [boss.id]);
  await hurt(boss);
  assert.deepEqual(marked(seen()), [second.id]);
});

// ---- plain to see, or to be found ----

await test("\"plain to see\" marks a leader its looks would have hidden, from the start and for every player", async () => {
  const [boss] = await stage(4, { 0: captain({ shows: "plain" }) });
  assert.deepEqual(marked(seen()), [boss.id]);
  assert.equal(seen().leaderUnread, undefined, "nothing left to study");
  assert.equal(run().enemies.find((enemy) => enemy.id === boss.id).leaderUnfound, undefined);
});

await test("\"the party has to find it\" hides a leader its size gave away, until a hero's study finds it", async () => {
  const [tall] = await stage(4, { 0: captain(null, { size: "Large" }) });
  assert.deepEqual(marked(seen()), [tall.id], "a size up shows, when nobody said otherwise");
  const [boss] = await stage(4, { 0: captain({ shows: "found" }, { size: "Large" }) });
  assert.deepEqual(marked(seen()), []);
  assert.equal(seen().leaderUnread, true);
  assert.deepEqual(marked(run()), [boss.id], "the person running the fight always has it");
  dice(LEADER_DC);
  const out = await world.invoke("take_action", { characterId: hero.id, action: "search", skill: "insight" });
  clearDice();
  assert.equal(out.ok, true, out.error);
  assert.equal(out.result.leaderId, boss.id);
  assert.deepEqual(marked(seen()), [boss.id]);
});

// ---- the nearest word wins, one answer at a time ----

await test("the fight's word wins over the creature's, and an answer the fight leaves open stays the creature's", async () => {
  const [boss, a, b] = await stage(3, { 0: captain({ falls: "hold", shows: "plain" }) });
  fightSays({ falls: "break" });
  assert.deepEqual(sideLeadWays(world.encounter(), rows()), { falls: "break", shows: "plain" });
  assert.deepEqual(marked(seen()), [boss.id], "the creature's own answer still stands");
  dice(14, 15);
  const out = await hurt(boss);
  assert.match(out.morale, new RegExp(`^Morale, DC ${MORALE_DC_LEADER_FELL}: their leader is down\\.`), out.morale);
  assert.equal(fresh(a).broken, true);
  assert.equal(fresh(b).broken, undefined);
  clearDice();
});

await test("the fight can say it of creatures that say nothing", async () => {
  const [boss] = await stage(3, { 0: captain() });
  fightSays({ falls: "hold", shows: "plain" });
  assert.deepEqual(marked(seen()), [boss.id]);
  const out = await hurt(boss);
  assert.equal(out.morale, undefined);
  assert.equal(d20s(), 0);
});

await test("only the leader's block speaks for the side: a follower's answers change nothing", async () => {
  const [boss, a, b] = await stage(3, { 0: captain(), 1: { stats: { leadWays: { falls: "hold", shows: "plain" } } } });
  assert.deepEqual(sideLeadWays(world.encounter(), rows()), {});
  assert.deepEqual(marked(seen()), []);
  dice(14, 15);
  const out = await hurt(boss);
  assert.match(out.morale, /their leader is down/, out.morale);
  assert.equal(fresh(a).broken, true);
  assert.equal(fresh(b).broken, undefined);
  clearDice();
});

// ---- a Workshop creature, and a prepared fight ----

const chief = draftFromCr("War Chief", 2);
createHomebrewMonster(world.owner.id, { ...chief, stats: { ...chief.stats, leadWays: { stands: "front", falls: "hold", shows: "plain" } } }, "");
const BOARDS = 6;
// Each enemy's tiles to its nearest hero, on the board as the fight opened.
function standing() {
  const tokens = listTokens(getBattleMapForEncounter(world.encounter().id).id);
  const party = tokens.filter((token) => token.kind === "pc");
  const tiles = (token) => Math.min(...party.map((one) => Math.max(Math.abs(one.x - token.x), Math.abs(one.y - token.y))));
  return new Map(rows().map((enemy) => [enemy.id, tiles(tokens.find((token) => token.refId === enemy.id))]));
}

await test("a Workshop creature's answers go with its copy into any fight: it opens in front of the ones it leads, on every board", async () => {
  for (let board = 0; board < BOARDS; board += 1) {
    await kit.endFight();
    await world.beginFight([{ monster: "goblin", count: 4 }, { monster: "War Chief", count: 1 }], { heroFaces: { [hero.id]: 20, [friend.id]: 18 } });
    const side = rows();
    const lead = side.find((enemy) => enemy.displayName.startsWith("War Chief"));
    assert.deepEqual(lead.stats.leadWays, { stands: "front", falls: "hold", shows: "plain" });
    const far = standing();
    for (const enemy of side) {
      assert.ok(far.get(enemy.id) >= far.get(lead.id), `board ${board}: ${enemy.displayName} at ${far.get(enemy.id)} tiles stands in front of the chief at ${far.get(lead.id)}`);
    }
    assert.deepEqual(marked(seen()), [lead.id], "and it is plain to see");
  }
  const lead = rows().find((enemy) => enemy.displayName.startsWith("War Chief"));
  clearDice();
  diceLog();
  const out = await hurt(lead, 200);
  assert.equal(out.morale, undefined, "its fall tests nobody");
  assert.equal(d20s(), 0);
});

// A captain (challenge 2) and its bandits: by its kind a captain stands
// behind them and its fall is the harder save.
const ROSTER = [{ monster: "bandit-captain", count: 1 }, { monster: "bandit", count: 4 }];
let made = 0;
const prepare = (extras, enemies = ROSTER) =>
  insertEncounterTemplate({
    campaignId: world.campaignId,
    name: `Fight ${(made += 1)}`,
    enemies,
    battlefield: "",
    map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null },
    notes: "",
    extras,
    createdByUserId: world.owner.id,
  });

await test("a prepared fight keeps its answers, and a fight of one creature keeps none", () => {
  const said = { shows: "plain", stands: "front", falls: "hold" };
  assert.deepEqual(getEncounterTemplate(prepare({ leadWays: said }).id).extras.leadWays, said);
  assert.ok(!("leadWays" in getEncounterTemplate(prepare({}).id).extras), "a plan that says nothing has no such field");
  // The save routes pass the roster's size: one creature leads nobody.
  assert.ok(!("leadWays" in normalizeTemplateExtras({ leadWays: said }, 1)));
});

await test("deployed by a GM: the fight carries them, the captain opens in front and its fall tests nobody", async () => {
  for (let board = 0; board < BOARDS; board += 1) {
    await kit.endFight();
    const outcome = await deployTemplate(world.campaign(), world.owner.id, prepare({ leadWays: { shows: "plain", stands: "front", falls: "hold" } }));
    assert.ok(!("error" in outcome), JSON.stringify(outcome).slice(0, 300));
    assert.deepEqual(encounters.getEncounterLeadWays(world.encounter().id), { shows: "plain", stands: "front", falls: "hold" });
    const side = rows();
    const lead = side.find((enemy) => /captain/.test(enemy.slug));
    assert.ok(side.length > 1 && lead, "the captain and some of its bandits are fielded");
    const far = standing();
    for (const enemy of side) {
      assert.ok(far.get(enemy.id) >= far.get(lead.id), `board ${board}: ${enemy.displayName} at ${far.get(enemy.id)} tiles stands in front of the captain at ${far.get(lead.id)}`);
    }
    assert.deepEqual(marked(seen()), [lead.id]);
  }
  const lead = rows().find((enemy) => /captain/.test(enemy.slug));
  clearDice();
  diceLog();
  const out = await hurt(lead, 200);
  assert.ok(!/their leader is down/.test(out.morale ?? ""), out.morale);
});

await test("run by the storyteller: the same answers, and not a word of them in what it is told", async () => {
  await kit.endFight();
  const result = await dispatchAdjudication("run_prepared_encounter", JSON.stringify({ name: prepare({ leadWays: { falls: "next", shows: "found" } }).name }), context());
  assert.equal(result.error, undefined, JSON.stringify(result).slice(0, 300));
  assert.deepEqual(encounters.getEncounterLeadWays(world.encounter().id), { shows: "found", falls: "next" });
  assert.ok(!SECRET.test(JSON.stringify(result)), JSON.stringify(result).match(SECRET)?.[0]);
  assert.deepEqual(marked(seen()), [], "the captain is theirs to find");
  await kit.endFight();
});

await test("no player's view of a fight carries the answers, and neither does the call that began it", async () => {
  await kit.endFight();
  const started = await dispatchAdjudication("start_encounter", JSON.stringify({ enemies: [{ monster: "War Chief", count: 1 }, { monster: "goblin", count: 2 }], summary: "They come over the ridge." }), context());
  assert.equal(started.ok, true, JSON.stringify(started).slice(0, 300));
  assert.ok(!SECRET.test(JSON.stringify(started)), JSON.stringify(started).match(SECRET)?.[0]);
  assert.ok(!SECRET.test(JSON.stringify(seen())), JSON.stringify(seen()).match(SECRET)?.[0]);
  await kit.endFight();
});

await test("a new fight starts with none of the last one's answers", async () => {
  await stage(3, { 0: captain() });
  fightSays({ falls: "hold" });
  await stage(3, { 0: captain() });
  assert.deepEqual(encounters.getEncounterLeadWays(world.encounter().id), {});
});

world.close();
finish();
