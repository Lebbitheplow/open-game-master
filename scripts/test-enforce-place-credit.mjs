// Who did it (src/lib/world/place-credit-logic.ts, place-credit.ts): a place's
// change carries its cause, the party's doing moves standing by code with the
// factions that had a stake (ranks and all, through the one writer of
// standing), a god weighs the act on the worshippers who did it, a faction
// brought down moves standing with its enemies and allies, the storyteller
// sets a place's state through faction_note's place fields, and none of it
// reaches a player's seat before the party knows: the stream, the places
// route, the news route and the export are each read as a player.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-enforce-place-credit");

const { placeStakes, placeDeed, factionTies, fallStakes } = await import("../src/lib/world/place-credit-logic.ts");
const { applyPlaceChange, normalizePlaceCause, ownerOf, placeStateForSeat, parsePlaceState } = await import("../src/lib/world/place-state-logic.ts");
const { insertFaction, getFaction, updateFaction } = await import("../src/lib/db/factions.ts");
const { upsertCurrentLocation, insertKnownLocation } = await import("../src/lib/db/locations.ts");
const { getPlaceRecord, listPlaceRecords } = await import("../src/lib/db/place-states.ts");
const { getParty, setParty } = await import("../src/lib/db/party.ts");
const { listActiveFacts } = await import("../src/lib/db/facts.ts");
const { upsertNpc, patchNpcAgency, setNpcPlace } = await import("../src/lib/db/npcs.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { subscribe } = await import("../src/lib/events.ts");
const { changePlace } = await import("../src/lib/world/place-changes.ts");
const { factionToolsFor, handleFactionNote } = await import("../src/lib/dm/faction-tools.ts");

// ---- the pure half ----------------------------------------------------------

const at = "2026-12-21T00:00:00.000Z";
const entry = (kind, factionId = "", more = {}) => ({ kind, factionId, factionName: factionId, why: "", by: "gm", when: "", at, heard: true, ...more });
const deltas = (stakes) => Object.fromEntries(stakes.map((stake) => [stake.factionId, stake.delta]));

await test("a place won for one faction is lost by another: +2 and -2", () => {
  assert.deepEqual(deltas(placeStakes("Millbrook", entry("held", "hand"), [], { kind: "held", factionId: "court", factionName: "Court" })), { court: 2, hand: -2 });
  // The same holder again is nobody's gain.
  assert.deepEqual(placeStakes("Millbrook", entry("held", "hand"), [], { kind: "held", factionId: "hand" }), []);
});

await test("a siege lifted: the besieger -1, the owner (from the history) +2", () => {
  const stakes = placeStakes("Millbrook", entry("besieged", "hand"), [entry("held", "court")], { kind: null });
  assert.deepEqual(deltas(stakes), { hand: -1, court: 2 });
  assert.match(stakes.find((stake) => stake.factionId === "court").why, /lifted the siege of Millbrook/);
});

await test("razing costs the owner two steps and pays the faction it was done for one; a plague one step, its cure one back", () => {
  assert.deepEqual(deltas(placeStakes("Millbrook", entry("held", "court"), [], { kind: "razed", factionId: "hand" })), { court: -2, hand: 1 });
  assert.deepEqual(deltas(placeStakes("Millbrook", entry("held", "court"), [], { kind: "plagued" })), { court: -1 });
  assert.deepEqual(deltas(placeStakes("Millbrook", entry("plagued"), [entry("held", "court")], { kind: null })), { court: 1 });
  assert.deepEqual(deltas(placeStakes("Millbrook", entry("held", "court"), [], { kind: null })), { court: -2 });
});

await test("a place nobody holds moves nobody, and a faction without a row moves nothing", () => {
  assert.deepEqual(placeStakes("Millbrook", null, [], { kind: "plagued" }), []);
  assert.deepEqual(placeStakes("Millbrook", entry("held", "", { factionName: "a warband" }), [], { kind: null }), []);
});

await test("the owner is kept through a siege and a razing, and lost at peace", () => {
  assert.equal(ownerOf(entry("razed", "hand"), [entry("held", "court"), entry("besieged", "hand")])?.id, "court");
  assert.equal(ownerOf(entry("plagued"), [entry("held", "court"), entry(null)]), null);
});

await test("a god reads freeing a place as freeing its people, razing one as cruelty", () => {
  assert.deepEqual(placeDeed(entry("besieged", "hand"), null), { beat: "freed_captives", severity: "serious" });
  assert.deepEqual(placeDeed(null, "razed"), { beat: "cruelty", severity: "atrocity" });
  assert.equal(placeDeed(entry("plagued"), null), null);
  assert.equal(placeDeed(null, "held"), null);
});

await test("a cause is kept sound, and an entry from before causes reads as its faction's doing", () => {
  assert.deepEqual(normalizePlaceCause({ kind: "characters", ids: ["a"], names: ["Brakka"] }, { id: "", name: "" }), { kind: "characters", ids: ["a"], names: ["Brakka"] });
  assert.deepEqual(normalizePlaceCause({ kind: "characters", ids: [] }, { id: "", name: "" }), { kind: "party" });
  assert.deepEqual(normalizePlaceCause(undefined, { id: "hand", name: "Iron Hand" }), { kind: "faction", id: "hand", name: "Iron Hand" });
  assert.deepEqual(normalizePlaceCause("party", { id: "", name: "" }), { kind: "world" });
  assert.deepEqual(parsePlaceState(JSON.stringify(entry("held", "hand"))).cause, { kind: "faction", id: "hand", name: "hand" });
});

await test("a player's seat is sent the party's own doing and no other cause", () => {
  const first = applyPlaceChange(null, [], { kind: "plagued", why: "", by: "gm", when: "", at, heard: true, cause: { kind: "faction", id: "hand", name: "Iron Hand" } });
  const second = applyPlaceChange(first.state, first.history, { kind: null, why: "", by: "gm", when: "", at: "2026-12-22T00:00:00.000Z", heard: true, cause: { kind: "party" } });
  const gm = placeStateForSeat(second.state, second.history, true);
  assert.equal(gm.history[0].cause.kind, "faction");
  const player = placeStateForSeat(second.state, second.history, false);
  assert.equal("cause" in player.history[0], false, "who set the plague loose reached a player");
  assert.deepEqual(player.history[1].cause, { kind: "party" });
  assert.ok(!JSON.stringify(player).includes("Iron Hand"));
  // The stored entries are not touched by the view.
  assert.equal(second.history[0].cause.kind, "faction");
});

await test("enemies are read from places taken and besieged and from grudges; allies from bonds", () => {
  const places = [
    { state: entry("besieged", "hand"), history: [entry("held", "court")] },
    { state: entry("held", "hand"), history: [entry("held", "guild"), entry(null)] },
  ];
  const npcs = [
    { name: "Captain Vos", factionId: "hand", relations: [{ npcName: "Bera", score: 3 }, { npcName: "Old Tam", score: -2 }] },
    { name: "Bera", factionId: "salt", relations: [] },
    { name: "Old Tam", factionId: "millers", relations: [] },
  ];
  const ties = factionTies("hand", places, npcs);
  assert.deepEqual(ties.enemies.sort(), ["court", "millers"]);
  assert.deepEqual(ties.allies, ["salt"]);
  const views = [...ties.enemies.map((id) => ({ id, stance: "enemy", secret: false })), ...ties.allies.map((id) => ({ id, stance: "ally", secret: false }))];
  assert.deepEqual(deltas(fallStakes({ id: "hand", name: "Iron Hand" }, views)), { hand: -2, court: 1, millers: 1, salt: -1 });
});

// ---- at a table -------------------------------------------------------------

const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const brakka = world.addHero({ class: "fighter", level: 3, name: "Brakka" });
const tam = world.addHero({ class: "cleric", level: 3, name: "Tam" });
const campaignId = world.campaignId;
const gm = world.owner;
const player = { id: tam.userId };
const params = (more = {}) => ({ params: Promise.resolve({ campaignId, ...more }) });
const messages = () => getDatabase().prepare(`SELECT content FROM campaign_messages WHERE campaign_id = ? ORDER BY seq`).all(campaignId).map((row) => row.content);
const standing = (faction) => getParty(campaignId).reputation[faction.id] ?? 0;
const getPlaceRecordByName = (name) => listPlaceRecords(campaignId).find((record) => record.name === name);

await test("a table with no faction and no changed place is offered the plain note", () => {
  const note = factionToolsFor(campaignId).find((tool) => tool.function.name === "faction_note");
  assert.deepEqual(Object.keys(note.function.parameters.properties), ["faction", "note", "secret"]);
});

const hand = insertFaction(campaignId, { name: "Iron Hand", goal: "take the valley", power: 3, ranks: [{ id: "wanted", at: -2, name: "Wanted" }] });
const court = insertFaction(campaignId, { name: "The Reed Court", power: 2, ranks: [{ id: "friend", at: 2, name: "Friend of the Court", priceShift: -10 }] });
const salt = insertFaction(campaignId, { name: "Salt Guild", power: 2 });
const dawn = insertFaction(campaignId, { name: "The Morning Lord", kind: "deity", values: { honours: ["freed_captives"], abhors: ["cruelty"] } });
setParty(campaignId, { ...getParty(campaignId), patrons: { [tam.id]: dawn.id } });
upsertCurrentLocation({ campaignId, name: "Oakhollow", connections: ["Millbrook"] });
const millbrook = insertKnownLocation({ campaignId, name: "Millbrook", connections: ["Oakhollow"] });
const greywater = insertKnownLocation({ campaignId, name: "Greywater" });

await test("where a place's state can matter, faction_note carries place, state and by, each a pick", () => {
  const note = factionToolsFor(campaignId).find((tool) => tool.function.name === "faction_note");
  const properties = note.function.parameters.properties;
  assert.deepEqual(properties.state.enum, ["held", "besieged", "razed", "ruined", "plagued", "abandoned", "normal"]);
  assert.deepEqual(properties.by.enum, ["party", "world"]);
  assert.equal(properties.place.type, "string");
  assert.deepEqual(note.function.parameters.required, ["note"]);
});

await test("an agent program running the story over MCP is handed the same place fields", async () => {
  const { dmTurnToolCatalogue } = await import("../src/lib/dm/turn-tools.ts");
  const { toMcpTools } = await import("../src/lib/harness/render.ts");
  for (const lean of [true, false]) {
    const note = toMcpTools(dmTurnToolCatalogue(world.campaign(), false, lean)).find((tool) => tool.name === "faction_note");
    assert.deepEqual(note.inputSchema.properties.state.enum, ["held", "besieged", "razed", "ruined", "plagued", "abandoned", "normal"], `lean ${lean}`);
    assert.deepEqual(note.inputSchema.properties.by.enum, ["party", "world"]);
  }
});

const placeRoute = await world.route("campaigns/[campaignId]/places/[locationId]");
const placesRoute = await world.route("campaigns/[campaignId]/places");
const newsRoute = await world.route("campaigns/[campaignId]/news");
const exportRoute = await world.route("campaigns/[campaignId]/export");
const factionRoute = await world.route("campaigns/[campaignId]/factions/[factionId]");
const put = (locationId, body) => placeRoute.PUT(new Request("http://x/", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), params({ locationId }));

// Everything the table's stream carried while `fn` ran.
async function streamed(fn) {
  const chunks = [];
  const stop = subscribe(campaignId, (...sent) => chunks.push(JSON.stringify(sent)));
  try {
    await fn();
  } finally {
    stop();
  }
  return chunks.join("\n");
}

// What a player's seat can read of the table, every surface in one string.
async function asPlayer() {
  world.signIn(player);
  const places = await (await placesRoute.GET(new Request("http://x/"), params())).json();
  const news = await (await newsRoute.GET(new Request("http://x/"), params())).json();
  const exported = await (await exportRoute.GET(new Request("http://x/?format=html"), params())).text();
  world.signIn(gm);
  return { places, news, text: [JSON.stringify(places), JSON.stringify(news), exported].join("\n") };
}

await test("a faction takes a far town on its own: nobody's standing moves, and no player surface or stream event says so", async () => {
  world.signIn(gm);
  const wire = await streamed(async () => {
    const response = await put(millbrook.id, { kind: "held", factionId: hand.id, why: "the garrison opened the gates", cause: { kind: "world" } });
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).standing, []);
  });
  const record = getPlaceRecord(campaignId, millbrook.id);
  assert.equal(record.state.heard, false);
  assert.deepEqual(record.state.cause, { kind: "faction", id: hand.id, name: "Iron Hand" });
  assert.equal(standing(hand), 0);
  assert.ok(!/Millbrook|garrison|Iron Hand/.test(wire), `the stream told the secret: ${wire.slice(0, 300)}`);
  const seat = await asPlayer();
  assert.deepEqual(seat.places.places, []);
  assert.deepEqual(seat.places.characters, []);
  assert.ok(!/garrison opened|held by Iron Hand/i.test(seat.text), "a player surface told the secret");
});

await test("a cause that names nobody at this table is refused", async () => {
  world.signIn(gm);
  const response = await put(millbrook.id, { kind: null, cause: { kind: "characters", ids: ["someone-else"] } });
  assert.equal(response.status, 400);
  assert.equal(getPlaceRecord(campaignId, millbrook.id).state.kind, "held");
});

await test("a player may not change a place or say who did it", async () => {
  world.signIn(player);
  const response = await put(millbrook.id, { kind: null, cause: { kind: "party" } });
  world.signIn(gm);
  assert.ok(response.status === 401 || response.status === 403, String(response.status));
  assert.equal(standing(hand), 0);
});

await test("the party frees the town: the faction that lost it holds a grievance, its rank lands through the one path, and the party knows", async () => {
  world.signIn(gm);
  const before = messages().length;
  let body;
  const wire = await streamed(async () => {
    const response = await put(millbrook.id, { kind: null, why: "they broke the garrison", cause: { kind: "party" } });
    assert.equal(response.status, 200);
    body = await response.json();
  });
  assert.equal(standing(hand), -2);
  assert.equal(standing(court), 0, "a faction with no stake moved");
  assert.ok(body.standing.some((line) => /Iron Hand moves to -2 \(disliked\)/.test(line)), JSON.stringify(body.standing));
  // The rank's own line, the table's line in words, and the event the
  // Factions panel animates a rank on.
  const said = messages().slice(before);
  assert.ok(said.includes("The party is now Wanted of Iron Hand."), JSON.stringify(said));
  assert.ok(said.some((line) => /^Word spreads of what the party did at Millbrook\. The party is now disliked by Iron Hand\.$/.test(line)), JSON.stringify(said));
  assert.ok(/factions_updated/.test(wire) && wire.includes("wanted"), "no rank event for the animation");
  const record = getPlaceRecord(campaignId, millbrook.id);
  assert.equal(record.state, null);
  const peace = record.history[record.history.length - 1];
  assert.deepEqual(peace.cause, { kind: "party" });
  assert.equal(peace.heard, true, "the party did not know what it did");
  assert.ok(listActiveFacts(campaignId).some((fact) => fact.knownBy === "party" && /standing with Iron Hand fell: the party freed Millbrook from them/.test(fact.fact)));
  // Tam's god honours freeing a place's people; Brakka names no god.
  assert.equal(getParty(campaignId).favour[tam.id]?.[dawn.id], 1);
  assert.equal(getParty(campaignId).favour[brakka.id], undefined);
  const seat = await asPlayer();
  const seen = seat.places.places.find((place) => place.name === "Millbrook");
  assert.deepEqual(seen.history[seen.history.length - 1].cause, { kind: "party" });
});

await test("the storyteller hands the town to a faction for the party: whole names, the gain credited, a rank reached", async () => {
  const out = await world.invoke("faction_note", { place: "millbrook", state: "held", faction: "the reed court", by: "party", note: "the party gave the reeve the keys" });
  assert.ok(out.ok, JSON.stringify(out));
  assert.equal(out.result.state, "held by The Reed Court");
  assert.equal(out.result.partyKnows, true);
  assert.equal(standing(court), 2);
  assert.ok(out.result.standing.some((line) => /do not also call adjust_reputation/.test(line)));
  assert.ok(out.result.standing.includes("The party is now Friend of the Court of The Reed Court. It brings: 10% off at members' shops."), JSON.stringify(out.result.standing));
  assert.equal(getPlaceRecord(campaignId, millbrook.id).state.cause.kind, "party");
});

await test("the storyteller's call is refused with what to send: an unknown place, state, faction or doer, and a hold with no holder", async () => {
  const refused = async (args, pattern) => {
    const out = await world.invoke("faction_note", { note: "x", ...args });
    assert.equal(out.ok, false, JSON.stringify(out));
    assert.match(out.error, pattern);
  };
  await refused({ place: "Mill", state: "razed" }, /No place called "Mill"\. Known: .*Millbrook/);
  // The handler's own refusals, as a model's call meets them (the console's
  // form refuses a pick outside its list before the handler is asked).
  const said = (args) => String(handleFactionNote(world.campaign(), JSON.stringify({ note: "x", ...args })).error);
  assert.match(said({ place: "Millbrook", state: "flooded" }), /state must be one of held, besieged, razed, ruined, plagued, abandoned, normal/);
  assert.match(said({ place: "Greywater", state: "razed", by: "the baker" }), /by must be party, world, or the characterId/);
  await refused({ place: "Greywater", state: "held" }, /needs the faction holding it/);
  await refused({ place: "Greywater", state: "held", faction: "Reed" }, /No faction called "Reed"/);
  await refused({ state: "razed" }, /state needs place/);
  await refused({}, /needs faction/);
  assert.equal(getPlaceRecord(campaignId, greywater.id).state, null);
  // The plain note still lands as a fact.
  const noted = await world.invoke("faction_note", { faction: "Salt Guild", note: "They are buying up the salt pans." });
  assert.ok(noted.ok, JSON.stringify(noted));
});

await test("the world's own doing through the tool moves nothing and stays the GM's secret where the party is not", async () => {
  const wire = await streamed(async () => {
    const out = await world.invoke("faction_note", { place: "Greywater", state: "held", faction: "The Reed Court", by: "world", note: "the reeve's men rode in" });
    assert.ok(out.ok, JSON.stringify(out));
    assert.equal(out.result.partyKnows, false);
    assert.equal(out.result.standing, undefined);
  });
  assert.equal(standing(court), 2);
  assert.ok(!/Greywater|reeve's men/.test(wire.replace(/"result":.*$/gm, "")), "the stream told the secret");
  const seat = await asPlayer();
  assert.ok(!seat.places.places.some((place) => place.name === "Greywater"));
  assert.ok(!/reeve's men/.test(seat.text));
});

await test("one character razes the town: its holder turns on the party, and only that worshipper's god weighs it", async () => {
  const out = await world.invoke("faction_note", { place: "Millbrook", state: "razed", character: tam.id, note: "Tam set the granary alight" });
  assert.ok(out.ok, JSON.stringify(out));
  assert.equal(standing(court), 0, "the holder of a razed town lost two steps");
  assert.deepEqual(getPlaceRecord(campaignId, millbrook.id).state.cause, { kind: "characters", ids: [tam.id], names: ["Tam"] });
  // Cruelty on the scale of a town, which the Morning Lord abhors: 1 - 2.
  assert.equal(getParty(campaignId).favour[tam.id]?.[dawn.id], -1);
  assert.ok(messages().includes("The party is no longer Friend of the Court of The Reed Court."));
});

await test("a characterId sent as by (a model's call) names that character", () => {
  const out = handleFactionNote(world.campaign(), JSON.stringify({ place: "Oakhollow", state: "plagued", by: brakka.id, note: "Brakka fouled the well" }));
  assert.ok(out.ok, JSON.stringify(out));
  const oakhollow = world.campaign() && getPlaceRecordByName("Oakhollow");
  assert.deepEqual(oakhollow.state.cause, { kind: "characters", ids: [brakka.id], names: ["Brakka"] });
});

await test("the same state again writes nothing and moves nothing", async () => {
  const before = standing(court);
  const out = await world.invoke("faction_note", { place: "Millbrook", state: "razed", by: "party", note: "again" });
  assert.ok(out.ok && out.result.unchanged, JSON.stringify(out));
  assert.equal(standing(court), before);
});

await test("a faction brought down by the party: what is left of it and its allies hold it against them, its enemies are glad", async () => {
  // Iron Hand besieges the Reed Court's Greywater (enemies by deed), and its
  // captain is bound to a Salt Guild factor (allies by friendship).
  assert.ok(!("error" in changePlace(campaignId, { locationId: greywater.id, kind: "besieged", faction: hand.id, by: "gm" })));
  const vos = upsertNpc({ campaignId, name: "Captain Vos" });
  const bera = upsertNpc({ campaignId, name: "Bera" });
  setNpcPlace(vos.id, { factionId: hand.id });
  setNpcPlace(bera.id, { factionId: salt.id });
  patchNpcAgency(vos.id, { relations: [{ npcName: "Bera", score: 3 }] });
  const was = { hand: standing(hand), court: standing(court), salt: standing(salt) };
  world.signIn(gm);
  const patch = (factionId, body) => factionRoute.PATCH(new Request("http://x/", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), params({ factionId }));
  // Weakened, not fallen: nothing is asked and nothing moves.
  await patch(hand.id, { power: 1, fellBy: { kind: "party" } });
  assert.deepEqual({ hand: standing(hand), court: standing(court), salt: standing(salt) }, was);
  const response = await patch(hand.id, { power: 0, fellBy: { kind: "party" } });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(getFaction(hand.id).power, 0);
  assert.equal(standing(hand), was.hand - 2);
  assert.equal(standing(court), was.court + 1);
  assert.equal(standing(salt), was.salt - 1);
  assert.ok(body.standing.some((line) => /brought down Iron Hand, their enemy/.test(line)), JSON.stringify(body.standing));
  assert.ok(listActiveFacts(campaignId).some((fact) => fact.knownBy === "party" && fact.fact === "Iron Hand is broken, brought down by the party."));
  // Saved again at 0, it does not fall twice.
  await patch(hand.id, { power: 0, fellBy: { kind: "party" } });
  assert.equal(standing(court), was.court + 1);
});

await test("a faction that falls on its own moves nobody, and the party has yet to hear", async () => {
  world.signIn(gm);
  const was = standing(salt);
  const response = await factionRoute.PATCH(new Request("http://x/", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ power: 0, fellBy: { kind: "world" } }) }), params({ factionId: salt.id }));
  assert.equal(response.status, 200);
  assert.equal(standing(salt), was);
  const fact = listActiveFacts(campaignId).find((entry) => entry.fact === "Salt Guild is broken.");
  assert.equal(fact?.knownBy, "dm");
  const seat = await asPlayer();
  assert.ok(!/Salt Guild is broken/.test(seat.text), "a fall the party had no hand in reached a player");
  updateFaction(salt.id, { power: 2 });
});

world.close();
finish();
