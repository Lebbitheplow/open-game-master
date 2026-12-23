// A god's favour is between a worshipper and whoever runs the story
// (src/lib/dm/faction-ranks.ts): everyone may know whom a character
// worships, and nobody else at the table is sent how the god regards them.
// The suite moves favour every way it moves (the storyteller's tool, a deed,
// the GM's ladder), then reads the server as another player: every GET a
// campaign has, every message, fact and offer, the event log replayed and
// the stream as it went out live. Not one may hold the favour, the rank or
// what the rank brings. The worshipper's own player reads it all; the GM reads
// it in Factions and in the private note, and a character's private facts stay
// their player's, whoever asks.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-god-favour-private");

const { mintSession } = await import("../src/lib/auth.ts");
const { setHumanDm, joinByInviteCode, setCampaignStatus } = await import("../src/lib/db/campaigns.ts");
const { insertFaction, getFaction } = await import("../src/lib/db/factions.ts");
const { getParty, setParty } = await import("../src/lib/db/party.ts");
const { listEffects } = await import("../src/lib/db/active-effects.ts");
const { listActiveFacts, insertFact } = await import("../src/lib/db/facts.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { listWhispersForUser } = await import("../src/lib/db/dm-whispers.ts");
const { listOpenItemProposals } = await import("../src/lib/db/item-proposals.ts");
const { getSheetById } = await import("../src/lib/db/sheets.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { createNpcFromDraft } = await import("../src/lib/db/npcs.ts");
const { blankDraft } = await import("../src/lib/npcs/forge.ts");
const { setStanding } = await import("../src/lib/dm/faction-ranks.ts");
const { factionsBlockFor } = await import("../src/lib/dm/faction-attention.ts");
const { rollEffectExtras } = await import("../src/lib/dm/effect-tools.ts");
const { effectsUpdate } = await import("../src/lib/db/active-effects.ts");
const { backfillPrivateFavour } = await import("../src/lib/db/private-favour-backfill.ts");
const { forEachEventSince, subscribe, publishPersisted } = await import("../src/lib/events.ts");

const GOD = "The Morning Lord";
// Words no payload could hold by chance: a rank's name, its title, its
// blessing and its gift are each made of them.
const RANKS = [
  { id: "qz-doubted", at: -2, name: "Quazdoubted", blessing: { name: "Quazshadow", modifiers: [{ field: "check", mode: "disadvantage" }] } },
  { id: "qz-devout", at: 2, name: "Quazdevout", title: "Quaztitle", gift: { name: "Dawn censer", priceCp: 500 }, blessing: { name: "Quazgrace", modifiers: [{ field: "save", mode: "add", value: 1 }] } },
  { id: "qz-chosen", at: 4, name: "Quazchosen", priceShift: -20 },
  { id: "qz-exalted", at: 5, name: "Quazexalted" },
];
// A rank by name or id, a favour that moved, a favour read as a number.
const LEAK = /quaz|qz-|'s favour with|favour of The Morning Lord|"favour":\s*-?[1-9]|"favour":\s*\{\s*"/i;

const leakIn = (value) => {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  const at = text.search(LEAK);
  return at < 0 ? null : text.slice(Math.max(0, at - 120), at + 160);
};
const clean = (value, what) => assert.equal(leakIn(value), null, `${what} gives a god's favour away`);

// Everything a table can be read by: the campaign's own GET routes that need
// no more than the campaign's id, found on disk so a new one is read too.
const base = path.join(import.meta.dirname, "..", "src", "app", "api", "campaigns", "[campaignId]");
const routes = fs
  .readdirSync(base, { recursive: true })
  .map(String)
  .filter((file) => path.basename(file) === "route.ts" && !file.includes("["))
  .filter((file) => /export async function GET\b/.test(fs.readFileSync(path.join(base, file), "utf8")))
  .map((file) => path.dirname(file).split(path.sep).join("/"))
  // The stream never ends; it is read below, live and replayed.
  .filter((route) => route !== "events")
  .sort();
const handlers = new Map();
for (const route of routes) {
  handlers.set(route, (await import(pathToFileURL(path.join(base, route, "route.ts")).href)).GET);
}

async function read(world, userId, route, query = "") {
  globalThis.__odmTestToken = mintSession(userId).token;
  const url = `http://localhost/api/campaigns/${world.campaignId}${route === "." ? "" : `/${route}`}${query}`;
  const request = new Request(url, { headers: { authorization: `Bearer ${globalThis.__odmTestToken}` } });
  Object.defineProperty(request, "nextUrl", { value: new URL(url) });
  const response = await handlers.get(route)(request, { params: Promise.resolve({ campaignId: world.campaignId }) });
  return { status: response.status, text: await response.text() };
}

const QUERIES = { facts: ["", "?secrets=1"], export: ["", "?format=md", "?format=md&copy=gm"], timeline: ["", "?secrets=1"], factions: [""], codex: [""] };

// A table with a worshipper, a player beside them, and whoever runs it:
// a person in the GM's seat, or the AI with the lead steering.
async function table({ human = false, gameSettings = {} } = {}) {
  const world = await openWorld({ gameSettings: { ...gameSettings, ...(human ? { dmMode: "human" } : {}) } });
  const lead = world.campaign().ownerUserId;
  if (human) assert.ok(setHumanDm(world.campaignId, lead));
  else world.addHero({ name: "Lead" });
  const seat = (name) => {
    const user = world.addUser(name);
    return world.addHero({ name, user });
  };
  const aria = seat("Aria");
  const bo = seat("Bo");
  const god = insertFaction(world.campaignId, { name: GOD, kind: "deity", blurb: "Lord of the first light.", values: { honours: ["laid_to_rest"], abhors: ["necromancy"] }, ranks: RANKS });
  setParty(world.campaignId, { ...getParty(world.campaignId), patrons: { [aria.id]: god.id } });
  const heard = new Map([aria.userId, bo.userId, lead].map((userId) => [userId, []]));
  const stop = [...heard].map(([userId, chunks]) => subscribe(world.campaignId, (chunk) => chunks.push(chunk), userId));
  return { world, lead, aria, bo, god, heard, stop: () => stop.forEach((end) => end()) };
}

async function moveEveryWay({ world, aria, god }) {
  const prayed = await world.invoke("adjust_reputation", { faction: GOD, delta: 2, reason: "Kept the long vigil." });
  assert.equal(prayed.ok, true, prayed.error);
  createNpcFromDraft(world.campaignId, { ...blankDraft(), name: "Witness Ona" });
  const buried = await world.invoke("relationship_beat", { characterId: aria.id, subject: "Witness Ona", beat: "laid_to_rest" });
  assert.equal(buried.ok, true, buried.error);
  setStanding(world.campaign(), getFaction(god.id), 4, aria.id);
  // The party's record goes round again whenever its pack or road moves.
  publishPersisted(world.campaignId, "party_updated", { party: getParty(world.campaignId) });
}

for (const human of [false, true]) {
  const shape = human ? "a person runs the table" : "the AI runs the table";

  await test(`${shape}: another player reads no favour, rank or perk anywhere on the server`, async () => {
    const made = await table({ human });
    const { world, aria, bo, heard, stop } = made;
    await moveEveryWay(made);
    stop();
    assert.equal(getParty(world.campaignId).favour[aria.id][made.god.id], 4);
    assert.ok(routes.length > 60, `found ${routes.length} routes`);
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
    clean(heard.get(bo.userId), "the live stream");
    const replayed = [];
    forEachEventSince(world.campaignId, 0, (event) => replayed.push(event), 500, bo.userId);
    assert.ok(replayed.some((event) => event.type === "party_updated") && replayed.some((event) => event.type === "effects_updated"));
    clean(replayed, "the replayed stream");
    const stored = getDatabase().prepare(`SELECT payload_json FROM campaign_events WHERE campaign_id = ?`).all(world.campaignId);
    clean(stored.map((row) => row.payload_json), "the event log itself");
  });

  await test(`${shape}: the worshipper's own player and the GM read all of it`, async () => {
    const made = await table({ human });
    const { world, aria, lead, heard, stop } = made;
    await moveEveryWay(made);
    stop();
    const own = JSON.parse((await read(world, aria.userId, "factions")).text).factions[0];
    assert.deepEqual(own.worshippers.map((entry) => [entry.name, entry.favour, entry.rankId, entry.nextRankId]), [["Aria", 4, "qz-chosen", "qz-exalted"]]);
    assert.deepEqual(own.ranks.map((rank) => rank.id), ["qz-chosen", "qz-exalted"], "the rank held and the next, not the ladder");
    const gm = JSON.parse((await read(world, lead, "factions")).text).factions[0];
    assert.equal(gm.ranks.length, RANKS.length, "whoever steers the story reads the whole ladder");
    assert.equal(gm.worshippers[0].favour, 4);
    const notes = listWhispersForUser(world.campaignId, aria.userId).map((whisper) => whisper.content).join("\n");
    assert.match(notes, /Aria now stands as Quazdevout in the favour of The Morning Lord\. It brings: title "Quaztitle"; blessing Quazgrace/);
    assert.match(notes, /Aria receives Dawn censer as Quazdevout's gift/);
    if (human) {
      assert.match(listWhispersForUser(world.campaignId, lead).map((whisper) => whisper.content).join("\n"), /Quazchosen/, "the person in the GM's seat is told as well");
    }
    const effects = (text) => JSON.parse(text).effects.map((effect) => effect.name);
    assert.ok(effects((await read(world, aria.userId, "dm/effects")).text).includes("Quazgrace"), "their own blessing is on their list");
    assert.ok(effects((await read(world, lead, "dm/effects")).text).includes("Quazgrace"));
    assert.ok(heard.get(aria.userId).some((chunk) => /effects_updated/.test(chunk) && /Quazgrace/.test(chunk)), "and reached them live");
    const replayed = [];
    forEachEventSince(world.campaignId, 0, (event) => replayed.push(event), 500, aria.userId);
    assert.ok(replayed.some((event) => event.type === "effects_updated" && JSON.stringify(event).includes("Quazgrace")), "and on a reconnect");
    assert.match((await read(world, aria.userId, "facts")).text, /Aria's favour with The Morning Lord rose/);
  });

  await test(`${shape}: a fact only one character knows stays their player's, with the GM's secrets asked for`, async () => {
    const made = await table({ human });
    const { world, aria, bo, lead, stop } = made;
    await moveEveryWay(made);
    stop();
    insertFact({ campaignId: world.campaignId, category: "lore", subject: "Aria", fact: "Aria burned the Wexford letter.", knownBy: [aria.id], source: "manual" });
    insertFact({ campaignId: world.campaignId, category: "lore", subject: "The mill", fact: "The miller is the Wexford spy.", knownBy: "dm", source: "manual" });
    assert.match((await read(world, aria.userId, "facts")).text, /burned the Wexford letter/, "their own player reads it");
    for (const [route, query] of [["facts", "?secrets=1"], ["timeline", "?secrets=1"], ["codex", ""], ["export", "?format=md&copy=gm"]]) {
      for (const userId of [lead, bo.userId]) {
        const out = await read(world, userId, route, query);
        assert.doesNotMatch(out.text, /burned the Wexford letter/, `GET ${route}${query}`);
        assert.doesNotMatch(out.text, /'s favour with The Morning Lord/, `GET ${route}${query}`);
      }
    }
    assert.match((await read(world, lead, "facts", "?secrets=1")).text, /miller is the Wexford spy/, "the GM's own secrets are still theirs");
  });
}

await test("everyone reads who worships whom, and a player with no tie to a god reads none of its ladder", async () => {
  const { world, bo, stop } = await table();
  stop();
  const seen = JSON.parse((await read(world, bo.userId, "factions")).text).factions[0];
  assert.deepEqual(seen.faithful.map((entry) => entry.name), ["Aria"]);
  assert.deepEqual([seen.worshippers, seen.ranks], [[], []]);
  assert.equal(seen.name, GOD);
});

await test("favour with a god who is not the character's patron is as private", async () => {
  const { world, aria, bo, stop } = await table();
  const out = await world.invoke("adjust_reputation", { faction: GOD, delta: -2, reason: "Mocked the rite.", character: "Bo" });
  assert.equal(out.ok, true, out.error);
  stop();
  const beside = JSON.parse((await read(world, aria.userId, "factions")).text).factions[0];
  assert.deepEqual([beside.worshippers.map((entry) => entry.name), beside.ranks.map((rank) => rank.id)], [["Aria"], ["qz-devout"]], "Aria reads her own next rank and nothing of Bo");
  clean((await read(world, aria.userId, "facts")).text, "Aria's facts");
  const own = JSON.parse((await read(world, bo.userId, "factions")).text).factions[0];
  assert.deepEqual(own.worshippers.map((entry) => [entry.name, entry.favour, entry.patron, entry.rankId]), [["Bo", -2, false, "qz-doubted"]]);
});

await test("a recap, a Codex page and what is written from the facts keep it to the worshipper", async () => {
  const made = await table();
  const { world, aria, bo, stop } = made;
  await moveEveryWay(made);
  stop();
  const { ownFactsIn, partyFactsIn } = await import("../src/lib/dm/session-recap-logic.ts");
  const { recapMaterial, renderRecapMaterial } = await import("../src/lib/dm/recap-logic.ts");
  const { factsOnFileFor } = await import("../src/lib/dm/fact-consolidation.ts");
  const facts = listActiveFacts(world.campaignId);
  const span = { fromSeq: 0, toSeq: 1_000_000 };
  clean(partyFactsIn(facts, span), "the session recap's party page");
  clean(ownFactsIn(facts, bo.id, span), "the other player's own page");
  assert.ok(leakIn(ownFactsIn(facts, aria.id, span)), "the worshipper's own page may tell it");
  clean(renderRecapMaterial(recapMaterial({ chapters: [], facts, quests: [], arcs: [] }, false)), "the returning table's recap");
  clean((await factsOnFileFor(world.campaignId, [])).text, "what a chapter's facts are reworded from");
  const { GET } = await import("../src/app/api/campaigns/[campaignId]/codex/[kind]/[entryId]/route.ts");
  const cast = JSON.parse((await read(world, bo.userId, "codex")).text);
  const entries = Object.values(cast).filter(Array.isArray).flat().filter((entry) => entry?.id && entry?.kind);
  for (const entry of entries) {
    globalThis.__odmTestToken = mintSession(bo.userId).token;
    const page = await GET(new Request("http://localhost/x"), { params: Promise.resolve({ campaignId: world.campaignId, kind: entry.kind, entryId: entry.id }) });
    clean(await page.text(), `the Codex page of ${entry.name}`);
  }
});

await test("a gift waits as an offer its own player alone sees, answers and hears settled", async () => {
  const { world, aria, bo, god, heard, stop } = await table({ gameSettings: { inventoryApprovals: true } });
  setStanding(world.campaign(), getFaction(god.id), 2, aria.id);
  const offer = listOpenItemProposals(world.campaignId)[0];
  assert.equal(offer.ownerOnly, true);
  const { POST } = await import("../src/app/api/campaigns/[campaignId]/item-proposals/[proposalId]/route.ts");
  const answer = async (userId, action) => {
    globalThis.__odmTestToken = mintSession(userId).token;
    return POST(new Request("http://localhost/x", { method: "POST", body: JSON.stringify({ action }) }), { params: Promise.resolve({ campaignId: world.campaignId, proposalId: offer.id }) });
  };
  assert.doesNotMatch((await read(world, bo.userId, "item-proposals")).text, /censer/, "the other player is not shown the offer");
  assert.equal((await answer(bo.userId, "approve")).status, 404, "nor told there is one");
  assert.equal((await answer(aria.userId, "approve")).status, 200);
  stop();
  assert.ok(getSheetById(aria.id).equipment.some((item) => item.name === "Dawn censer"));
  assert.doesNotMatch(JSON.stringify(listRecentMessages(world.campaignId, 100)), /censer/, "no table line for the offer or its answer");
  assert.match(listWhispersForUser(world.campaignId, aria.userId).map((whisper) => whisper.content).join("\n"), /Dawn censer/);
  clean(heard.get(bo.userId), "the live stream");
});

await test("a roll the blessing helps names no god in its breakdown, which the whole table reads", async () => {
  const { world, aria, god, stop } = await table();
  setStanding(world.campaign(), getFaction(god.id), 2, aria.id);
  stop();
  const extras = rollEffectExtras(world.campaignId, aria.id, "saving_throw");
  assert.equal(extras.effectBonus, 1, "it still moves the number");
  clean(extras.effectNote, "the breakdown");
});

await test("the storyteller keeps the full view; an answer the whole table reads is given names alone", async () => {
  const { world, aria, god, stop } = await table();
  setStanding(world.campaign(), getFaction(god.id), 2, aria.id);
  stop();
  assert.match(factionsBlockFor(world.campaignId), /The Morning Lord \(a god; favour: Aria \+2 Quazdevout\)/);
  assert.match(factionsBlockFor(world.campaignId), /only that player learns of it/);
  const open = factionsBlockFor(world.campaignId, { forTable: true });
  clean(open, "the out-of-character block");
  assert.match(open, /worshipped by Aria/);
});

await test("the party's standing with a faction stays the table's, ladder and all", async () => {
  const { world, bo, stop } = await table();
  const court = insertFaction(world.campaignId, { name: "The Reed Court", ranks: [{ id: "friend", at: 1, name: "Friend of the Court", blessing: { name: "Reed-blessed", modifiers: [{ field: "save", mode: "add", value: 1 }] } }, { id: "blade", at: 3, name: "Sworn Blade" }] });
  setStanding(world.campaign(), getFaction(court.id), 1);
  stop();
  const seen = JSON.parse((await read(world, bo.userId, "factions")).text).factions.find((entry) => entry.id === court.id);
  assert.deepEqual([seen.standing, seen.rankId, seen.nextRankId, seen.ranks.length], [1, "friend", "blade", 2]);
  assert.ok(listRecentMessages(world.campaignId, 50).some((message) => /The party is now Friend of the Court/.test(message.content)));
  assert.ok(JSON.parse((await read(world, bo.userId, "dm/effects")).text).effects.some((effect) => effect.name === "Reed-blessed"));
});

await test("a table from before is put right once: its facts, its blessings and its event log", async () => {
  const { world, aria, bo, god, stop } = await table();
  setStanding(world.campaign(), getFaction(god.id), 2, aria.id);
  stop();
  const db = getDatabase();
  // As the version before wrote them.
  db.prepare(`UPDATE active_effects SET visible = 1, owner_only = 0 WHERE campaign_id = ?`).run(world.campaignId);
  const old = (fact) => insertFact({ campaignId: world.campaignId, category: "world", subject: GOD, fact, knownBy: "party", source: "manual" });
  old(`Aria's favour with ${GOD} rose: Kept the vigil.`);
  old(`Somebody Gone's favour with ${GOD} fell: Broke the fast.`);
  old(`${GOD} keeps a shrine at the ford.`);
  const seq = publishPersisted(world.campaignId, "effects_updated", { effects: [] });
  db.prepare(`UPDATE campaign_events SET payload_json = ? WHERE campaign_id = ? AND seq = ?`).run(JSON.stringify(effectsUpdate(world.campaignId)), world.campaignId, seq);
  assert.ok(leakIn((await read(world, bo.userId, "dm/effects")).text), "the old rows were open to the table");
  backfillPrivateFavour(db);
  clean((await read(world, bo.userId, "dm/effects")).text, "the blessing");
  assert.equal(listEffects(world.campaignId).find((effect) => effect.name === "Quazgrace").ownerOnly, true);
  assert.deepEqual(listActiveFacts(world.campaignId).filter((fact) => fact.subject === GOD.toLowerCase()).map((fact) => fact.knownBy).sort((a, b) => String(a).localeCompare(String(b))), [[aria.id], "dm", "party"].sort((a, b) => String(a).localeCompare(String(b))));
  const replayed = [];
  forEachEventSince(world.campaignId, 0, (event) => replayed.push(event), 500, bo.userId);
  clean(replayed, "the old log, replayed");
});

finish();
