// Moving parts where they meet the rest of the table (src/lib/dm/moving-parts.ts,
// moving-parts-worked.ts, moving-parts-run.ts): what the players may not read,
// where a walk or a push cut short comes to rest, a part set off twice or put
// back after several goes, and two parts one name could mean.
import assert from "node:assert/strict";
import { suite } from "./lib/enforce-harness.mjs";
import { FIGHTER, closeTables, table } from "./lib/enforce-spell-kit.mjs";
import { layMap, onTurnOf } from "./lib/enforce-spells.mjs";
import { HALL, boardOf, charAt, fight, grid, maps, on, partNow, partRoute, post, preset, scene, spotOf, tokenOf, walk } from "./lib/moving-parts-world.mjs";

const { test, finish } = suite("test-moving-parts-edges");

const { TERRAIN } = await import("../src/lib/battlemap/types.ts");
const plan = await import("../src/lib/battlemap/moving-parts-plan.ts");
const { stepsToRest } = await import("../src/lib/battlemap/footprint.ts");
const { buildPlayerMapView } = await import("../src/lib/battlemap/view.ts");
const { listAllMessages } = await import("../src/lib/db/messages.ts");
const { saveEncounter } = await import("../src/lib/db/encounters.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { captureBoardIntoLibrary } = await import("../src/lib/dm/map-library.ts");
const { createPreparedMap } = await import("../src/lib/db/prepared-maps.ts");
const { fireFightEvents } = await import("../src/lib/dm/fight-events.ts");
const { pushTokenAway } = await import("../src/lib/dm/map-tools.ts");
const { pushFoe, throwFoe } = await import("../src/lib/dm/mt-fb-spend.ts");
const { walkCharacter } = await import("../src/lib/dm/token-rules.ts");
const movement = await import("../src/lib/battlemap/movement.ts");
const { setMount } = await import("../src/lib/db/mounts.ts");
const moveRoute = await import("../src/app/api/campaigns/[campaignId]/battle-map/move/route.ts");
const undoRoute = await import("../src/app/api/campaigns/[campaignId]/battle-map/undo/route.ts");
const { boardAfterBreaking, workPartAsGm } = await import("../src/lib/dm/moving-parts-worked.ts");

// Two rooms, a wall between them from top to bottom.
const WALLED = HALL.map((row, y) => (y > 0 && y < 5 ? `${row.slice(0, 6)}#${row.slice(7)}` : row));
const water = { kind: "ground", to: "water", each: false };
const go = (world, id, deed = "go") => workPartAsGm(world.campaign(), id, deed);
const chat = (world) => listAllMessages(world.campaignId).map((message) => message.content).join("\n");
const eventsOf = (world, kind) => getDatabase().prepare(`SELECT payload_json AS payload FROM campaign_events WHERE campaign_id = ? AND type = ?`).all(world.campaignId, kind).map((row) => row.payload).join("\n");
const viewOf = (world, hero) => buildPlayerMapView(world.campaignId, world.sheet(hero.id).userId);
const work = (world, hero, partId) => onTurnOf(world, hero.id, () => post(world, world.sheet(hero.id).userId, partRoute, "battle-map/part", { partId }));
const lost = (world, id) => { const foe = world.enemies().find((enemy) => enemy.id === id); return foe.maxHp - foe.currentHp; };

// ---- what the players may not read ----

await test("A lever nobody has come upon is answered as one that is not there, and one that hides a trap or a creature is never named by it.", async () => {
  const far = { ...on("lever", { tiles: [{ x: 9, y: 2 }], pads: [{ x: 9, y: 4 }] }), id: "far", name: "Secret crypt door", does: water };
  const chest = { ...on("mimic", { tiles: [{ x: 3, y: 2 }] }), id: "chest", name: "Mimic chest", shown: true, on: { kind: "use", check: { skill: "athletics", dc: 30, fails: false } } };
  const { world, hero } = await fight([far, chest], {}, WALLED);
  viewOf(world, hero);
  const refused = await work(world, hero, "far");
  assert.equal(refused.status, 409);
  assert.ok(!refused.body.error.includes("crypt"), refused.body.error);
  const tried = await work(world, hero, "chest");
  assert.equal(tried.status, 200, JSON.stringify(tried.body));
  assert.ok(!JSON.stringify([tried.body, chat(world)]).includes("Mimic"), tried.body.note);
  const rolls = getDatabase().prepare(`SELECT * FROM rolls WHERE campaign_id = ?`).all(world.campaignId);
  assert.ok(rolls.length && !JSON.stringify(rolls).includes("Mimic"), "the roll's card names it");
});

await test("A change behind a wall is the GM's to know: nothing in the chat, nothing on the players' board, not even that ground here can change.", async () => {
  const { world, hero } = await fight([{ ...on("custom", { tiles: [{ x: 9, y: 2 }] }), id: "crypt", name: "Crypt floor" }], {}, WALLED);
  viewOf(world, hero);
  const before = chat(world);
  const done = go(world, "crypt");
  assert.match(done.full, /Crypt floor/);
  assert.equal(done.note, "");
  assert.equal(chat(world), before);
  assert.match(eventsOf(world, "dm_board_action"), /Crypt floor/);
  assert.equal(viewOf(world, hero).moving, undefined);
  assert.equal(partNow(world, "crypt").state.seen, false);
});

await test("A plate that moves something out of sight tells the table that much and no more.", async () => {
  const { world, hero } = await fight([{ ...on("plates", { tiles: [{ x: 9, y: 2 }], pads: [{ x: 4, y: 2 }] }), id: "vault", name: "Hidden vault", does: water, on: { kind: "step", who: "any", all: false } }], {}, WALLED);
  await walk(world, hero, { x: 4, y: 2 });
  assert.equal(charAt(world, 9, 2), "~");
  assert.match(chat(world), /out of sight/);
  assert.ok(!chat(world).includes("vault"));
});

await test("A creature the GM keeps off the board is not named by the fall that kills it.", async () => {
  const { world, foe } = await fight([on("custom", { tiles: [{ x: 4, y: 2 }], set: { leap: null } })], { foe: { x: 4, y: 2 } });
  const name = world.enemies()[0].displayName;
  maps.setTokenHidden(tokenOf(world, foe.id).id, true);
  getDatabase().prepare(`UPDATE encounter_enemies SET current_hp = 1 WHERE id = ?`).run(foe.id);
  world.dice(6);
  assert.ok(!("error" in go(world, "custom")));
  world.clearDice();
  assert.notEqual(getDatabase().prepare(`SELECT status FROM encounter_enemies WHERE id = ?`).get(foe.id).status, "alive");
  assert.ok(!chat(world).includes(name), chat(world));
});

// ---- pushes ----

await test("A push along the ground ends in the first pit it crosses, and one shove falls once.", async () => {
  const { world, hero, foe } = await fight([on("flipping", { tiles: [{ x: 7, y: 2 }], set: { leap: null, spot: null } })], { foe: { x: 3, y: 2 } }, HALL.map((row, y) => (y === 2 ? `${row.slice(0, 5)}&${row.slice(6)}` : row)));
  const ctx = { campaign: world.campaign(), sheet: world.sheet(hero.id), args: {} };
  world.dice(3, 3);
  const pushed = pushFoe(ctx, world.enemies()[0], 20);
  assert.deepEqual(spotOf(world, foe.id), { x: 5, y: 2 }, JSON.stringify(pushed));
  assert.equal(lost(world, foe.id), 3);
  assert.equal(pushFoe(ctx, world.enemies()[0], 10).fell, undefined, "shoved through the pit's wall");
  assert.deepEqual(spotOf(world, foe.id), { x: 5, y: 2 });
  // Onto a floor that flips under it: the fall it opens, and no second one.
  maps.placeToken(tokenOf(world, hero.id).id, 5, 3);
  maps.placeToken(tokenOf(world, foe.id).id, 6, 3);
  const flip = { ...partNow(world, "flipping"), tiles: [{ x: 7, y: 3 }] };
  maps.setBattleMapMovingParts(boardOf(world).id, [flip]);
  const shoved = pushTokenAway(world.campaign(), world.encounter().id, hero.id, foe.id);
  world.clearDice();
  assert.equal(charAt(world, 7, 3), TERRAIN.pit);
  assert.equal(lost(world, foe.id), 6, JSON.stringify(shoved));
});

await test("A throw onto a trapdoor opens it.", async () => {
  const { world, hero, foe } = await fight([on("trapdoor", { tiles: [{ x: 8, y: 2 }], set: { leap: null, spot: null, on: { kind: "step", who: "any", all: false } } })], { foe: { x: 3, y: 2 } });
  const thrown = throwFoe({ campaign: world.campaign(), sheet: world.sheet(hero.id), args: {} }, world.enemies()[0], 30);
  assert.deepEqual(spotOf(world, foe.id), { x: 8, y: 2 }, JSON.stringify(thrown));
  assert.equal(charAt(world, 8, 2), TERRAIN.pit);
  assert.ok(thrown.fell?.length);
});

await test("A grappled creature dragged over the edge of a pit falls in, and the walk cannot be taken back.", async () => {
  const rows = HALL.map((row, y) => (y > 0 && y < 5 ? `${row.slice(0, 5)}&${row.slice(6)}` : row));
  const { world, hero, foe } = await fight([], { hero: { x: 7, y: 2 }, foe: { x: 6, y: 2 } }, rows);
  getDatabase().prepare(`UPDATE encounter_enemies SET conditions_json = ?, condition_meta_json = ? WHERE id = ?`).run(JSON.stringify(["grappled"]), JSON.stringify({ grappled: { source: hero.id } }), foe.id);
  const { setDownDragged } = await import("../src/lib/dm/drag-move.ts");
  world.dice(4);
  const [down] = setDownDragged(world.campaign(), boardOf(world), [{ token: tokenOf(world, foe.id), at: { x: 5, y: 2 } }], "Hero");
  world.clearDice();
  assert.ok(down.fell?.length, JSON.stringify(down));
  assert.equal(lost(world, foe.id), 4);
  assert.ok(world.enemies()[0].conditions.includes("prone"));
});

await test("A reaction's walk springs a trapdoor as any walk does.", async () => {
  const { reactionMove } = await import("../src/lib/dm/authored-reactions-more.ts");
  const { world, hero } = await fight([on("trapdoor", { tiles: [{ x: 4, y: 2 }], set: { leap: null, spot: null } })]);
  const moved = reactionMove({ campaign: world.campaign(), encounter: world.encounter(), sheet: world.sheet(hero.id), args: { x: 5, y: 2 } }, "Vanish Below", "opened", "full");
  assert.ok(!moved.error, JSON.stringify(moved));
  assert.equal(charAt(world, 4, 2), TERRAIN.pit);
  assert.deepEqual(spotOf(world, hero.id), { x: 4, y: 2 });
  assert.match(moved.applied, /\(4,2\)/);
});

// ---- walks cut short ----

await test("A walk cut short rests on the last square nobody else holds.", () => {
  const path = [1, 2, 3].map((x) => ({ x, y: 0 }));
  assert.equal(stepsToRest(5, path, 1, new Set()), 3);
  assert.equal(stepsToRest(5, path, 1, new Set([3, 2])), 1);
  assert.equal(stepsToRest(5, path, 1, new Set([1, 2, 3])), 0);
});

await test("Noticing a trapdoor past a friend's square does not leave two in one square.", async () => {
  const { world, sheets: [hero, friend], enemies: [foe] } = await table([FIGHTER, FIGHTER]);
  const rows = ["##########", "#........#", "##########"];
  const map = await layMap(world, rows, { [hero.id]: { x: 1, y: 1 }, [friend.id]: { x: 4, y: 1 }, [foe.id]: { x: 8, y: 1 } });
  maps.setBattleMapMovingParts(map.id, [preset("trapdoor", { tiles: [{ x: 5, y: 1 }], set: { spot: 1 } }, grid(rows))]);
  const walked = await walk(world, hero, { x: 6, y: 1 });
  assert.equal(walked.status, 200, JSON.stringify(walked.body));
  assert.deepEqual(spotOf(world, hero.id), { x: 3, y: 1 });
  assert.deepEqual(spotOf(world, friend.id), { x: 4, y: 1 });
});

await test("The storyteller is told where a walk a trapdoor cut short really ended, a creature's and a character's.", async () => {
  const pit = { set: { leap: null, spot: null, on: { kind: "step", who: "any", all: false } } };
  const { world, hero, foe } = await fight([on("trapdoor", { tiles: [{ x: 5, y: 2 }], ...pit }), { ...on("trapdoor", { tiles: [{ x: 8, y: 4 }], ...pit }), id: "second", name: "Second" }]);
  const ran = await onTurnOf(world, foe.id, () => world.invoke("move_token", { token: foe.id, x: 6, y: 4 }));
  assert.ok(ran.ok, JSON.stringify(ran));
  assert.deepEqual(spotOf(world, foe.id), { x: 8, y: 4 });
  assert.equal(ran.result.at, "(8,4)");
  // The walk a companion or a typed move makes (map-tools.ts hands it on).
  const walked = await onTurnOf(world, hero.id, () => walkCharacter(world.campaign(), world.encounter(), boardOf(world), world.sheet(hero.id), tokenOf(world, hero.id), { x: 7, y: 2 }));
  assert.ok(walked.ok, JSON.stringify(walked));
  assert.deepEqual(spotOf(world, hero.id), { x: 5, y: 2 });
  assert.deepEqual([walked.at, walked.movementSpent, walked.movementLeft], ["(5,2)", "15 ft", "15 ft"]);
});

await test("Four cracked squares of one floor are told of once, and the roll of a fall into a pit names no trap.", async () => {
  const cracked = await scene([{ ...on("crumbling", { tiles: [{ x: 3, y: 2 }, { x: 4, y: 2 }, { x: 5, y: 2 }] }), id: "boards", name: "Rotten boards" }]);
  await walk(cracked.world, cracked.hero, { x: 6, y: 2 });
  assert.ok(partNow(cracked.world, "boards").state.waiting.length > 1, "the walk crossed one square only");
  assert.equal(chat(cracked.world).split("it cracks underfoot").length, 2, chat(cracked.world));
  const { world, hero } = await scene([{ ...on("trapdoor", { tiles: [{ x: 3, y: 2 }] }), id: "trap" }]);
  await walk(world, hero, { x: 3, y: 2 });
  const details = getDatabase().prepare(`SELECT detail FROM rolls WHERE campaign_id = ?`).all(world.campaignId).map((row) => row.detail);
  assert.ok(details.some((detail) => /10 ft, 1d6 bludgeoning/.test(detail)), details.join(" | "));
});

await test("A step back is not offered onto ground that changed after the walk.", async () => {
  const { world, hero } = await fight([], { hero: { x: 2, y: 2 } });
  viewOf(world, hero);
  const seat = world.sheet(hero.id).userId;
  await onTurnOf(world, hero.id, async () => {
    const walked = await post(world, seat, moveRoute, "battle-map/move", { x: 3, y: 2 });
    assert.equal(walked.body.view?.undoMove?.feet, 5, JSON.stringify(walked.body).slice(0, 300));
    maps.setBattleMapMovingParts(boardOf(world).id, [on("custom", { tiles: [{ x: 2, y: 2 }] })]);
    assert.ok(!("error" in go(world, "custom")));
    assert.equal(viewOf(world, hero).undoMove, undefined);
    assert.equal((await post(world, seat, undoRoute, "battle-map/undo", {})).status, 409);
  });
  assert.deepEqual(spotOf(world, hero.id), { x: 3, y: 2 });
});

await test("Climbing out of a pit costs as much as climbing in, and walking along its floor does not.", () => {
  const { findPath, reachableTiles, walkPathWithBudget } = movement;
  const row = "..&&..";
  const reach = (from, traits = false) => reachableTiles(row, 6, 1, new Set(), { x: from, y: 0 }, 20, 1, false, traits);
  assert.deepEqual([reach(1).get(2), reach(1).get(3), reach(1).get(4)], [2, 3, 5]);
  assert.deepEqual([reach(2).get(1), reach(3).get(4)], [2, 2]);
  assert.equal(reach(1, { climbs: true }).get(4), 3);
  // In the air there is nothing to climb, and rubble or water below is only below.
  assert.equal(reachableTiles("..&~,.", 6, 1, new Set(), { x: 1, y: 0 }, 20, 1, true, { flies: true }).get(5), 4);
  const path = findPath(row, 6, 1, new Set(), { x: 1, y: 0 }, { x: 4, y: 0 });
  assert.equal(walkPathWithBudget(row, 6, path, 20, false, { x: 1, y: 0 }).spent, 5);
  assert.equal(walkPathWithBudget(row, 6, path, 4, false, { x: 1, y: 0 }).at.x, 3);
});

await test("A creature kept off the board takes no part of another's name with it.", async () => {
  const { world, hero, foe } = await fight([on("custom", { tiles: [{ x: 4, y: 2 }], set: { leap: null } })], { hero: { x: 4, y: 2 } });
  const rename = (table, id, column, name) => getDatabase().prepare(`UPDATE ${table} SET ${column} = ? WHERE id = ?`).run(name, id);
  rename("encounter_enemies", foe.id, "display_name", "Mira");
  rename("character_sheets", hero.id, "name", "Mirabel");
  maps.setTokenHidden(tokenOf(world, foe.id).id, true);
  assert.ok(!("error" in go(world, "custom")));
  assert.match(chat(world), /Mirabel/);
});

await test("A rider works a lever beside any square of the mount.", async () => {
  const { world, hero } = await fight([{ ...on("lever", { tiles: [{ x: 8, y: 1 }], pads: [{ x: 5, y: 3 }] }), id: "gate", does: water }], { hero: { x: 3, y: 2 } });
  setMount(world.campaignId, hero.id, { ref: "warhorse", name: "Warhorse", speed: 60, controlled: true, size: "Large" });
  assert.equal(viewOf(world, hero).moving.parts[0].reach, true);
  const pulled = await work(world, hero, "gate");
  assert.equal(pulled.status, 200, JSON.stringify(pulled.body));
  assert.equal(charAt(world, 8, 1), "~");
});

// ---- set off twice, put back ----

await test("A platform or an object already changed is not set off again, and comes back as it was.", async () => {
  const chest = { x: 4, y: 2, name: "Chest", kind: "prop", stamp: "chest" };
  const { world } = await scene([
    { ...on("platform", { tiles: [{ x: 2, y: 4 }] }), id: "ride", after: "once", on: { kind: "hand" } },
    { ...on("custom", { tiles: [{ x: 4, y: 2 }] }), id: "look", does: { kind: "prop", name: "Barrel", stamp: "barrel" } },
  ], { props: [chest] });
  const start = boardOf(world).drawnTerrain;
  const prop = () => maps.listTokens(boardOf(world).id).filter((token) => token.kind === "prop").map((token) => [token.name, token.stamp]);
  for (const id of ["ride", "look"]) {
    assert.ok(!("error" in go(world, id)), id);
    const once = [boardOf(world).drawnTerrain, prop()];
    assert.match(go(world, id).error, /already/);
    assert.deepEqual([boardOf(world).drawnTerrain, prop()], once);
  }
  assert.deepEqual(prop(), [["Barrel", "barrel"]]);
  for (const id of ["ride", "look"]) assert.ok(!("error" in go(world, id, "back")), id);
  assert.equal(boardOf(world).drawnTerrain, start);
  assert.deepEqual(prop(), [["Chest", "chest"]]);
  assert.match(go(world, "look", "back").error, /nothing to put back/);
  assert.ok(!("error" in go(world, "look")), "put back, it is ready again");
});

await test("A room put back after three turns brings its people and its light home, and water put back rises from the start again.", async () => {
  const block = Array.from({ length: 9 }, (_, i) => ({ x: 5 + (i % 3), y: 1 + Math.floor(i / 3) }));
  const { world, hero } = await scene([{ ...on("turning", { tiles: block }), id: "room" }, { ...on("water", { tiles: [{ x: 2, y: 4 }] }), id: "water", on: { kind: "hand" } }]);
  maps.placeToken(tokenOf(world, hero.id).id, 5, 1);
  maps.setBattleMapLights(boardOf(world).id, [{ x: 6, y: 1, brightRadius: 2, dimRadius: 4 }]);
  for (let n = 0; n < 3; n += 1) assert.equal(go(world, "room").error, undefined);
  assert.notDeepEqual(spotOf(world, hero.id), { x: 5, y: 1 });
  assert.ok(!("error" in go(world, "room", "back")));
  assert.deepEqual(spotOf(world, hero.id), { x: 5, y: 1 });
  assert.deepEqual(boardOf(world).lights.map((light) => [light.x, light.y]), [[6, 1]]);
  const wet = () => boardOf(world).drawnTerrain.split("~").length - 1;
  go(world, "water");
  go(world, "water");
  assert.ok(wet() > 1);
  go(world, "water", "back");
  assert.equal(wet(), 0);
  assert.ok(!("error" in go(world, "water")));
  assert.equal(wet(), 1);
});

await test("A gate the GM opens stays open with nobody on its plate, until somebody has stood there and stepped off.", async () => {
  const gate = { ...on("plates", { tiles: [{ x: 8, y: 2 }], pads: [{ x: 3, y: 2 }] }), id: "gate", does: water, on: { kind: "step", who: "any", all: false }, after: "held" };
  const { world, hero } = await fight([gate]);
  assert.ok(!("error" in go(world, "gate")));
  assert.equal(charAt(world, 8, 2), "~");
  await walk(world, hero, { x: 2, y: 3 });
  saveEncounter({ ...world.encounter(), round: world.encounter().round + 1 });
  await fireFightEvents(world.campaign());
  assert.equal(charAt(world, 8, 2), "~");
  await walk(world, hero, { x: 3, y: 2 });
  await walk(world, hero, { x: 4, y: 2 });
  assert.equal(charAt(world, 8, 2), ".");
});

await test("A board saved after its gate was opened and its room turned keeps the lock and the lights where they were drawn.", async () => {
  const rows = HALL.map((row, y) => (y === 2 ? `${row.slice(0, 9)}+${row.slice(10)}` : row));
  const block = [[5, 1], [6, 1], [5, 2], [6, 2]].map(([x, y]) => ({ x, y }));
  const { world } = await scene([{ ...on("lever", { tiles: [{ x: 9, y: 2 }] }), id: "door", does: { kind: "ground", to: "door", each: false }, on: { kind: "hand" } }, { ...on("turning", { tiles: block }), id: "room" }], { rows });
  maps.setBattleMapScene(boardOf(world).id, { doors: { "9,2": "locked" } });
  maps.setBattleMapLights(boardOf(world).id, [{ x: 5, y: 1, brightRadius: 2, dimRadius: 4 }]);
  assert.ok(!("error" in go(world, "door")));
  assert.equal(go(world, "room").error, undefined);
  assert.deepEqual(boardOf(world).doors, {});
  const saved = captureBoardIntoLibrary(world.campaign(), "As drawn");
  assert.ok(!("error" in saved), JSON.stringify(saved));
  assert.deepEqual(saved.map.doors, { "9,2": "locked" });
  assert.deepEqual(saved.map.lights.map((light) => [light.x, light.y]), [[5, 1]]);
  assert.equal(saved.map.terrain, rows.join(""));
  assert.equal(plan.asDrawn([], grid(rows), []).terrain, rows.join(""));
});

// ---- two parts one name could mean ----

await test("Two changes the AI GM left unnamed are told apart, and putting one back that never went off says so.", async () => {
  const { world } = await scene([]);
  const shift = async (args) => { const out = await world.invoke("shift_ground", args); return out.ok ? out.result : out; };
  await shift({ to: "water", x: 4, y: 4 });
  await shift({ to: "difficult", x: 6, y: 4 });
  assert.deepEqual(boardOf(world).movingParts.map((part) => part.name), ["The ground", "The ground 2"]);
  assert.equal((await shift({ part: "The ground 2", undo: true })).ok, true);
  assert.deepEqual([charAt(world, 4, 4), charAt(world, 6, 4)], ["~", "."]);
  assert.ok((await shift({ part: "The ground 2", undo: true })).error);
  assert.equal((await shift({ part: "The ground", undo: true })).ok, true);
  assert.equal(charAt(world, 4, 4), ".");
});

await test("A part called Pit does not answer for the Spiked Pit of the rules.", async () => {
  const { world, hero } = await scene([{ ...on("custom", { tiles: [{ x: 8, y: 4 }] }), name: "Pit" }]);
  const out = await world.invoke("apply_hazard", { type: "trap", trap: "Spiked Pit", characterIds: [hero.id] });
  assert.ok(out.ok, JSON.stringify(out));
  assert.equal(charAt(world, 8, 4), ".");
  assert.ok(world.sheet(hero.id).currentHp < world.sheet(hero.id).maxHp);
  assert.ok((await world.invoke("apply_hazard", { type: "trap", trap: "the pit" })).ok);
  assert.equal(charAt(world, 8, 4), TERRAIN.pit);
});

await test("A door smashed in the story does not open the locked one nobody has found.", async () => {
  const rows = WALLED.map((row, y) => (y === 2 ? `${row.slice(0, 9)}+${row.slice(10)}` : row));
  const { world, hero } = await fight([], {}, rows);
  maps.setBattleMapScene(boardOf(world).id, { doors: { "9,2": "locked" } });
  viewOf(world, hero);
  assert.deepEqual(boardAfterBreaking(world.campaign(), "the cupboard door", hero.id, null), []);
  assert.deepEqual(boardOf(world).doors, { "9,2": "locked" });
});

await test("Going through a way leaves a part of the same id on the next map as it was drawn.", async () => {
  const way = (id) => ({ ...on("way", { tiles: [{ x: 3, y: 2 }], set: { shown: true, does: { kind: "map", mapId: id, name: "The cellar" } } }), id: "way" });
  const { world, hero } = await scene([way("elsewhere")]);
  createPreparedMap({ campaignId: world.campaignId, name: "The cellar", width: 12, height: 6, terrain: HALL.join(""), ambient: "bright", theme: "dungeon", seed: 3, movingParts: [way("back")] });
  assert.equal((await work(world, hero, "way")).status, 200);
  assert.deepEqual([partNow(world, "way").does.mapId, partNow(world, "way").state.on, partNow(world, "way").state.fired], ["back", false, 0]);
});

await finish();
await closeTables();
