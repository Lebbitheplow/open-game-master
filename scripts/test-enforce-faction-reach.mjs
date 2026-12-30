// A group's reach in play, the starter types, and the shorter word the
// storyteller gets on groups the scene does not touch (the factions design,
// step 4; ruled in the dev chat, 2026-12-29). Reach is a faction's own,
// kept beside its power and sent with it to whoever steers the story alone
// (src/lib/db/factions.ts, the factions routes); a type can say the reach
// its entries start with (src/lib/worldforge/type-presets.ts). The
// storyteller gets no tool and no field for any of it: a word or two after
// the power it was already told, and fewer words on the groups that are not
// in the scene (src/lib/dm/faction-attention.ts).
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit } from "./lib/enforce-combat.mjs";
import { fakeModel, reply } from "./lib/enforce-narrator.mjs";
import { read } from "./lib/table-reader.mjs";

const { test, finish } = suite("test-enforce-faction-reach");

const world = await openWorld({ campaign: { maxPlayers: 4 } });
const kit = await combatKit(world);
const { insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
const { deployTemplate } = await import("../src/lib/dm/encounter-templates.ts");
const { createWorldEntity, getWorldDoc, saveWorldDoc, worldView } = await import("../src/lib/db/world-forge.ts");
const { getFaction, insertFaction, listFactions, updateFaction } = await import("../src/lib/db/factions.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { parseRef } = await import("../src/lib/worldforge/model.ts");
const { typeFromPreset } = await import("../src/lib/worldforge/type-presets.ts");
const { applyWorldImport, exportWorldForge } = await import("../src/lib/db/world-forge-io.ts");
const { readWorldForge } = await import("../src/lib/worldforge/format.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { cloneCampaign } = await import("../src/lib/db/campaign-clone.ts");
const { exportWorkshopBundle, importWorkshopBundle } = await import("../src/lib/db/workshop-bundle.ts");
const { readBundle } = await import("../src/lib/workshop/bundle.ts");
const { compileToPack } = await import("../src/lib/workshop/to-pack.ts");
const { factionsBlockFor } = await import("../src/lib/dm/faction-attention.ts");
const { insertKnownLocation, setLocationParent, upsertCurrentLocation } = await import("../src/lib/db/locations.ts");
const { readLink } = await import("../src/lib/worldforge/model.ts");
const { changePlace } = await import("../src/lib/world/place-changes.ts");

world.addHero({ name: "Kara", class: "fighter", level: 5, maxHp: 80 });
const bo = world.addHero({ name: "Bo", class: "fighter", level: 5, maxHp: 80, user: world.addUser("Bo") });

const byName = (campaignId, name) => listFactions(campaignId).find((faction) => faction.name === name);
const shelfFor = async (userId) => JSON.parse((await read(world, userId, "factions")).text);
const lineOf = (block, name) => block.split("\n").find((line) => line.startsWith(`- ${name} (`));

const BLURB = "They keep the river's tolls.";
const empire = insertFaction(world.campaignId, { name: "The Amber Empire", blurb: "It claims every shore.", goal: "Hold the coast.", power: 2, reach: "world" });
const gang = insertFaction(world.campaignId, { name: "The Wharf Rats", blurb: "They run the docks.", goal: "Own the night trade.", power: 5, reach: "local" });
const guild = insertFaction(world.campaignId, { name: "The Toll Guild", blurb: BLURB, goal: "Raise the tolls.", power: 3 });
const crown = insertFaction(world.campaignId, { name: "Crown of Ys", blurb: "A drowned throne.", goal: "Rise again.", power: 4, reach: "nation" });

await test("a faction keeps its reach beside its power, an empty answer takes it back, and one nobody sized stores nothing", () => {
  assert.deepEqual([getFaction(empire.id).reach, getFaction(gang.id).reach, getFaction(guild.id).reach], ["world", "local", ""]);
  assert.equal(updateFaction(guild.id, { reach: "city" }).reach, "city");
  assert.equal(updateFaction(guild.id, { power: 4 }).reach, "city", "a change to something else leaves it");
  assert.equal(updateFaction(guild.id, { reach: "", power: 3 }).reach, "");
  assert.equal(insertFaction(world.campaignId, { name: "Scratch", reach: "galaxy" }).reach, "", "a word that is no reach is no answer");
  getDatabase().prepare(`DELETE FROM factions WHERE name = 'Scratch'`).run();
  // A row written before the column, as an older table's are.
  getDatabase().prepare(`UPDATE factions SET reach = '' WHERE id = ?`).run(guild.id);
  assert.equal(getFaction(guild.id).reach, "");
});

await test("the GM's shelf carries reach and sorts the widest first; a player's carries none and is by name", async () => {
  const gm = await shelfFor(world.owner.id);
  assert.deepEqual(Object.fromEntries(gm.factions.map((faction) => [faction.name, faction.reach])), { "The Amber Empire": "world", "The Wharf Rats": "local", "The Toll Guild": undefined, "Crown of Ys": "nation" });
  assert.deepEqual(gm.tree.map((row) => gm.factions.find((faction) => faction.id === row.id).name), ["The Amber Empire", "Crown of Ys", "The Wharf Rats", "The Toll Guild"]);
  const player = await shelfFor(bo.userId);
  assert.equal(JSON.stringify(player).includes('"reach"'), false, "a player's answer says a size");
  assert.deepEqual(player.tree.map((row) => player.factions.find((faction) => faction.id === row.id).name), ["Crown of Ys", "The Amber Empire", "The Toll Guild", "The Wharf Rats"]);
});

await test("an entry made of a type that says a reach starts with it; one made of a plain type or a god's starts with none", () => {
  const doc = getWorldDoc(world.campaignId);
  const house = typeFromPreset("house", { id: "t_house", color: "#884422" });
  const guildType = typeFromPreset("guild", { id: "t_guild", color: "#228844" });
  saveWorldDoc(world.campaignId, { ...doc, types: [...doc.types, house, guildType] });
  assert.equal(getWorldDoc(world.campaignId).types.find((type) => type.id === "t_house").reach, "region", "the type keeps its reach");
  const made = (input) => {
    const out = createWorldEntity(world.campaignId, input);
    assert.ok(out.entity, out.error);
    return out.entity;
  };
  const vane = made({ typeId: "t_house", name: "House Vane", tagline: "Old money." });
  assert.equal(getFaction(parseRef(vane.ref).id).reach, "region");
  assert.equal(vane.table.reach, "region", "the entry's page shows it");
  assert.equal(made({ typeId: "t_guild", name: "The Chandlers", tagline: "Candles and rope." }).table.reach, "city");
  assert.equal("reach" in made({ typeId: "t_faction", name: "The Plain Folk", tagline: "Nobody in particular." }).table, false);
  const god = made({ typeId: "t_god", name: "Tide Mother", tagline: "She takes and gives." });
  assert.equal(getFaction(parseRef(god.ref).id).reach, "", "a god has no size");
  // The faction's reach is its own from there: the type is a starting point.
  updateFaction(parseRef(vane.ref).id, { reach: "nation" });
  assert.equal(worldView(world.campaignId).entities.find((entity) => entity.ref === vane.ref).table.reach, "nation");
  assert.equal(getWorldDoc(world.campaignId).types.find((type) => type.id === "t_house").reach, "region");
});

await test("a group turned into a god has no reach, on its page and to the storyteller, and can be given one when it is a group again", () => {
  const cult = insertFaction(world.campaignId, { name: "The Ashen Choir", power: 2, reach: "region" });
  assert.equal(updateFaction(cult.id, { kind: "deity" }).reach, "");
  assert.equal(worldView(world.campaignId).entities.find((entity) => entity.name === "The Ashen Choir").table.reach, undefined);
  assert.doesNotMatch(lineOf(factionsBlockFor(world.campaignId), "The Ashen Choir"), /in a region/);
  assert.equal(updateFaction(cult.id, { kind: "faction", reach: "region" }).reach, "region");
  getDatabase().prepare(`DELETE FROM factions WHERE id = ?`).run(cult.id);
});

await test("reach and a type's starting reach come through a WorldForge file, a campaign's copy and a workshop bundle; a pack says it left them", () => {
  const file = JSON.parse(JSON.stringify(exportWorldForge(world.campaignId)));
  assert.equal(file.entities.find((entity) => entity.name === "The Amber Empire").odmReach, "world");
  assert.equal("odmReach" in file.entities.find((entity) => entity.name === "The Toll Guild"), false, "a group nobody sized writes nothing");
  const parsed = readWorldForge(file);
  assert.ok(!("error" in parsed), parsed.error);
  const shop = createWorkshop(world.owner.id, { title: "File back" }).id;
  assert.ok(!("error" in applyWorldImport(shop, { id: world.owner.id }, parsed)));
  assert.deepEqual(["The Amber Empire", "The Wharf Rats", "The Toll Guild", "House Vane", "Tide Mother"].map((name) => byName(shop, name)?.reach), ["world", "local", "", "nation", ""], "through a file");
  assert.equal(getWorldDoc(shop).types.find((type) => type.name === "House or family")?.reach, "region", "the type's starting reach came too");
  // A second import only adds: a reach changed here since is kept.
  updateFaction(byName(shop, "The Wharf Rats").id, { reach: "city" });
  updateFaction(byName(shop, "The Amber Empire").id, { reach: "" });
  assert.ok(!("error" in applyWorldImport(shop, { id: world.owner.id }, parsed)));
  assert.deepEqual([byName(shop, "The Wharf Rats").reach, byName(shop, "The Amber Empire").reach], ["city", "world"], "kept where said here, taken where nobody had said");

  const copy = cloneCampaign(world.owner.id, world.campaignId);
  const copyId = copy.id ?? copy.campaign?.id ?? copy.campaignId;
  assert.deepEqual([byName(copyId, "The Amber Empire").reach, byName(copyId, "The Toll Guild").reach], ["world", ""], "through a campaign's copy");

  const exported = exportWorkshopBundle(shop, { name: "Reaches", blurb: "A test world.", inspiredBy: "Original work", shelf: "all" });
  assert.ok(!("error" in exported), exported.error);
  const bundle = readBundle(JSON.stringify(exported.bundle)).bundle;
  assert.equal(bundle.factions.find((faction) => faction.name === "The Wharf Rats").reach, "city");
  const landed = importWorkshopBundle(world.addUser("taker").id, bundle);
  assert.deepEqual([byName(landed.workshopId, "The Wharf Rats")?.reach, byName(landed.workshopId, "The Toll Guild")?.reach], ["city", ""], "through a bundle");
  assert.equal(getWorldDoc(landed.workshopId).types.find((type) => type.name === "House or family")?.reach, "region", "and the type's starting reach with it");
  // A bundle written before this step has no reach on its factions.
  const older = readBundle(JSON.stringify({ ...exported.bundle, factions: exported.bundle.factions.map((faction) => Object.fromEntries(Object.entries(faction).filter(([key]) => key !== "reach"))) })).bundle;
  assert.ok(older.factions.every((faction) => faction.reach === ""));
  const left = compileToPack(bundle).omissions.find((entry) => entry.key === "faction-details");
  assert.ok(left?.assets.includes("The Wharf Rats: its reach"), JSON.stringify(left));
  assert.equal(left.assets.includes("The Toll Guild: its reach"), false);
});

await test("the storyteller reads the reach after the power, and only a few words on a group the scene does not touch", () => {
  const block = factionsBlockFor(world.campaignId);
  // Nobody has been named and nothing is afoot: every group is off the scene.
  assert.equal(lineOf(block, "The Amber Empire"), "- The Amber Empire (neutral to the party, +0) | power 2/5 across many nations");
  assert.equal(lineOf(block, "The Wharf Rats"), "- The Wharf Rats (neutral to the party, +0) | power 5/5 in a street or village");
  assert.equal(lineOf(block, "The Toll Guild"), "- The Toll Guild (neutral to the party, +0) | power 3/5");
  assert.doesNotMatch(block, /GOAL \(GM-only\)/);
  assert.equal(block.includes(BLURB), false);
});

await test("a group named in play, or one of its people, gets its whole line back", () => {
  world.say("dm", "A clerk of the Toll Guild stamps your papers without looking up.");
  const block = factionsBlockFor(world.campaignId);
  assert.equal(lineOf(block, "The Toll Guild"), `- The Toll Guild (neutral to the party, +0): ${BLURB} | GOAL (GM-only): Raise the tolls. | power 3/5`);
  assert.doesNotMatch(lineOf(block, "The Wharf Rats"), /GOAL/);
});

await test("a group a player names is told whole on the very turn that answers them", async () => {
  const model = await fakeModel();
  try {
    const table = await openWorld();
    const hero = table.addHero({ name: "Kara" });
    insertFaction(table.campaignId, { name: "The Salt Assize", blurb: "It weighs every cargo.", goal: "Close the free port.", power: 3 });
    insertFaction(table.campaignId, { name: "The Quiet Mile", blurb: "Smugglers.", goal: "Keep it open.", power: 2 });
    model.pointAt(table);
    model.script([reply({ text: "The clerk looks up." })]);
    await model.turn(table, "I ask the clerk what the Salt Assize wants with us.", hero.id, hero.userId);
    const sent = JSON.stringify(model.requests.find((body) => Array.isArray(body.tools))?.messages ?? []);
    assert.ok(sent.includes("GOAL (GM-only): Close the free port."));
    assert.equal(sent.includes("GOAL (GM-only): Keep it open."), false);
    table.close();
  } finally {
    model.close();
  }
});

await test("the group behind what has happened to the place the party is in gets its whole line", () => {
  const here = upsertCurrentLocation({ campaignId: world.campaignId, name: "Saltmouth", connections: ["Farhaven"] });
  const far = insertKnownLocation({ campaignId: world.campaignId, name: "Nowhere Much" });
  assert.ok(!("error" in changePlace(world.campaignId, { locationId: far.id, kind: "held", faction: crown.id, by: "gm" })));
  assert.doesNotMatch(lineOf(factionsBlockFor(world.campaignId), "Crown of Ys"), /GOAL/, "a place the turn is not told of brings nobody in");
  assert.ok(!("error" in changePlace(world.campaignId, { locationId: here.id, kind: "held", faction: gang.id, by: "gm" })));
  const block = factionsBlockFor(world.campaignId);
  assert.match(lineOf(block, "The Wharf Rats"), /: They run the docks\. \| GOAL \(GM-only\): Own the night trade\. \| power 5\/5 in a street or village$/);
  assert.doesNotMatch(lineOf(block, "The Amber Empire"), /GOAL/);
});

await test("the faction whose fight is on gets its whole line, and loses it again when the fight ends", async () => {
  // A fight keeps whose it is where that group says how it fights or is led
  // (src/lib/dm/fight-prep-logic.ts readFightSource), so this one does.
  const lords = createWorldEntity(world.campaignId, { typeId: "t_faction", name: "The Ember Lords", tagline: "They burn what they cannot hold.", tactics: "Fire first, then the charge." });
  assert.ok(lords.entity, lords.error);
  updateFaction(parseRef(lords.entity.ref).id, { goal: "Take the pass.", reach: "region" });
  assert.doesNotMatch(lineOf(factionsBlockFor(world.campaignId), "The Ember Lords"), /GOAL/);
  await kit.endFight();
  const template = insertEncounterTemplate({
    campaignId: world.campaignId,
    name: "The pass",
    enemies: [{ monster: "bandit", count: 2 }],
    battlefield: "",
    map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null },
    notes: "",
    extras: { source: lords.entity.ref },
    createdByUserId: world.owner.id,
  });
  const outcome = await deployTemplate(world.campaign(), world.owner.id, template);
  assert.ok(!("error" in outcome), JSON.stringify(outcome).slice(0, 300));
  assert.match(lineOf(factionsBlockFor(world.campaignId), "The Ember Lords"), /GOAL \(GM-only\): Take the pass\. \| power 1\/5 in a region$/);
  assert.ok(factionsBlockFor(world.campaignId).split("\n").findIndex((line) => line.startsWith("- The Ember Lords")) === 1, "it is listed first");
  await kit.endFight();
  assert.doesNotMatch(lineOf(factionsBlockFor(world.campaignId), "The Ember Lords"), /GOAL/);
});

await test("the group that rules where the party stands gets its whole line, and gives it back when the party walks out of its land", () => {
  const ruled = insertFaction(world.campaignId, { name: "The Lantern Regency", blurb: "It lights the coast road.", goal: "Outlive the heir.", power: 2, reach: "nation" });
  const land = insertKnownLocation({ campaignId: world.campaignId, name: "Vell" });
  const doc = getWorldDoc(world.campaignId);
  saveWorldDoc(world.campaignId, { ...doc, links: [...doc.links, readLink({ id: "l_regency", from: `location:${land.id}`, to: `faction:${ruled.id}`, label: "ruled by" })] });
  assert.equal(lineOf(factionsBlockFor(world.campaignId), "The Lantern Regency"), "- The Lantern Regency (neutral to the party, +0) | power 2/5 in a nation");
  // A town inside the land: its ruler is the land's.
  const town = upsertCurrentLocation({ campaignId: world.campaignId, name: "Orrinside" });
  setLocationParent(world.campaignId, town.id, "Vell");
  const block = factionsBlockFor(world.campaignId);
  assert.equal(lineOf(block, "The Lantern Regency"), "- The Lantern Regency (neutral to the party, +0): It lights the coast road. | GOAL (GM-only): Outlive the heir. | power 2/5 in a nation");
  assert.doesNotMatch(lineOf(block, "The Amber Empire"), /GOAL/);
  // One the party has not heard of is the storyteller's to know, and no word
  // of it stands in an answer the whole table reads.
  updateFaction(ruled.id, { hidden: true });
  assert.match(lineOf(factionsBlockFor(world.campaignId), "The Lantern Regency"), /GOAL \(GM-only\): Outlive the heir\. .*the party has not heard of it/);
  assert.equal(factionsBlockFor(world.campaignId, { forTable: true }).includes("Lantern"), false);
  updateFaction(ruled.id, { hidden: false });
  upsertCurrentLocation({ campaignId: world.campaignId, name: "Saltmouth" });
  assert.doesNotMatch(lineOf(factionsBlockFor(world.campaignId), "The Lantern Regency"), /GOAL/);
});

await test("the table's block, read by every player, says nothing new", () => {
  const block = factionsBlockFor(world.campaignId, { forTable: true });
  assert.ok(block.split("\n").filter((line) => line.startsWith("- ")).length <= 12);
});

await finish();
