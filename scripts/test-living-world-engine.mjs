// The living world end to end on a real database: the GM changes a place
// from the console, a world arc's rung changes one and brings another onto
// the map, a filled clock changes one, the party hears the news by arriving
// where people live (and not before), the GM lets it hear a piece early,
// NPCs change sides in the agency pass, each seat reads only what it may,
// and the storyteller's GAME STATE carries a place's state only where the
// party stands or its routes lead.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { register, syncBuiltinESMExports } from "node:module";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-living-world-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");

register("./lib/register-alias.mjs", import.meta.url);

const { createUser } = await import("../src/lib/db/users.ts");
const { createCampaign, getCampaignById, setStoryArc } = await import("../src/lib/db/campaigns.ts");
const { insertFaction, getFaction, updateFaction } = await import("../src/lib/db/factions.ts");
const { upsertCurrentLocation, insertKnownLocation, getLocationByName, listLocations, setLocationLinks } = await import("../src/lib/db/locations.ts");
const { getPlaceRecord } = await import("../src/lib/db/place-states.ts");
const { listNewsFacts, listActiveFacts } = await import("../src/lib/db/facts.ts");
const { upsertNpc, patchNpcAgency, setNpcPlace, getNpcById } = await import("../src/lib/db/npcs.ts");
const { insertStoryClock, getStoryClock } = await import("../src/lib/db/story-clocks.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const listMessages = (campaignId) => getDatabase().prepare(`SELECT content FROM campaign_messages WHERE campaign_id = ? ORDER BY seq`).all(campaignId);
const { normalizeStoryArc } = await import("../src/lib/dm/arc-logic.ts");
const { tickWorldState } = await import("../src/lib/dm/world-tick.ts");
const { rungWhy } = await import("../src/lib/dm/world-arc-logic.ts");
const { moveStoryClock } = await import("../src/lib/dm/story-progress.ts");
const { advanceNpcAgency } = await import("../src/lib/dm/npc-agency.ts");
const { changePlace, placeStateLinesFor } = await import("../src/lib/world/place-changes.ts");
const { hearNewsOnArrival, newsForSeat, shareNews } = await import("../src/lib/world/news.ts");
const { placeStateForSeat } = await import("../src/lib/world/place-state-logic.ts");
const { clockAttachOptions } = await import("../src/lib/db/story-views.ts");

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
  } catch (error) {
    error.message = `${name}: ${error.message}`;
    throw error;
  }
  passed += 1;
}

const owner = createUser(`gm-${randomBytes(3).toString("hex")}`, "x");
const table = createCampaign(owner.id, { title: "The Valley War", description: "", theme: "high-fantasy", maxPlayers: 4, startingLevel: 1, difficulty: "normal", gameSettings: { worldSimulation: true } });
const ironHand = insertFaction(table.id, { name: "Iron Hand", goal: "conquer the river valley", blurb: "a warlord's army", power: 3 });
const lanterns = insertFaction(table.id, { name: "Lantern Guild", goal: "smuggle relics past the customs houses", blurb: "traders and fences", power: 2 });

// The party stands in Millbrook (a town); Fairhaven lies one road away;
// Greywater is far off.
const millbrook = upsertCurrentLocation({ campaignId: table.id, name: "Millbrook", connections: ["Fairhaven"] });
setLocationLinks(millbrook.id, { ambience: { bed: "town", music: "" } });
const fairhaven = insertKnownLocation({ campaignId: table.id, name: "Fairhaven", connections: ["Millbrook"] });
setLocationLinks(fairhaven.id, { ambience: { bed: "town", music: "" } });
const greywater = insertKnownLocation({ campaignId: table.id, name: "Greywater" });

await test("the GM changes a place the party is not at: the GM's secret, news untold", () => {
  const changed = changePlace(table.id, { locationId: fairhaven.id, kind: "held", faction: ironHand.id, why: "the garrison opened the gates", by: "gm" });
  assert.ok(!("error" in changed), JSON.stringify(changed));
  assert.equal(changed.record.state.kind, "held");
  assert.equal(changed.record.state.factionName, "Iron Hand");
  assert.equal(changed.record.state.heard, false);
  assert.equal(changed.news.knownBy, "dm");
  assert.equal(changed.news.fact, "Fairhaven is now held by Iron Hand: the garrison opened the gates.");
  // A player sees nothing of it; the GM sees it.
  const record = getPlaceRecord(table.id, fairhaven.id);
  assert.equal(placeStateForSeat(record.state, record.history, false).state, null);
  assert.equal(newsForSeat(table.id, false).length, 0);
  assert.equal(newsForSeat(table.id, true)[0].heard, false);
});

await test("the same state twice is written once; a held place needs its faction", () => {
  const again = changePlace(table.id, { locationId: fairhaven.id, kind: "held", faction: ironHand.id, by: "gm" });
  assert.equal(again.changed, false);
  assert.ok("error" in changePlace(table.id, { locationId: greywater.id, kind: "held", by: "gm" }));
  assert.ok("error" in changePlace(table.id, { place: "Nowhere", kind: "razed", by: "gm" }));
});

await test("a change where the party stands is heard at once", () => {
  const changed = changePlace(table.id, { locationId: millbrook.id, kind: "plagued", why: "a fever came up the river", by: "gm" });
  assert.equal(changed.record.state.heard, true);
  assert.equal(changed.news.knownBy, "party");
  assert.ok(changed.news.news.heardAt);
  assert.deepEqual(newsForSeat(table.id, false).map((item) => item.subject), ["Millbrook"]);
});

await test("GAME STATE names the place here and the one its road leads to, never the far one", () => {
  changePlace(table.id, { locationId: greywater.id, kind: "ruined", by: "gm" });
  const lines = placeStateLinesFor(table.id);
  assert.equal(lines.length, 2, JSON.stringify(lines));
  assert.match(lines[0], /^Millbrook: stricken by plague/);
  assert.match(lines[1], /^Fairhaven: held by Iron Hand .*\[the party has not heard\]$/);
  assert.ok(!lines.some((line) => line.startsWith("Greywater")));
});

await test("a world arc's rung changes a place and brings another onto the map, by code", () => {
  const arc = normalizeStoryArc({
    premise: "War comes to the valley.",
    beats: ["Arrive", "Fight"],
    worldArcs: [
      {
        id: "wa1",
        name: "The Warlord's March",
        driver: "Iron Hand",
        rungs: ["Scouts seen", "The war camp is raised", "Greywater burns"],
        places: [
          { rung: 1, place: "The Black Camp", state: null, reveal: true },
          { rung: 2, place: "Greywater", state: "razed", faction: "Iron Hand" },
        ],
      },
    ],
  });
  assert.ok(arc, "the arc normalizes");
  setStoryArc(table.id, arc);
  const random = Math.random;
  Math.random = () => 0;
  try {
    tickWorldState(table.id);
    assert.equal(getLocationByName(table.id, "The Black Camp"), null, "the first rung reveals nothing");
    tickWorldState(table.id);
    const camp = getLocationByName(table.id, "The Black Camp");
    assert.ok(camp, "the second rung brings the camp onto the map");
    assert.equal(camp.visited, false);
    tickWorldState(table.id);
  } finally {
    Math.random = random;
  }
  const record = getPlaceRecord(table.id, greywater.id);
  assert.equal(record.state.kind, "razed");
  assert.equal(record.state.by, "arc");
  assert.equal(record.history[0].kind, "ruined");
  // The reveal is the party's news; the razing is the GM's.
  const news = newsForSeat(table.id, false).map((item) => item.text);
  assert.ok(news.includes("The Black Camp is spoken of for the first time."), JSON.stringify(news));
  assert.ok(!news.some((text) => text.startsWith("Greywater")));
  // The rung that burned Greywater is told with the place, and not twice.
  const burned = newsForSeat(table.id, true).map((item) => item.text).filter((text) => /Greywater burns/.test(text));
  assert.deepEqual(burned, ["Greywater is now razed by Iron Hand: Greywater burns."]);
});

await test("a place's news gives no reason that is about another place, and an effect numbered one step off is put where its place is written", () => {
  // The epic run's thread as its planner wrote it, its two effects swapped.
  const rungs = [
    "A coastal fishing town reports pale blisters on nets",
    "Threepenny's market price for sealed salt doubles",
    "Two more coastal towns report the rot",
    "Cray's letters arrive in three holds, but the fourth, Rookmere, receives only a blank page",
    "The rot reaches Candlewick's poor quarter; the physician's hall gates are sealed",
  ];
  const arc = normalizeStoryArc({
    premise: "p",
    beats: [{ text: "b1", status: "active", act: 1 }, { text: "b2", act: 1 }],
    worldArcs: [{ id: "wa1", name: "Salt-Rot on the Coastline", driver: "a physician", rungs, places: [{ rung: 3, place: "Candlewick poor quarter", state: "plagued" }, { rung: 4, place: "Rookmere", state: "abandoned", reveal: true }, { rung: 1, place: "Lonely Cove", state: "ruined" }] }],
  });
  assert.deepEqual(arc.worldArcs[0].places.map(({ rung, place }) => [rung, place]), [[4, "Candlewick poor quarter"], [3, "Rookmere"], [1, "Lonely Cove"]], "named by no step, it stays where it was numbered");
  assert.equal(rungWhy(rungs[4], "Rookmere", ["Candlewick poor quarter", "Rookmere"]), "");
  assert.equal(rungWhy(rungs[3], "Rookmere", ["Threepenny", "Rookmere"]), rungs[3]);
  assert.equal(rungWhy("The garrison opens its gates", "Rookmere", ["Threepenny", "Rookmere"]), "The garrison opens its gates", "words that name no place are about this one");
});

await test("a filled clock changes its place, held by the clock's own faction", () => {
  const clock = insertStoryClock(table.id, { name: "The siege of Millbrook", segments: 2, attachKind: "faction", attachId: lanterns.id, fills: "the guild takes the town.", pace: "manual", placeEffect: { place: "Millbrook", state: "held", faction: "" } });
  assert.ok(!("error" in clock), JSON.stringify(clock));
  assert.deepEqual(getStoryClock(table.id, clock.id).placeEffect, { place: "Millbrook", state: "held", faction: "" });
  moveStoryClock(getCampaignById(table.id), clock.id, 2, "gm", "test");
  const record = getPlaceRecord(table.id, millbrook.id);
  assert.equal(record.state.kind, "held");
  assert.equal(record.state.factionName, "Lantern Guild");
  assert.equal(record.state.by, "clock");
  assert.equal(record.history[0].kind, "plagued");
  // The clock form offers the places to pick.
  assert.ok(clockAttachOptions(getCampaignById(table.id)).place.some((entry) => entry.name === "Greywater"));
});

await test("arriving in a town hears its news and the latest from elsewhere, with one chronicle line", () => {
  const before = listMessages(table.id).length;
  const arrived = upsertCurrentLocation({ campaignId: table.id, name: "Fairhaven" });
  const { news: heard, seen } = hearNewsOnArrival(getCampaignById(table.id), arrived, millbrook.id);
  assert.ok(heard.length >= 1, `heard ${heard.length}`);
  // What became of the town itself is before their eyes, no word brought.
  assert.equal(seen.length, 1, JSON.stringify(seen));
  assert.match(seen[0], /Fairhaven/);
  assert.ok(!heard.includes(seen[0]), "the town they stand in was told as news");
  // What was heard comes back in the News's own words, for move_party's
  // result to hand the storyteller once.
  assert.ok(heard.every((line) => !/^Off-screen/i.test(line)), heard.join(" | "));
  assert.ok(heard.some((line) => /Greywater/.test(line)), heard.join(" | "));
  const record = getPlaceRecord(table.id, fairhaven.id);
  assert.equal(record.state.heard, true, "the party sees the town it walked into");
  const told = newsForSeat(table.id, false).map((item) => item.subject);
  assert.ok(told.includes("Fairhaven"));
  assert.ok(told.includes("Greywater"), "word of the burning reached the town");
  const lines = listMessages(table.id).slice(before).map((message) => message.content);
  // The line tells the news it counts (the run of 2026-12-26 read "3 pieces
  // of news" eleven times and not one piece).
  const line = lines.find((entry) => /^Word reaches you in Fairhaven(, \d+ pieces of news)?: /.test(entry));
  assert.ok(line, JSON.stringify(lines));
  assert.ok(heard.every((piece) => line.includes(piece)), line);
  // A walk inside the same town is no arrival.
  const inn = upsertCurrentLocation({ campaignId: table.id, name: "Fairhaven Inn" });
  getDatabase().prepare(`UPDATE locations SET parent_name = 'Fairhaven' WHERE id = ?`).run(inn.id);
  assert.deepEqual(hearNewsOnArrival(getCampaignById(table.id), inn, arrived.id), { news: [], seen: [] });
});

await test("arriving in the wild sees what happened there and hears no news from elsewhere", () => {
  const ruins = insertKnownLocation({ campaignId: table.id, name: "Old Watchtower" });
  setLocationLinks(ruins.id, { ambience: { bed: "ruins", music: "" } });
  changePlace(table.id, { locationId: ruins.id, kind: "abandoned", by: "gm" });
  changePlace(table.id, { locationId: millbrook.id, kind: "besieged", faction: ironHand.id, by: "gm" });
  const arrived = upsertCurrentLocation({ campaignId: table.id, name: "Old Watchtower" });
  const { news, seen } = hearNewsOnArrival(getCampaignById(table.id), arrived, fairhaven.id);
  assert.deepEqual([news.length, seen.length], [0, 1]);
  assert.equal(getPlaceRecord(table.id, ruins.id).state.heard, true);
  assert.equal(getPlaceRecord(table.id, millbrook.id).state.heard, false);
});

await test("the GM lets the party hear one piece early", () => {
  const untold = newsForSeat(table.id, true).find((item) => !item.heard && item.subject === "Millbrook");
  assert.ok(untold);
  const before = listMessages(table.id).length;
  assert.equal(shareNews(getCampaignById(table.id), untold.id), null);
  // Said at the table in its own words, where the storyteller reads it.
  assert.deepEqual(listMessages(table.id).slice(before).map((message) => message.content), [`Word reaches you: ${untold.text}`]);
  assert.equal(getPlaceRecord(table.id, millbrook.id).state.heard, true, "news of a place tells its state");
  assert.ok(shareNews(getCampaignById(table.id), untold.id).error);
  const notNews = listActiveFacts(table.id).find((fact) => !fact.news);
  if (notNews) assert.ok(shareNews(getCampaignById(table.id), notNews.id).error);
});

await test("an NPC whose faction fell changes sides in the agency pass, as untold news", () => {
  const marla = upsertNpc({ campaignId: table.id, name: "Marla Venn" });
  setNpcPlace(marla.id, { factionId: ironHand.id });
  patchNpcAgency(marla.id, { goals: { ambition: "smuggle relics north past the customs" }, personality: { drive: 0, diligence: 0, boldness: 3, warmth: 0, empathy: 0, composure: 0 } });
  updateFaction(ironHand.id, { power: 0 });
  // Every die a natural 20 (the engine rolls through crypto.randomInt).
  const randomInt = crypto.randomInt;
  crypto.randomInt = (min, max) => (max === undefined ? min - 1 : max - 1);
  syncBuiltinESMExports();
  try {
    advanceNpcAgency(table.id, "");
  } finally {
    crypto.randomInt = randomInt;
    syncBuiltinESMExports();
  }
  assert.equal(getNpcById(marla.id).factionId, lanterns.id);
  const fact = listNewsFacts(table.id).find((entry) => entry.subject.toLowerCase() === "marla venn");
  assert.ok(fact, "the change is news");
  assert.equal(fact.knownBy, "dm");
  assert.equal(fact.fact, "With Iron Hand broken, Marla Venn went over to Lantern Guild.");
  assert.equal(getFaction(ironHand.id).power, 0);
});

await test("the places a seat may read hold no secret for a player", () => {
  const locations = listLocations(table.id);
  for (const location of locations) {
    const record = getPlaceRecord(table.id, location.id);
    const seen = placeStateForSeat(record.state, record.history, false);
    if (seen.state) assert.equal(seen.state.heard, true, location.name);
    assert.ok(seen.history.every((entry) => entry.heard), location.name);
  }
});

// Faction ranks and held places together: a rank's price at the counter
// holds in a town the faction holds, once the party has heard it does.
await test("a rank's discount holds at a shop in a place its faction holds, once the party has heard of the holding", async () => {
  const { insertShop } = await import("../src/lib/db/shops.ts");
  const { getParty, setParty } = await import("../src/lib/db/party.ts");
  const { shopPerks } = await import("../src/lib/dm/faction-standing.ts");
  const { hearPlaces } = await import("../src/lib/world/place-changes.ts");
  const market = createCampaign(owner.id, { title: "Market Days", description: "", theme: "high-fantasy", maxPlayers: 4, startingLevel: 1, difficulty: "normal", gameSettings: {} });
  const guild = insertFaction(market.id, { name: "Salt Guild", goal: "own every road", blurb: "merchant lords", power: 3 });
  updateFaction(guild.id, { ranks: [{ id: "friend", at: 1, name: "Guild Friend", priceShift: -20, stock: [] }] });
  setParty(market.id, { ...getParty(market.id), reputation: { [guild.id]: 1 } });
  upsertCurrentLocation({ campaignId: market.id, name: "Oakhollow", connections: ["Stonebridge"] });
  const stonebridge = insertKnownLocation({ campaignId: market.id, name: "Stonebridge", connections: ["Oakhollow"] });
  const stall = insertShop(market.id, { name: "Bridge Stall", locationId: stonebridge.id, locationName: "Stonebridge", kind: "general", stock: [] });
  assert.equal(shopPerks(market.id, stall), null, "a town nobody holds gives no rank its price");
  const held = changePlace(market.id, { locationId: stonebridge.id, kind: "held", faction: guild.id, why: "the guild bought the bridge tolls", by: "gm" });
  assert.ok(!("error" in held), JSON.stringify(held));
  assert.equal(shopPerks(market.id, stall), null, "a holding the party has not heard of showed itself in a price");
  hearPlaces(market.id, ["Stonebridge"]);
  const perks = shopPerks(market.id, stall);
  assert.equal(perks?.shift, -20);
  assert.equal(perks?.factionName, "Salt Guild");
  // A town razed since: no holder, no price.
  changePlace(market.id, { locationId: stonebridge.id, kind: "razed", faction: guild.id, by: "gm" });
  hearPlaces(market.id, ["Stonebridge"]);
  assert.equal(shopPerks(market.id, stall), null);
});

// The run of 2026-12-26: "Word reaches you in The Cut Passage: 3 pieces of
// news" in a flooded tunnel, because the news was heard before the new room
// was filed under its town and given its kind.
await test("a new room under the town hears nothing; coming back up among people does, and the line tells it", async () => {
  const { handleLocationCall } = await import("../src/lib/dm/turn-location.ts");
  const { insertFact } = await import("../src/lib/db/facts.ts");
  const { consumePendingSparks } = await import("../src/lib/dm/world-tick.ts");
  const { setWorldTickJson, getWorldTickJson } = await import("../src/lib/db/campaigns.ts");
  const lake = createCampaign(owner.id, { title: "The Bell Beneath", description: "", theme: "high-fantasy", maxPlayers: 4, startingLevel: 1, difficulty: "normal", gameSettings: { worldSimulation: true } });
  const move = (args) => {
    const result = handleLocationCall(getCampaignById(lake.id), "move_party", JSON.stringify(args), false);
    assert.equal(result.error, undefined, String(result.error));
    return result;
  };
  const words = () => listMessages(lake.id).map((message) => message.content).filter((content) => content.startsWith("Word reaches you"));
  const news = (text) => insertFact({ campaignId: lake.id, category: "world", subject: "The Pulling Tide", fact: `Off-screen, "The Pulling Tide" advanced: ${text}`, knownBy: "dm", source: "simulation", news: true });
  move({ name: "Harrowmere wharf", scene: "harbour", partOf: "Harrowmere", layoutDescription: "Tarred planks over black water." });
  news("Three fishing boats fail to return.");
  const down = move({ name: "The Undercroft", scene: "dungeon", partOf: "Harrowmere wharf", layoutDescription: "A vaulted undercroft, ankle-deep in lake water." });
  assert.doesNotMatch(String(down.note), /Word the party hears/);
  assert.deepEqual(words(), [], "news was told in the undercroft");
  // A temple that belongs to no settlement, reached as a place of its own.
  move({ name: "Chapel Antechamber", scene: "temple", partOf: "The Drowned Quarter", layoutDescription: "A low stone hall, its niches dark." });
  assert.deepEqual(words(), [], "news was told in a drowned chapel");
  // A world spark waits there too, and a surprise does not.
  setWorldTickJson(lake.id, JSON.stringify({ sparks: [{ kind: "world", text: "Off-screen development: the fleet is lost." }, { kind: "surprise", text: "A small surprise." }] }));
  assert.deepEqual(consumePendingSparks(lake.id).map((spark) => spark.kind), ["surprise"]);
  assert.deepEqual(JSON.parse(getWorldTickJson(lake.id)).sparks.map((spark) => spark.kind), ["world"]);
  // Back to the town's market: an arrival among people.
  const up = move({ name: "Harrowmere market row", scene: "market", partOf: "Harrowmere", layoutDescription: "Nets on every fence." });
  assert.match(String(up.note), /Word the party hears here \(the table has read it/);
  assert.deepEqual(words(), ['Word reaches you in Harrowmere: "The Pulling Tide" advanced: Three fishing boats fail to return.']);
  assert.deepEqual(consumePendingSparks(lake.id).map((spark) => spark.kind), ["world"]);
  // Down and up again inside the town: what was written meanwhile is heard
  // on the way up, though the town is the same one.
  move({ name: "The Undercroft" });
  news("Twelve townsfolk walk into the lake in a single night.");
  assert.equal(words().length, 1);
  move({ name: "Harrowmere market row" });
  assert.equal(words().length, 2);
  assert.match(words()[1], /Twelve townsfolk/);
  // A walk across town hears only what is new since.
  move({ name: "Harrowmere wharf" });
  assert.equal(words().length, 2, "the wharf recited old news");
  news("The lake retreats from the shore for an hour.");
  move({ name: "Harrowmere market row" });
  assert.match(words()[2] ?? "", /The lake retreats/);
});

console.log(`living world engine: ${passed} passed`);
