// Those still on the way stand on the road (a player's report, 2027-01-02):
// "it split the party, let my buddy teleport to another town, me on a coach",
// "it also didn't manage to let the locations change", and one companion was
// on the coach and in the town at the same hour.
//   - a turn that ends with the scene hours out puts those who travelled on a
//     place of its own, and the friend who stayed is still at the inn;
//   - a move that names nobody, beside a travel of some of them, is theirs;
//   - the way is counted from where it began, whatever turns it took, and the
//     road goes off the map once nobody is on it;
//   - the scene cuts between the coach and the inn, a fight on the way is
//     fought there, and the people of the town are not aboard.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { aiEngine, call, fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-on-the-road");
const { getParty } = await import("../src/lib/db/party.ts");
const { getClock, setClockInstant, setWays } = await import("../src/lib/db/clock.ts");
const { getCurrentLocation, listLocations } = await import("../src/lib/db/locations.ts");
const { getActiveEncounter } = await import("../src/lib/db/encounters.ts");
const { listRealms } = await import("../src/lib/db/realms.ts");
const { getNpcByName, upsertNpc } = await import("../src/lib/db/npcs.ts");
const { getCampaignById, sceneSinceSeq } = await import("../src/lib/db/campaigns.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { agentTurnFor } = await import("../src/lib/dm/agent-turn.ts");
const { minutesFromHere, wayLines } = await import("../src/lib/dm/ways.ts");
const { absentNow } = await import("../src/lib/dm/presence.ts");
const { takeToTheRoad } = await import("../src/lib/dm/on-the-road.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const model = await fakeModel();

const ROAD = "The Open Road";
const INN = "The Salted Keel";

// Mira, Bram and Mira's hired blade Toll at the inn, at nine in the morning.
async function table(settings = {}) {
  const world = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: false, ...settings } });
  model.pointAt(world);
  const [mira, bram] = ["Mira", "Bram"].map((name) => world.addHero({ name, class: "fighter", level: 3, maxHp: 30 }));
  const id = world.campaignId;
  await world.invoke("move_party", { name: INN, layoutDescription: "A low taproom with a yard behind.", visionClear: false });
  await world.invoke("set_weather", { sky: "clear", temperature: "mild", wind: "calm" });
  setClockInstant(id, (Math.floor(getClock(id).instant / 1440) + 1) * 1440 + 9 * 60);
  return {
    world, mira, bram, id,
    say: (line, hero = mira) => model.turn(world, line, hero.id, hero.userId),
    here: () => getCurrentLocation(id)?.name,
    away: () => getParty(id).away.map((group) => [group.place, group.ids]),
    places: () => listLocations(id).map((place) => place.name),
    place: (name) => listLocations(id).find((entry) => entry.name === name),
  };
}
const ride = (ids, more = {}) => call("travel", { hours: 4, aboard: "carriage", reason: "east on the mail coach", ...(ids ? { characterIds: ids } : {}), ...more });
const move = (args) => call("move_party", { visionClear: false, layoutDescription: "A plain place.", ...args });
const state = (index = -1) => (model.requests.at(index)?.messages ?? []).map((message) => String(message.content ?? "")).join("\n");

await test("The reported turn: one hero takes the coach, and is on the road while the other is at the inn.", async () => {
  const { world, mira, bram, id, say, here, away, place } = await table();
  model.script([reply({ calls: [ride([mira.id])] }), reply({ text: "The coach rolls out of the yard and the town drops away behind it." })]);
  const dm = await say("I take the mail coach east.");
  const travelled = model.results(model.requests[1])[0].result;
  assert.match(travelled.note, /Bram did not travel and is still at The Salted Keel/);
  assert.equal(here(), ROAD);
  assert.deepEqual(away(), [[INN, [bram.id]]]);
  assert.equal(place(ROAD).ambience?.bed, "carriage");
  assert.equal(getCampaignById(id).scene, ROAD, "the scene line says so");
  assert.ok(sceneSinceSeq(id) <= dm.seq, "the passage that tells them leaving is the road's first");
  assert.ok(listRecentMessages(id, 5).some((message) => message.content === `The party splits up: Mira goes to ${ROAD}, and Bram stays at ${INN}.`));
  model.script([reply({ text: "Fields go by." })]);
  await say("I watch the fields.");
  assert.match(state(), /Current location: The Open Road/);
  assert.match(state(), /They are under way aboard the carriage: 4 hours and \d+ miles out of The Salted Keel, which lies west/);
  assert.match(state(), /Bram at The Salted Keel|Bram.{0,40}The Salted Keel/);
  void world;
});

await test("Their arrival in a later turn takes only them, keeps the whole way, and the road goes off the map.", async () => {
  const { mira, bram, id, say, here, away, places, place } = await table();
  model.script([reply({ calls: [ride([mira.id])] }), reply({ text: "The coach rolls out of the yard." })]);
  await say("I take the mail coach east.");
  model.script([reply({ calls: [ride(null, { hours: 3 })] }), reply({ text: "Mile upon mile of barley goes by the window." })]);
  await say("I stay aboard.");
  assert.equal(here(), ROAD);
  assert.equal(places().filter((name) => name.startsWith(ROAD)).length, 1, "one road for the one way");
  assert.equal(getClock(id).roads[0].minutes, 7 * 60);
  model.script([reply({ calls: [move({ name: "Millbrook" })] }), reply({ text: "Millbrook's lamps come up out of the dusk." })]);
  await say("I get down at the end of the line.");
  assert.equal(here(), "Millbrook");
  assert.deepEqual(away(), [[INN, [bram.id]]]);
  assert.ok(!places().includes(ROAD), places().join(", "));
  assert.equal(getClock(id).roads, undefined);
  assert.equal(minutesFromHere(id, place("Millbrook").id).get(place(INN).id), 7 * 60, "the way is as long as it took");
  assert.match(wayLines(id, place("Millbrook").id).join("\n"), /The Salted Keel lies west, 7 hours away/);
  assert.deepEqual(place("Millbrook").connections, [INN], "the route leads to the town, not to a road that is gone");
});

await test("Travel and arrival in one reply: the move that names nobody is the travellers', whichever runs first.", async () => {
  for (const order of ["travel first", "move first"]) {
    const { mira, bram, id, say, here, away, place } = await table();
    const calls = [ride([mira.id], { hours: 7 }), move({ name: "Millbrook" })];
    model.script([reply({ calls: order === "travel first" ? calls : calls.reverse() }), reply({ text: "By dusk the coach sets you down in Millbrook." })]);
    await say("I take the mail coach to Millbrook.");
    assert.equal(here(), "Millbrook", order);
    assert.deepEqual(away(), [[INN, [bram.id]]], `${order}: the friend who stayed was not taken along`);
    assert.equal(minutesFromHere(id, place("Millbrook").id).get(place(INN).id), 7 * 60, order);
    assert.equal(getClock(id).roads, undefined, order);
  }
});

await test("A travel of no names and an arrival that names two: the third never left the inn.", async () => {
  const { world, mira, bram, id, say, here, away, place } = await table();
  const toll = world.addHero({ name: "Toll", class: "fighter", level: 2, maxHp: 20 });
  model.script([reply({ calls: [ride(null, { hours: 7 })] }), reply({ calls: [move({ name: "Millbrook", characterIds: [mira.id, toll.id] })] }), reply({ text: "Bram waves from the yard. By dusk the coach sets you down in Millbrook." })]);
  await say("Toll and I take the mail coach to Millbrook.");
  assert.equal(here(), "Millbrook");
  assert.deepEqual(away(), [[INN, [bram.id]]]);
  assert.equal(minutesFromHere(id, place("Millbrook").id).get(place(INN).id), 7 * 60);
});

await test("The whole party on the way is on the road together, with no word of a split.", async () => {
  const { id, say, here, away, places } = await table();
  model.script([reply({ calls: [ride(null, { aboard: undefined, hours: 6, reason: "east on foot" })] }), reply({ text: "Six hours of white road." })]);
  await say("We walk east.");
  assert.equal(here(), ROAD);
  assert.deepEqual(away(), []);
  assert.ok(!listRecentMessages(id, 8).some((message) => /splits up|together again/.test(message.content)));
  model.script([reply({ calls: [move({ name: "Camp under the Larches" })] }), reply({ text: "You make camp under the larches." })]);
  await say("We camp.");
  assert.equal(here(), "Camp under the Larches");
  assert.ok(!places().includes(ROAD));
});

await test("A travel that lists the heroes and forgets the companion leaves nobody behind, and a walk out and home again goes nowhere.", async () => {
  const { world, mira, bram, say, here, away } = await table();
  const toll = world.addHero({ name: "Toll", class: "fighter", level: 2, maxHp: 20 });
  getDatabase().prepare("UPDATE character_sheets SET is_companion = 1, companion_kind = 'party' WHERE id = ?").run(toll.id);
  model.script([reply({ calls: [ride([mira.id, bram.id])] }), reply({ text: "The coach rolls out of the yard." })]);
  await say("We take the coach.");
  assert.equal(here(), ROAD);
  assert.deepEqual(away(), []);
  const home = await table();
  model.script([reply({ calls: [call("travel", { hours: 3, reason: "scouting the hills and back" })] }), reply({ text: "You are back by noon, with burrs in your cloaks." })]);
  await home.say("We scout the hills.");
  assert.equal(home.here(), INN);
});

await test("Someone who did go along is put aboard by the one call the result names.", async () => {
  const { mira, say, here, away } = await table();
  model.script([
    reply({ calls: [ride([mira.id])] }),
    reply({ calls: [call("move_party", { name: ROAD, characterIds: ["everyone"] })] }),
    reply({ text: "The coach rolls out of the yard with both of you aboard." }),
  ]);
  await say("Bram and I take the mail coach east.");
  assert.equal(here(), ROAD);
  assert.deepEqual(away(), []);
});

await test("What the one left behind said in the same beat is still owed: the scene cuts to the inn, and back to the coach.", async () => {
  const { world, mira, bram, say, here, away } = await table();
  world.say("player", "I ask the barkeep about the lights on the moor.", bram);
  model.script([reply({ calls: [ride([mira.id])] }), reply({ text: "The coach rolls out of the yard." }), reply({ text: "The barkeep sets down the glass he was drying." })]);
  await say("I take the mail coach east.");
  await settleQueue(world.campaignId);
  assert.equal(here(), INN);
  assert.deepEqual(away(), [[ROAD, [mira.id]]]);
  assert.doesNotMatch(state(), /They are under way/);
  model.script([reply({ text: "The coach sways on." })]);
  await say("I ask the driver how far it is.");
  assert.equal(here(), ROAD);
  assert.deepEqual(away(), [[INN, [bram.id]]]);
  assert.match(state(), /They are under way aboard the carriage/);
});

await test("A friend left at the inn is reached in the very turn of the ride: those aboard stay on the road.", async () => {
  const { mira, bram, say, here, away } = await table();
  model.script([reply({ calls: [ride([mira.id])] }), reply({ calls: [call("move_party", { name: INN, characterIds: [bram.id] })] }), reply({ text: "Back at the Keel, the fire is low." })]);
  await say("I take the mail coach east.");
  assert.equal(here(), INN);
  assert.deepEqual(away(), [[ROAD, [mira.id]]]);
});

await test("What finds them on the way is fought there, and the one at the inn is not in it.", async () => {
  const { mira, bram, id, say, here } = await table();
  model.script([reply({ calls: [ride([mira.id])] }), reply({ calls: [call("start_encounter", { enemies: [{ monster: "goblin", name: "Goblin" }], summary: "A felled tree, and goblins behind it." })] }), reply({ text: "The coach lurches to a stop before a felled tree." })]);
  await say("I take the mail coach east.");
  assert.equal(here(), ROAD);
  assert.ok(getActiveEncounter(id));
  assert.deepEqual(getActiveEncounter(id).awayIds, [bram.id]);
  void mira;
});

await test("The people of the town are hours away from the coach, and who was told aboard comes along to where it stops.", async () => {
  const { world, id, say, here } = await table();
  upsertNpc({ campaignId: id, name: "Orla", role: "innkeeper", location: INN });
  model.script([reply({ calls: [ride(null)] }), reply({ text: "The coach rolls out of the yard." })]);
  await say("We take the coach.");
  assert.deepEqual(absentNow(getCampaignById(id), []).map((entry) => [entry.name, entry.minutes]), [["Orla", 240]]);
  upsertNpc({ campaignId: id, name: "Hob", role: "driver", location: ROAD });
  model.script([reply({ calls: [move({ name: "Millbrook" })] }), reply({ text: "Hob hands down your bags." })]);
  await say("We get down at Millbrook.");
  assert.equal(here(), "Millbrook");
  assert.equal(getNpcByName(id, "Hob").location, "Millbrook");
  assert.equal(getNpcByName(id, "Orla").location, INN);
  void world;
});

await test("Turned round on the way, the hours back are the hours out, and no time is charged twice.", async () => {
  const { id, say, here, places } = await table();
  model.script([reply({ calls: [ride(null)] }), reply({ text: "The coach rolls out of the yard." })]);
  await say("We take the coach.");
  const out = getClock(id).instant;
  model.script([reply({ calls: [ride(null, { reason: "back to The Salted Keel" })] }), reply({ calls: [move({ name: INN, layoutDescription: "" })] }), reply({ text: "The yard again, and the same dog asleep in it." })]);
  await say("We turn round.");
  assert.equal(here(), INN);
  assert.ok(!places().includes(ROAD));
  const back = getClock(id).instant - out;
  assert.ok(back >= 240 && back < 270, `${back} minutes`);
  // And with no travel, the move itself takes the hours they had come.
  model.script([reply({ calls: [ride(null)] }), reply({ text: "Out through the gate once more." })]);
  await say("We set out again.");
  const again = getClock(id).instant;
  model.script([reply({ calls: [move({ name: INN, layoutDescription: "" })] }), reply({ text: "And home, for the second time." })]);
  await say("No. Home.");
  assert.ok(getClock(id).instant - again >= 240, `${getClock(id).instant - again} minutes`);
});

await test("On a way gone before, a move past the half of it charges only what was left.", async () => {
  const { id, say, here } = await table();
  model.script([reply({ calls: [ride(null, { hours: 7 }), move({ name: "Millbrook" })] }), reply({ text: "Millbrook by dusk." })]);
  await say("We take the coach to Millbrook.");
  setClockInstant(id, (Math.floor(getClock(id).instant / 1440) + 1) * 1440 + 9 * 60);
  model.script([reply({ calls: [ride(null, { reason: "west on the mail coach" })] }), reply({ text: "West again." })]);
  await say("We take the coach home.");
  assert.equal(here(), ROAD);
  const before = getClock(id).instant;
  model.script([reply({ calls: [move({ name: INN, layoutDescription: "" })] }), reply({ text: "The Keel's lamp is lit." })]);
  await say("We ride on home.");
  const took = getClock(id).instant - before;
  assert.ok(took >= 180 && took < 220, `${took} minutes: three of the seven hours were left`);
});

await test("What they ride may have a name of its own: a coach the storyteller names goes along, and a ship they board is not left at sea.", async () => {
  const { id, say, here, places, place } = await table();
  model.script([reply({ calls: [ride(null)] }), reply({ text: "The coach rolls out of the yard." })]);
  await say("We take the coach.");
  model.script([reply({ calls: [move({ name: "The Mail Coach", aboard: true })] }), reply({ text: "Inside, it smells of wet wool." })]);
  await say("I look around inside.");
  assert.equal(here(), "The Mail Coach");
  assert.ok(!places().includes(ROAD));
  assert.match(wayLines(id, place("The Mail Coach").id).join("\n"), /under way aboard the carriage: 4 hours/);
  model.script([reply({ calls: [move({ name: "Millbrook" })] }), reply({ text: "Millbrook, at last." })]);
  await say("We get down.");
  assert.ok(places().includes("The Mail Coach"));
  assert.equal(minutesFromHere(id, place("Millbrook").id).get(place(INN).id), 240);
  const sea = await table();
  model.script([reply({ calls: [move({ name: "The Gull", scene: "ship" })] }), reply({ text: "The planks give under your boots." })]);
  await sea.say("We go aboard.");
  model.script([reply({ calls: [call("travel", { hours: 8, aboard: "sailing ship", reason: "south" })] }), reply({ text: "The coast sinks behind you." })]);
  await sea.say("We sail.");
  assert.equal(sea.here(), "The Gull");
});

await test("A coach boarded as a place of its own is the road they are on, whether or not the travel says what they ride.", async () => {
  const { id, mira, bram, say, here, away, places, place } = await table();
  model.script([reply({ calls: [move({ name: "Millbrook Mail Coach", scene: "carriage", aboard: true, characterIds: [mira.id] })] }), reply({ text: "You climb up. Bram stays at the bar." }), reply({ text: "The bar is quiet." })]);
  await say("I take the mail coach. Bram stays.");
  model.script([reply({ calls: [call("travel", { hours: 6, pace: "normal", reason: "Mira rides the mail coach east toward Millbrook" })] }), reply({ text: "The afternoon goes by." })]);
  await say("I ride on.");
  assert.equal(here(), "Millbrook Mail Coach");
  assert.ok(!places().includes(ROAD), places().join(", "));
  assert.deepEqual(away(), [[INN, [bram.id]]]);
  assert.match(wayLines(id, place("Millbrook Mail Coach").id).join("\n"), /under way aboard the carriage: 6 hours and 18 miles out of The Salted Keel, which lies west/);
  assert.equal(minutesFromHere(id, place("Millbrook Mail Coach").id).get(place(INN).id), 360);
  // Hours inside a coach are no march: the evening's ride is not refused as
  // a forced one.
  model.script([reply({ calls: [call("travel", { miles: 18, pace: "normal", reason: "the last stretch" })] }), reply({ text: "Dusk, and the lanterns lit." })]);
  await say("I stay aboard.");
  assert.doesNotMatch(state(), /forced march: the travellers/);
  model.script([reply({ calls: [move({ name: "Millbrook" })] }), reply({ text: "Millbrook, at last." })]);
  await say("I get down.");
  assert.deepEqual(away(), [[INN, [bram.id]]]);
  const from = minutesFromHere(id, place("Millbrook").id);
  assert.equal(from.get(place(INN).id), 720);
  assert.ok(!from.get(place("Millbrook Mail Coach").id), "the coach stands in the yard");
});

await test("Boarded and off in one reply, the hours are the ride's; a moored ship stays where she lies, and an inn called the Coach House goes nowhere.", async () => {
  const coach = await table();
  model.script([reply({ calls: [move({ name: "The Mail Coach", scene: "carriage" }), ride(null)] }), reply({ text: "Off it goes." })]);
  await coach.say("We take the coach.");
  assert.equal(coach.here(), "The Mail Coach");
  assert.match(wayLines(coach.id, coach.place("The Mail Coach").id).join("\n"), /4 hours and \d+ miles out of The Salted Keel/);
  const sea = await table();
  model.script([reply({ calls: [move({ name: "The Gull", scene: "ship" })] }), reply({ text: "The planks give under your boots." })]);
  await sea.say("We look her over.");
  model.script([reply({ calls: [call("travel", { hours: 6, reason: "inland on foot" })] }), reply({ text: "Six hours of white road." })]);
  await sea.say("We walk inland.");
  assert.equal(sea.here(), ROAD);
  const inn = await table();
  model.script([reply({ calls: [move({ name: "The Coach House" })] }), reply({ text: "A low door." })]);
  await inn.say("We go in.");
  model.script([reply({ calls: [ride(null)] }), reply({ text: "The coach rolls out." })]);
  await inn.say("We take the coach.");
  assert.deepEqual(getClock(inn.id).roads?.filter((road) => road.placeId === inn.place("The Coach House").id) ?? [], []);
});

await test("The town they reach is no part of the road, the companion on the next seat gets down too, and nobody is settled on a road.", async () => {
  const { id, mira, bram, say, here, away, places, world } = await table();
  const toll = world.addHero({ name: "Toll", class: "fighter", level: 2 });
  getDatabase().prepare("UPDATE character_sheets SET is_companion = 1, companion_kind = 'party' WHERE id = ?").run(toll.id);
  model.script([reply({ calls: [ride([mira.id, toll.id])] }), reply({ text: "The coach rolls out. Bram stays at the bar." })]);
  await say("Toll and I take the coach.");
  assert.equal(here(), ROAD);
  model.script([
    reply({ calls: [call("generate_settlement", { size: "town", terrain: "river" })] }),
    reply({ calls: [move({ name: "Millbrook", scene: "town", partOf: ROAD, characterIds: [mira.id] })] }),
    reply({ text: "Millbrook, at last." }),
  ]);
  await say("We get down in Millbrook.");
  assert.match(state(-2), /nobody lives there\. Nothing was recorded/);
  assert.equal(here(), "Millbrook");
  assert.ok(!places().includes(ROAD), places().join(", "));
  assert.deepEqual(away(), [[INN, [bram.id]]], "Toll is with her");
  void id;
});

await test("Whoever rides after the others is there when the hours of the way have passed, and not in the minute they say so.", async () => {
  const behind = async () => {
    const made = await table();
    model.script([reply({ calls: [ride([made.mira.id], { hours: 6 }), move({ name: "Millbrook", characterIds: [made.mira.id] })] }), reply({ text: "Millbrook by dusk. Bram stayed." })]);
    await made.say("I take the coach to Millbrook.");
    assert.deepEqual(made.away(), [[INN, [made.bram.id]]]);
    return { ...made, out: getClock(made.id).instant };
  };
  // By his own words, before the turn.
  const words = await behind();
  model.script([reply({ text: "Bram comes in out of the dark, dusty to the knees." })]);
  await words.say("I hire a horse and ride to Millbrook.", words.bram);
  assert.deepEqual(words.away(), []);
  const took = getClock(words.id).instant - words.out;
  assert.ok(took >= 360 && took < 400, `${took} minutes`);
  assert.ok(listRecentMessages(words.id, 8).some((message) => /^6 hours pass: The way to Millbrook\. It is now /.test(message.content)));
  // By the storyteller's move.
  const told = await behind();
  model.script([reply({ calls: [move({ name: "Millbrook", layoutDescription: "", characterIds: [told.mira.id, told.bram.id] })] }), reply({ text: "And there is Bram, in the door." })]);
  await told.say("I wait for Bram.");
  assert.deepEqual(told.away(), []);
  assert.match(state(), /had about 6 hours to come/);
  const waited = getClock(told.id).instant - told.out;
  assert.ok(waited >= 360 && waited < 400, `${waited} minutes`);
  // What has passed since he was left is the ride already.
  const late = await behind();
  setClockInstant(late.id, late.out + 12 * 60);
  model.script([reply({ text: "Bram is at the next table." })]);
  await late.say("I ride to Millbrook after them.", late.bram);
  assert.deepEqual(late.away(), []);
  assert.ok(getClock(late.id).instant - late.out < 12 * 60 + 30);
  // With nights on the way, his journey is played.
  const far = await behind();
  setWays(far.id, getClock(far.id).ways.map((way) => ({ ...way, minutes: 4 * 1440 })));
  model.script([reply({ text: "The road runs on ahead of you." })]);
  await far.say("I ride to Millbrook after them.", far.bram);
  assert.equal(far.here(), INN);
  assert.ok(getClock(far.id).instant - far.out < 60);
});

await test("A coach told as a place a day out is a day's ride behind too, for the friend who stayed.", async () => {
  const { id, mira, bram, say, here, away } = await table();
  model.script([reply({ calls: [move({ name: "The Millbrook Road", scene: "road", direction: "east", distance: "a day", characterIds: [mira.id] })] }), reply({ text: "The coach rolls out of the yard, and Bram stays." })]);
  await say("I take the mail coach to Millbrook.");
  assert.deepEqual(away(), [[INN, [bram.id]]]);
  assert.match(wayLines(id, getCurrentLocation(id).id).join(" "), /The Salted Keel lies west, 8 hours away/);
  model.script([reply({ calls: [move({ name: "Millbrook", scene: "town" })] }), reply({ text: "Millbrook, at last." })]);
  await say("I stay aboard and get down in Millbrook.");
  // He is at the inn that evening still, so the day was no ride of his.
  model.script([reply({ text: "The ostler shakes his head." })]);
  await say("I ask the ostler who else left this morning.", bram);
  model.script([reply({ text: "The landlady wipes her hands." })]);
  await say("I ask the landlady for a room.");
  const out = getClock(id).instant;
  model.script([reply({ text: "Bram comes in out of the dark, dusty to the knees." })]);
  await say("I hire a horse and ride to Millbrook.", bram);
  assert.equal(here(), "Millbrook");
  assert.deepEqual(away(), []);
  const took = getClock(id).instant - out;
  assert.ok(took >= 480 && took < 560, `${took} minutes`);
});

await test("A coach is no ship: a travel that gives the town they leave as the other land is a ride all the same.", async () => {
  for (const realm of [INN, "The Eastmark"]) {
    const { id, mira, bram, say, here, away } = await table();
    model.script([reply({ calls: [ride([mira.id], { to: "Millbrook", realm })] }), reply({ text: "The coach rolls out of the yard, and Bram stays." })]);
    await say("I take the mail coach to Millbrook.");
    assert.equal(getClock(id).journey ?? null, null, realm);
    assert.equal(listRealms(id).length, 1, realm);
    assert.equal(here(), ROAD);
    assert.deepEqual(away(), [[INN, [bram.id]]]);
  }
});

await test("A friend who stays on the quay is not landed across the sea with those who sailed.", async () => {
  const sail = (made, more) => call("travel", { to: "Vey Harbor", realm: "The Isle of Vey", aboard: "sailing ship", reason: "over the sea", characterIds: [made.mira.id], ...more });
  const made = await table();
  made.world.patch(made.mira.id, { gold: 500 });
  model.script([reply({ calls: [sail(made, { days: 2 })] }), reply({ text: "The harbour drops away behind the ship. Bram waves from the quay." })]);
  await made.say("I take ship for the Isle of Vey.");
  assert.ok(getClock(made.id).journey?.milesLeft > 0);
  assert.equal(made.here(), "The Open Water");
  assert.deepEqual(made.away(), [[INN, [made.bram.id]]]);
  model.script([reply({ calls: [sail(made, { characterIds: undefined })] }), reply({ text: "Land, at last." })]);
  await made.say("We sail on.");
  assert.equal(made.here(), "Vey Harbor");
  assert.deepEqual(made.away(), [[INN, [made.bram.id]]]);
  assert.ok(!made.places().includes("The Open Water"), made.places().join(", "));
  // Nor does he cross the sea on a word, his own or the storyteller's.
  model.script([reply({ calls: [move({ name: "Vey Harbor", layoutDescription: "", characterIds: [made.mira.id, made.bram.id] })] }), reply({ text: "The harbour is busy." })]);
  await made.say("I look for Bram.");
  assert.match(state(), /in another land, a crossing away, so they cannot be here yet/);
  assert.deepEqual(made.away(), [[INN, [made.bram.id]]]);
  model.script([reply({ text: "The quay is empty at this hour." })]);
  await made.say("I go to Vey Harbor to join Mira.", made.bram);
  assert.equal(made.here(), INN, "his own way there is played");
  // The whole way in one call.
  const once = await table();
  once.world.patch(once.mira.id, { gold: 500 });
  model.script([reply({ calls: [sail(once, {})] }), reply({ text: "Land, at last." })]);
  await once.say("I take ship for the Isle of Vey.");
  assert.equal(once.here(), "Vey Harbor");
  assert.deepEqual(once.away(), [[INN, [once.bram.id]]]);
});

await test("An agent program's passage puts them on the road, and a person at the console is left to say where the party is.", async () => {
  const { world, mira, bram, id, here, away } = await table();
  const ai = await aiEngine(world);
  const set = await ai.invoke("travel", { hours: 4, aboard: "carriage", characterIds: [mira.id] });
  assert.equal(set.ok, true, set.error);
  assert.equal(here(), INN, "nothing moves before the passage is told");
  assert.ok(takeToTheRoad(world.campaign()));
  assert.equal(here(), ROAD);
  assert.deepEqual(away(), [[INN, [bram.id]]]);
  const person = await table();
  await person.world.invoke("travel", { hours: 4, characterIds: [person.mira.id] });
  assert.equal(takeToTheRoad(person.world.campaign()), null);
  void [id, agentTurnFor];
});

await test("At a German table the road has a German name, and a voyage is on the water.", async () => {
  const { say, here, place } = await table({ tableLanguage: "german" });
  model.script([reply({ calls: [ride(null, { aboard: "sailing ship", hours: 8, reason: "nach Osten" })] }), reply({ text: "Die Küste sinkt hinter euch ins Meer." })]);
  await say("Wir segeln nach Osten.");
  assert.equal(here(), "Das offene Wasser");
  assert.equal(place("Das offene Wasser").ambience?.bed, "ship");
});

model.close();
finish();
