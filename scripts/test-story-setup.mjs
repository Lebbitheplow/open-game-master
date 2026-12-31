// AI Story Setup and an imported Workshop Storyboard (issue 249). The setup
// pass ran at the start of an AI campaign whatever prep the table brought in,
// and wrote an opening scene and an outline that never read the imported
// arc; nothing warned the creator. Now: the wizard and the lobby say so with
// a way to turn the setting off, the lobby knows when an arc is waiting
// (prepArc, to whoever steers only), the import picker knows when a board
// will write one (boardArc), and the pass itself is handed the arc.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { fakeModel, reply } from "./lib/enforce-narrator.mjs";
const { storySetupWillRun, storySetupWarning, storySetupWarningComing } = await import(
  "../src/lib/dm/story-setup-logic.ts"
);
const { translate } = await import("../src/lib/messages-logic.ts");
// The warnings' words come from the dictionaries; this suite reads the English ones.
const en = (key, vars) => translate("en", key, vars);

const { test, finish } = suite("test-story-setup");

// The story chosen before the setup pass writes it out, at a
// table that brought no arc (story-pitch.ts): what
// follows the mark is kept.
const STORY = "Ansel Birch, the sexton, sells the bell metal a pound at a time to pay his brother's keep. ".repeat(5).trim();
const PITCH = `Three pitches.\n\n===\n${STORY}`;

await test("The warning is for a one-time pass still to run, at a table the AI narrates.", () => {
  const base = { status: "lobby", dmMode: "ai", aiStorySetup: true, outlineWritten: false };
  assert.equal(storySetupWillRun(base), true);
  assert.equal(storySetupWillRun({ ...base, dmMode: "assisted" }), true, "an assisted table runs the pass too");
  assert.equal(storySetupWillRun({ ...base, dmMode: "human" }), false, "a human DM's table runs none");
  assert.equal(storySetupWillRun({ ...base, aiStorySetup: false }), false);
  assert.equal(storySetupWillRun({ ...base, outlineWritten: true }), false, "the pass already ran");
  assert.equal(storySetupWillRun({ ...base, status: "active" }), false, "an import after the start");
  for (const text of [storySetupWarning(en), storySetupWarningComing(en)]) {
    assert.match(text, /Turn it off/);
    assert.match(text, /the AI still narrates/);
    assert.ok(!text.includes("—"), "no em dash");
  }
});

const world = await openWorld({ status: "lobby" });
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { insertBeat } = await import("../src/lib/db/workshop-beats.ts");
const { checkBeat } = await import("../src/lib/workshop/board.ts");
const { runContentImport, boardWritesArc } = await import("../src/lib/db/content-import.ts");
const { listImportSourcesForUser } = await import("../src/lib/db/import-sources.ts");
const campaigns = await import("../src/lib/db/campaigns.ts");

const workshop = createWorkshop(world.owner.id, { title: "The Drowned Mill" });
for (const [kind, title, body] of [
  ["backstory", "The flood", "The river took the lower village."],
  ["setting", "The mill", "Half-drowned and still turning."],
  ["hook", "A missing daughter", "The miller's girl went to the mill and did not come back."],
  ["event", "The wheel stops", "Something is jamming it."],
  ["npc_moment", "Marla confesses", "The miller's wife tells what she saw."],
  ["event", "The wheelhouse opens", "The girl is found under the wheel."],
  ["encounter", "Wolves in the yard", "Three of them, hungry."],
]) {
  insertBeat(workshop.id, checkBeat({ kind, title, body }).beat);
}

await test("The import picker knows which sources' boards write an arc.", () => {
  assert.equal(boardWritesArc(workshop.id), true);
  const empty = createWorkshop(world.owner.id, { title: "Nothing yet" });
  assert.equal(boardWritesArc(empty.id), false);
  const listed = listImportSourcesForUser(world.owner.id);
  assert.equal(listed.find((source) => source.id === workshop.id)?.boardArc, true);
  assert.equal(listed.find((source) => source.id === empty.id)?.boardArc, false);
});

const campaignRoute = await world.route("campaigns/[campaignId]");
const settingsRoute = await world.route("campaigns/[campaignId]/settings");
const get = async (user) => {
  world.signIn(user);
  const response = await campaignRoute.GET(new Request("http://test/"), { params: Promise.resolve({ campaignId: world.campaignId }) });
  return response.json();
};

await test("Before the import the lobby has no arc waiting; after it, the lead is told and a player is not.", async () => {
  assert.equal((await get(world.owner)).prepArc, false);
  const outcome = runContentImport({ sourceId: workshop.id, campaignId: world.campaignId, selection: ["storyboard"], houseRulesMode: "replace" });
  assert.ok(!("error" in outcome), outcome.error);
  assert.ok(campaigns.getCampaignById(world.campaignId).storyArc, "the board wrote no arc");
  assert.equal((await get(world.owner)).prepArc, true);
  const player = world.addUser("player");
  campaigns.joinByInviteCode(player.id, world.campaign().inviteCode);
  const seen = await get(player);
  assert.equal(seen.prepArc, false, "a player is not the one to decide");
  assert.equal(seen.campaign.storyArc, undefined, "the arc never leaves the server");
});

await test("The setup pass is handed the imported arc to build on.", async () => {
  const { runStorySetup } = await import("../src/lib/dm/setup.ts");
  const model = await fakeModel();
  model.pointAt(world);
  model.script([reply({ text: '{"premise":"The mill has gone silent.","openingScene":"The flooded lane to the mill.","secretOutline":"1. The girl is in the wheelhouse."}' })]);
  await runStorySetup(world.campaignId);
  const sent = model.requests[0].messages;
  assert.match(sent[0].content, /prepared a story arc/);
  assert.match(sent[1].content, /build on it, do not replace it/);
  assert.match(sent[1].content, /The wheel stops|Marla confesses|The wheelhouse opens/);
  const after = campaigns.getCampaignById(world.campaignId);
  assert.ok(after.storyArc, "the arc was overwritten");
  assert.equal(after.dmOutline, "1. The girl is in the wheelhouse.");
  assert.equal((await get(world.owner)).prepArc, false, "once the pass has run there is nothing to warn about");
  model.close();
});

// Issue 1319: a premise that started the party before a workshop got an
// opening scene inside it from this pass, and the opening was told in there.
await test("A premise the table wrote holds the opening scene to where it starts the party; with none, the pass is free to place it.", async () => {
  const { runStorySetup } = await import("../src/lib/dm/setup.ts");
  for (const description of ["Die Gruppe beginnt vor der Werkstatt im alten Leuchthaus bei Hüter Malko.", ""]) {
    const table = await openWorld({ status: "lobby", campaign: { description } });
    const model = await fakeModel();
    model.pointAt(table);
    model.script([reply({ text: PITCH }), reply({ text: '{"premise":"A lighthouse has gone dark.","openingScene":"Before the workshop door.","secretOutline":"1. The lens is cracked."}' })]);
    await runStorySetup(table.campaignId);
    const [system, user] = model.requests[1].messages;
    assert.ok(user.content.includes(STORY), "the pass was not told the story");
    assert.match(system.content, /The story is settled and you are given it/);
    assert.match(system.content, /any person the heroes have yet to find stay out of both/, "the premise the players read may tell the secret");
    if (description) {
      assert.match(system.content, /premise notes say where the party begins, openingScene puts them at exactly that spot/);
      assert.match(user.content, /Table's own premise notes: Die Gruppe beginnt vor der Werkstatt/);
      assert.equal(campaigns.getCampaignById(table.campaignId).description, description, "the table's premise was replaced");
    } else {
      assert.doesNotMatch(system.content, /premise notes say where the party begins/, "a rule about a premise nobody wrote");
    }
    assert.equal(campaigns.getCampaignById(table.campaignId).scene, "Before the workshop door.");
    model.close();
    table.close();
  }
});

await test("Turning the setting off from the warning saves it, and the start runs no setup pass.", async () => {
  const fresh = await openWorld({ status: "lobby" });
  runContentImport({ sourceId: workshop.id, campaignId: fresh.campaignId, selection: ["storyboard"], houseRulesMode: "replace" });
  fresh.signIn(fresh.owner);
  const response = await settingsRoute.PATCH(
    new Request("http://test/", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ aiStorySetup: false }) }),
    { params: Promise.resolve({ campaignId: fresh.campaignId }) },
  );
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
  const saved = campaigns.getCampaignById(fresh.campaignId);
  assert.equal(saved.gameSettings.aiStorySetup, false);
  assert.equal(saved.gameSettings.dmMode, "ai", "AI narration stays on");
  const { runStorySetup } = await import("../src/lib/dm/setup.ts");
  const model = await fakeModel();
  model.pointAt(fresh);
  await runStorySetup(fresh.campaignId);
  assert.equal(model.requests.length, 0, "the pass called the model with the setting off");
  assert.equal(campaigns.getCampaignById(fresh.campaignId).dmOutline, "");
  assert.ok(campaigns.getCampaignById(fresh.campaignId).storyArc, "the imported arc stays for the DM");
  model.close();
  fresh.close();
});

// Issue 1318: a table whose premise names where the party starts and the job
// they are given there keeps both. The pass was handed the premise as notes
// only, and an outline that opened elsewhere led the arc planner, which keeps
// to the outline, away from the job the table wrote.
await test("The setup pass keeps the start and the first job a premise names.", async () => {
  const { runStorySetup } = await import("../src/lib/dm/setup.ts");
  const premise = "Die Gruppe startet im Rathaus bei Ratsdienerin Eske. Der Auftrag lautet: Die Uhrzeit der Ratssitzung vom Aushang im Lesesaal ablesen, sie bei Schreiber Tom bestätigen lassen und Eske melden.";
  const written = await openWorld({ status: "lobby", campaign: { description: premise } });
  const blank = await openWorld({ status: "lobby" });
  const model = await fakeModel();
  const sent = [];
  for (const table of [written, blank]) {
    model.pointAt(table);
    model.script([reply({ text: PITCH }), reply({ text: '{"premise":"Ein Auftrag im Rathaus.","openingScene":"Das Rathaus.","secretOutline":"1. Die Uhrzeit am Aushang."}' })]);
    await runStorySetup(table.campaignId);
    sent.push(model.requests.at(-1).messages);
  }
  const [toWritten, toBlank] = sent;
  assert.match(toWritten[0].content, /When the table's premise notes say where the story starts or name the party's first job, keep both as written: the opening scene is that place, and the secret outline's first beat is that job\./);
  assert.ok(toWritten[1].content.includes(`Table's own premise notes: ${premise}`));
  assert.doesNotMatch(toBlank[0].content, /premise notes say where the story starts/, "a table with no premise has nothing to keep");
  assert.equal(campaigns.getCampaignById(written.campaignId).description, premise, "the table's premise is never rewritten");
  model.close();
  written.close();
  blank.close();
});

// Live table of 2026-12-12: a premise set "in autumn" with an opening scene
// "as the moon rises" met a clock that read spring, eight in the morning, and
// no place on the map. The narrator told a moonlit autumn night under GAME
// STATE's "It is daylight", and with nowhere to stand no arrival was checked.
await test("The opening scene's season, time of day and spot are laid on the clock and the map before the first narration.", async () => {
  const { runStorySetup } = await import("../src/lib/dm/setup.ts");
  const { getClock, setClockInstant } = await import("../src/lib/db/clock.ts");
  const { breakDown, seasonOf, defaultClock } = await import("../src/lib/dm/calendar.ts");
  const { skyMomentOf, sunLight } = await import("../src/lib/dm/sun-logic.ts");
  const { getCurrentLocation, listLocations } = await import("../src/lib/db/locations.ts");
  const setup = (fields) =>
    reply({ text: JSON.stringify({ premise: "The miller is missing.", openingScene: "The edge of the village, beside the old mill, as the moon rises.", secretOutline: "1. The wheel turns at night.", ...fields }) });
  const table = await openWorld({ status: "lobby", campaign: { description: "The miller of Harrow Ford has not been seen in three days.", theme: "a river village in autumn" } });
  const model = await fakeModel();
  model.pointAt(table);
  model.script([reply({ text: PITCH }), setup({ startPlace: "The Old Mill Gate", season: "Autumn", timeOfDay: "night" })]);
  await runStorySetup(table.campaignId);
  assert.match(model.requests[1].messages[0].content, /"startPlace": string, "season": .*"timeOfDay": /, "the pass is asked when and where it opens");
  const clock = getClock(table.campaignId);
  const date = breakDown(clock.calendar, clock.instant);
  assert.equal(seasonOf(clock.calendar, date.month), "autumn");
  assert.equal(date.day, 1);
  assert.equal(sunLight(skyMomentOf(clock)), "dark", "the moon is up");
  assert.equal(getCurrentLocation(table.campaignId)?.name, "The Old Mill Gate");
  assert.equal(campaigns.getCampaignById(table.campaignId).scene, "The edge of the village, beside the old mill, as the moon rises.", "the scene's sentence is still the current scene");
  model.close();
  table.close();

  // A reply that says neither, or says them in words that are not on the
  // list, leaves the clock where it was; a sentence is no place name.
  const plain = await openWorld({ status: "lobby" });
  const second = await fakeModel();
  second.pointAt(plain);
  second.script([reply({ text: PITCH }), setup({ startPlace: "The party stands at the edge of the village. They look at the mill.", season: "the rainy months", timeOfDay: "" })]);
  await runStorySetup(plain.campaignId);
  assert.equal(getClock(plain.campaignId).instant, defaultClock().instant);
  assert.equal(listLocations(plain.campaignId).length, 0);
  second.close();
  plain.close();

  // A table that set its own date before the start keeps it.
  const dated = await openWorld({ status: "lobby" });
  const own = setClockInstant(dated.campaignId, defaultClock().instant + 3 * 24 * 60).instant;
  const third = await fakeModel();
  third.pointAt(dated);
  third.script([reply({ text: PITCH }), setup({ startPlace: "Harrow Ford", season: "winter", timeOfDay: "dusk" })]);
  await runStorySetup(dated.campaignId);
  assert.equal(getClock(dated.campaignId).instant, own, "a clock somebody set is not moved");
  assert.equal(getCurrentLocation(dated.campaignId)?.name, "Harrow Ford");
  third.close();
  dated.close();

  // The run of 2026-12-26 opened at "stone pier, Harrowmere": one place, in
  // lower case, with no town above it. The spot is stored with its town.
  const pier = await openWorld({ status: "lobby" });
  const fourth = await fakeModel();
  fourth.pointAt(pier);
  fourth.script([reply({ text: PITCH }), setup({ startPlace: "stone pier, Harrowmere", season: "autumn", timeOfDay: "evening" })]);
  await runStorySetup(pier.campaignId);
  assert.match(fourth.requests[1].messages[0].content, /"startTown": string/, "the pass is asked which town the spot lies in");
  assert.deepEqual([getCurrentLocation(pier.campaignId)?.name, getCurrentLocation(pier.campaignId)?.parentName], ["Stone pier", "Harrowmere"]);
  const town = listLocations(pier.campaignId).find((place) => place.name === "Harrowmere");
  assert.deepEqual([town?.visited, town?.isCurrent, town?.parentName ?? null], [false, false, null], "the town is a place of its own, and the party stands in a part of it");
  fourth.close();
  pier.close();

  const wharf = await openWorld({ status: "lobby" });
  const fifth = await fakeModel();
  fifth.pointAt(wharf);
  fifth.script([reply({ text: PITCH }), setup({ startPlace: "Harrowmere wharf", startTown: "Harrowmere", season: "", timeOfDay: "" })]);
  await runStorySetup(wharf.campaignId);
  assert.deepEqual([getCurrentLocation(wharf.campaignId)?.name, getCurrentLocation(wharf.campaignId)?.parentName], ["Harrowmere wharf", "Harrowmere"]);
  fifth.close();
  wharf.close();
});

await test("The opening's words are read loosely and its hours fall in the part of the day they name.", async () => {
  const { openingInstant, openingPlace, openingSeason, openingTime } = await import("../src/lib/dm/opening-logic.ts");
  const { SEASONS_CALENDAR, DAYCOUNT_CALENDAR, breakDown, dayPart, seasonOf, defaultClock } = await import("../src/lib/dm/calendar.ts");
  const { skyMomentAt, sunLight } = await import("../src/lib/dm/sun-logic.ts");
  assert.equal(openingSeason(" Fall "), "autumn");
  assert.equal(openingSeason("monsoon"), null);
  assert.equal(openingSeason(3), null);
  assert.equal(openingTime("Midnight"), "night");
  assert.equal(openingTime("sunset"), "dusk");
  assert.equal(openingTime(""), null);
  assert.equal(openingPlace("  The Old   Mill Gate. "), "The Old Mill Gate");
  assert.equal(openingPlace("x"), null);
  assert.equal(openingPlace("a".repeat(61)), null);
  const { openingSpot } = await import("../src/lib/dm/opening-logic.ts");
  assert.deepEqual(openingSpot("stone pier, Harrowmere", ""), { place: "Stone pier", town: "Harrowmere" });
  assert.deepEqual(openingSpot("stone pier, Harrowmere", "Harrowmere"), { place: "Stone pier", town: "Harrowmere" });
  assert.deepEqual(openingSpot("The Old Mill Gate", "Harrow Ford"), { place: "The Old Mill Gate", town: "Harrow Ford" });
  assert.deepEqual(openingSpot("The Old Mill Gate", undefined), { place: "The Old Mill Gate", town: null });
  // A town named as its own spot is a place of its own.
  assert.deepEqual(openingSpot("Harrow Ford", "harrow ford"), { place: "Harrow Ford", town: null });
  // A sentence is no town either.
  assert.deepEqual(openingSpot("The Old Mill Gate", "A village. It has a mill."), { place: "The Old Mill Gate", town: null });
  assert.equal(openingSpot("x", "Harrow Ford"), null);
  const start = defaultClock().instant;
  // The table's clock is in spring: up at six, down at seven. The hour is the
  // one the sun gives the word (dawn and dusk are its twilights), and the
  // clock's own word for that hour is the one people keep.
  for (const [time, light, part] of [["dawn", "dim", "before dawn"], ["morning", "bright", "morning"], ["midday", "bright", "midday"], ["afternoon", "bright", "afternoon"], ["dusk", "dim", "evening"], ["evening", "dark", "evening"], ["night", "dark", "night"]]) {
    const opened = openingInstant(SEASONS_CALENDAR, start, { season: null, time });
    assert.equal(sunLight(skyMomentAt(SEASONS_CALENDAR, opened)), light, time);
    assert.equal(dayPart(breakDown(SEASONS_CALENDAR, opened).hour), part, time);
  }
  for (const season of ["winter", "spring", "summer", "autumn"]) {
    const date = breakDown(SEASONS_CALENDAR, openingInstant(SEASONS_CALENDAR, start, { season, time: null }));
    assert.equal(seasonOf(SEASONS_CALENDAR, date.month), season);
    assert.equal(date.hour, 8, "the hour stands when no time is named");
    assert.equal(date.year, 1);
  }
  // The season it already is moves nothing, and a calendar with no seasons keeps its day.
  assert.equal(openingInstant(SEASONS_CALENDAR, start, { season: "spring", time: null }), start);
  assert.equal(openingInstant(DAYCOUNT_CALENDAR, 5 * 24 * 60, { season: "winter", time: null }), 5 * 24 * 60);
});

world.close();
finish();
