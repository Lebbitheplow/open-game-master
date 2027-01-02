// Kingdoms at a real table (issue 1590): the region route names, paints,
// renames, drops and puts back; a player reads the borders and may not draw
// them; the GM model is told whose land the party stands on and hears of a
// border the walk crossed; and the marker put down for a journey is taken up
// when the party arrives.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { aiEngine, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-kingdoms-table");
const { getOverworld, setOverworldAnchor, setOverworldParty, setOverworldPaths } = await import("../src/lib/db/overworld.ts");
const { getLocationByName } = await import("../src/lib/db/locations.ts");
const { regionLinesFor } = await import("../src/lib/db/overworld-here.ts");

const world = await openWorld({ gameSettings: { worldSimulation: false } });
const { campaignId, owner } = world;
const player = world.addUser("player");
world.addHero();
const hero = world.addHero({ user: player });
const ai = await aiEngine(world);
const route = await world.route("campaigns/[campaignId]/overworld");
const ctx = { params: Promise.resolve({ campaignId }) };

async function call(method, body, locale) {
  const response = await route[method](
    new Request(`http://local/api/campaigns/${campaignId}/overworld`, {
      method,
      headers: { "content-type": "application/json", ...(locale ? { "x-odm-locale": locale } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
    ctx,
  );
  return { status: response.status, body: await response.json() };
}
const walk = (name, extra = {}) => ai.invoke("move_party", { name, visionClear: false, ...extra });
const place = (name) => getLocationByName(campaignId, name);

await walk("Harrowgate");
await walk("Redfort");
await walk("Harrowgate");
setOverworldAnchor(campaignId, place("Harrowgate").id, { x: 6, y: 6 });
setOverworldAnchor(campaignId, place("Redfort").id, { x: 16, y: 6 });

await test("A map nobody has drawn on tells the GM nothing.", () => {
  assert.deepEqual(regionLinesFor(campaignId), []);
});

await test("The GM names kingdoms and paints their land; a player sees them and may not draw.", async () => {
  world.signIn(owner);
  for (const name of ["Vell", "Oskar"]) {
    assert.equal((await call("PATCH", { kingdom: { name } })).status, 200);
  }
  const painted = await call("PATCH", {
    kingdomStrokes: [
      { x: 6, y: 6, kingdom: "A", radius: 4 },
      { x: 16, y: 6, kingdom: "B", radius: 4 },
    ],
    kingdomSea: true,
  });
  assert.equal(painted.status, 200, JSON.stringify(painted.body));
  const { width, kingdoms } = painted.body.map;
  assert.equal(kingdoms.grid[6 * width + 6], "A");
  assert.equal(kingdoms.grid[6 * width + 16], "B");
  assert.equal((await call("PATCH", { kingdomStrokes: [{ x: 1, y: 1, kingdom: "Z" }] })).status, 400, "land for a kingdom that is not there");
  world.signIn(player);
  assert.deepEqual((await call("GET")).body.map.kingdoms, kingdoms, "the player reads the same borders");
  assert.ok((await call("PATCH", { kingdom: { name: "Mine" } })).status >= 400);
  assert.equal(getOverworld(campaignId).kingdoms.list.length, 2);
  world.signIn(owner);
});

await test("GAME STATE says whose land the party is on and which place lies across the border.", async () => {
  const model = await fakeModel();
  try {
    await model.pointAt(world);
    model.script([reply({ text: "The square is quiet." })]);
    await model.turn(world, "Whose land are we on?", hero.id);
    const sent = JSON.stringify(model.requests[0]?.messages ?? []);
    assert.ok(sent.includes("Kingdom here: Vell."), "the kingdom is named");
    assert.ok(sent.includes("Oskar (east"), "the neighbour and where it lies");
    assert.ok(sent.includes("Across a border: Redfort in Oskar."));
  } finally {
    await model.close();
  }
});

await test("A walk over the border says so in the tool's answer; a walk inside one kingdom does not.", async () => {
  const over = await walk("Redfort");
  assert.match(JSON.stringify(over), /This place is in Oskar; the party has left Vell\./);
  const again = await walk("Redfort");
  assert.doesNotMatch(JSON.stringify(again), /has left/);
});

await test("The marker put down for a journey rules while the party is under way and is taken up on arrival.", async () => {
  setOverworldParty(campaignId, { x: 6, y: 6 });
  assert.match(regionLinesFor(campaignId)[0], /^Kingdom here: Vell\./, "on the road, the marker is where they are");
  await walk("Harrowgate");
  assert.equal(getOverworld(campaignId).partyXy, null);
  setOverworldParty(campaignId, { x: 16, y: 6 });
  await walk("Redfort", { aboard: true });
  assert.deepEqual(getOverworld(campaignId).partyXy, { x: 16, y: 6 }, "a step below decks leaves the ship where it is");
  setOverworldParty(campaignId, null);
});

await test("A named road and river close by are told, a far one is not.", async () => {
  await walk("Harrowgate");
  setOverworldPaths(campaignId, [
    { id: "p1", kind: "road", label: "The Salt Way", points: [{ x: 5, y: 7 }, { x: 9, y: 7 }] },
    { id: "p2", kind: "river", label: "The Far Water", points: [{ x: 22, y: 16 }, { x: 23, y: 17 }] },
  ]);
  const lines = regionLinesFor(campaignId).join("\n");
  assert.match(lines, /The Salt Way \(road\)/);
  assert.doesNotMatch(lines, /The Far Water/);
});

await test("Renamed, taken off and put back: the land follows its kingdom.", async () => {
  world.signIn(owner);
  const before = getOverworld(campaignId).kingdoms;
  await call("PATCH", { kingdom: { id: "A", name: "Greater Vell" } });
  const renamed = getOverworld(campaignId).kingdoms;
  assert.equal(renamed.list[0].name, "Greater Vell");
  assert.equal(renamed.grid, before.grid);
  await call("PATCH", { kingdomStrokes: [{ x: 6, y: 6, kingdom: ".", radius: 6 }] });
  assert.ok(!getOverworld(campaignId).kingdoms.grid.includes("A"));
  await call("PATCH", { kingdomGrid: before.grid });
  assert.equal(getOverworld(campaignId).kingdoms.grid, before.grid, "an undo puts it all back");
  await call("PATCH", { dropKingdom: "B" });
  const after = getOverworld(campaignId).kingdoms;
  assert.deepEqual(after.list.map((kingdom) => kingdom.name), ["Greater Vell"]);
  assert.ok(!after.grid.includes("B"));
  await call("PATCH", { kingdomGrid: before.grid });
  assert.ok(!getOverworld(campaignId).kingdoms.grid.includes("B"), "an undo brings back no land for a kingdom that is gone");
  assert.equal((await call("PATCH", { kingdomGrid: "AAA" })).status, 400, "a grid of another size");
});

await test("A kingdom's refusal reads in the GM's language.", async () => {
  world.signIn(owner);
  const refused = async (locale) => (await call("PATCH", { kingdomRuler: { id: "A", ruler: "nobody" } }, locale)).body.error;
  assert.equal(await refused("en"), "That is not a faction of this world.");
  assert.equal(await refused("fr"), "Ce n’est pas une faction de ce monde.");
  assert.equal((await call("PATCH", { kingdomRuler: { id: "Z", ruler: "" } }, "de")).body.error, "Dieses Königreich ist nicht mehr auf dieser Karte.");
});

finish();
