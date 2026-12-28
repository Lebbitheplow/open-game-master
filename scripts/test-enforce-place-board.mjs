// A fight's board is drawn with what its place names, and its combatants
// open where they said they stand (src/lib/dm/map-tools.ts
// createBattleMapForEncounter, with battlemap/place-features-logic.ts and
// declared-positions-logic.ts). In the arc run of 2026-12-26 a scholar told
// "Behind the desk, Vesh" opened the fight in the front line on a board with
// no desk, and the heroes' torch and Light spell were on no token.
import assert from "node:assert/strict";
import { suite } from "./lib/enforce-harness.mjs";
import { openWorld } from "./lib/enforce-world.mjs";

const { test, finish } = suite("test-enforce-place-board");
const { upsertNpc } = await import("../src/lib/db/npcs.ts");
const { handleNpcState } = await import("../src/lib/dm/npc-state-tools.ts");
const maps = await import("../src/lib/db/battle-maps.ts");
const { upsertCurrentLocation } = await import("../src/lib/db/locations.ts");
const { buildMapText } = await import("../src/lib/dm/turn-encounter-state.ts");

const SCRIPTORIUM = "A long reading room of black brick. A heavy desk stands in the middle of the floor, and the door they came through is at the near end. Rubble from a fallen arch lies along the far wall.";

async function table(layout, lines, { ally = true, scene } = {}) {
  const world = await openWorld({ gameSettings: { ttsEnabled: false } });
  const grushaUser = world.addUser("grusha");
  const grusha = world.addHero({ user: grushaUser, name: "Grusha", class: "barbarian", level: 3 });
  const tobinUser = world.addUser("tobin");
  const tobin = world.addHero({ user: tobinUser, name: "Tobin", class: "cleric", level: 3 });
  upsertCurrentLocation({ campaignId: world.campaignId, name: "The Scriptorium", layoutDescription: layout });
  if (ally) {
    upsertNpc({ campaignId: world.campaignId, name: "Vesh", location: "The Scriptorium" });
    handleNpcState(world.campaign(), JSON.stringify({ name: "Vesh", withParty: true }));
  }
  world.say("dm", "Something heavy drags itself toward the door.");
  for (const [sheet, text] of lines({ grusha, tobin })) {
    world.say("player", text, world.sheet(sheet.id));
  }
  await world.beginFight([{ monster: "goblin" }], scene ? { scene } : {});
  const map = maps.getBattleMapForEncounter(world.encounter().id);
  const token = (refId) => maps.getTokenByRef(map.id, refId);
  const vesh = world.enemies().find((enemy) => enemy.displayName === "Vesh");
  const foe = world.enemies().find((enemy) => enemy.displayName !== "Vesh");
  return { world, map, token, grusha, tobin, vesh, foe };
}
const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

await test("The board holds the desk as low cover, with its label, and names the door; the GM's own map text lists them.", async () => {
  const { world, map } = await table(SCRIPTORIUM, () => []);
  assert.ok(map.terrain.includes("|"), "a desk is low cover on the board");
  const desk = map.labels.find((label) => label.text === "Desk");
  assert.ok(desk, JSON.stringify(map.labels));
  assert.equal(map.terrain[desk.y * map.width + desk.x], "|");
  assert.ok(map.labels.some((label) => label.text === "Door"));
  assert.ok(map.labels.every((label) => label.dmOnly === false), "the players see the labels too");
  const text = buildMapText(world.encounter().id, world.sheets()) ?? "";
  assert.match(text, /Desk/);
  world.close?.();
});

await test("Told to get behind the desk, the ally opens on its far side from the foe; the hero who took the doorway stands at it.", async () => {
  const { map, token, grusha, vesh, foe } = await table(SCRIPTORIUM, ({ grusha: hero }) => [[hero, "\"Behind the desk, Vesh.\" I step to the side of the door with my greataxe raised."]]);
  const desk = map.labels.find((label) => label.text === "Desk");
  const door = map.labels.find((label) => label.text === "Door");
  const at = { vesh: token(vesh.id), grusha: token(grusha.id), foe: token(foe.id) };
  assert.ok(Math.abs(at.vesh.x - desk.x) <= 2 && Math.abs(at.vesh.y - desk.y) <= 1, `Vesh stands by the desk: ${JSON.stringify([at.vesh.x, at.vesh.y, desk])}`);
  assert.ok(far(at.vesh, at.foe) > far(desk, at.foe), "on the side away from the foe");
  assert.ok(Math.abs(at.grusha.x - door.x) <= 1 && Math.abs(at.grusha.y - door.y) <= 1, `Grusha is at the door: ${JSON.stringify([at.grusha.x, at.grusha.y, door])}`);
  const spots = [at.vesh, at.grusha].map((spot) => `${spot.x},${spot.y}`);
  assert.equal(new Set(spots).size, 2);
});

await test("With nothing said, everyone stands by the formation as before; a scene the GM named instead of the place draws that scene, bare.", async () => {
  const plain = await table(SCRIPTORIUM, () => [], { scene: "forest" });
  assert.equal(plain.map.labels.length, 0, "the forest is not the scriptorium");
  const empty = await table("", () => []);
  assert.equal(empty.map.labels.length, 0, "a place with no layout draws the board as it always did");
});

await test("A hero who carries a torch lights their own token on a dark board: the board shows the party's lights it knows of.", async () => {
  const world = await openWorld({ gameSettings: { ttsEnabled: false } });
  const user = world.addUser("grusha");
  const grusha = world.addHero({ user, name: "Grusha", class: "barbarian", level: 3 });
  world.patch(grusha.id, { equipment: [...world.sheet(grusha.id).equipment, { name: "Torch", quantity: 2 }] });
  upsertCurrentLocation({ campaignId: world.campaignId, name: "The Undercroft", layoutDescription: "A low vault of black brick." });
  await world.beginFight([{ monster: "goblin" }], { scene: "dungeon" });
  const map = maps.getBattleMapForEncounter(world.encounter().id);
  assert.notEqual(map.ambient, "bright");
  assert.ok(maps.getTokenByRef(map.id, grusha.id).lightRadius > 0, "her torch is lit on her token");
});

await finish();
