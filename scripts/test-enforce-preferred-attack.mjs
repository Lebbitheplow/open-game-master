// Preferred weapons in a real fight (issue 1500, step 3). enemy_attack
// already lets the server pick the attack when the storyteller names none:
// the block's first. A prepared fight's notes may name the attack a creature
// reaches for instead, and that changes only the pick: an attack the
// storyteller names is made as named, and a fight with no notes plays as it
// always did. The rule is src/lib/dm/preferred-attack-logic.ts, and
// scripts/test-preferred-attack-logic.mjs drives it alone.
//
// As ruled on the issue: no tool, no field and no prompt word for the model.
import assert from "node:assert/strict";
import { clearDice, dice, diceLog, openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-preferred-attack");

const world = await openWorld({ gameSettings: { dmMode: "ai" }, campaign: { maxPlayers: 4 } });
const kit = await combatKit(world);
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { getEncounterNote, setEncounterNote, setEncounterSides } = await import("../src/lib/db/encounters.ts");
const { insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
const { listSheets } = await import("../src/lib/db/sheets.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { dispatchAdjudication } = await import("../src/lib/dm/invoke-dispatch.ts");
const { autoActSkippedEnemies } = await import("../src/lib/dm/encounter-tools.ts");

const kara = world.addHero({
  name: "Kara", class: "fighter", level: 5, maxHp: 80, proficiencies: TRAINED,
  abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 },
  equipment: [{ name: "Longsword", qty: 1, equipped: true }],
});

// A goblin's two attacks as its block prints them: the blade first, so the
// blade is what the server swings when nobody says otherwise.
const SCIMITAR = { name: "Scimitar", toHit: 4, damage: "1d6+2", type: "slashing", mode: "melee", reach: 5 };
const SHORTBOW = { name: "Shortbow", toHit: 4, damage: "1d6+2", type: "piercing", mode: "ranged", range: { normal: 80, long: 320 } };
const ARMED = { stats: { attacks: [SCIMITAR, SHORTBOW] } };
const BOWS = "Shortbows from the treeline until the heroes close, then the scimitar.";

// The enemy's post and Kara four squares from it: a walk the goblin can
// make, so its blade lands this turn and so does its bow.
const POST = [8, 4];
const OFF = [12, 4];
const BESIDE = [9, 4];
const AWAY = [2, 9];

// `count` enemies, the first at its post and due its turn, the rest out of
// the way. `blocks`: what each is, by its place in the list.
async function stage(note, count = 1, blocks = { 0: ARMED }) {
  await kit.endFight();
  await kit.fight(count, { heroFaces: { [kara.id]: 20 } });
  kit.openField();
  const fielded = world.enemies();
  fielded.forEach((enemy, index) => {
    if (blocks[index]) {
      kit.setEnemy(enemy.id, blocks[index]);
    }
    kit.place(enemy.id, ...(index === 0 ? POST : [AWAY[0] + index * 2, AWAY[1]]));
  });
  kit.place(kara.id, ...OFF);
  if (note) {
    setEncounterNote(world.encounter().id, note);
  }
  kit.enemyTurn(fielded[0].id);
  clearDice();
  diceLog();
  return fielded.map((enemy) => kit.enemy(enemy.id));
}

// enemy_attack as the storyteller calls it. The d20 is a 2, so nobody is
// hurt and the board stays as staged but for the walk.
async function swing(enemy, args = {}, target = kara.id) {
  dice(2, 2, 2, 2);
  const out = await world.invoke("enemy_attack", { enemyId: enemy.id, targetCharacterId: target, ...args });
  clearDice();
  return out;
}
const made = (out) => {
  assert.equal(out.ok, true, out.error);
  return out.result.attack;
};
const at = (enemy) => {
  const token = kit.token(enemy.id);
  return [token.x, token.y];
};

await test("no attack named and no notes: the block's first attack, as before", async () => {
  const [goblin] = await stage("");
  assert.equal(made(await swing(goblin)), "Scimitar");
  assert.notDeepEqual(at(goblin), POST, "it walked in to use the blade");
});

await test("no attack named, and the fight's notes name its bow: it shoots from where it stands", async () => {
  const [goblin] = await stage(BOWS);
  const out = await swing(goblin);
  assert.equal(made(out), "Shortbow");
  assert.deepEqual(at(goblin), POST, "a bow needs no walk");
  assert.equal(out.result.swings.length, 1);
});

await test("the notes name the bow until they close: with the hero beside it, the blade", async () => {
  const [goblin] = await stage(BOWS);
  kit.place(kara.id, ...BESIDE);
  assert.equal(made(await swing(goblin)), "Scimitar");
});

await test("an attack the storyteller names is made as named, whatever the notes prefer", async () => {
  const [goblin] = await stage(BOWS);
  assert.equal(made(await swing(goblin, { attack: "Scimitar" })), "Scimitar");
  const [other] = await stage("Scimitars, always.");
  assert.equal(made(await swing(other, { attack: "Shortbow" })), "Shortbow");
});

await test("notes that name none of its attacks change nothing", async () => {
  const [goblin] = await stage("They want the toll, not a fight. Run when two are down.");
  assert.equal(made(await swing(goblin)), "Scimitar");
});

await test("the turn the server plays for a skipped enemy reaches for the same attack", async () => {
  const [goblin] = await stage(BOWS);
  const turn = createDmTurn(world.campaignId, [], "ai");
  const sheets = listSheets(world.campaignId);
  dice(2, 2);
  autoActSkippedEnemies(world.campaign(), turn, world.encounter(), [goblin.id], sheets, new Map(sheets.map((sheet) => [sheet.id, sheet])));
  clearDice();
  const line = listRecentMessages(world.campaignId, 50).filter((message) => message.content.startsWith("Skipped enemy turns")).at(-1)?.content ?? "";
  assert.match(line, /attacks Kara with Shortbow/);
  assert.deepEqual(at(goblin), POST);
});

await test("a Multiattack's count is made with the attack the notes prefer", async () => {
  const mace = { name: "Mace", toHit: 4, damage: "1d6+2", type: "bludgeoning", mode: "melee", reach: 5 };
  const spear = { name: "Spear", toHit: 4, damage: "1d6+2", type: "piercing", mode: "both", reach: 5, range: { normal: 20, long: 60 } };
  const block = { 0: { stats: { attacks: [mace, spear], attacksPerTurn: 2 } } };
  const [plain] = await stage("", 1, block);
  kit.place(kara.id, ...BESIDE);
  const before = await swing(plain);
  assert.equal(made(before), "Mace");
  assert.equal(before.result.swings.length, 2);
  const [guard] = await stage("The guards fight with their spears.", 1, block);
  kit.place(kara.id, ...BESIDE);
  const after = await swing(guard);
  assert.equal(made(after), "Spear");
  assert.equal(after.result.swings.length, 2, "it keeps both swings");
});

await test("a slowed creature's one attack is the one the notes prefer, where the call was refused for a name", async () => {
  const slowed = { ...ARMED, conditions: ["slowed"], conditionMeta: { slowed: { rounds: 5 } } };
  const [plain] = await stage("", 1, { 0: slowed });
  const refused = await swing(plain);
  assert.match(String(refused.error ?? refused.result?.error), /makes one attack this turn: name it/);
  const [goblin] = await stage(BOWS, 1, { 0: slowed });
  const out = await swing(goblin);
  assert.equal(made(out), "Shortbow");
  assert.equal(out.result.swings.length, 1);
});

await test("at another creature too, and only for a creature on the foes' side", async () => {
  // The second goblin fights for the party: the first, a foe, shoots it.
  const [foe, turned] = await stage(BOWS, 2, { 0: ARMED, 1: ARMED });
  kit.place(turned.id, ...OFF);
  kit.place(kara.id, ...AWAY);
  setEncounterSides(world.encounter().id, { ...world.encounter().sides, [turned.id]: "party" });
  assert.equal(made(await swing(foe, {}, turned.id)), "Shortbow");
  // The notes are the table's prep for the enemies: the turned one's own
  // attack at the foe is the block's first.
  kit.enemyTurn(turned.id);
  assert.equal(made(await swing(turned, {}, foe.id)), "Scimitar");
});

// How a Workshop creature says it fights (issue 1500, tactics-logic.ts).
const telling = (tactics) => ({ stats: { ...ARMED.stats, tactics } });

await test("with no notes, a creature reaches for the attack its own block says it fights with", async () => {
  const [goblin] = await stage("", 1, { 0: telling("Shortbow from cover, then the scimitar.") });
  assert.equal(made(await swing(goblin)), "Shortbow");
  assert.deepEqual(at(goblin), POST);
  const [close] = await stage("", 1, { 0: telling("Shortbow from cover, then the scimitar.") });
  kit.place(kara.id, ...BESIDE);
  assert.equal(made(await swing(close)), "Scimitar");
  // Words that name none of its attacks change nothing.
  const [plain] = await stage("", 1, { 0: telling("Runs when cornered.") });
  assert.equal(made(await swing(plain)), "Scimitar");
});

await test("the fight's notes are the nearer source: with them the creature's own words are not read", async () => {
  const [goblin] = await stage("Scimitars, all of them.", 1, { 0: telling("Shortbow from cover.") });
  assert.equal(made(await swing(goblin)), "Scimitar");
  const [other] = await stage("They want the toll, not a fight.", 1, { 0: telling("Shortbow from cover.") });
  assert.equal(made(await swing(other)), "Scimitar", "as the storyteller is shown the notes and not the creature's words");
});

await test("a creature on the party's side fights by its own words, which are its own on either side", async () => {
  const [foe, turned] = await stage("", 2, { 0: ARMED, 1: telling("Shortbow from cover.") });
  kit.place(turned.id, ...OFF);
  kit.place(kara.id, ...AWAY);
  setEncounterSides(world.encounter().id, { ...world.encounter().sides, [turned.id]: "party" });
  kit.enemyTurn(turned.id);
  assert.equal(made(await swing(turned, {}, foe.id)), "Shortbow");
});

await test("the swing a legendary action bought is the one that action names, never the habit", async () => {
  const [goblin] = await stage(BOWS);
  const encounter = world.encounter();
  kit.saveEncounter({ ...encounter, legendary: { ...encounter.legendary, strikes: [goblin.id] } });
  const out = await swing(goblin);
  assert.match(String(out.error ?? out.result?.error), /makes one attack this turn: name it/);
});

await test("a prepared fight run by name carries its notes to the pick, and they end with the fight", async () => {
  await kit.endFight();
  insertEncounterTemplate({
    campaignId: world.campaignId,
    name: "Archers at the ford",
    enemies: [{ monster: "goblin", count: 1 }],
    battlefield: "a shallow ford between reeds",
    map: { mapId: null, scene: "river", seed: null, theme: null, ambient: null, width: null, height: null },
    notes: BOWS,
    extras: {},
    createdByUserId: world.owner.id,
  });
  const sheets = listSheets(world.campaignId);
  const started = await dispatchAdjudication("run_prepared_encounter", JSON.stringify({ name: "Archers at the ford" }), {
    campaign: world.campaign(),
    turn: createDmTurn(world.campaignId, [], "ai"),
    sheets,
    sheetsById: new Map(sheets.map((sheet) => [sheet.id, sheet])),
    realDiceUserIds: new Set(),
  });
  assert.equal(started.error, undefined, JSON.stringify(started));
  const fightId = world.encounter().id;
  const [fielded] = world.enemies();
  kit.setEnemy(fielded.id, { ac: DUMMY.ac, maxHp: DUMMY.maxHp, stats: { ...DUMMY, ...ARMED.stats } });
  kit.openField();
  kit.place(fielded.id, ...POST);
  kit.place(kara.id, ...OFF);
  kit.enemyTurn(fielded.id);
  assert.equal(made(await swing(kit.enemy(fielded.id))), "Shortbow");
  // The next fight, which nobody prepared, has no notes to read.
  const [goblin] = await stage("");
  assert.notEqual(world.encounter().id, fightId);
  assert.equal(getEncounterNote(world.encounter().id), "");
  assert.equal(made(await swing(goblin)), "Scimitar");
});

world.close();
finish();
