// What a new story is drawn from before a model plans it (story-seed-logic.ts):
// the ingredients, the names a plan is offered, the worn names swapped out of
// a planner's reply, and the pitch the story is chosen in. Of 88 plans one
// local narrator wrote, 78 had something ancient sealed under something, and
// Maren and Aldric were in 54 each.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { fakeModel, reply } from "./lib/enforce-narrator.mjs";
const { drawSeed, seedLines, wrinkleLine, namePoolFor, offeredNames, withFreshNames, parsePitch, PITCH_SYSTEM } = await import("../src/lib/dm/story-seed-logic.ts");
const tables = await import("../src/lib/dm/story-seed-tables.ts");
const { mulberry32 } = await import("../src/lib/battlemap/generate.ts");

const { test, finish } = suite("test-story-seeds");
const old = tables.NAME_POOLS.old;

await test("The tables hold no line twice, no worn name, and more names than there are worn ones.", () => {
  for (const [name, list] of Object.entries({ TROUBLES: tables.TROUBLES, MOTIVES: tables.MOTIVES, TURNS: tables.TURNS, STAGES: tables.STAGES, PRICES: tables.PRICES, WRINKLES: tables.WRINKLES })) {
    assert.equal(new Set(list).size, list.length, `${name} repeats a line`);
    for (const line of list) {
      assert.doesNotMatch(line, /[.—]$|—/, `${name}: ${line}`);
      // The plot every model writes by itself is not one the server deals.
      assert.doesNotMatch(line, /ancient|sealed|cult\b|relic|ritual|awaken|\bgods?\b/, `${name}: ${line}`);
    }
  }
  for (const [family, pool] of Object.entries(tables.NAME_POOLS)) {
    for (const kind of Object.keys(pool)) {
      const worn = tables.WORN_NAMES[kind];
      assert.equal(new Set(pool[kind]).size, pool[kind].length, `${family}.${kind} repeats a name`);
      assert.ok(pool[kind].length > worn.length, `${family}.${kind} is shorter than its worn names`);
      assert.deepEqual(pool[kind].filter((name) => worn.includes(name)), [], `${family}.${kind} offers a worn name`);
    }
  }
});

await test("A draw is whole at both ends of the dice, and two tables seldom draw the same trouble.", () => {
  for (const edge of [0, 0.999999999, 1]) {
    const seed = drawSeed(() => edge);
    for (const line of [seed.trouble, seed.motive, seed.turn, seed.price, ...seed.stages]) {
      assert.ok(line, `nothing drawn at ${edge}`);
    }
    assert.notEqual(seed.stages[0], seed.stages[1], "one place twice");
    assert.doesNotMatch(seedLines(seed), /undefined/);
    assert.doesNotMatch(wrinkleLine(() => edge), /undefined/);
  }
  const rng = mulberry32(7);
  const drawn = Array.from({ length: 200 }, () => drawSeed(rng));
  assert.ok(drawn.every((seed) => seed.stages[0] !== seed.stages[1]));
  assert.ok(new Set(drawn.map((seed) => seed.trouble)).size > 25, "the draw keeps to a few troubles");
  assert.match(seedLines(drawn[0]), /drop any that fights what the table wrote/);
});

await test("Names are offered to an English table of a plain genre alone.", () => {
  assert.equal(namePoolFor({ genre: "high_fantasy", language: "english" }), old);
  assert.equal(namePoolFor({ genre: "horror", language: "english" }), tables.NAME_POOLS.town);
  assert.equal(namePoolFor({ genre: "cyberpunk", worldPack: "", language: "english" }), tables.NAME_POOLS.late);
  assert.equal(namePoolFor({ genre: "high_fantasy", language: "german" }), null, "English names at a German table");
  assert.equal(namePoolFor({ genre: "high_fantasy", worldPack: "bone_kingdoms", language: "english" }), null, "a world pack has names of its own");
  assert.equal(namePoolFor({ genre: "custom", language: "english" }), null, "and so has a world the table wrote");
});

await test("A worn name becomes one of the campaign's own, the same in every call, and nobody else's.", () => {
  const plan = '{"villain":"Maren Voss","cast":["Aldric the ferryman","Maren\'s brother Cael"],"place":"Thornhaven"}';
  const first = withFreshNames(plan, "", old, "camp-1");
  assert.doesNotMatch(first, /Maren|Voss|Aldric|Cael|Thornhaven/);
  assert.equal(withFreshNames(plan, "", old, "camp-1"), first);
  assert.notEqual(withFreshNames(plan, "", old, "camp-2"), first, "two campaigns share their names");
  JSON.parse(first);
  const [, given, family, brothers] = first.match(/"villain":"([^" ]+) ([^" ]+)".*,"([^" ]+)'s brother/);
  assert.equal(brothers, given, "one person came out as two");
  assert.ok(old.f.includes(given) && old.family.includes(family), `${given} ${family}`);
  // Every worn name to a name of its own, for any campaign.
  for (const id of ["a", "b", "c"]) {
    for (const kind of Object.keys(tables.WORN_NAMES)) {
      const fresh = tables.WORN_NAMES[kind].map((name) => withFreshNames(name, "", old, id));
      assert.equal(new Set(fresh).size, fresh.length, `${kind}: two worn names became one`);
      const offered = offeredNames(old, id, mulberry32(3));
      const said = [...offered.people.flatMap((name) => name.split(" ")), ...offered.places];
      assert.deepEqual(fresh.filter((name) => said.includes(name)), [], "a name offered is also a swap");
    }
  }
});

await test("A name the table or the story already holds stays, and a word is not a name.", () => {
  const stays = (text, given) => assert.equal(withFreshNames(text, given, old, "camp-1"), text);
  stays("Maren waits at the ford.", "Party:\n- Maren (she): level 1 human ranger");
  stays("The weather vane turns; vexed, she sings an aria.", "");
  stays("Vanessa and Marenka keep the Vossberg inn.", "");
  assert.equal(withFreshNames("Maren waits.", "", null, "camp-1"), "Maren waits.", "no pool, no change");
  // The fresh name is somebody's in the story already: the next one in line.
  const taken = withFreshNames("Maren", "", old, "camp-1");
  const next = withFreshNames("Maren", `${taken} is the miller.`, old, "camp-1");
  assert.ok(next !== taken && next !== "Maren", next);
});

await test("The pitch is what follows the last mark, and anything less is none.", () => {
  const story = "Hob sells the bell metal by the pound. ".repeat(12).trim();
  assert.equal(parsePitch(`One.\n\nTwo.\n\n===\n\n${story}`), story);
  assert.equal(parsePitch(`===\nOne\n======\n${story}`), story);
  assert.equal(parsePitch(story), null, "no mark");
  assert.equal(parsePitch("One.\n===\nThe second."), null, "too little to plan from");
  assert.ok(parsePitch(`===\n${"x".repeat(9_000)}`).length <= 3_000);
  assert.doesNotMatch(PITCH_SYSTEM, /—/);
});

const { generateStoryArc } = await import("../src/lib/dm/arc.ts");
const { setDmOutline } = await import("../src/lib/db/campaigns.ts");
const system = (request) => request.messages[0].content;
const user = (request) => request.messages[1].content;

await test("A campaign with no outline pitches its story before it is planned; one with an outline is planned from that.", async () => {
  const story = "Hob Tallow, bell-founder, whistles through a gap in his teeth and sells the bell metal by the pound. ".repeat(5).trim();
  const table = await openWorld({ status: "lobby", campaign: { description: "The bells of the valley have gone flat." }, gameSettings: { ttsEnabled: false, aiStorySetup: false } });
  table.addHero({ name: "Kara", class: "fighter", level: 1 });
  const model = await fakeModel();
  model.pointAt(table);
  model.script([reply({ text: `Three stories.\n===\n${story}` })]);
  await generateStoryArc(table.campaignId);
  assert.match(system(model.requests[0]), /First pitch three different stories/);
  assert.match(user(model.requests[0]), /The bells of the valley have gone flat/);
  assert.match(user(model.requests[0]), /Ingredients drawn by lot[^]*Names nobody in this world has used yet/);
  assert.match(system(model.requests[1]), /You plot the secret story saga/);
  assert.ok(user(model.requests[1]).includes(story), "the plan was not told the story");

  setDmOutline(table.campaignId, "1. The founder's shed is empty.");
  model.requests.length = 0;
  model.script([]);
  await generateStoryArc(table.campaignId);
  assert.match(system(model.requests[0]), /You plot the secret story saga/, "a story already outlined was pitched over");
  model.close();
  table.close();
});

await test("No planner's prompt carries a name it could copy into every plan.", async () => {
  const fs = await import("node:fs");
  for (const file of ["arc.ts", "main-quest.ts", "setup.ts"]) {
    const source = fs.readFileSync(new URL(`../src/lib/dm/${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /Osseth|Ashen Concord|undercroft|Drowned Road|Draconic tablet|reliquary/i, file);
  }
});

// A story told with nobody against the heroes left the planner no villain to
// name, asked again or not (a wedding plan of 2026-12-31).
await test("The pitch is asked for someone who works against the heroes.", () => {
  assert.match(PITCH_SYSTEM, /who is behind it: one person or group, .*what they do to stop the heroes/);
});

await finish();
