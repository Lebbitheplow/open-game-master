// An errand in the same town, a room of the same house and a doorway are one
// scene, and a real parting answers each line once (arc run 2026-12-28, #13
// and #77):
//   - the storyteller's move of some of the party to a place that is part of
//     where they are parts nobody, and says so in its answer;
//   - a person who picks who goes parts them whatever the place is, and
//     another town, a road or a dungeon's next hall parts them as before;
//   - what the reply that split the party already played out for those left
//     behind is not played again when the scene comes back to them.
import assert from "node:assert/strict";
import "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { aiEngine, call, fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-one-scene");
const { siteBond, sceneGoes, samePlaceBare } = await import("../src/lib/dm/same-site-logic.ts");
const { getParty } = await import("../src/lib/db/party.ts");
const { getCurrentLocation } = await import("../src/lib/db/locations.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { getSheetById } = await import("../src/lib/db/sheets.ts");
const model = await fakeModel();

const bond = (from, to, more = {}) => siteBond({ from: { partOf: "", ...from }, to: { partOf: "", ...to }, distance: null, places: [], stayersSaid: "", language: "english", ...more });

await test("where two places lie decides whether a move parts anybody", () => {
  // The run's three false splits.
  assert.equal(bond({ name: "Veydra outer market", partOf: "Veydra", scene: "market" }, { name: "The Dusk-Road Yard", partOf: "Veydra" }, { distance: "nearby" }), "beside");
  assert.equal(bond({ name: "The Third Lamp's Garrison Yard", partOf: "the third lamp", scene: "keep" }, { name: "The Eastern Quarters", partOf: "Tower of the Third Lamp" }), "beside");
  assert.equal(
    bond({ name: "The Third Lamp" }, { name: "The Glass-Plain East of the Third Lamp", scene: "desert" }, { stayersSaid: "I stay in the doorway behind them and keep the lamp lit." }),
    "beside",
  );
  // Inside, and out of it again.
  assert.equal(bond({ name: "Veydra" }, { name: "The Glasswright's Stall", partOf: "Veydra" }), "within");
  assert.equal(bond({ name: "The Cellar", partOf: "The Mill" }, { name: "The Mill" }), "around");
  // Real partings: a road, a day's ride, two villages of a region, two halls
  // of a dungeon, a way outside nobody stands in the door of.
  assert.equal(bond({ name: "Veydra" }, { name: "The Road to Veydra", scene: "plains" }, { stayersSaid: "I stay at the inn." }), null);
  assert.equal(bond({ name: "The Docks", partOf: "Veydra", scene: "harbour" }, { name: "The Saltworks", partOf: "Veydra" }, { distance: "a few hours" }), null);
  const mere = [{ name: "The Mere", partOf: "", scene: "swamp" }];
  assert.equal(bond({ name: "Low Ferry", partOf: "The Mere", scene: "town" }, { name: "High Ferry", partOf: "The Mere", scene: "town" }, { places: mere }), null);
  const towns = [{ name: "Low Ferry", partOf: "The Reach" }, { name: "The Tannery", partOf: "Low Ferry" }];
  assert.equal(bond({ name: "Low Ferry", partOf: "The Reach", scene: "town" }, { name: "High Ferry", partOf: "The Reach", scene: "town" }, { places: towns }), null);
  const vault = [{ name: "The Drowned Vault", partOf: "", scene: "dungeon" }];
  assert.equal(bond({ name: "East Hall", partOf: "The Drowned Vault", scene: "dungeon" }, { name: "West Hall", partOf: "The Drowned Vault", scene: "dungeon" }, { places: vault }), null);
  assert.equal(bond({ name: "The Docks" }, { name: "The Old Mill" }), null);
  // The same words in a longer name are never one place by themselves.
  assert.equal(samePlaceBare("The Salt-Market Apothecary", "Salt-Market Apothecary"), true);
  assert.equal(samePlaceBare("The Road to Veydra", "Veydra"), false);
  assert.equal(sceneGoes("beside", 3, 1), true);
  assert.equal(sceneGoes("beside", 1, 1), false);
  assert.equal(sceneGoes("within", 3, 1), false);
});

async function market() {
  const world = await openWorld({ gameSettings: { ttsEnabled: false } });
  model.pointAt(world);
  const [isk, ode, wren] = ["Isk", "Ode", "Wren"].map((name) => world.addHero({ name, class: "cleric", level: 3, maxHp: 30, gold: 50 }));
  const out = await world.invoke("move_party", { name: "Veydra outer market", partOf: "Veydra", scene: "market", layoutDescription: "Awnings and lamp oil.", visionClear: false });
  assert.equal(out.ok, true, out.error);
  const away = () => getParty(world.campaignId).away;
  const here = () => getCurrentLocation(world.campaignId)?.name;
  return { world, isk, ode, wren, away, here, ai: await aiEngine(world) };
}

await test("the storyteller's errand in the same town parts nobody, and a call still reaches everyone", async () => {
  const { isk, wren, away, here, ai } = await market();
  const errand = await ai.invoke("move_party", { name: "The Dusk-Road Yard", partOf: "Veydra", distance: "nearby", visionClear: false, characterIds: [isk.id] });
  assert.equal(errand.ok, true, errand.error);
  assert.deepEqual(away(), []);
  assert.equal(here(), "Veydra outer market", "one of three went: the scene stays with the two");
  assert.match(errand.result.note, /nobody has parted: the scene stays at Veydra outer market and holds both\. Tell Isk at The Dusk-Road Yard and Ode and Wren at Veydra outer market in this one reply/);
  const paid = await ai.invoke("modify_gold", { characterId: wren.id, coins: "-2 sp", reason: "The haggled price" });
  assert.equal(paid.ok, true, "Wren is in the scene");
});

await test("the greater number takes the scene along, with the last a step behind", async () => {
  const { isk, ode, away, here, ai } = await market();
  const errand = await ai.invoke("move_party", { name: "The Dusk-Road Yard", partOf: "Veydra", distance: "nearby", visionClear: false, characterIds: [isk.id, ode.id] });
  assert.equal(errand.ok, true, errand.error);
  assert.deepEqual(away(), []);
  assert.equal(here(), "The Dusk-Road Yard");
  assert.match(errand.result.note, /nobody has parted: the scene is there, with Wren only a few steps behind/);
});

await test("a person's own pick parts them in the same town, and another town parts them for the storyteller", async () => {
  const { world, isk, away } = await market();
  const picked = await world.invoke("move_party", { name: "The Dusk-Road Yard", partOf: "Veydra", distance: "nearby", visionClear: false, characterIds: [isk.id] });
  assert.equal(picked.ok, true, picked.error);
  assert.deepEqual(away().map((group) => group.place), ["Veydra outer market"]);
  const other = await market();
  const gone = await other.ai.invoke("move_party", { name: "The Second Lamp", distance: "a day", visionClear: false, characterIds: [other.isk.id] });
  assert.equal(gone.ok, true, gone.error);
  assert.deepEqual(other.away().map((group) => group.place), ["Veydra outer market"]);
});

await test("a line the splitting reply played out is not played again, and one it did not is", async () => {
  const { world, isk, ode, wren, away } = await market();
  world.say("player", "I pay the lampwright two silver for his trouble.", ode);
  world.say("player", "I ask the ferryman whether the river road is open.", wren);
  model.script([
    reply({ calls: [call("modify_gold", { characterId: ode.id, coins: "-2 sp", reason: "The lampwright's trouble" }), call("move_party", { name: "The Second Lamp", distance: "a day", visionClear: false, characterIds: [isk.id] })] }),
    reply({ text: "Ode counts two silver into the lampwright's palm. Isk rides out alone for the Second Lamp." }),
    reply({ text: "The ferryman spits: the river road is under water." }),
  ]);
  await model.turn(world, "I ride ahead to the Second Lamp alone.", isk.id, isk.userId);
  await settleQueue(world.campaignId);
  const second = model.requests.at(-1).messages.map((message) => (typeof message.content === "string" ? message.content : "")).join("\n");
  assert.match(second, /whether the river road is open/, "Wren's line is owed");
  assert.deepEqual(listRecentMessages(world.campaignId, 40).filter((message) => message.authorType === "dm").map((message) => message.content), [
    "Ode counts two silver into the lampwright's palm. Isk rides out alone for the Second Lamp.",
    "The ferryman spits: the river road is under water.",
  ]);
  const purse = getSheetById(ode.id);
  assert.equal(purse.gold * 100 + purse.copper, 50 * 100 - 20, "paid once");
  void away;
  // Nothing left unanswered behind it: no second turn at all.
  const quiet = await market();
  quiet.world.say("player", "I pay the lampwright two silver for his trouble.", quiet.ode);
  model.script([
    reply({ calls: [call("modify_gold", { characterId: quiet.ode.id, coins: "-2 sp", reason: "The lampwright's trouble" }), call("move_party", { name: "The Second Lamp", distance: "a day", visionClear: false, characterIds: [quiet.isk.id] })] }),
    reply({ text: "Ode counts two silver into the lampwright's palm. Isk rides out alone for the Second Lamp." }),
  ]);
  await model.turn(quiet.world, "I ride ahead to the Second Lamp alone.", quiet.isk.id, quiet.isk.userId);
  await settleQueue(quiet.world.campaignId);
  assert.equal(model.requests.length, 2, "the scene cuts to nobody");
  assert.equal(getCurrentLocation(quiet.world.campaignId).name, "The Second Lamp");
});

model.close();
finish();
