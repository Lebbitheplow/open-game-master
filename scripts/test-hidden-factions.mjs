// A faction or a god the party has not heard of yet (Faction.hidden) is sent
// to no player: not in a list, a payload, a price, a fact, a place's state or
// the Faith pick, until the story names it or whoever steers it shows it. The
// suite reads the server as a player (scripts/lib/table-reader.mjs), before
// and after, with a person in the GM's seat and with the AI telling it.
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { read, routes } from "./lib/table-reader.mjs";

const { test, finish } = suite("test-hidden-factions");

const { mintSession } = await import("../src/lib/auth.ts");
const { setHumanDm, allocateSeq, publicCampaign } = await import("../src/lib/db/campaigns.ts");
const { insertFaction, getFaction, updateFaction } = await import("../src/lib/db/factions.ts");
const { getParty, setParty } = await import("../src/lib/db/party.ts");
const { listActiveFacts, insertFact, markNewsHeard } = await import("../src/lib/db/facts.ts");
const { insertCampaignMessage, listRecentMessages } = await import("../src/lib/db/messages.ts");
const { listWhispersForUser } = await import("../src/lib/db/dm-whispers.ts");
const { insertKnownLocation } = await import("../src/lib/db/locations.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { createNpcFromDraft } = await import("../src/lib/db/npcs.ts");
const { blankDraft } = await import("../src/lib/npcs/forge.ts");
const { setStanding } = await import("../src/lib/dm/faction-ranks.ts");
const { listEffects } = await import("../src/lib/db/active-effects.ts");
const { shopPerks } = await import("../src/lib/dm/faction-standing.ts");
const { factionsBlockFor } = await import("../src/lib/dm/faction-attention.ts");
const { shiftFactionPower } = await import("../src/lib/dm/faction-tools.ts");
const { hearNewsOnArrival } = await import("../src/lib/world/news.ts");
const { changePlace, hearPlaces } = await import("../src/lib/world/place-changes.ts");
const { forEachEventSince, subscribe, publishPersisted } = await import("../src/lib/events.ts");

const GOD = "Zorqualia";
const FACTION = "Vexmoor Hand";
const RANKS = [{ id: "zq-known", at: 1, name: "Zorqknown", gift: { name: "Zorqlamp" }, blessing: { name: "Zorqgrace", modifiers: [{ field: "save", mode: "add", value: 1 }] }, priceShift: -10 }];
const QUERIES = { facts: ["", "?secrets=1"], export: ["", "?format=md", "?format=md&copy=gm"], timeline: ["", "?secrets=1"] };

async function table({ human = false } = {}) {
  const world = await openWorld({ gameSettings: human ? { dmMode: "human" } : {} });
  const lead = world.campaign().ownerUserId;
  if (human) assert.ok(setHumanDm(world.campaignId, lead));
  else world.addHero({ name: "Lead" });
  const bo = world.addHero({ name: "Bo", user: world.addUser("Bo") });
  const known = insertFaction(world.campaignId, { name: "The Reed Court" });
  const god = insertFaction(world.campaignId, { name: GOD, kind: "deity", blurb: "Zorq sleeps.", ranks: RANKS, hidden: true });
  const hand = insertFaction(world.campaignId, { name: FACTION, blurb: "Vexmoor pays.", ranks: RANKS, hidden: true });
  const chunks = [];
  const stop = subscribe(world.campaignId, (chunk) => chunks.push(chunk), bo.userId);
  return { world, lead, bo, known, god, hand, chunks, stop };
}

const say = (world, content, authorType = "dm") => insertCampaignMessage({ campaignId: world.campaignId, seq: allocateSeq(world.campaignId), authorType, content });
const listed = async (world, userId) => JSON.parse((await read(world, userId, "factions")).text).factions.map((entry) => entry.name);
const settled = () => new Promise((resolve) => setTimeout(resolve, 60));

async function call(file, method, userId, params, body) {
  globalThis.__odmTestToken = mintSession(userId).token;
  const route = await import(pathToFileURL(path.join(import.meta.dirname, "../src/app/api/campaigns/[campaignId]", file, "route.ts")).href);
  const response = await route[method](new Request("http://localhost/x", { method, body: JSON.stringify(body) }), { params: Promise.resolve(params) });
  return { status: response.status, body: await response.json() };
}

for (const human of [false, true]) {
  await test(`${human ? "a person" : "the AI"} runs the table: a player reads a hidden god and faction nowhere on the server`, async () => {
    const { world, lead, bo, god, hand, chunks, stop } = await table({ human });
    const LEAK = new RegExp(`zorq|vexmoor|zq-|${god.id}|${hand.id}`, "i");
    const clean = (value, what) => {
      const text = typeof value === "string" ? value : JSON.stringify(value);
      const at = text.search(LEAK);
      assert.equal(at < 0 ? null : text.slice(Math.max(0, at - 120), at + 120), null, `${what} gives it away`);
    };
    // Everything that could name them: standing by the storyteller and by
    // the GM, a deed, a note, a place in their hands, their member's shop.
    assert.equal((await world.invoke("adjust_reputation", { faction: FACTION, delta: 2, reason: "Paid their toll." })).ok, true);
    assert.equal((await world.invoke("adjust_reputation", { faction: GOD, delta: 2, reason: "Woke it.", character: "Bo" })).ok, true);
    assert.equal((await world.invoke("faction_note", { faction: FACTION, note: `${FACTION} keeps a house by the quay.` })).ok, true);
    const agent = createNpcFromDraft(world.campaignId, { ...blankDraft(), name: "Quiet Ona", factionId: hand.id });
    await world.invoke("relationship_beat", { characterId: bo.id, subject: "Quiet Ona", beat: "laid_to_rest", faction: FACTION });
    const mill = insertKnownLocation({ campaignId: world.campaignId, name: "Millbrook" });
    assert.ok(!("error" in changePlace(world.campaignId, { locationId: mill.id, kind: "held", faction: hand.id, by: "gm" })));
    publishPersisted(world.campaignId, "party_updated", { party: getParty(world.campaignId) });
    await settled();
    stop();
    assert.ok(getParty(world.campaignId).reputation[hand.id] >= 2, "the number still moves");
    assert.deepEqual([getFaction(god.id).hidden, getFaction(hand.id).hidden], [true, true], "nothing the server wrote gave them away");

    let answered = 0;
    for (const route of routes) {
      for (const query of QUERIES[route] ?? [""]) {
        const out = await read(world, bo.userId, route, query);
        clean(out.text, `GET ${route}${query} (${out.status})`);
        if (out.status === 200) answered += 1;
      }
    }
    assert.ok(answered > 30, `${answered} routes answered the player`);
    clean(listRecentMessages(world.campaignId, 200), "the chronicle");
    clean(listWhispersForUser(world.campaignId, bo.userId), "their whispers");
    clean(chunks, "the live stream");
    const replayed = [];
    forEachEventSince(world.campaignId, 0, (event) => replayed.push(event), 500, bo.userId);
    clean(replayed, "the replayed stream");
    clean(publicCampaign(world.campaign()), "the campaign's own record");
    clean(factionsBlockFor(world.campaignId, { forTable: true }), "an answer out of character");
    assert.equal(shopPerks(world.campaignId, { keeperNpcId: agent.id, locationId: null }, bo.id), null, "nor by a price at their member's counter");
    assert.deepEqual(await listed(world, bo.userId), ["The Reed Court"]);
    assert.deepEqual(await listed(world, lead), ["The Reed Court", FACTION, GOD].sort((a, b) => a.localeCompare(b)), "whoever steers the story reads them all");
  });
}

await test("a player cannot pick it as a patron, in words that do not say it is there; the GM is told to show it first", async () => {
  const { world, lead, bo, god, stop } = await table({ human: true });
  stop();
  const pick = (userId, deityId) => call("factions/patron", "POST", userId, { campaignId: world.campaignId }, { characterId: bo.id, deityId });
  const refused = await pick(bo.userId, god.id);
  const absent = await pick(bo.userId, "no-such-god");
  assert.deepEqual(refused, absent);
  assert.equal(refused.status, 400);
  const told = await pick(lead, god.id);
  assert.equal(told.status, 409);
  assert.match(told.body.error, /has not heard of Zorqualia/);
  assert.deepEqual(getParty(world.campaignId).patrons, {});
});

await test("the story naming it makes it known; a player's guess, a whole-word near miss and a GM's secret do not", async () => {
  const { world, bo, god, hand, stop } = await table();
  stop();
  say(world, `Is there someone called ${GOD}?`, "player");
  say(world, `The Zorqualians left long ago.`);
  insertFact({ campaignId: world.campaignId, category: "world", subject: GOD, fact: `${GOD} stirs.`, knownBy: "dm", source: "manual" });
  insertFact({ campaignId: world.campaignId, category: "world", subject: GOD, fact: `${GOD} spoke to Bo.`, knownBy: [bo.id], source: "manual" });
  assert.equal(getFaction(god.id).hidden, true);
  say(world, `On the altar one name is cut deep: ${GOD.toUpperCase()}.`);
  assert.deepEqual([getFaction(god.id).hidden, getFaction(hand.id).hidden], [false, true], "only the one named");
  assert.deepEqual(await listed(world, bo.userId), ["The Reed Court", GOD]);
});

await test("a fact the party holds, and news it hears, tell of it too", async () => {
  const { world, hand, god, stop } = await table();
  stop();
  const mill = insertKnownLocation({ campaignId: world.campaignId, name: "Millbrook" });
  const { news } = changePlace(world.campaignId, { locationId: mill.id, kind: "held", faction: hand.id, by: "gm" });
  assert.equal(getFaction(hand.id).hidden, true, "a change the party has not heard of");
  markNewsHeard(world.campaignId, [news.id]);
  assert.equal(getFaction(hand.id).hidden, false);
  insertFact({ campaignId: world.campaignId, category: "world", subject: "the shrine", fact: `The shrine is ${GOD}'s.`, knownBy: "party", source: "manual" });
  assert.equal(getFaction(god.id).hidden, false);
});

await test("walking into a town does not tell the party of one by what the simulation moved off-screen", async () => {
  const { world, known, god, hand, stop } = await table();
  stop();
  const town = { ...insertKnownLocation({ campaignId: world.campaignId, name: "Millbrook" }), ambience: { bed: "town", music: "" } };
  shiftFactionPower(world.campaignId, god.id, 2, `Off-screen, ${GOD} grew stronger.`);
  insertFact({ campaignId: world.campaignId, category: "npc", subject: "Quiet Ona", fact: `Quiet Ona left the Reed Court for the ${FACTION}.`, knownBy: "dm", source: "simulation", news: true });
  shiftFactionPower(world.campaignId, known.id, 2, "Off-screen, The Reed Court grew stronger.");
  const heard = hearNewsOnArrival(world.campaign(), town, null).news;
  assert.deepEqual(heard, ["The Reed Court grew stronger."]);
  assert.deepEqual([getFaction(god.id).hidden, getFaction(hand.id).hidden], [true, true]);
  // Kept for the GM, and told like any other once the party knows of it.
  updateFaction(god.id, { hidden: false });
  assert.deepEqual(hearNewsOnArrival(world.campaign(), town, null).news, [`${GOD} grew stronger.`]);
});

await test("a place it holds reads as held, and by whom is not said until the party hears", async () => {
  const { world, bo, hand, stop } = await table();
  stop();
  const mill = insertKnownLocation({ campaignId: world.campaignId, name: "Millbrook" });
  changePlace(world.campaignId, { locationId: mill.id, kind: "held", faction: hand.id, by: "gm" });
  // Heard, and hidden again afterwards by the GM.
  hearPlaces(world.campaignId, ["Millbrook"]);
  assert.equal(getFaction(hand.id).hidden, false, "hearing of a place's holder is hearing of them");
  updateFaction(hand.id, { hidden: true });
  const seen = JSON.parse((await read(world, bo.userId, "places")).text).places[0];
  assert.deepEqual([seen.state.kind, seen.state.factionId, seen.state.factionName], ["held", "", ""]);
});

await test("what the standing had earned while it was a secret is told and given once it is known", async () => {
  const { world, bo, god, hand, stop } = await table();
  stop();
  setStanding(world.campaign(), getFaction(hand.id), 1);
  setStanding(world.campaign(), getFaction(god.id), 1, bo.id);
  assert.deepEqual(getParty(world.campaignId).rankEffects, [], "no blessing while hidden");
  say(world, `They call themselves the ${FACTION}, and they answer to ${GOD}.`);
  await settled();
  const lines = listRecentMessages(world.campaignId, 20).map((message) => message.content);
  assert.ok(lines.some((line) => /The party is now Zorqknown of (the )?Vexmoor Hand/i.test(line)), lines.join(" | "));
  assert.ok(lines.findIndex((line) => /answer to/.test(line)) < lines.findIndex((line) => /Zorqknown/.test(line)), "after the passage that named them");
  assert.ok(!lines.some((line) => /Bo now stands/.test(line)), "a god's favour stays its worshipper's own");
  assert.match(listWhispersForUser(world.campaignId, bo.userId).map((whisper) => whisper.content).join("\n"), /Bo now stands as Zorqknown in the favour of Zorqualia/);
  assert.ok(getParty(world.campaignId).rankEffects.length >= 2);
  const before = listRecentMessages(world.campaignId, 50).length;
  say(world, `${FACTION} again.`);
  await settled();
  assert.equal(listRecentMessages(world.campaignId, 50).length, before + 1, "told once");
});

await test("the GM marks one, shows it, and is refused where someone worships it", async () => {
  const { world, lead, bo, known, god, stop } = await table({ human: true });
  stop();
  const patch = (factionId, body, userId = lead) => call("factions/[factionId]", "PATCH", userId, { campaignId: world.campaignId, factionId }, body);
  assert.equal((await patch(known.id, { hidden: true })).body.faction.hidden, true);
  assert.deepEqual(await listed(world, bo.userId), []);
  assert.equal((await patch(known.id, { hidden: false }, bo.userId)).status, 403, "a player shows nothing");
  assert.equal((await patch(god.id, { hidden: false })).status, 200);
  assert.deepEqual(await listed(world, bo.userId), [GOD]);
  setParty(world.campaignId, { ...getParty(world.campaignId), patrons: { [bo.id]: god.id } });
  const refused = await patch(god.id, { hidden: true });
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /Zorqualia is the patron god of Bo/);
  const made = await call("factions", "POST", lead, { campaignId: world.campaignId }, { name: "Ashen Circle" });
  assert.equal(made.body.faction.hidden, false, "a new one is known");
});

await test("a faction hidden again takes back the blessing that names it on a hero's sheet", async () => {
  const { world, lead, bo, known, stop } = await table({ human: true });
  stop();
  updateFaction(known.id, { ranks: RANKS });
  setStanding(world.campaign(), getFaction(known.id), 2);
  const named = () => listEffects(world.campaignId, { kind: "character", id: bo.id }).filter((effect) => effect.source.includes("Reed Court"));
  assert.equal(named().length, 1, "the rank's blessing is on the hero");
  await call("factions/[factionId]", "PATCH", lead, { campaignId: world.campaignId, factionId: known.id }, { hidden: true });
  assert.deepEqual(named(), []);
});

await test("the storyteller reads which are hidden, and a table with none reads nothing new", async () => {
  const { world, god, hand, stop } = await table();
  stop();
  const block = factionsBlockFor(world.campaignId);
  assert.match(block, /Vexmoor Hand .*\| the party has not heard of it/);
  assert.equal(block.match(/has not heard of it/g).length, 2);
  updateFaction(god.id, { hidden: false });
  updateFaction(hand.id, { hidden: false });
  assert.doesNotMatch(factionsBlockFor(world.campaignId), /not heard/);
});

await test("a workshop's own hand never shows what it hides, whatever its prep says", async () => {
  const { world, god, stop } = await table();
  stop();
  getDatabase().prepare(`UPDATE campaigns SET kind = 'workshop' WHERE id = ?`).run(world.campaignId);
  insertFact({ campaignId: world.campaignId, category: "world", subject: GOD, fact: `${GOD} is worshipped below.`, knownBy: "party", source: "manual" });
  say(world, `${GOD} is named here.`);
  assert.equal(getFaction(god.id).hidden, true);
  assert.ok(listActiveFacts(world.campaignId).length);
});

finish();
