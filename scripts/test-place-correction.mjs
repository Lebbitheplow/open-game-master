// Where the party is, put right by whoever steers the story (issue 1630):
// the storyteller told an arrival and the record stayed behind. A correction
// takes no turn, passes no time and narrates nothing, and the storyteller's
// next turn is played at the corrected place.
import assert from "node:assert/strict";
import "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-place-correction");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { getParty } = await import("../src/lib/db/party.ts");
const { getClock, setTravelPace } = await import("../src/lib/db/clock.ts");
const { getCurrentLocation, insertKnownLocation, listLocations, setLocationHidden, updateCurrentLocationDetails } = await import("../src/lib/db/locations.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { listNpcs, upsertNpc } = await import("../src/lib/db/npcs.ts");
const { sceneSinceSeq } = await import("../src/lib/db/campaigns.ts");
const { sceneHistory } = await import("../src/lib/dm/party-split.ts");
const { sceneLines, unanswered } = await import("../src/lib/dm/party-split-logic.ts");
const { companionDeparture, saveDeparture } = await import("../src/lib/db/companion-departures.ts");
const { companionNpcFor } = await import("../src/lib/db/companion-npcs.ts");
const { placesShownToPlayers } = await import("../src/lib/overworld/place-visibility.ts");
const { storyPlaces } = await import("../src/lib/dm/story-evidence.ts");
const { enqueueDmJob } = await import("../src/lib/dm/queue.ts");
const model = await fakeModel();

async function table(gameSettings = {}) {
  const world = await openWorld({ gameSettings: { ttsEnabled: false, ...gameSettings } });
  model.pointAt(world);
  const [kael, mira] = ["Kael", "Mira"].map((name) => world.addHero({ name, class: "fighter", level: 3, maxHp: 30 }));
  const moved = await world.invoke("move_party", { visionClear: false, name: "The Basement", layoutDescription: "Damp stone, a ladder up." });
  assert.equal(moved.ok, true, moved.error);
  const route = await world.route("campaigns/[campaignId]/party/place");
  const correct = async (body, user = world.owner) => {
    world.signIn(user);
    const response = await route.POST(
      new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
      { params: Promise.resolve({ campaignId: world.campaignId }) },
    );
    return { status: response.status, json: await response.json() };
  };
  const lines = () => listRecentMessages(world.campaignId, 60);
  const here = () => getCurrentLocation(world.campaignId)?.name;
  const currents = () => listLocations(world.campaignId).filter((location) => location.isCurrent).map((location) => location.name);
  const turns = () => getDatabase().prepare(`SELECT COUNT(*) AS n FROM dm_turns WHERE campaign_id = ?`).get(world.campaignId).n;
  return { world, kael, mira, correct, lines, here, currents, turns };
}

const prompt = (request) => request.messages.map((message) => (typeof message.content === "string" ? message.content : "")).join("\n");

await test("a new place by name: the party is there, with no turn, no time and one line that says it was a correction", async () => {
  const { world, correct, lines, here, currents, turns } = await table();
  const told = world.say("dm", "You climb out of the basement. Tom greets you in the taproom.");
  const before = { turns: turns(), clock: getClock(world.campaignId).instant, lines: lines().length };
  const asked = model.requests.length;
  const out = await correct({ name: "  Tom's Taproom " });
  assert.equal(out.status, 200, JSON.stringify(out.json));
  assert.deepEqual(Object.keys(out.json.location).sort(), ["id", "name"], "the answer holds nothing but the place's name");
  await settleQueue(world.campaignId);
  assert.equal(here(), "Tom's Taproom");
  assert.deepEqual(currents(), ["Tom's Taproom"]);
  assert.equal(world.campaign().scene, "Tom's Taproom", "the scene line follows");
  assert.equal(turns(), before.turns);
  assert.equal(getClock(world.campaignId).instant, before.clock);
  assert.equal(model.requests.length, asked, "the model was asked nothing");
  assert.equal(lines().length, before.lines + 1);
  assert.equal(lines().at(-1).content, "Correction: the party is at Tom's Taproom, not at The Basement.");
  assert.equal(lines().at(-1).authorType, "system");
  assert.equal(sceneSinceSeq(world.campaignId), told.seq, "what Tom's own passage told is of this place");
});

await test("nobody is written into the place and no news is told, as on a real arrival", async () => {
  const { world, correct, lines } = await table({ worldSimulation: true });
  await correct({ name: "Saltmarket Village" });
  await settleQueue(world.campaignId);
  assert.deepEqual(listNpcs(world.campaignId).map((npc) => npc.name), []);
  assert.equal(lines().filter((line) => /Saltmarket/.test(line.content)).length, 1);
});

await test("a charted place by its id, and who travels with the party is there too", async () => {
  const { world, correct, here } = await table();
  const inn = insertKnownLocation({ campaignId: world.campaignId, name: "The Bent Nail" });
  upsertNpc({ campaignId: world.campaignId, name: "Old Bram", location: "The Basement" });
  await world.invoke("npc_state", { name: "Old Bram", withParty: true });
  setTravelPace(world.campaignId, "slow");
  assert.equal((await correct({ locationId: inn.id })).status, 200);
  assert.equal(here(), "The Bent Nail");
  assert.equal(getCurrentLocation(world.campaignId).visited, true);
  assert.ok(!getClock(world.campaignId).travelPace, "they stand somewhere: no march is on");
  assert.equal(listNpcs(world.campaignId)[0].location, "The Bent Nail");
});

await test("the storyteller's next turn is played there, and reads that it was a correction", async () => {
  const { world, kael, correct } = await table();
  world.say("dm", "You climb out of the basement. Tom greets you.");
  await correct({ name: "Tom's Taproom" });
  model.requests.length = 0;
  model.script([reply({ text: "Tom leans in. \"Bill had a knife,\" he says." })]);
  await model.turn(world, "I ask Tom about Bill.", kael.id, kael.userId);
  const read = prompt(model.requests[0]);
  assert.match(read, /\[Table note\] Correction: the party is at Tom's Taproom, not at The Basement\./);
  assert.match(read, /Tom's Taproom/);
});

await test("a split party: those elsewhere stay there, unless this is where they wait", async () => {
  const { world, kael, mira, correct, lines } = await table();
  const split = await world.invoke("move_party", { visionClear: false, name: "The Yard", characterIds: [kael.id] });
  assert.equal(split.ok, true, split.error);
  assert.equal((await correct({ name: "The Stables" })).status, 200);
  assert.deepEqual(getParty(world.campaignId).away.map((group) => [group.place, group.ids]), [["The Basement", [mira.id]]]);
  assert.equal((await correct({ name: "the basement" })).status, 200);
  assert.deepEqual(getParty(world.campaignId).away, []);
  assert.equal(lines().at(-1).content, "The party is together again at The Basement.");
});

// ---- a party that is split up: who is there ----

// Kael and Tovin with the story at The Yard, Mira back at The Basement.
async function splitTable(gameSettings = {}) {
  const seen = await table(gameSettings);
  const tovin = seen.world.addHero({ name: "Tovin", class: "fighter", level: 3, maxHp: 30 });
  const split = await seen.world.invoke("move_party", { visionClear: false, name: "The Yard", characterIds: [seen.kael.id, tovin.id] });
  assert.equal(split.ok, true, split.error);
  const away = () => getParty(seen.world.campaignId).away.map((group) => [group.place, group.ids]);
  assert.deepEqual(away(), [["The Basement", [seen.mira.id]]]);
  return { ...seen, tovin, away };
}

await test("somebody elsewhere is put right on their own: the story stays where it is, and the line names them", async () => {
  const { world, mira, correct, lines, here, away, turns } = await splitTable();
  upsertNpc({ campaignId: world.campaignId, name: "Old Bram", location: "The Basement" });
  await world.invoke("npc_state", { name: "Old Bram", withParty: true });
  upsertNpc({ campaignId: world.campaignId, name: "Old Bram", location: "The Basement" });
  assert.equal(listNpcs(world.campaignId).find((npc) => npc.name === "Old Bram").location, "The Basement");
  const asked = turns();
  const out = await correct({ name: "The Well House", characterIds: [mira.id] });
  assert.equal(out.status, 200, JSON.stringify(out.json));
  assert.deepEqual(away(), [["The Well House", [mira.id]]]);
  assert.equal(here(), "The Yard");
  assert.equal(lines().at(-1).content, "Correction: Mira is at The Well House, not at The Basement.");
  assert.equal(turns(), asked, "no turn");
  const house = listLocations(world.campaignId).find((place) => place.name === "The Well House");
  assert.equal(house?.visited, true, "on the map, as a place one of them stands in");
  assert.equal(listNpcs(world.campaignId).find((npc) => npc.name === "Old Bram").location, "The Well House", "who travels with her came too");
});

await test("some of those the story is with were never there: they leave it, and it stays", async () => {
  const { kael, tovin, mira, correct, lines, here, away } = await splitTable();
  assert.equal((await correct({ name: "The Stables", characterIds: [tovin.id] })).status, 200);
  assert.equal(here(), "The Yard");
  assert.deepEqual(away(), [["The Basement", [mira.id]], ["The Stables", [tovin.id]]]);
  assert.equal(lines().at(-1).content, "Correction: Tovin is at The Stables, not at The Yard.");
  // With everyone the story is with, the story is there.
  assert.equal((await correct({ name: "The Mill", characterIds: [kael.id] })).status, 200);
  assert.equal(here(), "The Mill");
  assert.deepEqual(away(), [["The Basement", [mira.id]], ["The Stables", [tovin.id]]]);
  assert.equal(lines().at(-1).content, "Correction: Kael is at The Mill, not at The Yard.");
});

await test("somebody was with the story all along, and the whole party can be put in one place", async () => {
  const one = await splitTable();
  assert.equal((await one.correct({ name: "The Yard", characterIds: [one.mira.id] })).status, 200);
  assert.deepEqual(one.away(), []);
  assert.equal(one.here(), "The Yard");
  assert.deepEqual(one.lines().slice(-2).map((line) => line.content), ["Correction: Mira is at The Yard, not at The Basement.", "The party is together again at The Yard."]);
  const all = await splitTable();
  assert.equal((await all.correct({ name: "The Mill", characterIds: [all.kael.id, all.mira.id, all.tovin.id] })).status, 200);
  assert.deepEqual(all.away(), []);
  assert.equal(all.here(), "The Mill");
  assert.deepEqual(all.lines().slice(-2).map((line) => line.content), ["Correction: the party is at The Mill, not at The Yard.", "The party is together again at The Mill."]);
});

await test("somebody left in another realm is put right within it: a new place of theirs is on that realm's map", async () => {
  const { world, mira, correct } = await splitTable();
  getDatabase().prepare(`UPDATE locations SET realm_id = 'isle' WHERE campaign_id = ? AND name = 'The Basement'`).run(world.campaignId);
  assert.equal((await correct({ name: "The Lighthouse", characterIds: [mira.id] })).status, 200);
  assert.equal(listLocations(world.campaignId).find((place) => place.name === "The Lighthouse").realmId, "isle");
});

await test("a companion who turned on the party is still listed by the dialog, and does not stop the others being put right", async () => {
  const { world, kael, tovin, correct, here, away, lines, mira } = await splitTable({ companions: "full" });
  const made = await world.invoke("add_companion", { name: "Vesh", class: "fighter", gender: "Female", personality: "Watchful.", kind: "party" });
  assert.equal(made.ok, true, made.error);
  const vesh = world.sheets().find((sheet) => sheet.name === "Vesh");
  const npc = companionNpcFor(vesh);
  saveDeparture(npc.id, { ...companionDeparture(npc.id), turned: { response: "confront", at: 0 } });
  const out = await correct({ name: "The Mill", characterIds: [kael.id, tovin.id, vesh.id] });
  assert.equal(out.status, 200, JSON.stringify(out.json));
  assert.equal(here(), "The Mill");
  assert.deepEqual(away(), [["The Basement", [mira.id]]]);
  assert.equal(lines().at(-1).content, "Correction: Kael and Tovin are at The Mill, not at The Yard.");
  assert.equal((await correct({ name: "The Well", characterIds: [vesh.id] })).status, 404);
});

await test("a slip of the correction is taken back by the next one: the mistyped place is off the map, and a wrong pick is still a place nobody has been to", async () => {
  const { world, correct, lines } = await table();
  const lair = insertKnownLocation({ campaignId: world.campaignId, name: "The Lair" });
  setLocationHidden(world.campaignId, lair.id, true);
  for (const place of [{ name: "Tom's Taprom" }, { locationId: lair.id }, { name: "Tom's Taproom" }]) {
    assert.equal((await correct(place)).status, 200);
  }
  const places = () => Object.fromEntries(listLocations(world.campaignId).map((place) => [place.name, place.visited]));
  assert.deepEqual(places(), { "The Basement": true, "The Lair": false, "Tom's Taproom": true });
  assert.deepEqual(placesShownToPlayers(listLocations(world.campaignId)).map((place) => place.name).sort(), ["The Basement", "Tom's Taproom"], "the hidden place is hidden again");
  const gone = getDatabase().prepare("SELECT payload_json FROM campaign_events WHERE campaign_id = ? AND type = 'location_removed'").all(world.campaignId);
  assert.ok(gone.some((row) => JSON.parse(row.payload_json).locationId === lair.id), "and leaves the map a player has open");
  assert.deepEqual(storyPlaces(world.campaignId).flatMap((place) => place.names).sort(), ["The Basement", "Tom's Taproom"], "no story step is borne out by it");
  // Once the GM has told a scene there, it is a place of the story.
  world.say("dm", "Tom greets you in the taproom.");
  assert.equal((await correct({ name: "The Basement" })).status, 200);
  assert.deepEqual(places(), { "The Basement": true, "The Lair": false, "Tom's Taproom": true });
  assert.equal(lines().at(-1).content, "Correction: the party is at The Basement, not at Tom's Taproom.");
});

await test("a mistyped place somebody has written up since is kept, as a place nobody has been to", async () => {
  const { world, correct } = await table();
  assert.equal((await correct({ name: "The Lighthouse" })).status, 200);
  updateCurrentLocationDetails(world.campaignId, { layoutDescription: "A tower of white stone." });
  assert.equal((await correct({ name: "The Harbour" })).status, 200);
  assert.equal(listLocations(world.campaignId).find((place) => place.name === "The Lighthouse")?.visited, false);
});

await test("a slip about somebody who is elsewhere is taken back too, and one place's slip does not touch another's", async () => {
  const { world, mira, tovin, correct, away } = await splitTable();
  for (const [name, who] of [["The Wel House", mira], ["The Stables", tovin], ["The Well House", mira]]) {
    assert.equal((await correct({ name, characterIds: [who.id] })).status, 200);
  }
  assert.deepEqual(listLocations(world.campaignId).map((place) => place.name).sort(), ["The Basement", "The Stables", "The Well House", "The Yard"]);
  assert.deepEqual(away(), [["The Stables", [tovin.id]], ["The Well House", [mira.id]]]);
  // With the story all along, by "Who is here".
  assert.equal((await correct({ name: "The Yard", characterIds: [tovin.id] })).status, 200);
  assert.deepEqual(listLocations(world.campaignId).map((place) => place.name).sort(), ["The Basement", "The Well House", "The Yard"]);
});

// A correction put right by another, before the GM has answered: what those
// away have said is still waiting on an answer, wherever they end up.
const waitingAt = (seen) => unanswered(sceneHistory(seen.world.campaign(), seen.lines())).map((line) => line.content);

await test("brought to the story by a slip and put elsewhere again: their move waits for them there, and the story does not answer it", async () => {
  const seen = await splitTable();
  const { world, kael, mira, correct, lines } = seen;
  world.say("player", "I open the chest.", mira);
  world.say("dm", "Kael finds a rope in the yard.");
  world.say("player", "I climb the wall.", kael);
  assert.equal((await correct({ name: "The Yard", characterIds: [mira.id] })).status, 200);
  assert.deepEqual(waitingAt(seen), ["I climb the wall.", "I open the chest."]);
  assert.equal((await correct({ name: "The Well House", characterIds: [mira.id] })).status, 200);
  assert.deepEqual(waitingAt(seen), ["I climb the wall."]);
  const { away, cut } = getParty(world.campaignId);
  assert.deepEqual(sceneLines(lines(), away, cut).held.map((line) => line.content), ["I open the chest."]);
});

await test("two brought to the story one after the other: the moves of both are answered", async () => {
  const seen = await splitTable();
  const { world, tovin, mira, correct } = seen;
  assert.equal((await correct({ name: "The Stables", characterIds: [tovin.id] })).status, 200);
  world.say("player", "I open the chest.", mira);
  world.say("player", "I saddle a horse.", tovin);
  world.say("dm", "Kael finds a rope in the yard.");
  assert.equal((await correct({ name: "The Yard", characterIds: [mira.id] })).status, 200);
  assert.equal((await correct({ name: "The Yard", characterIds: [tovin.id] })).status, 200);
  assert.deepEqual(waitingAt(seen), ["I open the chest.", "I saddle a horse."]);
});

await test("a split's refusals: already there, a stranger, nobody named", async () => {
  const { mira, correct, away } = await splitTable();
  const there = await correct({ name: "the basement", characterIds: [mira.id] });
  assert.equal(there.status, 409);
  assert.equal(there.json.error, "They are already at The Basement.");
  assert.equal((await correct({ name: "The Mill", characterIds: ["nobody"] })).status, 404);
  assert.equal((await correct({ name: "The Mill", characterIds: [] })).status, 400);
  assert.deepEqual(away(), [["The Basement", [mira.id]]]);
});

await test("reverting the turn that moved the party, after a correction, leaves it in one place", async () => {
  const { world, correct, here, currents } = await table();
  const moved = await world.invoke("move_party", { visionClear: false, name: "The Well" });
  await correct({ name: "Tom's Taproom" });
  const revert = await world.route("campaigns/[campaignId]/audit/revert-turn");
  world.signIn(world.owner);
  const response = await revert.POST(
    new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ turnId: moved.outcome?.turnId ?? moved.turnId, confirm: true }) }),
    { params: Promise.resolve({ campaignId: world.campaignId }) },
  );
  assert.equal(response.status, 200, JSON.stringify(await response.json()));
  assert.deepEqual(currents(), ["The Basement"]);
  assert.equal(here(), "The Basement");
});

await test("refused in plain words: already there, a fight, a turn under way, another table's place, nothing said, a player", async () => {
  const { world, mira, correct, here } = await table();
  assert.deepEqual(await correct({ name: "the basement" }), { status: 409, json: { error: "The party is already at The Basement." } });
  const other = await table();
  assert.equal((await correct({ locationId: getCurrentLocation(other.world.campaignId).id })).status, 404);
  for (const body of [{}, { name: "   " }, { name: "x", locationId: "y" }]) assert.equal((await correct(body)).status, 400, JSON.stringify(body));
  assert.equal((await correct({ name: "The Well" }, { id: mira.userId })).status, 403, "only who steers the story");
  // The storyteller's own turn is a job of the table's queue.
  let release = () => {};
  const gate = new Promise((resolve) => (release = resolve));
  enqueueDmJob(world.campaignId, () => gate, { kind: "turn" });
  await new Promise((resolve) => setTimeout(resolve, 20));
  const busy = await correct({ name: "The Well" });
  release();
  await settleQueue(world.campaignId);
  assert.equal(busy.status, 409, JSON.stringify(busy));
  assert.match(busy.json.error, /^The GM is still answering\./);
  await world.beginFight([{ monster: "goblin", count: 1 }]);
  const fighting = await correct({ name: "The Well" });
  assert.equal(fighting.status, 409);
  assert.match(fighting.json.error, /during a fight/);
  assert.equal(here(), "The Basement");
});

model.close();
finish();
