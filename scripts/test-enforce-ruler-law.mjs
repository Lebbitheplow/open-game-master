// The local ruler is the law (the factions design, step 2), through the
// engine the way a table reaches it: a companion who respects the law and
// leaves to report the party goes to the ruler of where the party stands
// (the place's own "ruled by" link, a bigger place's, or the kingdom painted
// under it), never to a ruler it will not go to, and exactly where it went
// before in a world where nobody has said who rules. Then the kingdom's
// ruler on the region route as the GM and as a player, the one line the
// storyteller reads, and the tie through a copy into a campaign and a
// workshop bundle.
import assert from "node:assert/strict";
import "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-enforce-ruler-law");
const npcs = await import("../src/lib/db/npcs.ts");
const factions = await import("../src/lib/db/factions.ts");
const locations = await import("../src/lib/db/locations.ts");
const overworld = await import("../src/lib/db/overworld.ts");
const { getParty, setParty } = await import("../src/lib/db/party.ts");
const { savePlaceRecord } = await import("../src/lib/db/place-states.ts");
const { getWorldDoc, saveWorldDoc, worldEntities } = await import("../src/lib/db/world-forge.ts");
const { worldLinksWorded } = await import("../src/lib/db/world-links.ts");
const { rulerHere, rulerReader } = await import("../src/lib/world/ruler.ts");
const { turnPromptState } = await import("../src/lib/dm/turn-state.ts");
const { loadContext } = await import("../src/lib/dm/turn-context.ts");
const { renderVariantRules } = await import("../src/lib/dm/rules-logic.ts");
const { createCampaign, getCampaignById } = await import("../src/lib/db/campaigns.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { runContentImport } = await import("../src/lib/db/content-import.ts");
const { exportWorkshopBundle, importWorkshopBundle } = await import("../src/lib/db/workshop-bundle.ts");
const { readBundle } = await import("../src/lib/workshop/bundle.ts");

const refOf = (shelf, id) => `${shelf}:${id}`;
function tie(campaignId, from, label, to, veracity = "known") {
  const doc = getWorldDoc(campaignId);
  doc.links.push({ id: `l_${doc.links.length + 1}`, from, to, label, veracity, oneway: false, rank: "" });
  saveWorldDoc(campaignId, doc);
}
const ruledBy = (campaignId, place, faction, veracity) => tie(campaignId, refOf("location", place.id), "ruled by", refOf("faction", faction.id), veracity);

// A kingdom painted over the whole of a small patch round a place's dot.
function kingdomUnder(campaignId, place, name, ruler = null) {
  overworld.setOverworldAnchor(campaignId, place.id, { x: 6, y: 6 });
  const named = overworld.setOverworldKingdom(campaignId, { name });
  assert.ok(!("error" in named), named.error);
  const id = named.kingdoms.list.find((kingdom) => kingdom.name === name).id;
  const painted = overworld.paintOverworldKingdoms(campaignId, { strokes: [{ x: 6, y: 6, kingdom: id, radius: 3 }], sea: true });
  assert.ok(!("error" in painted), painted.error);
  if (ruler) {
    const ruled = overworld.setOverworldKingdomRuler(campaignId, { id, ruler: ruler.id });
    assert.ok(!("error" in ruled), ruled.error);
  }
  return id;
}

// A table with a lasting, dutiful paladin who respects the law (so, at her
// breaking point, she reports the party when there is someone to tell), the
// party standing in Marrowgate, a town of Vessen, and two powers the party
// has heard of: a strong one and a weak one.
async function table({ values, gameSettings = {} } = {}) {
  const world = await openWorld({ gameSettings: { companions: "full", ...gameSettings } });
  const pc = world.addHero({ name: "Kael", gender: "Male" });
  const added = await world.invoke("add_companion", {
    name: "Seren",
    class: "paladin",
    gender: "Female",
    alignment: "LG",
    personality: "Stern and devout.",
    kind: "party",
    values: values ?? [{ value: "respects_law", strength: "red_line" }, { value: "protects_innocent", strength: "red_line" }],
  });
  assert.equal(added.ok, true, added.error);
  const { campaignId } = world;
  const row = () => npcs.listNpcs(campaignId).find((npc) => npc.name === "Seren");
  npcs.patchNpcAgency(row().id, { personality: { drive: 0, diligence: 3, boldness: 0, warmth: 0, empathy: 0, composure: 0 } });
  const vessen = locations.insertKnownLocation({ campaignId, name: "Vessen" });
  const marrowgate = locations.upsertCurrentLocation({ campaignId, name: "Marrowgate" });
  const filed = locations.setLocationParent(campaignId, marrowgate.id, "Vessen");
  assert.ok(!("error" in filed), filed.error);
  const league = factions.insertFaction(campaignId, { name: "the Aldmark League", power: 5 });
  const crown = factions.insertFaction(campaignId, { name: "the Crown of Vessen", power: 2 });
  const atrocity = () => world.invoke("relationship_beat", { characterId: pc.id, subject: "Seren", beat: "murder_helpless", severity: "atrocity", note: "Kael cut the bound prisoner's throat." });
  const standing = (faction) => getParty(campaignId).reputation[faction.id] ?? 0;
  return { world, campaignId, pc, row, vessen, marrowgate, league, crown, atrocity, standing };
}

// ---- the law ----------------------------------------------------------------

await test("where nobody has said who rules, the law is the strongest power the party has heard of, as it was", async () => {
  const { campaignId, vessen, league, crown, atrocity, standing } = await table();
  // A world with links and a painted kingdom, and still no ruler anywhere.
  tie(campaignId, refOf("faction", crown.id), "allied with", refOf("faction", league.id));
  kingdomUnder(campaignId, vessen, "Vell");
  assert.equal(rulerHere(campaignId), null);
  const done = await atrocity();
  assert.equal(done.result.departed, "Left to report the party to the Aldmark League");
  assert.equal(standing(league), -2);
  assert.equal(standing(crown), 0);
});

await test("the place's own ruler is the law, however weak beside the strongest", async () => {
  const { campaignId, marrowgate, league, crown, atrocity, standing } = await table();
  ruledBy(campaignId, marrowgate, crown);
  const done = await atrocity();
  assert.equal(done.result.departed, "Left to report the party to the Crown of Vessen");
  assert.equal(standing(crown), -2);
  assert.equal(standing(league), 0);
  assert.match(done.result.note, /The party's standing with the Crown of Vessen fell/);
});

await test("a land's ruler reaches the places inside it, written from the faction's end as \"rules\"", async () => {
  const { campaignId, vessen, crown, atrocity, standing } = await table();
  tie(campaignId, refOf("faction", crown.id), "rules", refOf("location", vessen.id));
  assert.equal(rulerHere(campaignId).from, "above");
  const done = await atrocity();
  assert.equal(done.result.departed, "Left to report the party to the Crown of Vessen");
  assert.equal(standing(crown), -2);
});

await test("the kingdom painted under the party is the land, and its ruler the law; a place's own ruler overrides the map", async () => {
  const { campaignId, vessen, marrowgate, league, crown, atrocity, standing } = await table();
  const council = factions.insertFaction(campaignId, { name: "the Marrow Council", power: 1 });
  kingdomUnder(campaignId, vessen, "Vell", league);
  assert.equal(rulerHere(campaignId).faction.id, league.id);
  assert.equal(rulerHere(campaignId).kingdom, "Vell");
  ruledBy(campaignId, marrowgate, council);
  assert.equal(rulerHere(campaignId).faction.id, council.id);
  assert.equal(rulerReader(campaignId)(vessen.id).faction.id, league.id, "the land round the free town is still the kingdom's");
  const done = await atrocity();
  assert.equal(done.result.departed, "Left to report the party to the Marrow Council");
  assert.equal(standing(council), -2);
  assert.equal(standing(crown), 0);
});

await test("a false belief is no ruler: the law stays what it was", async () => {
  const { campaignId, marrowgate, league, crown, atrocity, standing } = await table();
  ruledBy(campaignId, marrowgate, crown, "believed");
  assert.equal(rulerHere(campaignId), null);
  await atrocity();
  assert.equal(standing(league), -2);
});

await test("a ruler the party has not heard of is still the law; the table is not told its name", async () => {
  const { campaignId, marrowgate, league, atrocity, standing } = await table();
  const hand = factions.insertFaction(campaignId, { name: "the Hollow Hand", power: 1, hidden: true });
  ruledBy(campaignId, marrowgate, hand);
  const done = await atrocity();
  assert.equal(done.result.departed, "Left to report the party");
  assert.equal(standing(hand), -2);
  assert.equal(standing(league), 0);
});

await test("she will not report to a ruler who honours what she cannot stand, and tells nobody", async () => {
  const { campaignId, marrowgate, league, atrocity, standing } = await table();
  const slavers = factions.insertFaction(campaignId, { name: "the Chain Lords", power: 3, values: { honours: ["slaving"], abhors: [] } });
  ruledBy(campaignId, marrowgate, slavers);
  const done = await atrocity();
  assert.equal(done.result.departed, "Walked out on the party");
  assert.equal(standing(slavers), 0);
  assert.equal(standing(league), 0, "nor does she go to the strongest: the law here is the ruler or nobody");
});

await test("she will not report to a ruler who is her own faction's enemy", async () => {
  const { campaignId, row, vessen, marrowgate, crown, league, atrocity, standing } = await table();
  const order = factions.insertFaction(campaignId, { name: "the Order of the Lamp", power: 1 });
  npcs.setNpcPlace(row().id, { factionId: order.id });
  // The Crown took Vessen from her Order: enemies by deed, as the table
  // already works it out (place-credit-logic.ts factionTies).
  const at = "2026-12-29T00:00:00.000Z";
  const entry = (faction) => ({ kind: "held", factionId: faction.id, factionName: faction.name, why: "", by: "gm", when: "", at, heard: true });
  savePlaceRecord(campaignId, vessen.id, entry(crown), [entry(order)]);
  ruledBy(campaignId, marrowgate, crown);
  const done = await atrocity();
  assert.equal(done.result.departed, "Walked out on the party");
  assert.equal(standing(crown), 0);
  assert.equal(standing(league), 0);
});

await test("a fallen ruler takes no report, and a god is no ruler", async () => {
  const fallen = await table();
  factions.updateFaction(fallen.crown.id, { power: 0 });
  ruledBy(fallen.campaignId, fallen.marrowgate, fallen.crown);
  assert.equal((await fallen.atrocity()).result.departed, "Walked out on the party");
  assert.equal(fallen.standing(fallen.league), 0);

  const godly = await table();
  const god = factions.insertFaction(godly.campaignId, { name: "Ilmara", kind: "deity", power: 5 });
  ruledBy(godly.campaignId, godly.marrowgate, god);
  ruledBy(godly.campaignId, godly.vessen, godly.crown);
  assert.equal(rulerHere(godly.campaignId).faction.id, godly.crown.id, "the tie to a god is passed over");
  assert.equal((await godly.atrocity()).result.departed, "Left to report the party to the Crown of Vessen");
});

await test("a companion loyal to a faction still reports to it, whoever rules", async () => {
  const { campaignId, marrowgate, league, crown, atrocity, standing } = await table({
    values: [{ value: "faction_loyalty", strength: "red_line", faction: "the Aldmark League" }, { value: "respects_law", strength: "cares" }, { value: "protects_innocent", strength: "red_line" }],
  });
  ruledBy(campaignId, marrowgate, crown);
  const done = await atrocity();
  assert.equal(done.result.departed, "Left to report the party to the Aldmark League");
  assert.equal(standing(league), -2);
});

await test("a companion the party left in another land reports to the ruler of where she stands, not of where the scene is", async () => {
  const { campaignId, row, marrowgate, league, crown, atrocity, standing } = await table();
  const orrin = locations.insertKnownLocation({ campaignId, name: "Orrin" });
  const regency = factions.insertFaction(campaignId, { name: "the Regency of Orrin", power: 1 });
  ruledBy(campaignId, marrowgate, crown);
  ruledBy(campaignId, orrin, regency);
  setParty(campaignId, { ...getParty(campaignId), away: [{ place: "Orrin", ids: [row().companionSheetId], heard: 0, left: 0 }] });
  const done = await atrocity();
  assert.equal(done.result.departed, "Left to report the party to the Regency of Orrin");
  assert.equal(standing(regency), -2);
  assert.equal(standing(crown), 0);
  assert.equal(standing(league), 0);
});

// ---- what the storyteller reads --------------------------------------------

await test("the storyteller's location line names the ruler, and says nothing new where nobody rules or the ruler is a secret", async () => {
  const { campaignId, marrowgate, vessen, crown } = await table();
  const line = () => {
    const campaign = getCampaignById(campaignId);
    const retrieval = { variantRulesBlock: renderVariantRules(campaign.gameSettings.variantRules, campaign.gameSettings.levelUp), houseRulesBlock: "", loreBlock: "" };
    return turnPromptState(campaign, [], loadContext(campaign), {
      oocOnly: false,
      toolTokens: 0,
      retrieval,
      standingRetrieval: retrieval,
      encounter: null,
      ruleContext: null,
      steadyRules: false,
      regionalAway: new Set(),
      factCue: "",
      conversation: null,
      directorBlock: "",
      directorNotes: [],
      pendingPlayerWhispers: [],
      leavingNotes: [],
    }).currentLocation;
  };
  assert.equal("ruledBy" in line(), false, "no ruler: the state is what it was");
  ruledBy(campaignId, vessen, crown);
  assert.equal(line().ruledBy, "the Crown of Vessen");
  const hand = factions.insertFaction(campaignId, { name: "the Hollow Hand", power: 1, hidden: true });
  ruledBy(campaignId, marrowgate, hand);
  assert.equal("ruledBy" in line(), false, "a ruler the party has not heard of is not named");
  factions.updateFaction(hand.id, { hidden: false });
  assert.equal(line().ruledBy, "the Hollow Hand");
});

// ---- the kingdom's ruler on the region route --------------------------------

await test("the GM says who rules a kingdom on the region route; a player reads it, may not set it, and is sent no ruler the party has not heard of", async () => {
  const { world, campaignId, vessen, crown } = await table();
  const player = world.addUser("player");
  world.addHero({ user: player });
  // Painted under Vessen's dot: the map draws a place of its own, and the
  // town inside it stands where it does.
  const id = kingdomUnder(campaignId, vessen, "Vell");
  const route = await world.route("campaigns/[campaignId]/overworld");
  const call = async (method, body) => {
    const response = await route[method](
      new Request(`http://local/api/campaigns/${campaignId}/overworld`, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }),
      { params: Promise.resolve({ campaignId }) },
    );
    return { status: response.status, body: await response.json() };
  };
  const shown = (answer) => answer.body.map.kingdoms.list.find((kingdom) => kingdom.id === id);

  world.signIn(world.owner);
  assert.equal("ruler" in shown(await call("GET")), false, "a kingdom nobody has given a ruler reads as it did");
  const set = await call("PATCH", { kingdomRuler: { id, ruler: crown.id } });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.equal(shown(set).ruler, crown.id);
  assert.equal(shown(set).rulerName, "the Crown of Vessen");
  assert.equal(overworld.getOverworld(campaignId).kingdoms.list[0].rulerName, undefined, "only the id is stored");
  assert.equal((await call("PATCH", { kingdomRuler: { id, ruler: "no-such-faction" } })).status, 400);
  assert.equal((await call("PATCH", { kingdomRuler: { id: "Z", ruler: crown.id } })).status, 400);
  const god = factions.insertFaction(campaignId, { name: "Ilmara", kind: "deity" });
  assert.equal((await call("PATCH", { kingdomRuler: { id, ruler: god.id } })).status, 400, "a god rules nothing");
  assert.equal(rulerHere(campaignId).faction.id, crown.id);

  world.signIn(player);
  assert.equal(shown(await call("GET")).rulerName, "the Crown of Vessen");
  assert.ok((await call("PATCH", { kingdomRuler: { id, ruler: "" } })).status >= 400, "a player may not say who rules");
  assert.equal(rulerHere(campaignId).faction.id, crown.id);

  // A ruler the party has not heard of: the GM reads it, the player nothing.
  factions.updateFaction(crown.id, { hidden: true });
  const asPlayer = shown(await call("GET"));
  assert.equal("ruler" in asPlayer || "rulerName" in asPlayer, false);
  assert.doesNotMatch(JSON.stringify((await call("GET")).body), /Crown of Vessen/);
  world.signIn(world.owner);
  assert.equal(shown(await call("GET")).rulerName, "the Crown of Vessen");

  // Nobody again, with a word.
  const cleared = await call("PATCH", { kingdomRuler: { id, ruler: "" } });
  assert.equal(cleared.status, 200);
  assert.equal("ruler" in shown(cleared), false);
  assert.equal(rulerHere(campaignId), null);
});

await test("a region map read in again keeps who rules each kingdom of the same name", async () => {
  const { campaignId, vessen, crown } = await table();
  kingdomUnder(campaignId, vessen, "Vell", crown);
  const map = overworld.getOverworld(campaignId);
  const read = overworld.replaceOverworldTerrain(campaignId, {
    terrain: map.terrain,
    width: map.width,
    height: map.height,
    paths: [],
    kingdoms: { list: [{ id: "A", name: "Oskar", color: "#112233" }, { id: "B", name: "Vell", color: "#445566" }], grid: map.kingdoms.grid.split("A").join("B") },
  });
  assert.ok(!("error" in read), read.error);
  assert.deepEqual(read.kingdoms.list.map((kingdom) => [kingdom.name, kingdom.ruler]), [["Oskar", undefined], ["Vell", crown.id]]);
  assert.equal(rulerHere(campaignId).faction.id, crown.id, "and the law in it is still theirs");
});

// ---- copies -------------------------------------------------------------------

// A workshop world: Vessen with its Crown by a link, and the kingdom of Vell
// painted under Orrin with its Regency on the map.
function workshopWorld(owner) {
  const shop = createWorkshop(owner, { title: "The Two Crowns" }).id;
  const vessen = locations.insertKnownLocation({ campaignId: shop, name: "Vessen", realmId: "" });
  const orrin = locations.insertKnownLocation({ campaignId: shop, name: "Orrin", realmId: "" });
  const crown = factions.insertFaction(shop, { name: "the Crown of Vessen", power: 3 });
  const regency = factions.insertFaction(shop, { name: "the Regency of Orrin", power: 3 });
  ruledBy(shop, vessen, crown);
  overworld.setOverworldAnchor(shop, vessen.id, { x: 20, y: 20 });
  kingdomUnder(shop, orrin, "Vell", regency);
  return { shop, vessen, orrin, crown, regency };
}
const rulerNames = (campaignId) => {
  const ask = rulerReader(campaignId);
  return Object.fromEntries(locations.listLocations(campaignId).map((place) => [place.name, ask(place.id)?.faction.name ?? null]));
};

await test("a campaign made from a world keeps who rules where, and a ruler changed in play does not write back to the world", async () => {
  const world = await openWorld();
  const { shop, crown, regency } = workshopWorld(world.owner.id);
  assert.deepEqual(rulerNames(shop), { Vessen: "the Crown of Vessen", Orrin: "the Regency of Orrin" });
  const tableId = createCampaign(world.owner.id, { title: "A coup", description: "", theme: "", maxPlayers: 4, startingLevel: 3, difficulty: "normal" }).id;
  const result = runContentImport({ sourceId: shop, campaignId: tableId, selection: ["locations", "lore", "factions", "overworld", "npcs", "world"], houseRulesMode: "replace" });
  assert.ok(!("error" in result), result.error);
  assert.deepEqual(rulerNames(tableId), { Vessen: "the Crown of Vessen", Orrin: "the Regency of Orrin" });
  const here = Object.fromEntries(factions.listFactions(tableId).map((faction) => [faction.name, faction]));
  assert.notEqual(here["the Crown of Vessen"].id, crown.id, "the campaign plays on its own copy of the faction");
  const kingdom = overworld.getOverworld(tableId).kingdoms.list[0];
  assert.equal(kingdom.ruler, here["the Regency of Orrin"].id);
  assert.notEqual(kingdom.ruler, regency.id);

  // The coup: the Crown takes Vell. A new ruler set on the land, and no more.
  const taken = overworld.setOverworldKingdomRuler(tableId, { id: kingdom.id, ruler: here["the Crown of Vessen"].id });
  assert.ok(!("error" in taken), taken.error);
  assert.equal(rulerNames(tableId).Orrin, "the Crown of Vessen");
  assert.equal(here["the Regency of Orrin"].power, factions.getFaction(here["the Regency of Orrin"].id).power, "nothing follows from it by itself");
  assert.deepEqual(rulerNames(shop), { Vessen: "the Crown of Vessen", Orrin: "the Regency of Orrin" }, "the Workshop world is as it was");
});

await test("a map copied without its factions keeps its kingdoms and names no ruler from another campaign", async () => {
  const world = await openWorld();
  const { shop } = workshopWorld(world.owner.id);
  const tableId = createCampaign(world.owner.id, { title: "Land only", description: "", theme: "", maxPlayers: 4, startingLevel: 3, difficulty: "normal" }).id;
  const result = runContentImport({ sourceId: shop, campaignId: tableId, selection: ["locations", "overworld"], houseRulesMode: "replace" });
  assert.ok(!("error" in result), result.error);
  const kingdom = overworld.getOverworld(tableId).kingdoms.list[0];
  assert.equal(kingdom.name, "Vell");
  assert.equal("ruler" in kingdom, false);
});

await test("a workshop bundle carries both ties: the link in the World document, the kingdom's ruler by its faction's place in the bundle", async () => {
  const world = await openWorld();
  const { shop, regency } = workshopWorld(world.owner.id);
  const out = exportWorkshopBundle(shop, { name: "Two crowns", blurb: "Two lands.", inspiredBy: "Original work" });
  assert.ok(out.bundle, out.error);
  assert.match(out.bundle.overworld.kingdoms.list[0].ruler, /^#\d+$/, "no id of this server leaves in the file");
  assert.equal(JSON.stringify(out.bundle).includes(regency.id), false);
  const read = readBundle(JSON.stringify(out.bundle));
  assert.ok(!("error" in read), read.error);
  const landed = importWorkshopBundle(world.owner.id, read.bundle);
  assert.ok(landed.workshopId, landed.error);
  assert.deepEqual(rulerNames(landed.workshopId), { Vessen: "the Crown of Vessen", Orrin: "the Regency of Orrin" });
  // A file written by hand with an id in it names nothing here.
  const forged = structuredClone(read.bundle);
  forged.overworld.kingdoms.list[0].ruler = regency.id;
  const second = importWorkshopBundle(world.owner.id, forged);
  assert.ok(second.workshopId, second.error);
  assert.equal(rulerNames(second.workshopId).Orrin, null);
});

await test("a place's entry in the World editor says who rules it and where that is said; a place nobody rules says nothing", async () => {
  const world = await openWorld();
  const { shop } = workshopWorld(world.owner.id);
  const docks = locations.insertKnownLocation({ campaignId: shop, name: "the Docks", realmId: "" });
  locations.setLocationParent(shop, docks.id, "Vessen");
  const nowhere = locations.insertKnownLocation({ campaignId: shop, name: "Nowhere", realmId: "" });
  overworld.setOverworldAnchor(shop, nowhere.id, { x: 2, y: 2 });
  const facts = Object.fromEntries(worldEntities(shop).filter((entry) => entry.shelf === "location").map((entry) => [entry.name, entry.table]));
  assert.equal(facts.Vessen.ruledBy, "the Crown of Vessen");
  assert.equal("ruledWithin" in facts.Vessen || "ruledOnMap" in facts.Vessen, false, "its own link needs no second line");
  assert.equal(facts["the Docks"].ruledBy, "the Crown of Vessen");
  assert.equal(facts["the Docks"].ruledWithin, "Vessen");
  assert.equal(facts.Orrin.ruledBy, "the Regency of Orrin");
  assert.equal(facts.Orrin.ruledOnMap, "Vell");
  assert.equal("ruledBy" in facts.Nowhere, false);
});

await test("Ask and search_lore know who rules a place through its land or the map, and how far a sized group reaches; a secret ruler is told to the storyteller as one", async () => {
  const world = await openWorld();
  const { shop, crown, regency } = workshopWorld(world.owner.id);
  const docks = locations.insertKnownLocation({ campaignId: shop, name: "the Docks", realmId: "" });
  locations.setLocationParent(shop, docks.id, "Vessen");
  factions.updateFaction(crown.id, { reach: "nation" });
  const { worldView } = await import("../src/lib/db/world-forge.ts");
  const { askPassages } = await import("../src/lib/worldforge/ask.ts");
  const { handleSearchLore } = await import("../src/lib/dm/lore-search.ts");
  const card = (name) => {
    const { doc, entities } = worldView(shop);
    return askPassages(doc, entities, `Who rules ${name}?`, "english").passages.find((passage) => passage.name === name && passage.part === "facts").text;
  };
  assert.match(card("the Docks"), /Ruled by the Crown of Vessen, as part of Vessen\./);
  assert.match(card("Orrin"), /Ruled by the Regency of Orrin, as land of Vell on the region map\./);
  assert.match(card("Vessen"), /Ties: ruled by the Crown of Vessen/);
  assert.doesNotMatch(card("Vessen"), /Ruled by/, "its own tie is said once");
  assert.match(card("the Crown of Vessen"), /Its power is 3\/5 in a nation\./);
  assert.doesNotMatch(card("the Regency of Orrin"), /power/, "nobody sized it");
  const found = async (query) => JSON.stringify(await handleSearchLore(shop, JSON.stringify({ query })));
  assert.match(await found("Orrin"), /Ruled by the Regency of Orrin, as land of Vell on the region map\./);
  assert.match(await found("the Docks"), /Ruled by the Crown of Vessen, as part of Vessen\./);
  assert.match(await found("the Crown of Vessen"), /power 3\/5 in a nation\./);
  factions.updateFaction(regency.id, { hidden: true });
  assert.match(await found("Orrin"), /\(secretly: Ruled by the Regency of Orrin/);
});

await test("the storyteller is not told two rulers under one word: the author's free text reads \"How it is ruled\", the tie \"ruled by\"", async () => {
  const t = await table();
  ruledBy(t.campaignId, t.marrowgate, t.crown);
  // A world kept before the change: the Location type's field still stored
  // under its old label, with the author's words on the town's entry.
  const doc = getWorldDoc(t.campaignId);
  const stored = {
    ...doc,
    types: doc.types.map((type) => (type.id === "t_location" ? { ...type, fields: type.fields.map((def) => (def.id === "f_ruler" ? { ...def, name: "Ruled by" } : def)) } : type)),
    entries: { ...doc.entries, [refOf("location", t.marrowgate.id)]: { ...(doc.entries[refOf("location", t.marrowgate.id)] ?? {}), typeId: "t_location", fields: { f_ruler: "A council of five" } } },
  };
  saveWorldDoc(t.campaignId, stored);
  const { worldForPrompt } = await import("../src/lib/dm/world-prompt.ts");
  const { block } = worldForPrompt(t.campaignId, { text: "The party walks into Marrowgate." });
  assert.ok(block.includes("How it is ruled: A council of five"), block.slice(0, 600));
  assert.equal(block.includes("Ruled by: A council"), false, "the old label is gone from what the storyteller reads");
  assert.equal(getWorldDoc(t.campaignId).entries[refOf("location", t.marrowgate.id)].fields.f_ruler, "A council of five", "the words are where they were");
  const { estimateTokens } = await import("../src/lib/dm/context-budget.ts");
  const added = estimateTokens("How it is ruled: A council of five") - estimateTokens("Ruled by: A council of five");
  assert.ok(added >= 0 && added <= 3, `the longer label costs ${added} tokens on an entry that fills the field`);
  console.log(`  the label "How it is ruled" costs ${added} more tokens than "Ruled by" on an entry in the World block that fills the field`);
});

await test("a big world with no ruler tie is not read for one: the links are found by a search of the stored text", async () => {
  const world = await openWorld();
  const { shop } = workshopWorld(world.owner.id);
  assert.equal(worldLinksWorded(shop, ["ruled by", "rules"]).length, 1);
  assert.deepEqual(worldLinksWorded(shop, ["serves"]), []);
  // Written by hand in another case, it is the same word.
  const doc = getWorldDoc(shop);
  saveWorldDoc(shop, { ...doc, links: doc.links.map((link) => ({ ...link, label: "Ruled By" })) });
  assert.equal(getWorldDoc(shop).links[0].label, "Ruled By", "a link's word is kept as written");
  assert.equal(worldLinksWorded(shop, ["ruled by", "rules"]).length, 1);
  assert.equal(rulerNames(shop).Vessen, "the Crown of Vessen");
  assert.deepEqual(worldLinksWorded(world.campaignId, ["ruled by", "rules"]), [], "a table with no World document");
});

finish();
