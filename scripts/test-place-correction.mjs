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
const { getCurrentLocation, insertKnownLocation, listLocations } = await import("../src/lib/db/locations.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { listNpcs, upsertNpc } = await import("../src/lib/db/npcs.ts");
const { sceneSinceSeq } = await import("../src/lib/db/campaigns.ts");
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
