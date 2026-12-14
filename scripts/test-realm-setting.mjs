// Each realm its own world, and memory kept in its realm (issue 1352, Phase
// 4 of docs/audits/multi-realm-2026-12-13.md). On a table of several realms:
// the sky follows the realm's climate (its own, its pack's, the genre's) and
// is rolled afresh on arrival under another; the road's odds follow its
// danger; a realm's world pack and look reach the narrator and the pictures
// only while the party is there; the GM reads one short line of the realm
// and its ways onward; facts, lore, calendar events, the visited list, the
// NPC roster and WorldForge secrets of other realms give way to the party's
// own; the GM's writers keep a place's news in its realm; and an arrival
// told across realms is sent to travel, not to move_party. A table of one
// realm reads exactly what it read before.
import assert from "node:assert/strict";
import { register } from "node:module";
import path from "node:path";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { fakeModel, reply } from "./lib/enforce-narrator.mjs";

register("./lib/register-alias.mjs", import.meta.url);
// The table's scratch directory is the working one, where the shipped packs
// are not; read them where they ship, as installed ones, for a realm to
// carry one.
process.env.WORLD_PACKS_DIR = path.join(import.meta.dirname, "..", "src", "lib", "worlds", "bundled");

const { test, finish } = suite("test-realm-setting");

const scopeLogic = await import("../src/lib/realms/realm-scope-logic.ts");
const tick = await import("../src/lib/dm/world-tick-logic.ts");
const { settingInRealm, presetFor, packFor } = await import("../src/lib/worlds/preset.ts");
const { renderWorldPrimer } = await import("../src/lib/worlds/primer-logic.ts");
const { rankNpcsForPrompt } = await import("../src/lib/dm/npc-rank-logic.ts");
const { unmovedArrivalPrompt } = await import("../src/lib/dm/engine-boundary.ts");
const { estimateTokens } = await import("../src/lib/dm/context-budget.ts");
const realms = await import("../src/lib/db/realms.ts");
const here = await import("../src/lib/realms/realm-here.ts");
const { insertKnownLocation, getCurrentLocation } = await import("../src/lib/db/locations.ts");
const { getClock, setClock } = await import("../src/lib/db/clock.ts");
const { currentScene } = await import("../src/lib/dm/sky.ts");
const { recordExtractedFacts, insertFact, listActiveFacts } = await import("../src/lib/db/facts.ts");
const { insertLoreEntry, updateLoreEntry } = await import("../src/lib/db/lore.ts");
const { insertCalendarEvent } = await import("../src/lib/db/calendar-events.ts");
const { fireCalendarEvents } = await import("../src/lib/dm/calendar-fire.ts");
const { getCampaignById } = await import("../src/lib/db/campaigns.ts");

// ---- the rules, on their own ----

await test("a row of memory reaches the GM when it is world-wide or of the party's realm, and everything does on a table of one realm", () => {
  assert.equal(scopeLogic.inRealm("", "isle"), true);
  assert.equal(scopeLogic.inRealm(undefined, "isle"), true);
  assert.equal(scopeLogic.inRealm("isle", "isle"), true);
  assert.equal(scopeLogic.inRealm("fire", "isle"), false);
  assert.equal(scopeLogic.inRealm("fire", ""), false, "a fact of a far realm reached the party at home");
  assert.equal(scopeLogic.inRealm("fire", null), true, "a table of one realm lost a row");
});

await test("the GM's writers keep a place's news in its realm only while the party is there, away from home", () => {
  assert.equal(scopeLogic.realmTag("isle", "isle"), "isle");
  assert.equal(scopeLogic.realmTag("isle", ""), "", "news of home was kept on the island");
  assert.equal(scopeLogic.realmTag("isle", null), "", "news of no known place was kept to a realm");
  assert.equal(scopeLogic.realmTag("", ""), "", "news at home was tagged");
  assert.equal(scopeLogic.realmTag(null, "isle"), "", "a table of one realm tagged a row");
});

await test("a realm's sky is its own climate, else its pack's, else the campaign's genre", () => {
  assert.equal(scopeLogic.realmClimate("arid", "dark_fantasy", "high_fantasy"), "arid");
  assert.equal(scopeLogic.realmClimate("", "dark_fantasy", "high_fantasy"), "boreal");
  assert.equal(scopeLogic.realmClimate("", null, "post_apocalyptic"), "blighted");
  assert.equal(scopeLogic.realmClimate("volcanic", null, "high_fantasy"), "temperate", "a climate the weather tables do not know was used");
});

await test("a realm's danger scales the road's odds and the per-turn encounter dice; 100 changes nothing", () => {
  assert.equal(tick.scaleByDanger(80, 100), 80);
  assert.equal(tick.scaleByDanger(80, 200), 160);
  assert.equal(tick.scaleByDanger(80, 0), 0);
  assert.equal(tick.scaleByDanger(600, 400), 1000, "a chance left the d1000");
  const config = tick.DEFAULT_TICK_CONFIG;
  assert.equal(tick.dangerTickConfig(config, 100), config);
  const wild = tick.dangerTickConfig(config, 200);
  assert.equal(wild.encounter.slope, tick.scaleByDanger(config.encounter.slope, 200));
  assert.equal(wild.encounter.grace, config.encounter.grace);
  assert.deepEqual(wild.surprise, config.surprise, "danger moved the story's surprise dice");
  // A d1000 of 100 is under 80 balanced odds at danger 200, not at 100.
  const roll = () => 0.1;
  assert.equal(tick.timeskipDisturbance("journey", 1, "balanced", roll), null);
  assert.match(tick.timeskipDisturbance("journey", 1, "balanced", roll, 200), /something found the party/);
  assert.equal(tick.timeskipDisturbance("journey", 12, "frequent", () => 0, 0), null, "a realm of no danger still rolled trouble");
});

await test("a realm's own pack and look are the setting while the party is there; none leaves the campaign's as it was", () => {
  const campaign = { genre: "high_fantasy", worldPack: "" };
  assert.equal(settingInRealm(campaign, null), campaign);
  assert.equal(settingInRealm(campaign, { packId: "", flavor: "" }), campaign);
  assert.equal(settingInRealm(campaign, { packId: "not_a_pack", flavor: "" }), campaign, "a pack that is gone changed the setting");
  const salt = settingInRealm(campaign, { packId: "saltmarch", flavor: "" });
  assert.equal(salt.worldPack, "saltmarch");
  assert.equal(salt.genre, packFor(salt).baseGenre);
  assert.match(renderWorldPrimer(packFor(salt)), /^This campaign runs in The Saltmarch\./);
  const glass = settingInRealm(campaign, { packId: "", flavor: "Glass dunes under a white sun." });
  const preset = presetFor(glass);
  assert.match(preset.dmFlavor, /In this realm: Glass dunes under a white sun\./);
  assert.match(preset.sceneStyle, /Glass dunes under a white sun\.$/);
  assert.equal(presetFor(campaign).dmFlavor.includes("Glass dunes"), false);
});

await test("the realm line is short: the realm, at most three ways onward, and a crossing's miles left", () => {
  const all = [
    { id: "", name: "" },
    { id: "isle", name: "Isle of Vey" },
    ...["North Reach", "Ember Plane", "Glass Waste", "Hollow Moon"].map((name, index) => ({ id: `r${index}`, name })),
  ];
  const crossings = [
    { kind: "sea", fromRealm: "", toRealm: "isle", fromPlace: "Gullhaven", toPlace: "Port Vey" },
    { kind: "portal", fromRealm: "isle", toRealm: "r1", fromPlace: "The Thorn Arch", toPlace: "Cinder Gate" },
    { kind: "sea", fromRealm: "isle", toRealm: "r0", fromPlace: "Port Vey", toPlace: "Frostharbour" },
    { kind: "road", fromRealm: "isle", toRealm: "r2", fromPlace: "Port Vey", toPlace: "Sandgate" },
    { kind: "portal", fromRealm: "r3", toRealm: "isle", fromPlace: "Moonwell", toPlace: "The Old Stair" },
  ];
  const line = scopeLogic.realmStateLine({ realm: { id: "isle", name: "Isle of Vey", kind: "island" }, realms: all, crossings, journey: { to: "Frostharbour", milesLeft: 151.5 } });
  assert.equal(
    line,
    "Realm: Isle of Vey (island). Ways onward: ship to home from Port Vey; portal to Ember Plane from The Thorn Arch; ship to North Reach from Port Vey; 2 more. Under way: 152 miles to Frostharbour.",
  );
  assert.ok(estimateTokens(line) <= 50, `the realm line costs ${estimateTokens(line)} tokens at its fullest`);
  const plain = scopeLogic.realmStateLine({ realm: { id: "", name: "", kind: "realm" }, realms: all, crossings: crossings.slice(0, 1) });
  assert.equal(plain, "Realm: home. Ways onward: ship to Isle of Vey from Gullhaven.");
  assert.ok(estimateTokens(plain) < 40);
});

await test("NPCs of another realm fill the roster's last places, after everyone of the party's own; named ones still come early", () => {
  const npcs = [
    { name: "Far Captain", location: "Frostharbour", away: true },
    { name: "Ferryman", location: "Port Vey" },
    { name: "Old Friend", location: "Gullhaven", away: true },
    { name: "Clerk", location: "" },
  ];
  const ranked = rankNpcsForPrompt(npcs, { location: "Port Vey", text: "We ask after the Old Friend." }).map((npc) => npc.name);
  assert.deepEqual(ranked, ["Ferryman", "Old Friend", "Clerk", "Far Captain"]);
  // A table of one realm sets no away, and keeps its stored order.
  const flat = rankNpcsForPrompt(npcs.map(({ name, location }) => ({ name, location })), { location: "", text: "" }).map((npc) => npc.name);
  assert.deepEqual(flat, ["Far Captain", "Ferryman", "Old Friend", "Clerk"]);
});

await test("an arrival told in another realm is sent to travel with to, never to move_party, which would refuse it", () => {
  const claim = { kind: "arrived", place: "Port Vey", quote: "you step onto the quay of Port Vey" };
  const across = unmovedArrivalPrompt(claim, "Gullhaven", { place: "Port Vey", realm: "Isle of Vey" });
  assert.match(across, /call travel with to "Port Vey"/);
  assert.match(across, /lies in Isle of Vey/);
  assert.doesNotMatch(across, /call move_party/);
  assert.match(unmovedArrivalPrompt(claim, "Gullhaven"), /call move_party/, "an arrival in the party's own realm lost its nudge");
});

// ---- on a table ----

// A harbour town at home, an island across the sea with its own port, and a
// plane of fire under its own climate; the party at the harbour.
async function table(options = {}) {
  const world = await openWorld({ gameSettings: { worldSimulation: false, ttsEnabled: false, genre: "high_fantasy", ...(options.gameSettings ?? {}) } });
  const hero = world.addHero({ name: "Ada" });
  const moved = await world.invoke("move_party", { name: "Gullhaven", visionClear: false });
  assert.equal(moved.ok, true, moved.error);
  return { world, hero, at: () => getCurrentLocation(world.campaignId) };
}

function multiRealm(world, isleInput = {}) {
  const isle = realms.createRealm(world.campaignId, { name: "Isle of Vey", kind: "island", ...isleInput });
  insertKnownLocation({ campaignId: world.campaignId, name: "Port Vey", realmId: isle.id });
  realms.createCrossing(world.campaignId, { kind: "sea", fromRealm: "", toRealm: isle.id, fromPlace: "Gullhaven", toPlace: "Port Vey", miles: 120 });
  return isle;
}

const MARKER = { sky: "snow", temperature: "frigid", wind: "gale", precipitation: 3 };
const markSky = (campaignId) => setClock(campaignId, { ...getClock(campaignId), weather: MARKER });

await test("the sky follows the realm: a plane of fire is arid, a realm in a pack of its own plays under that pack's sky, and arriving under another climate rolls the new sky at once", async () => {
  const { world } = await table();
  const fire = realms.createRealm(world.campaignId, { name: "Plane of Fire", kind: "plane", climate: "arid" });
  const marsh = realms.createRealm(world.campaignId, { name: "The Fens", kind: "continent", packId: "saltmarch" });
  const isle = multiRealm(world);
  insertKnownLocation({ campaignId: world.campaignId, name: "Brass Gate", realmId: fire.id });
  assert.equal(currentScene(getCampaignById(world.campaignId)).climate, "temperate");
  assert.equal(here.climateOfRealm(getCampaignById(world.campaignId), marsh.id), "boreal");
  assert.equal(here.climateOfRealm(getCampaignById(world.campaignId), isle.id), "temperate");
  // Same climate across the sea: the storm over the harbour holds.
  markSky(world.campaignId);
  assert.equal((await world.invoke("move_party", { name: "Port Vey", visionClear: false })).ok, true);
  assert.deepEqual(getClock(world.campaignId).weather, MARKER, "a crossing under the same climate rolled a new sky");
  // Another climate: the plane's own weather from the first step.
  assert.equal((await world.invoke("move_party", { name: "Brass Gate", visionClear: false })).ok, true);
  assert.equal(currentScene(getCampaignById(world.campaignId)).climate, "arid");
  assert.notDeepEqual(getClock(world.campaignId).weather, MARKER, "the sky of home followed the party onto the plane of fire");
});

await test("the realm the party stands in sets the odds of the road", async () => {
  const { world } = await table();
  const fire = realms.createRealm(world.campaignId, { name: "Plane of Fire", kind: "plane", danger: 250 });
  insertKnownLocation({ campaignId: world.campaignId, name: "Brass Gate", realmId: fire.id });
  assert.equal(here.dangerHere(world.campaignId), 100);
  await world.invoke("move_party", { name: "Brass Gate", visionClear: false });
  assert.equal(here.dangerHere(world.campaignId), 250);
});

await test("the GM's writers: what the story establishes about a place of the realm the party is in stays in that realm; the rest stays world-wide", async () => {
  const { world } = await table();
  const isle = multiRealm(world);
  insertKnownLocation({ campaignId: world.campaignId, name: "Saltrock", realmId: isle.id });
  // At home nothing is tagged, even news of the island.
  let [fact] = recordExtractedFacts(world.campaignId, [{ category: "location", subject: "Port Vey", fact: "The harbour chain is raised at dusk." }], "compaction");
  assert.equal(fact.realmId, undefined);
  await world.invoke("move_party", { name: "Port Vey", visionClear: false });
  const facts = recordExtractedFacts(
    world.campaignId,
    [
      { category: "location", subject: "Saltrock", fact: "The lighthouse on Saltrock has gone dark." },
      { category: "location", subject: "Gullhaven", fact: "Gullhaven owes the island a debt." },
      { category: "npc", subject: "Mara", fact: "Mara sails for the mainland at dawn." },
    ],
    "compaction",
  );
  assert.deepEqual(facts.map((entry) => entry.realmId), [isle.id, undefined, undefined]);
  [fact] = listActiveFacts(world.campaignId).filter((entry) => entry.fact.includes("lighthouse"));
  assert.equal(fact.realmId, isle.id, "the realm did not survive a read back");
});

await test("calendar events of another realm do not fire where the party is not; the ones of the world and of the party's realm do, and their facts keep the realm", async () => {
  const { world } = await table();
  const isle = multiRealm(world);
  const now = getClock(world.campaignId).instant;
  insertCalendarEvent({ campaignId: world.campaignId, atInstant: now + 60, title: "Isle tide festival", realmId: isle.id });
  insertCalendarEvent({ campaignId: world.campaignId, atInstant: now + 60, title: "The comet returns" });
  const calendar = getClock(world.campaignId).calendar;
  assert.equal(fireCalendarEvents(world.campaignId, calendar, now, now + 120), 1);
  const titles = listActiveFacts(world.campaignId).map((entry) => entry.fact).join("\n");
  assert.match(titles, /The comet returns/);
  assert.doesNotMatch(titles, /Isle tide festival/, "the island's festival reached the party at home");
  await world.invoke("move_party", { name: "Port Vey", visionClear: false });
  insertCalendarEvent({ campaignId: world.campaignId, atInstant: now + 200, title: "Isle market day", realmId: isle.id });
  assert.equal(fireCalendarEvents(world.campaignId, calendar, now + 120, now + 300), 1);
  const market = listActiveFacts(world.campaignId).find((entry) => entry.fact.includes("Isle market day"));
  assert.equal(market?.realmId, isle.id);
});

await test("a place across realms is told apart from one at home, and only on a table of several", async () => {
  const { world } = await table();
  insertKnownLocation({ campaignId: world.campaignId, name: "Mill Lane" });
  assert.equal(here.placeAcrossRealms(world.campaignId, "Mill Lane"), null);
  multiRealm(world);
  assert.deepEqual(here.placeAcrossRealms(world.campaignId, "Port Vey"), { place: "Port Vey", realm: "Isle of Vey" });
  assert.equal(here.placeAcrossRealms(world.campaignId, "Mill Lane"), null);
  assert.equal(here.placeAcrossRealms(world.campaignId, "Nowhere Known"), null);
});

// The GM's prompt on two tables with the same memory: one of a single realm,
// one where the same rows are split between home and an island.
const joined = (request) => request.messages.map((message) => String(message.content ?? "")).join("\n");

async function promptOf(world, hero) {
  const model = await fakeModel();
  model.pointAt(world);
  model.script([reply({ text: "The gulls wheel over the quay." })]);
  await model.turn(world, "We look around.", hero.id, hero.userId);
  model.close();
  return joined(model.requests[0]);
}

async function memory(world, isleId) {
  insertFact({ campaignId: world.campaignId, category: "world", subject: "The Crown", fact: "The crown is lost.", source: "manual" });
  insertFact({ campaignId: world.campaignId, category: "location", subject: "Port Vey", fact: "Port Vey's harbourmaster takes bribes.", source: "manual", realmId: isleId });
  const lore = insertLoreEntry({ campaignId: world.campaignId, category: "history", title: "The Drowned Bell", body: "A bell rings under the island's bay at every new moon.", tags: [], realmId: isleId });
  updateLoreEntry(lore.id, { pinned: true });
}

await test("on a table of one realm the GM reads every row and no realm line", async () => {
  const { world, hero } = await table();
  insertKnownLocation({ campaignId: world.campaignId, name: "Port Vey" });
  await memory(world, "");
  await world.invoke("move_party", { name: "Port Vey", visionClear: false });
  const text = await promptOf(world, hero);
  assert.doesNotMatch(text, /Realm:/);
  assert.doesNotMatch(text, /In this realm:/);
  assert.match(text, /The crown is lost/);
  assert.match(text, /harbourmaster takes bribes/);
  assert.match(text, /Drowned Bell/);
  assert.match(text, /Previously visited: Gullhaven/);
});

await test("on a table of several realms the GM reads its realm's line, setting and memory, and nothing of another realm's", async () => {
  const { world, hero } = await table();
  const isle = multiRealm(world, { packId: "saltmarch", flavor: "Salt flats and leaning stilt-houses." });
  await memory(world, isle.id);
  // At home: the island's fact and lore wait across the sea.
  let text = await promptOf(world, hero);
  const homeLine = /Realm: home\. Ways onward: ship to Isle of Vey from Gullhaven\./.exec(text);
  assert.ok(homeLine, `no realm line at home: ${text.slice(0, 400)}`);
  assert.doesNotMatch(text, /harbourmaster takes bribes/);
  assert.doesNotMatch(text, /Drowned Bell/);
  assert.match(text, /The crown is lost/);
  assert.doesNotMatch(text, /The Saltmarch/, "the island's pack reached the narrator at home");
  // On the island: its own, and the world's.
  await world.invoke("move_party", { name: "Port Vey", visionClear: false });
  text = await promptOf(world, hero);
  const line = /Realm: Isle of Vey \(island\)\. Ways onward: ship to home from Port Vey\./.exec(text);
  assert.ok(line, `no realm line on the island: ${text.slice(0, 400)}`);
  assert.ok(estimateTokens(line[0]) < 40, `the realm line costs ${estimateTokens(line[0])} tokens`);
  assert.match(text, /harbourmaster takes bribes/);
  assert.match(text, /Drowned Bell/);
  assert.match(text, /The crown is lost/);
  assert.doesNotMatch(text, /Previously visited: Gullhaven/, "the visited list named a place an ocean away");
  assert.match(text, /This campaign runs in The Saltmarch/);
  assert.match(text, /In this realm: Salt flats and leaning stilt-houses\./);
});

await test("WorldForge's hidden truths of the party's own realm come before those of lands across the sea", async () => {
  const { world, hero } = await table();
  const isle = multiRealm(world);
  const { worldView, updateWorldEntity } = await import("../src/lib/db/world-forge.ts");
  // Six truths on the island and one at home that lists after them: the
  // block keeps six, so by the places' own order the one at home is the one
  // left out.
  for (const [index, name] of ["Saltrock", "Kelp Hollow", "The Weir", "Gannet Cliffs", "Old Quay", "Tern Isle"].entries()) {
    insertKnownLocation({ campaignId: world.campaignId, name, realmId: isle.id });
    const ref = worldView(world.campaignId).entities.find((entity) => entity.name === name).ref;
    assert.equal("error" in updateWorldEntity(world.campaignId, ref, { hiddenTruth: `Island truth number ${index + 1}.` }), false);
  }
  insertKnownLocation({ campaignId: world.campaignId, name: "Zephyr Mill" });
  const mill = worldView(world.campaignId).entities.find((entity) => entity.name === "Zephyr Mill").ref;
  updateWorldEntity(world.campaignId, mill, { hiddenTruth: "The miller hides smugglers under the wheel." });
  const text = await promptOf(world, hero);
  assert.match(text, /The miller hides smugglers under the wheel\./, "the hidden truth of the party's own realm gave way to the island's");
});

await test("a crossing under way is told on the realm line with its miles left", async () => {
  const { world, hero } = await table();
  world.patch(hero.id, { gold: 100, copper: 0 });
  multiRealm(world);
  const { invokeEngine } = await import("../src/lib/dm/invoke.ts");
  const turns = await import("../src/lib/db/dm-turns.ts");
  const turn = turns.createDmTurn(world.campaignId, [], "ai");
  const out = await invokeEngine(world.campaign(), { kind: "ai", turnId: turn.id }, { name: "travel", args: { to: "Port Vey", days: 1 } });
  assert.equal(out.ok, true, out.error);
  const text = await promptOf(world, hero);
  assert.match(text, /Under way: \d+ miles to Port Vey\./);
});

await finish();
