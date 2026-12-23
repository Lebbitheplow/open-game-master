// "Take out of the fight": whoever steers the story picks a creature up off
// the board as if it had never been fielded, and can put it back for as long
// as the fight runs (src/lib/dm/fight-removal.ts, fight-return.ts).
//
// The rulings each test holds: any time in the round, no roll, no opportunity
// attack, no experience, nothing written to an NPC's record; its turn passes
// if it was its turn; what it held on others is let go; the last foe's going
// is no victory; and the Undo puts back the square, the hit points and the
// initiative it had.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { caster, closeTables } from "./lib/enforce-spell-kit.mjs";
import { layMap } from "./lib/enforce-spells.mjs";
import { handOnDue, holdTurn, mapOf, nextTurn, OPEN, place, tokenOf, zonesOf } from "./lib/enforce-zones.mjs";
import { diff, revertTurn, snapshot } from "./lib/sweep-lifecycle.mjs";

const { test, finish } = suite("test-enforce-fight-removal");
const encounters = await import("../src/lib/db/encounters.ts");
const { listTokens } = await import("../src/lib/db/battle-maps.ts");
const { setDmMode, getFloor, setMemberRealDice } = await import("../src/lib/db/campaigns.ts");
const { listRemovals } = await import("../src/lib/db/fight-removals.ts");
const { listEffects, insertEffect } = await import("../src/lib/db/active-effects.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { listOpenPendingRolls, getLatestDmTurnId, getAwaitingTurn } = await import("../src/lib/db/dm-turns.ts");
const { upsertNpc, getNpcByName } = await import("../src/lib/db/npcs.ts");
const { handleNpcState } = await import("../src/lib/dm/npc-state-tools.ts");
const { namedInFight } = await import("../src/lib/dm/fight-removal-logic.ts");
const { saveZones } = await import("../src/lib/dm/zone-store.ts");
const { setTokenVisibility } = await import("../src/lib/dm/board.ts");

const hero = (name, extra = {}) => ({ ...caster("paladin", "cha", [], [], 5, { speed: 30 }), name, maxHp: 60, ...extra });
const live = (world, id) => world.enemies().find((enemy) => enemy.id === id) ?? null;
const orderIds = (world) => world.encounter().order.map((entry) => entry.characterId ?? entry.enemyId ?? entry.npcId);
const upNow = (world) => orderIds(world)[world.encounter().turnIndex];
const said = (world) => listRecentMessages(world.campaignId, 500).map((message) => message.content);
const ownToken = (world, refId) => listTokens(mapOf(world).id).find((token) => token.refId === refId) ?? null;

async function call(world, body, user = world.owner) {
  world.signIn(user);
  const { POST } = await world.route("campaigns/[campaignId]/encounter/take-out");
  const response = await POST(new Request("http://test/", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), {
    params: Promise.resolve({ campaignId: world.campaignId }),
  });
  return { status: response.status, ...(await response.json()) };
}
const takeOut = (world, id, extra = {}) => call(world, { op: "take_out", enemyId: id, ...extra });
const putBack = (world, id) => call(world, { op: "put_back", enemyId: id });

// A person's table: Ada, then three goblins, then Bram, on an open board, the
// pointer on Ada.
async function goblins({ human = true, monster = "goblin", count = 3 } = {}) {
  const world = await openWorld({ gameSettings: { ttsEnabled: false } });
  const ada = world.addHero(hero("Ada"));
  const bram = world.addHero(hero("Bram"));
  if (human) {
    assert.ok(setDmMode(world.campaignId, "human", world.owner.id)?.dmUserId, "setup: the owner takes the GM seat");
  }
  await world.beginFight([{ monster, count }]);
  const foes = world.enemies();
  const at = { [ada.id]: { x: 1, y: 1 }, [bram.id]: { x: 1, y: 6 } };
  foes.forEach((foe, index) => (at[foe.id] = { x: 10 + index * 3, y: 4 }));
  await layMap(world, OPEN(), at);
  const fight = world.encounter();
  const entry = (id) => fight.order.find((row) => (row.characterId ?? row.enemyId) === id);
  encounters.saveEncounter({ ...fight, order: [entry(ada.id), ...foes.map((foe) => entry(foe.id)), entry(bram.id)], turnIndex: 0, turnBudget: null });
  return { world, ada, bram, foes };
}

// What "back as it was" compares: every table of the game but the logs and
// the removal's own row.
const nothingOf = (table, column) => table === "campaigns" && column === "floor_json";
const undone = (before, after) => diff(before, after, { ignore: nothingOf }).filter((line) => !/turn_since|turn_key|(targets|intents)_json\.\w+: undefined -> /.test(line));

await test("Off its turn, a goblin is picked up: its row, token and place in the order go, nobody's turn moves, and nothing of the fight still names it. Undo puts it back exactly.", async () => {
  const { world, ada, foes } = await goblins();
  const goblin = foes[1];
  // Hurt by hand, so there is something to come back with.
  encounters.patchEnemyHp(goblin.id, 4, "alive");
  const before = snapshot();
  const out = await takeOut(world, goblin.id, { confirm: true });
  assert.deepEqual([out.status, out.name, out.lastFoe], [200, goblin.displayName, false], JSON.stringify(out));
  assert.equal(live(world, goblin.id), null);
  assert.equal(ownToken(world, goblin.id), null, "its token is still on the board");
  assert.equal(upNow(world), ada.id, "the turn moved");
  assert.equal(namedInFight(world.encounter(), goblin.id), false);
  assert.ok(said(world).includes(`${goblin.displayName} was taken out of the fight.`));

  const back = await putBack(world, goblin.id);
  assert.equal(back.status, 200, JSON.stringify(back));
  assert.equal(live(world, goblin.id).currentHp, 4);
  assert.deepEqual(undone(before, snapshot()), [], "the Undo left something different");
  assert.equal(listRemovals(world.encounter().id).length, 0);
  assert.equal((await putBack(world, goblin.id)).status, 404, "a second Undo");
});

await test("On their turn, the goblins due before Bram: one taken out leaves the others due; the last of them gone, Bram's turn opens. Undo at once gives the last one its turn back.", async () => {
  const { world, bram, foes } = await goblins();
  nextTurn(world);
  assert.deepEqual(world.encounter().legendary.due, foes.map((foe) => foe.id), "setup: the goblins are due");
  assert.equal(getFloor(world.campaignId).mode, "hold");
  assert.equal((await takeOut(world, foes[0].id)).status, 200);
  assert.deepEqual(world.encounter().legendary.due, [foes[1].id, foes[2].id]);
  assert.equal(getFloor(world.campaignId).mode, "hold", "the floor opened with goblins still due");
  assert.equal((await putBack(world, foes[0].id)).status, 200);
  assert.deepEqual(world.encounter().legendary.due, foes.map((foe) => foe.id), "it is owed its turn in its own place, not last");
  await takeOut(world, foes[0].id);
  await takeOut(world, foes[1].id);
  const last = await takeOut(world, foes[2].id);
  assert.equal(last.lastFoe, true);
  assert.equal(world.encounter().legendary.due, undefined);
  assert.equal(getFloor(world.campaignId).mode, "initiative", "nobody is due and the floor is still held");
  assert.equal(upNow(world), bram.id);

  assert.equal((await putBack(world, foes[2].id)).status, 200);
  assert.deepEqual(world.encounter().legendary.due, [foes[2].id], "it was still owed its turn");
  assert.equal(getFloor(world.campaignId).mode, "hold");
  assert.equal(handOnDue(world), true);
  assert.equal(upNow(world), bram.id);
});

await test("With the pointer on the creature itself, its turn ends and the next one's begins; the Undo gives it back its place, not the turn.", async () => {
  const { world, bram, foes } = await goblins({ count: 1 });
  const fight = world.encounter();
  encounters.saveEncounter({ ...fight, turnIndex: fight.order.findIndex((entry) => entry.enemyId === foes[0].id) });
  assert.equal((await takeOut(world, foes[0].id)).status, 200);
  assert.equal(upNow(world), bram.id);
  assert.equal((await putBack(world, foes[0].id)).status, 200);
  assert.equal(upNow(world), bram.id, "the pointer left the hero whose turn began");
  assert.equal(orderIds(world)[1], foes[0].id, "it is back in its own place");
});

await test("A bound prisoner fielded beside the party, who cannot flee, is taken out with nothing written to their record, and comes back bound.", async () => {
  const world = await openWorld({ gameSettings: { ttsEnabled: false } });
  world.addHero(hero("Ada"));
  assert.ok((await world.invoke("move_party", { name: "the road" })).ok);
  upsertNpc({ campaignId: world.campaignId, name: "Tam the Smuggler", location: "the road" });
  handleNpcState(world.campaign(), JSON.stringify({ name: "Tam the Smuggler", custody: "captive", heldBy: "Ada", restraint: "bound", withParty: true }));
  await world.beginFight([{ monster: "goblin" }]);
  const tam = world.enemies().find((enemy) => enemy.displayName === "Tam the Smuggler");
  const goblin = world.enemies().find((enemy) => enemy.id !== tam?.id);
  assert.ok(tam?.conditions.includes("restrained"), `setup: Tam is fielded bound: ${tam?.conditions}`);
  assert.equal(world.encounter().sides[tam.id], "party");
  const record = JSON.stringify(getNpcByName(world.campaignId, "Tam the Smuggler"));
  const before = snapshot();
  const out = await takeOut(world, tam.id);
  assert.deepEqual([out.status, out.lastFoe], [200, false], JSON.stringify(out));
  assert.equal(live(world, tam.id), null);
  assert.equal(world.encounter().sides[tam.id], undefined);
  assert.equal(JSON.stringify(getNpcByName(world.campaignId, "Tam the Smuggler")), record, "the record was written to");

  assert.equal((await putBack(world, tam.id)).status, 200);
  assert.deepEqual(undone(before, snapshot()), []);
  assert.equal(world.encounter().sides[tam.id], "party");

  // Out again, and the fight won without him: his record has no part of it.
  await takeOut(world, tam.id);
  encounters.patchEnemyHp(goblin.id, 0, "dead");
  assert.ok((await world.invoke("end_encounter", { outcome: "victory" })).ok);
  assert.equal(JSON.stringify(getNpcByName(world.campaignId, "Tam the Smuggler")), record);
});

await test("The last foe's going is no victory: the fight stays open with no experience paid, can be called off, and can have the foe back.", async () => {
  const { world, ada, foes } = await goblins({ count: 1 });
  const xp = world.sheet(ada.id).xp;
  const out = await takeOut(world, foes[0].id);
  assert.deepEqual([out.status, out.lastFoe], [200, true]);
  assert.equal(world.encounter()?.status, "active", "the fight ended");
  assert.equal(world.sheet(ada.id).xp, xp);
  assert.equal((await putBack(world, foes[0].id)).status, 200);
  assert.ok(live(world, foes[0].id));
  await takeOut(world, foes[0].id);
  // The heroes go round an empty board without the fight ending by itself.
  for (let turn = 0; turn < 3; turn += 1) {
    nextTurn(world);
  }
  assert.equal(world.encounter()?.status, "active");
  const { DELETE } = await world.route("campaigns/[campaignId]/encounter");
  assert.equal((await DELETE(new Request("http://test/"), { params: Promise.resolve({ campaignId: world.campaignId }) })).status, 200);
  assert.equal(world.encounter(), null);
  assert.equal(world.sheet(ada.id).xp, xp);
  assert.equal((await putBack(world, foes[0].id)).status, 404, "a fight that is over takes nobody back");
});

await test("A creature that has traded blows is asked about first; one that arrived hurt is not.", async () => {
  const { world, ada, foes } = await goblins();
  holdTurn(world, ada.id);
  place(world, foes[0].id, 2, 1);
  world.dice(19, 1, 1, 1);
  const swung = await world.invoke("enemy_attack", { enemyId: foes[0].id, targetCharacterId: ada.id });
  world.clearDice();
  assert.ok(swung.ok && world.sheet(ada.id).currentHp < 60, `setup: the goblin hits: ${JSON.stringify(swung).slice(0, 300)}`);
  const asked = await takeOut(world, foes[0].id);
  assert.deepEqual([asked.status, asked.confirm], [409, true]);
  assert.ok(live(world, foes[0].id), "it went before the answer");
  const hp = world.sheet(ada.id).currentHp;
  assert.equal((await takeOut(world, foes[0].id, { confirm: true })).status, 200);
  assert.equal(world.sheet(ada.id).currentHp, hp, "damage already dealt stands");
  assert.equal((await takeOut(world, foes[1].id)).status, 200, "an untouched one goes without a question");
});

await test("What it held on others is let go: a grip, a spell's area and hold, the fear and the poison it laid, an effect on it. Undone in the same turn, all of it is back.", async () => {
  const { world, ada, bram, foes } = await goblins();
  const [mage, other] = foes;
  place(world, mage.id, 2, 1);
  const lay = (id, name, meta) => {
    const sheet = world.sheet(id);
    world.patch(id, { conditions: [...sheet.conditions, name], conditionMeta: { ...sheet.conditionMeta, [name]: meta } });
  };
  lay(ada.id, "grappled", { source: mage.id, escapeDc: 13 });
  lay(ada.id, "poisoned", { source: mage.id, rounds: 10 });
  lay(bram.id, "paralyzed", { source: mage.id, spell: "Hold Person", saveEnds: { ability: "wis", dc: 13 } });
  lay(bram.id, "frightened", { source: other.id, rounds: 3 });
  encounters.patchEnemyConditions(other.id, ["blessed"], { blessed: { source: mage.id, spell: "Bless" } });
  encounters.setEnemyConcentration(mage.id, "Hold Person", 10);
  const map = mapOf(world);
  saveZones(map.id, [...map.spellZones, { id: "z1", spell: "Web", casterId: mage.id, casterKind: "enemy", tiles: [30, 31], name: "Web", concentration: true }]);
  insertEffect({ campaignId: world.campaignId, targetKind: "enemy", targetId: mage.id, name: "Cursed", modifiers: [], source: "a curse", duration: "manual", remaining: 0, saveAbility: "", saveDc: 0, visible: true });
  const before = snapshot();

  assert.equal((await takeOut(world, mage.id)).status, 200);
  assert.deepEqual(world.sheet(ada.id).conditions, []);
  assert.deepEqual(world.sheet(bram.id).conditions, ["frightened"], "another creature's fear went with it");
  assert.deepEqual(live(world, other.id).conditions, []);
  assert.equal(zonesOf(world).length, 0, "its area is still on the board");
  assert.equal(listEffects(world.campaignId).length, 0);
  const everything = JSON.stringify([world.sheets(), world.enemies(), mapOf(world), world.encounter()]);
  assert.equal(everything.includes(mage.id), false, "something on the table still names it");

  assert.equal((await putBack(world, mage.id)).status, 200);
  assert.deepEqual(undone(before, snapshot()), []);
});

await test("Undone after the turn has moved on, it comes back holding nothing, and leaves alone what has changed since.", async () => {
  const { world, ada, foes } = await goblins();
  const [mage] = foes;
  world.patch(ada.id, { conditions: ["grappled"], conditionMeta: { grappled: { source: mage.id, escapeDc: 13 } } });
  encounters.setEnemyConcentration(mage.id, "Hold Person", 10);
  await takeOut(world, mage.id);
  nextTurn(world);
  handOnDue(world);
  assert.equal((await putBack(world, mage.id)).status, 200);
  assert.deepEqual(world.sheet(ada.id).conditions, []);
  assert.equal(live(world, mage.id).concentration, null);
  assert.equal(orderIds(world)[1], mage.id);
  assert.equal(world.encounter().legendary.due, undefined, "it takes no turn in the middle of another's");
});

await test("Its square taken meanwhile, it stands on the nearest open one; its name taken, it has the next number.", async () => {
  const { world, bram, foes } = await goblins();
  const at = ownToken(world, foes[0].id);
  await takeOut(world, foes[0].id);
  place(world, bram.id, at.x, at.y);
  encounters.renameEnemy(foes[1].id, foes[0].displayName);
  const back = await putBack(world, foes[0].id);
  assert.equal(back.status, 200);
  const now = ownToken(world, foes[0].id);
  assert.ok(now && (now.x !== at.x || now.y !== at.y), "two creatures share a square");
  assert.ok(Math.max(Math.abs(now.x - at.x), Math.abs(now.y - at.y)) === 1, `it landed at ${now.x},${now.y}`);
  assert.notEqual(back.name, foes[0].displayName);
  assert.equal(now.name, back.name);
});

// A goblin on a wolf, on one token.
async function pair(led = false) {
  const world = await openWorld({ gameSettings: { ttsEnabled: false } });
  const ada = world.addHero(hero("Ada"));
  await world.beginFight([{ monster: "goblin", mount: "wolf" }]);
  const rider = world.enemies().find((enemy) => enemy.ridesEnemyId);
  const mount = world.enemies().find((enemy) => enemy.id === rider.ridesEnemyId);
  await layMap(world, OPEN(), { [ada.id]: { x: 2, y: 4 }, [rider.id]: { x: 12, y: 4 } });
  if (led) {
    encounters.setEnemyMount(rider.id, mount.id, true);
  }
  const fight = world.encounter();
  const entry = (id) => fight.order.find((row) => (row.characterId ?? row.enemyId) === id);
  delete fight.legendary.due;
  encounters.saveEncounter({ ...fight, order: [entry(ada.id), entry(rider.id), ...(led ? [] : [entry(mount.id)])], turnIndex: 0, turnBudget: null });
  return { world, ada, rider, mount };
}

for (const led of [false, true]) {
  await test(`A ${led ? "steered" : "free"} mount's rider taken out leaves the mount where the pair stood, with a turn of its own; the Undo seats it again.`, async () => {
    const { world, rider, mount } = await pair(led);
    const before = snapshot();
    assert.equal((await takeOut(world, rider.id)).status, 200);
    assert.deepEqual([ownToken(world, mount.id)?.x, ownToken(world, mount.id)?.y], [12, 4]);
    assert.ok(orderIds(world).includes(mount.id), "the mount has no turn");
    assert.equal(live(world, mount.id).ledBy, undefined);
    assert.equal((await putBack(world, rider.id)).status, 200);
    assert.equal(live(world, rider.id).ridesEnemyId, mount.id);
    assert.equal(listTokens(mapOf(world).id).length, 2, "the pair stands on one token");
    assert.deepEqual(undone(before, snapshot()).filter((line) => !/legendary_json/.test(line)), []);
  });

  await test(`A ${led ? "steered" : "free"} mount taken out leaves its rider on foot there; the Undo puts it back under them.`, async () => {
    const { world, rider, mount } = await pair(led);
    const before = snapshot();
    assert.equal((await takeOut(world, mount.id)).status, 200);
    assert.deepEqual([ownToken(world, rider.id)?.x, ownToken(world, rider.id)?.y], [12, 4]);
    assert.equal(live(world, rider.id).ridesEnemyId, undefined);
    assert.equal((await putBack(world, mount.id)).status, 200);
    assert.equal(live(world, rider.id).ridesEnemyId, mount.id);
    assert.deepEqual(undone(before, snapshot()), []);
  });
}

await test("Put back once its mount has gone on, a rider stands beside it on foot.", async () => {
  const { world, rider, mount } = await pair();
  await takeOut(world, rider.id);
  nextTurn(world);
  handOnDue(world);
  assert.equal((await putBack(world, rider.id)).status, 200);
  assert.equal(live(world, rider.id).ridesEnemyId, undefined);
  const [a, b] = [ownToken(world, rider.id), ownToken(world, mount.id)];
  assert.ok(a && b && (a.x !== b.x || a.y !== b.y), "they stand on one square");
});

await test("A card out for a swing at it is withdrawn with nothing rolled, and the turn that waited on it closes.", async () => {
  const world = await openWorld({ gameSettings: { ttsEnabled: false, dicePolicy: "real_allowed" } });
  const ada = world.addHero(hero("Ada", { equipment: [{ name: "Longsword", qty: 1, equipped: true }] }));
  assert.ok(setDmMode(world.campaignId, "human", world.owner.id)?.dmUserId);
  await world.beginFight([{ monster: "goblin", count: 2 }]);
  setMemberRealDice(world.campaignId, world.owner.id, true);
  const foes = world.enemies();
  await layMap(world, OPEN(), { [ada.id]: { x: 4, y: 4 }, [foes[0].id]: { x: 5, y: 4 }, [foes[1].id]: { x: 9, y: 4 } });
  holdTurn(world, ada.id);
  const swing = await world.invoke("pc_attack", { characterId: ada.id, targetEnemyId: foes[0].id, weapon: "Longsword" });
  assert.ok(listOpenPendingRolls(world.campaignId).length >= 1, `setup: a card is out: ${JSON.stringify(swing).slice(0, 300)}`);
  assert.equal((await takeOut(world, foes[1].id)).status, 200);
  assert.ok(listOpenPendingRolls(world.campaignId).length >= 1, "a card about another creature went");
  assert.equal((await takeOut(world, foes[0].id)).status, 200);
  assert.equal(listOpenPendingRolls(world.campaignId).length, 0);
  assert.equal(getAwaitingTurn(world.campaignId), null, "a turn still waits on the card");
});

await test("A creature the party cannot see goes without a word, and an AI table's lead cannot name it.", async () => {
  const { world, foes } = await goblins({ human: false });
  assert.ok(!("error" in setTokenVisibility(world.campaign(), ownToken(world, foes[0].id).id, true)));
  assert.equal((await takeOut(world, foes[0].id)).status, 404, "the lead learned of a hidden creature");
  assert.ok(setDmMode(world.campaignId, "human", world.owner.id)?.dmUserId);
  const lines = said(world).length;
  assert.equal((await takeOut(world, foes[0].id)).status, 200);
  assert.equal(said(world).length, lines, `the table was told: ${said(world).slice(lines)}`);
});

await test("With another foe lying knocked out, the last one on its feet taken out leaves nobody to fight: the lead is asked whether the fight is over.", async () => {
  const { world, foes } = await goblins({ count: 2 });
  const { knockOut } = await import("./lib/enforce-combat.mjs");
  await knockOut(foes[0].id);
  assert.equal((await takeOut(world, foes[1].id)).lastFoe, true);
});

await test("Only whoever steers the story may do it.", async () => {
  const { world, bram, foes } = await goblins({ human: false });
  const { getUserById } = await import("../src/lib/db/users.ts");
  assert.equal((await call(world, { op: "take_out", enemyId: foes[0].id }, getUserById(bram.userId))).status, 403);
  assert.ok(live(world, foes[0].id));
  assert.equal((await takeOut(world, "nobody")).status, 404);
  assert.equal((await call(world, { op: "banish", enemyId: foes[0].id })).status, 400);
});

await test("A turn reverted after the creature was taken out does not bring it back; the Undo then has it as that turn found it.", async () => {
  const { world, ada, foes } = await goblins();
  holdTurn(world, ada.id);
  const hurt = await world.invoke("damage_enemy", { enemyId: foes[0].id, amount: 3, damageType: "fire", reason: "a torch" });
  assert.ok(hurt.ok, hurt.error);
  const turnId = getLatestDmTurnId(world.campaignId);
  assert.ok(live(world, foes[0].id).currentHp < foes[0].maxHp);
  assert.equal((await takeOut(world, foes[0].id, { confirm: true })).status, 200);
  const reverted = await revertTurn(world, turnId);
  assert.equal(reverted.status, 200, JSON.stringify(reverted));
  assert.equal(live(world, foes[0].id), null, "the revert brought it back");
  assert.equal(namedInFight(world.encounter(), foes[0].id), false, "the revert put its id back in the fight");
  assert.equal((await putBack(world, foes[0].id)).status, 200);
  assert.equal(live(world, foes[0].id).currentHp, foes[0].maxHp, "it came back with the damage the revert took back");
});

closeTables?.();
finish();
