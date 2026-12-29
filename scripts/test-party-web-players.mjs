// The web of what the party knows as a player is sent it
// (/world/party-web, src/lib/worldforge/party-web.ts partyWebAnswer). The
// GM's half is scripts/test-party-web.mjs; this is the leak side:
//   - an unmarked link between two known entries is not sent;
//   - a marked link with an unknown end is not sent, only its blank ring;
//   - a hidden truth nobody marked casts no ring;
//   - a false belief marked known reads exactly as a true link does;
//   - a ring carries nothing that names, types or points at its entry;
//   - no entry the party has not received is named anywhere in the answer;
//   - a rank is not sent;
//   - every member is answered the same, a stranger and nobody are refused;
//   - what the GM's own routes answer is unchanged;
//   - every seat is told when the web changed, and only then.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { call, seats, signOut } from "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-party-web-players");
const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const world = await openWorld({ gameSettings: { dmMode: "human" } });
const seat = await seats(world);
const { parseRef, refOf } = await import("../src/lib/worldforge/model.ts");
const { partyDrawing, partyWebAnswer, withPartyMark } = await import("../src/lib/worldforge/party-web.ts");
const { docOps } = await import("../src/lib/worldforge/ops.ts");
const npcs = await import("../src/lib/db/npcs.ts");
const locations = await import("../src/lib/db/locations.ts");
const { insertFaction } = await import("../src/lib/db/factions.ts");
const { insertLoreEntry } = await import("../src/lib/db/lore.ts");
const { getWorldDoc } = await import("../src/lib/db/world-forge.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { subscribe } = await import("../src/lib/events.ts");

const link = (id, from, to, extra = {}) => ({ id, from, to, label: "allied with", veracity: "known", oneway: false, rank: "", ...extra });

// ---- The answer, from the rules alone ----

const named = {
  lore: { entries: [{ id: "pact", title: "The Salt Pact", body: "Signed at low tide." }] },
  places: [{ id: "mill", name: "The Old Mill", visited: true }],
  factions: [{ id: "salt", name: "The Salt Guild", blurb: "Traders.", attitude: "neutral" }],
  people: [{ id: "mira", name: "Mira Vance" }, { id: "ivo", name: "Ivo Vance" }],
};
const entries = ["npc:mira", "npc:ivo", "npc:oswin", "location:mill", "location:vault", "faction:salt", "faction:veil", "lore:pact", "lore:heresy"];

await test("a known entry is sent by ref and by the name the players' projection gives it, and by nothing else", () => {
  const answer = partyWebAnswer({ entries, links: [], world: named });
  assert.deepEqual(answer.entries, [
    { ref: "npc:mira", name: "Mira Vance" },
    { ref: "npc:ivo", name: "Ivo Vance" },
    { ref: "location:mill", name: "The Old Mill" },
    { ref: "faction:salt", name: "The Salt Guild" },
    { ref: "lore:pact", name: "The Salt Pact" },
  ]);
  assert.deepEqual(answer, { entries: answer.entries, links: [], outlines: [], ties: [] }, "four parts and no more");
  assert.equal(JSON.stringify(answer).includes("low tide"), false, "an entry's text is its own page's to show");
});

await test("an unmarked link between two known entries is not sent", () => {
  const links = [link("l_wed", "npc:mira", "npc:ivo", { label: "spouse of" }), link("l_trade", "npc:mira", "faction:salt", { label: "trades with", partyKnows: true })];
  const answer = partyWebAnswer({ entries, links, world: named });
  assert.deepEqual(answer.links, [{ id: "l_trade", from: "npc:mira", to: "faction:salt", label: "trades with", oneway: false }]);
  const sent = JSON.stringify(answer);
  assert.equal(sent.includes("spouse of") || sent.includes("l_wed"), false, "neither its words nor its id");
  assert.deepEqual(answer.ties, [], "and two known ends cast no ring");
});

await test("a marked link with an unknown end is not sent: a blank ring and a wordless line stand for it", () => {
  const answer = partyWebAnswer({ entries, links: [link("l_kin", "npc:mira", "npc:oswin", { label: "sibling of", partyKnows: true })], world: named });
  assert.deepEqual(answer.links, []);
  assert.deepEqual(answer.outlines, [{ id: "beyond:1" }]);
  assert.deepEqual(answer.ties, [{ from: "npc:mira", to: "beyond:1" }]);
  const sent = JSON.stringify(answer);
  for (const held of ["sibling of", "l_kin", "oswin"]) assert.equal(sent.includes(held), false, `"${held}" is not sent`);
});

await test("a hidden truth nobody marked casts no ring", () => {
  const hidden = link("l_heir", "npc:mira", "npc:oswin", { label: "child of", veracity: "hidden" });
  assert.deepEqual(partyWebAnswer({ entries, links: [hidden], world: named }), partyWebAnswer({ entries, links: [], world: named }), "the answer is the one a world without the link gives");
  assert.deepEqual(partyWebAnswer({ entries, links: [withPartyMark(hidden, true)], world: named }).outlines, [{ id: "beyond:1" }], "found out, it does");
});

await test("a false belief the party holds reads exactly as a true link does", () => {
  const answers = ["known", "believed", "hidden"].map((veracity) => JSON.stringify(partyWebAnswer({ entries, links: [link("l_wed", "npc:mira", "npc:ivo", { label: "spouse of", veracity, partyKnows: true })], world: named })));
  assert.equal(answers[1], answers[0], "a false belief");
  assert.equal(answers[2], answers[0], "a hidden truth the party found out");
  for (const word of ["veracity", "believed", "hidden", "known", "partyKnows", "imported"]) assert.equal(answers[0].includes(word), false, `no "${word}" in what is sent`);
  assert.deepEqual(Object.keys(JSON.parse(answers[0]).links[0]).sort(), ["from", "id", "label", "oneway", "to"]);
});

await test("a rank is not sent: a faction's own panel tells it only to the player it is about", () => {
  const answer = partyWebAnswer({ entries, links: [link("l_in", "npc:mira", "faction:salt", { label: "member of", rank: "Quartermaster", partyKnows: true })], world: named });
  assert.equal(answer.links.length, 1);
  assert.equal(JSON.stringify(answer).includes("Quartermaster"), false);
});

await test("a ring has no identifying field, and its id is no entry's ref", () => {
  const links = [
    link("l1", "npc:mira", "npc:oswin", { label: "sibling of" }),
    link("l2", "location:vault", "npc:ivo", { label: "guarded by", oneway: true }),
    link("l3", "faction:veil", "faction:salt", { label: "rival of", veracity: "believed" }),
    link("l4", "lore:heresy", "lore:pact", { label: "contradicts", partyKnows: true }),
  ];
  const answer = partyWebAnswer({ entries, links, world: named });
  assert.equal(answer.outlines.length, 4);
  for (const ring of answer.outlines) {
    assert.deepEqual(Object.keys(ring), ["id"]);
    assert.equal(entries.includes(ring.id), false);
    assert.equal(parseRef(ring.id), null, "it reads as no ref at all");
    for (const real of ["oswin", "vault", "veil", "heresy"]) assert.equal(ring.id.includes(real), false);
  }
  for (const tie of answer.ties) assert.deepEqual(Object.keys(tie).sort(), ["from", "to"]);
  // What a ring is called does not follow the entry it stands for: the same
  // links in another order number the rings anew.
  const turned = partyWebAnswer({ entries, links: [...links].reverse(), world: named });
  assert.deepEqual(turned.outlines, answer.outlines, "the same ids");
  assert.notDeepEqual(turned.ties, answer.ties, "standing for other entries");
});

await test("an entry the party has not received is named nowhere in the answer", () => {
  // The world's own names for what the party does not know, as the GM's
  // document and records hold them. None may appear, whatever links reach.
  const unknown = { "npc:oswin": "Oswin Grey", "location:vault": "The Sunken Vault", "faction:veil": "The Veiled Hand", "lore:heresy": "The Tidewater Heresy" };
  const links = Object.keys(unknown).flatMap((ref, index) => [
    link(`a${index}`, "npc:mira", ref, { label: `tied to ${unknown[ref]}`, partyKnows: true }),
    link(`b${index}`, ref, "npc:ivo", { label: "watches", veracity: "believed", oneway: true }),
    link(`c${index}`, ref, Object.keys(unknown)[(index + 1) % 4], { label: "serves", partyKnows: true }),
  ]);
  const sent = JSON.stringify(partyWebAnswer({ entries, links, world: named }));
  for (const [ref, name] of Object.entries(unknown)) {
    assert.equal(sent.includes(name), false, `${name} is not named`);
    assert.equal(sent.includes(ref), false, `${ref} is not pointed at`);
    assert.equal(sent.includes(parseRef(ref).id), false, `nor is its id`);
  }
  assert.equal(sent.includes("tied to") || sent.includes("watches") || sent.includes("serves"), false, "nor the words of any link that reaches one");
});

await test("the drawing: loose entries stand apart, and a ring is drawn only beside an entry on show", () => {
  const drawn = partyDrawing({ entries: ["a", "b", "c", "d"], links: [{ from: "a", to: "b" }], ties: [{ from: "c", to: "beyond:1" }, { from: "z", to: "beyond:2" }], whole: true });
  assert.deepEqual(drawn, { nodes: ["a", "b", "c", "beyond:1"], ties: [{ from: "c", to: "beyond:1" }], loose: ["d"], more: 0 });
  const centred = partyDrawing({ entries: ["a", "b", "d"], links: [{ from: "a", to: "b" }], ties: [], whole: false });
  assert.deepEqual(centred.loose, [], "a neighbourhood has no loose entries");
  const many = Array.from({ length: 30 }, (_, index) => `n${index}`);
  const crowd = partyDrawing({ entries: many, links: [], ties: [], whole: true });
  assert.equal(crowd.loose.length, 24);
  assert.equal(crowd.more, 6);
  assert.deepEqual(crowd.nodes, []);
});

// ---- Through the database and the route ----

const id = world.campaignId;
world.signIn(seat.dm);
const worldRoute = await world.route("campaigns/[campaignId]/world");
const playerViewRoute = await world.route("campaigns/[campaignId]/world/player-view");
const partyWebRoute = await world.route("campaigns/[campaignId]/world/party-web");

const mira = npcs.upsertNpc({ campaignId: id, name: "Mira Vance" });
const ivo = npcs.upsertNpc({ campaignId: id, name: "Ivo Vance" });
const oswin = npcs.upsertNpc({ campaignId: id, name: "Oswin Grey" });
npcs.markNpcMet(mira.id);
npcs.markNpcMet(ivo.id);
const mill = locations.insertKnownLocation({ campaignId: id, name: "The Old Mill" });
const veil = insertFaction(id, { name: "The Veiled Hand", hidden: true });
const guild = insertFaction(id, { name: "The Salt Guild" });
const pact = insertLoreEntry({ campaignId: id, category: "history", title: "The Salt Pact", body: "Signed at low tide.", tags: [], visibility: "party" });
const heresy = insertLoreEntry({ campaignId: id, category: "religion", title: "The Tidewater Heresy", body: "Oswin wrote it.", tags: [], visibility: "dm" });
const forOne = insertLoreEntry({ campaignId: id, category: "history", title: "A Letter For One", body: "Burn after reading.", tags: [], visibility: "party", audience: [seat.player.id] });
const ref = {
  mira: refOf("npc", mira.id),
  ivo: refOf("npc", ivo.id),
  oswin: refOf("npc", oswin.id),
  mill: refOf("location", mill.id),
  veil: refOf("faction", veil.id),
  guild: refOf("faction", guild.id),
  pact: refOf("lore", pact.id),
  heresy: refOf("lore", heresy.id),
  forOne: refOf("lore", forOne.id),
};
const seeded = [
  link("l_wed", ref.mira, ref.ivo, { label: "spouse of", veracity: "believed", partyKnows: true }),
  link("l_trade", ref.mira, ref.guild, { label: "trades with" }),
  link("l_kin", ref.mira, ref.oswin, { label: "sibling of", partyKnows: true }),
  link("l_heir", ref.ivo, ref.veil, { label: "sworn to", veracity: "hidden" }),
  link("l_writ", ref.pact, ref.heresy, { label: "answered by" }),
  link("l_rank", ref.ivo, ref.guild, { label: "member of", rank: "Quartermaster", partyKnows: true }),
  link("l_note", ref.forOne, ref.mira, { label: "written to", partyKnows: true }),
];
{
  const before = getWorldDoc(id);
  const added = await call(worldRoute, "PATCH", { ops: docOps(before, { links: seeded }) }, { campaignId: id });
  assert.equal(added.status, 200, JSON.stringify(added.json).slice(0, 400));
}

const asked = async (user) => {
  if (user) world.signIn(user);
  else signOut();
  const answer = await call(partyWebRoute, "GET", undefined, { campaignId: id }, `http://test/api/campaigns/${id}/world/party-web`);
  world.signIn(seat.dm);
  return answer;
};

await test("a player is answered the party's web, and nothing of the rest of the world", async () => {
  const answer = await asked(seat.player);
  assert.equal(answer.status, 200, JSON.stringify(answer.json).slice(0, 400));
  const web = answer.json;
  assert.deepEqual(Object.keys(web).sort(), ["entries", "links", "outlines", "ties"]);
  const sent = new Map(web.entries.map((entry) => [entry.ref, entry.name]));
  assert.equal(sent.get(ref.mira), "Mira Vance");
  assert.equal(sent.get(ref.ivo), "Ivo Vance");
  assert.equal(sent.get(ref.guild), "The Salt Guild");
  assert.equal(sent.get(ref.pact), "The Salt Pact");
  for (const entry of web.entries) assert.deepEqual(Object.keys(entry).sort(), ["name", "ref"]);
  for (const held of ["oswin", "veil", "heresy", "forOne"]) assert.equal(sent.has(ref[held]), false, `${held} is no entry of the party's web`);
  assert.deepEqual(web.links.map((row) => row.id).sort(), ["l_rank", "l_wed"], "the marked links between two known entries");
  assert.deepEqual(web.links.find((row) => row.id === "l_wed"), { id: "l_wed", from: ref.mira, to: ref.ivo, label: "spouse of", oneway: false }, "the false belief, as any link");
  // Rings: Oswin (the marked sibling) and the letter written for one player
  // (a marked link to an entry the party as a whole has not received). The
  // heresy stands one unmarked, ordinary link beyond the pact. The Veiled
  // Hand is reached only by a hidden truth nobody marked: no ring.
  assert.equal(web.outlines.length, 3);
  const text = JSON.stringify(web);
  for (const name of ["Oswin Grey", "The Veiled Hand", "The Tidewater Heresy", "A Letter For One", oswin.id, veil.id, heresy.id, forOne.id]) {
    assert.equal(text.includes(name), false, `${name} is nowhere in the answer`);
  }
  for (const words of ["trades with", "sibling of", "sworn to", "answered by", "written to", "Quartermaster", "believed", "hidden", "partyKnows", "low tide", "l_trade", "l_kin", "l_heir", "l_writ", "l_note"]) {
    assert.equal(text.includes(words), false, `"${words}" is nowhere in the answer`);
  }
});

await test("it is the party's web: the player a letter was written for is sent no more than anyone", async () => {
  const player = await asked(seat.player);
  const other = await asked(seat.other);
  const bare = await asked(seat.bare);
  assert.equal(JSON.stringify(other.json), JSON.stringify(player.json));
  assert.equal(JSON.stringify(bare.json), JSON.stringify(player.json));
});

await test("every seat reads the same web, the story's seats too", async () => {
  const player = await asked(seat.player);
  for (const who of ["dm", "lead", "assistant"]) {
    const answer = await asked(seat[who]);
    assert.equal(answer.status, 200, who);
    assert.equal(JSON.stringify(answer.json), JSON.stringify(player.json), `${who} is answered what a player is`);
  }
});

await test("a stranger and nobody are refused, and a workshop has no party to ask about", async () => {
  const stranger = await asked(seat.stranger);
  assert.equal(stranger.status, 404, "a table a stranger is not at does not exist for them");
  assert.equal(JSON.stringify(stranger.json).includes("Mira"), false);
  const nobody = await asked(null);
  assert.equal(nobody.status, 401, JSON.stringify(nobody.json));
  const shelf = createWorkshop(seat.dm.id, { title: "No party here" });
  const workshop = await call(partyWebRoute, "GET", undefined, { campaignId: shelf.id }, `http://test/api/campaigns/${shelf.id}/world/party-web`);
  assert.equal(workshop.status, 400, JSON.stringify(workshop.json));
});

await test("what the GM's own routes answer is unchanged, and they still refuse a player", async () => {
  const doc = await call(worldRoute, "GET", undefined, { campaignId: id }, `http://test/api/campaigns/${id}/world`);
  assert.equal(doc.status, 200);
  assert.deepEqual(doc.json.doc.links.map((row) => [row.id, row.veracity, row.partyKnows === true, row.rank]), seeded.map((row) => [row.id, row.veracity, row.partyKnows === true, row.rank]), "every link, with its truth, mark and rank");
  const seen = await call(playerViewRoute, "GET", undefined, { campaignId: id });
  assert.equal(seen.status, 200);
  assert.deepEqual(Object.keys(seen.json).sort(), ["atlas", "factions", "hiddenFactions", "hiddenPlaces", "lore", "openSecrets", "people", "places", "secrets", "toldSecrets", "unknownPeople", "unshownMaps"], "View as a player, part for part as it was");
  assert.deepEqual(seen.json.people.map((row) => row.name).sort(), ["Ivo Vance", "Mira Vance"]);
  assert.equal(seen.json.hiddenFactions, 1);
  world.signIn(seat.player);
  const refused = await call(worldRoute, "GET", undefined, { campaignId: id }, `http://test/api/campaigns/${id}/world`);
  const preview = await call(playerViewRoute, "GET", undefined, { campaignId: id });
  world.signIn(seat.dm);
  assert.notEqual(refused.status, 200, "the world's document is never a player's to read");
  assert.notEqual(preview.status, 200, "nor the GM's preview");
});

await test("a mark tells every seat the web changed; a change the party cannot see tells no one", async () => {
  const heard = [];
  const stop = subscribe(id, (chunk) => heard.push(chunk), seat.player.id);
  const patch = async (change) => {
    heard.length = 0;
    const now = getWorldDoc(id);
    const sent = await call(worldRoute, "PATCH", { ops: docOps(now, { links: now.links.map(change) }) }, { campaignId: id });
    assert.equal(sent.status, 200, JSON.stringify(sent.json).slice(0, 400));
    return heard.filter((chunk) => chunk.includes("party_web_updated")).length;
  };
  assert.equal(await patch((row) => (row.id === "l_trade" ? withPartyMark(row, true) : row)), 1, "a tie the party learned");
  assert.equal((await asked(seat.player)).json.links.some((row) => row.id === "l_trade"), true, "and the next read draws it");
  assert.equal(await patch((row) => (row.id === "l_heir" ? { ...row, label: "bound to" } : row)), 0, "a hidden truth reworded");
  assert.equal(await patch((row) => (row.id === "l_wed" ? { ...row, veracity: "known" } : row)), 0, "a false belief made true: the party's web reads the same");
  assert.equal(await patch((row) => (row.id === "l_trade" ? withPartyMark(row, false) : row)), 1, "a mark taken off");
  stop();
  assert.equal(heard.some((chunk) => chunk.includes("world_updated")), false, "the world's own ping is still the story's seats' alone");
});

await test("someone the GM hides from the players' Codex is named in the web no more: a tie to them casts a blank ring", async () => {
  const { setCodexMark } = await import("../src/lib/db/codex.ts");
  setCodexMark(id, "person", ivo.id, { hidden: true });
  const hidden = await asked(seat.player);
  const text = JSON.stringify(hidden.json);
  for (const held of ["Ivo Vance", ivo.id, "spouse of"]) assert.equal(text.includes(held), false, `"${held}" is nowhere in the answer`);
  const seen = await call(playerViewRoute, "GET", undefined, { campaignId: id });
  assert.deepEqual(seen.json.people.map((row) => row.name), ["Mira Vance"], "and the GM's view as a player says the same");
  setCodexMark(id, "person", ivo.id, { hidden: false });
  assert.equal(JSON.stringify((await asked(seat.player)).json).includes("Ivo Vance"), true, "shown again");
});

await test("a table whose party has learned no tie is answered no link, ring or line", async () => {
  const quiet = await openWorld({ gameSettings: { dmMode: "human" } });
  const route = await quiet.route("campaigns/[campaignId]/world/party-web");
  quiet.signIn(quiet.owner);
  const answer = await call(route, "GET", undefined, { campaignId: quiet.campaignId }, `http://test/api/campaigns/${quiet.campaignId}/world/party-web`);
  world.signIn(seat.dm);
  assert.equal(answer.status, 200, JSON.stringify(answer.json).slice(0, 300));
  assert.deepEqual({ links: answer.json.links, outlines: answer.json.outlines, ties: answer.json.ties }, { links: [], outlines: [], ties: [] });
});

await test("the section waits for a host that has the route, and both views draw with one picture", () => {
  const read = (file) => readFileSync(path.join(repo, file), "utf8");
  assert.match(read("src/lib/capabilities.ts"), /\n  partyWebView: true,/);
  assert.match(read("src/app/campaigns/[campaignId]/SidePanelRouter.tsx"), /const offersPartyWeb = hostOffers\(capabilities, "partyWebView"\);/);
  assert.match(read("src/app/campaigns/[campaignId]/SidePanelRouter.tsx"), /storySection === "web" && offersPartyWeb \? \(/);
  assert.match(read("src/lib/event-audience.ts"), /\n  party_web_updated: TABLE,/);
  for (const view of ["src/app/workshop/world/WebView.tsx", "src/app/campaigns/[campaignId]/PartyWebPanel.tsx"]) {
    assert.match(read(view), /<WebPicture\b/, `${view} draws with the shared picture`);
    assert.match(read(view), /partyDrawing\(/, `${view} lays the party's web out by the shared rule`);
    assert.equal(/<svg\b/.test(read(view)), false, `${view} draws no web of its own`);
  }
  // The players' panel asks only the routes a member may read.
  const asks = [...read("src/app/campaigns/[campaignId]/PartyWebPanel.tsx").matchAll(/fetch\(`\/api\/campaigns\/\$\{campaignId\}\/([^`]+)`/g)].map((match) => match[1]);
  assert.deepEqual(asks.sort(), ["codex", "world/party-web"]);
});

await finish();
