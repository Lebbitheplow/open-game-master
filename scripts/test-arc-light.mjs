// Light as the table tells it (arc run 2026-12-26, items #18 and #19).
//
// - A widow's lamp-lit house filed under the sound "town" was the night sky's
//   darkness, and a search of it failed with no dice in front of the table.
// - A torch in one hero's hand lit nobody else, and a Light cantrip cast out
//   of a fight was recorded nowhere.
// - The storyteller was told "It is daylight. Weather: ..." in a tunnel under
//   a lake.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";
import { fightDummies, packAnswers, wizard } from "./lib/enforce-spells.mjs";

const { offBoardLight, placeKindOf, skyOverPlace, skyWords } = await import("../src/lib/dm/notice-logic.ts");
const { lightOffers, rollerLight, skyOverParty } = await import("../src/lib/dm/place-light.ts");
const { advanceClock, getClock, setClockInstant } = await import("../src/lib/db/clock.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");

const { test, finish } = suite("test-arc-light");
await packAnswers();

const NIGHT = { hour: 23, sun: { sunrise: 7, sunset: 18 } };
const NOON = { hour: 12, sun: { sunrise: 7, sunset: 18 } };
// The run's own places, as the storyteller filed them.
const KELL = { scene: "town", name: "The blue-door house", description: "The lane's end, where the slate-roofed houses close around a single peeling blue door with a carved net nailed above the lintel." };
const MARKET = { scene: "market", name: "Harrowmere market row", description: "The lane's end opens onto a shingle harbour street lined with nets drying on every fence. Four shops stand along the row: a general provisions house, a smithy, an apothecary." };
const CUT = { scene: "dungeon", name: "The Cut Passage", description: "A narrow cut in the brickwork at the waterline opens into a low, vaulted passage of black brick." };
const DRY_ROOM = { scene: "dungeon", name: "Vesh's Dry Room", description: "A dry side-chamber cut into the brickwork above the waterline. A scholar's cell: straw bed, cold hearth." };

await test("a house filed under a settlement's sound is a lit room, not the night sky", () => {
  assert.equal(placeKindOf(KELL, "english"), "indoors");
  assert.equal(offBoardLight({ sky: NIGHT, place: KELL, language: "english" }), "bright");
});

await test("a street of that settlement stays outdoors, and is dim at night where the open country is dark", () => {
  assert.equal(placeKindOf(MARKET, "english"), "outdoors");
  assert.equal(offBoardLight({ sky: NIGHT, place: MARKET, language: "english" }), "dim");
  assert.equal(offBoardLight({ sky: NOON, place: MARKET, language: "english" }), "bright");
  assert.equal(offBoardLight({ sky: NIGHT, place: { scene: "forest", name: "The old road" }, language: "english" }), "dark");
  // A table in another language has only the sound to go by.
  assert.equal(placeKindOf(KELL, "german"), "outdoors");
  assert.equal(offBoardLight({ sky: NIGHT, place: KELL, language: "german" }), "dim");
});

await test("a dungeon is dark whatever its rooms are called, and an indoor place left to itself is unlit", () => {
  assert.equal(offBoardLight({ sky: NOON, place: DRY_ROOM, language: "english" }), "dark");
  assert.equal(offBoardLight({ sky: NOON, place: { scene: "temple", name: "The Drowned Chapel" }, language: "english" }), "dark");
  assert.equal(offBoardLight({ sky: NOON, place: { scene: "tavern", name: "The Gull", description: "An unlit common room, the hearth long cold." }, language: "english" }), "dark");
  assert.equal(offBoardLight({ sky: NIGHT, place: { scene: "tavern", name: "The Gull", description: "A crowded common room." }, language: "english" }), "bright");
});

await test("the sky line says where the party is: no daylight or weather under ground, both outside a roof", () => {
  const weather = "Weather: mild, a low grey overcast.";
  const tunnel = skyWords(skyOverPlace(CUT, "english"), "bright", weather);
  assert.doesNotMatch(tunnel, /daylight|Weather|overcast/, "a tunnel under the lake is told the sky");
  assert.match(tunnel, /^Underground: no sky and no weather reach here/);
  const room = skyWords(skyOverPlace(KELL, "english"), "dark", weather);
  assert.match(room, /^Indoors; outside it is dark\. Weather: mild/);
  assert.doesNotMatch(room, /The server enforces it/);
  const open = skyWords(skyOverPlace(MARKET, "english"), "bright", weather);
  assert.match(open, /^It is daylight\. Weather: mild, a low grey overcast\. The server enforces it/);
  assert.match(skyWords("underwater", "dim", weather), /^Underwater: no weather reaches here; above the water it is twilight\./);
  // Nothing recorded: the open sky, as before.
  assert.equal(skyWords(null, "dark", ""), "It is dark; light sources, darkvision and stealth apply.");
});

const world = await openWorld();
const model = await fakeModel();
await model.pointAt(world);
// A half-orc, as in the run: with darkvision she lights no torch for herself
// as time passes in the dark (carried-light-clock.ts), so hers is lit only
// when the story lights it.
const grusha = world.addHero({ name: "Grusha", class: "barbarian", race: "half-orc", equipment: [{ name: "Torch", qty: 2 }] });
const pip = world.addHero({ name: "Pip", class: "rogue" });
const ilvane = world.addHero(wizard(1, { name: "Ilvane" }));
const systemLines = () => listRecentMessages(world.campaignId, 60).filter((entry) => entry.authorType === "system").map((entry) => entry.content);
const light = (hero) => rollerLight(world.campaignId, world.sheet(hero.id));

await test("under ground the storyteller's state says so", async () => {
  const moved = await world.invoke("move_party", { name: "The Cut Passage", scene: "dungeon", visionClear: false, layoutDescription: CUT.description });
  assert.equal(moved.ok, true, moved.error);
  assert.equal(skyOverParty(world.campaignId), "underground");
  model.script([reply({ text: "The cut runs on into the dark, ankle-deep and still." })]);
  await model.turn(world, "Grusha wades in a few steps and listens.", grusha.id, grusha.userId);
  const prompt = JSON.stringify(model.requests.at(-1).messages);
  assert.match(prompt, /Date and time: [^"]*?Underground: no sky and no weather reach here/);
  assert.doesNotMatch(prompt, /It is daylight\./);
});

await test("off the board one hero's lit torch lights whoever stands with them", async () => {
  assert.equal(light(pip), "dark");
  assert.match(lightOffers(world.campaignId, world.sheet(pip.id)), /Grusha carries Torch, not lit: use_item \{"characterId":"[^"]+","item":"Torch"\} lights it/);
  const lit = await world.invoke("use_item", { characterId: grusha.id, item: "Torch" });
  assert.equal(lit.ok, true, lit.error);
  assert.equal(light(grusha), "bright");
  assert.equal(light(pip), "bright", "the rogue beside the torch still stands in darkness");
  const out = await world.invoke("use_item", { characterId: grusha.id, item: "Torch" });
  assert.equal(out.ok, true, out.error);
  assert.equal(light(pip), "dark");
});

await test("a Light cantrip cast out of a fight is kept for its hour and lights the group", async () => {
  if (!world.hasPack) {
    return;
  }
  // No torch about: time passing in a place dark all day lights one by
  // itself (carried-light-clock.ts), which is not what this is about.
  world.patch(grusha.id, { equipment: [] });
  const sheet = world.sheet(ilvane.id);
  world.patch(ilvane.id, { spellcasting: { ...sheet.spellcasting, cantrips: [...new Set([...(sheet.spellcasting.cantrips ?? []), "Light"])] } });
  assert.match(lightOffers(world.campaignId, world.sheet(pip.id)), /Ilvane knows Light: use_spell_slot \{"characterId":"[^"]+","spell":"Light"\} casts it/);
  const cast = await world.invoke("use_spell_slot", { characterId: ilvane.id, spell: "Light" });
  assert.equal(cast.ok, true, cast.error);
  assert.ok(world.sheet(ilvane.id).conditions.includes("shedding light"), "nothing records the Light cantrip");
  assert.equal(light(pip), "bright");
  advanceClock(world.campaignId, 30, "minutes");
  assert.equal(light(pip), "bright", "half its hour gone");
  advanceClock(world.campaignId, 31, "minutes");
  assert.equal(world.sheet(ilvane.id).conditions.includes("shedding light"), false);
  assert.equal(light(pip), "dark");
  assert.ok(systemLines().some((line) => /Ilvane is no longer shedding light/.test(line)));
});

// W9's hand-over: the board shows a hero's light only when the engine holds
// it, and in the run it held neither the torch nor the Light spell.
await test("a Light cantrip cast before a fight is on the caster's token when the board is laid", async () => {
  if (!world.hasPack) {
    return;
  }
  const cast = await world.invoke("use_spell_slot", { characterId: ilvane.id, spell: "Light" });
  assert.equal(cast.ok, true, cast.error);
  await fightDummies(world, 1);
  const { getActiveBattleMap } = await import("../src/lib/battlemap/view.ts");
  const { getTokenByRef } = await import("../src/lib/db/battle-maps.ts");
  const map = getActiveBattleMap(world.campaignId);
  if (map) {
    const token = getTokenByRef(map.id, ilvane.id);
    assert.ok(token, "the caster stands on the board");
    assert.equal(token.lightRadius, 4, "the board does not show the Light spell: 20 feet of bright light");
    assert.equal(token.lightDimRadius, 8);
  }
  await world.invoke("end_encounter", { outcome: "victory" });
  advanceClock(world.campaignId, 61, "minutes");
});

await test("a Light cantrip cast in a fight outlasts the board", async () => {
  if (!world.hasPack) {
    return;
  }
  await fightDummies(world, 1);
  const cast = await world.invoke("use_spell_slot", { characterId: ilvane.id, spell: "Light" });
  assert.equal(cast.ok, true, cast.error);
  await world.invoke("end_encounter", { outcome: "victory" });
  assert.ok(world.sheet(ilvane.id).conditions.includes("shedding light"), "the light went out with the fight");
  assert.equal(light(pip), "bright");
  advanceClock(world.campaignId, 61, "minutes");
});

// The run's turn 6174c3: a search refused for the dark, sent by sight (an
// automatic failure the table was shown), then sent with seenIn and rolled.
const search = (extra = {}) => call("request_roll", { kind: "skill_check", characterId: pip.id, skill: "investigation", difficulty: "easy", reason: "Searching the net-mender's bench", ...extra });

await test("a failure for the dark that the storyteller takes back is never shown to the table", async () => {
  setClockInstant(world.campaignId, getClock(world.campaignId).instant);
  model.script([
    reply({ calls: [search()] }),
    reply({ calls: [search({ by: "sight" })] }),
    reply({ calls: [search({ by: "sight", seenIn: "bright" })] }),
    reply({ text: "Pip turns the bench over by lamplight and finds the half-mended net." }),
  ]);
  await model.turn(world, "Pip looks at the net-mender's bench. (Investigation)", pip.id, pip.userId);
  assert.ok(!systemLines().some((line) => /Pip's Investigation check fails automatically/.test(line)), "the table reads a failure for the check that then rolled");
});

await test("a failure for the dark that stands is told when the turn ends", async () => {
  model.script([
    reply({ calls: [search({ by: "sight" })] }),
    reply({ text: "Pip's hands find the bench, and nothing on it that his eyes can pick out of the black." }),
  ]);
  await model.turn(world, "Pip looks over the bench again. (Investigation)", pip.id, pip.userId);
  assert.ok(systemLines().some((line) => /Pip's Investigation check fails automatically, with no dice to roll: darkness/.test(line)), "the failure that stood was never told");
});

await model.close?.();
world.close();
finish();
