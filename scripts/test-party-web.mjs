// The web of what the party knows (src/lib/worldforge/party-web.ts) and the
// mark it is drawn from, "the party knows this" on a link:
//   - the mark is floored (true or absent), saved by row, and no part of
//     what makes two links the same link;
//   - the party's entries are the players' own projection ("View as a
//     player"), not a second opinion of it;
//   - a link is drawn only when both ends are known AND it is marked;
//   - an entry one link beyond a known one is a blank ring that carries
//     nothing of what it stands for, and a hidden truth nobody marked casts
//     none;
//   - a marked link says nothing of whether it is true in what a player
//     could be handed;
//   - the mark stays behind when the world leaves its table (a copy into
//     another campaign, which is also how a sequel takes a world, a bundle
//     out and in, a WorldForge file) and stands through a second copy in;
//   - nothing a player's request is answered with changes.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { call, seats } from "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-party-web");
const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const world = await openWorld({ gameSettings: { dmMode: "human" } });
const seat = await seats(world);
const { emptyDoc, linkFingerprint, parseRef, pruneDoc, readDoc, readLink, refOf, remapDoc, withoutTableMarks } = await import("../src/lib/worldforge/model.ts");
const { partyKnownRefs, partyLinksAt, partyWeb, partyWebCount, withPartyMark } = await import("../src/lib/worldforge/party-web.ts");
const { docOps, applyRowOps } = await import("../src/lib/worldforge/ops.ts");
const { mergeImportedLinks } = await import("../src/lib/db/world-link-merge.ts");
const { linkRow } = await import("../src/lib/agents/authoring-world-logic.ts");
const npcs = await import("../src/lib/db/npcs.ts");
const locations = await import("../src/lib/db/locations.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { getWorldDoc, saveWorldDoc } = await import("../src/lib/db/world-forge.ts");
const { copyWorldDoc } = await import("../src/lib/db/world-forge-io.ts");
const { worldForBundle, worldFromBundle } = await import("../src/lib/db/world-forge-bundle.ts");

const link = (id, from, to, extra = {}) => ({ id, from, to, label: "allied with", veracity: "known", oneway: false, rank: "", ...extra });

// ---- The mark ----

await test("the mark is true or absent, whatever a save sends", () => {
  assert.equal(readLink(link("l1", "npc:a", "npc:b", { partyKnows: true })).partyKnows, true);
  for (const sent of [false, "true", 1, null, undefined, "yes"]) {
    assert.equal(Object.hasOwn(readLink(link("l1", "npc:a", "npc:b", { partyKnows: sent })), "partyKnows"), false, `${JSON.stringify(sent)} is no mark`);
  }
  assert.deepEqual(readLink(link("l1", "npc:a", "npc:b")), link("l1", "npc:a", "npc:b"), "a link nobody marked reads as it always has");
});

await test("a hidden truth and a false belief can both be marked, and keep what they are", () => {
  assert.deepEqual(readLink(link("l1", "npc:a", "npc:b", { veracity: "hidden", partyKnows: true })), link("l1", "npc:a", "npc:b", { veracity: "hidden", partyKnows: true }));
  assert.deepEqual(readLink(link("l2", "npc:a", "npc:b", { veracity: "believed", partyKnows: true })), link("l2", "npc:a", "npc:b", { veracity: "believed", partyKnows: true }));
});

await test("the mark is no part of what a link says, so it cannot make a second copy of the same link", () => {
  const plain = link("l1", "npc:a", "npc:b");
  assert.equal(linkFingerprint(withPartyMark(plain, true)), linkFingerprint(plain));
});

await test("setting and taking off the mark changes nothing else, and row operations save it", () => {
  const plain = link("l1", "npc:a", "npc:b", { importedFrom: "campaign:x:l1", importedAs: "print" });
  const marked = withPartyMark(plain, true);
  assert.deepEqual(marked, { ...plain, partyKnows: true });
  assert.deepEqual(withPartyMark(marked, false), plain);
  assert.equal(Object.hasOwn(withPartyMark(marked, false), "partyKnows"), false);
  const before = { ...emptyDoc(), links: [plain] };
  const saved = applyRowOps(before, docOps(before, { links: [marked] }));
  assert.deepEqual(saved.conflicts, []);
  assert.equal(saved.doc.links[0].partyKnows, true);
  const cleared = applyRowOps(saved.doc, docOps(saved.doc, { links: [plain] }));
  assert.equal(Object.hasOwn(cleared.doc.links[0], "partyKnows"), false);
});

await test("an agent's update of a link leaves the mark as the GM set it, and cannot set one", () => {
  const stored = link("l1", "npc:a", "npc:b", { partyKnows: true });
  assert.equal(linkRow(stored, { id: "l1", label: "enemy of" }).partyKnows, true);
  assert.equal(Object.hasOwn(linkRow(undefined, { from: "npc:a", to: "npc:b", label: "enemy of", partyKnows: true }), "partyKnows"), false);
});

// ---- Which entries the party knows ----

await test("the party's entries are the players' projection, shelf by shelf", () => {
  const known = partyKnownRefs({ lore: { entries: [{ id: "l1" }] }, places: [{ id: "p1" }], factions: [{ id: "f1" }], people: [{ id: "n1" }, { id: "n2" }] });
  assert.deepEqual([...known].sort(), ["faction:f1", "location:p1", "lore:l1", "npc:n1", "npc:n2"]);
  assert.equal(known.has(refOf("npc", "n1")), true);
});

// ---- The web ----

const entries = ["npc:mira", "npc:ivo", "npc:oswin", "faction:salt", "location:mill", "lore:pact"];
const known = new Set(["npc:mira", "npc:ivo", "faction:salt"]);

await test("an unmarked link between two known entries is not drawn", () => {
  const web = partyWeb({ entries, known, links: [link("l1", "npc:mira", "npc:ivo", { label: "spouse of" })] });
  assert.deepEqual(web.links, []);
  assert.deepEqual(web.entries, ["npc:mira", "npc:ivo", "faction:salt"], "both ends are still there, loose");
  assert.deepEqual(web.outlines, []);
});

await test("a marked link between two known entries is drawn, without its truth or where it came from", () => {
  const web = partyWeb({ entries, known, links: [link("l1", "npc:mira", "faction:salt", { label: "member of", rank: "Warden", veracity: "believed", partyKnows: true, importedFrom: "campaign:x:l1", importedAs: "p" })] });
  assert.deepEqual(web.links, [{ id: "l1", from: "npc:mira", to: "faction:salt", label: "member of", oneway: false, rank: "Warden" }]);
});

await test("a marked link with an unknown end is not drawn", () => {
  const web = partyWeb({ entries, known, links: [link("l1", "npc:mira", "npc:oswin", { label: "spouse of", partyKnows: true }), link("l2", "location:mill", "npc:ivo", { partyKnows: true })] });
  assert.deepEqual(web.links, []);
});

await test("a link to an entry that is gone, or between two unknown entries, shows nothing", () => {
  const web = partyWeb({ entries, known, links: [link("l1", "npc:mira", "npc:deleted", { partyKnows: true }), link("l2", "npc:oswin", "location:mill", { partyKnows: true })] });
  assert.deepEqual(web, { entries: ["npc:mira", "npc:ivo", "faction:salt"], links: [], outlines: [], ties: [] });
});

await test("a known ref that is no entry of this world is not one of the party's entries", () => {
  assert.deepEqual(partyWeb({ entries, known: new Set(["npc:mira", "npc:from-elsewhere"]), links: [] }).entries, ["npc:mira"]);
});

await test("an entry one link beyond a known one is a blank ring: no name, type or ref", () => {
  const links = [
    link("l1", "npc:mira", "npc:oswin", { label: "spouse of" }),
    link("l2", "location:mill", "npc:ivo", { label: "home of", oneway: true, veracity: "believed" }),
    link("l3", "npc:ivo", "npc:oswin", { label: "sibling of", partyKnows: true }),
  ];
  const web = partyWeb({ entries, known, links });
  assert.deepEqual(web.outlines, [{ id: "beyond:1" }, { id: "beyond:2" }], "one ring for each unknown entry, however many links reach it");
  assert.deepEqual(web.ties, [{ from: "npc:mira", to: "beyond:1" }, { from: "npc:ivo", to: "beyond:2" }, { from: "npc:ivo", to: "beyond:1" }]);
  assert.equal(web.outlines.some((ring) => entries.includes(ring.id) || parseRef(ring.id) !== null), false, "a ring's id is no entry's ref, of this world or any");
  const sent = JSON.stringify({ links: web.links, outlines: web.outlines, ties: web.ties });
  for (const secret of ["oswin", "mill", "spouse of", "home of", "sibling of", "believed", "l1", "l2", "l3", "location", "pact"]) {
    assert.equal(sent.includes(secret), false, `"${secret}" is nowhere in what is drawn`);
  }
  for (const tie of web.ties) assert.deepEqual(Object.keys(tie).sort(), ["from", "to"], "a tie has no words, direction, truth or mark");
  for (const ring of web.outlines) assert.deepEqual(Object.keys(ring), ["id"]);
});

await test("a hidden truth nobody marked casts no ring; one the party found out does", () => {
  const hidden = link("l1", "npc:mira", "npc:oswin", { label: "child of", veracity: "hidden" });
  assert.deepEqual(partyWeb({ entries, known, links: [hidden] }).outlines, []);
  assert.deepEqual(partyWeb({ entries, known, links: [withPartyMark(hidden, true)] }).outlines, [{ id: "beyond:1" }]);
});

await test("the same answer whatever else the unknown entries are called or linked by", () => {
  const a = partyWeb({ entries, known, links: [link("l1", "npc:mira", "npc:oswin", { label: "spouse of" })] });
  const b = partyWeb({ entries: entries.map((ref) => (ref === "npc:oswin" ? "faction:zzz" : ref)), known, links: [link("other", "faction:zzz", "npc:mira", { label: "hunts", veracity: "believed", oneway: true })] });
  assert.deepEqual(a, b);
});

await test("the GM's ticks: every link between the chosen entry and another the party knows, marked or not", () => {
  const links = [
    link("l1", "npc:mira", "npc:ivo", { label: "spouse of" }),
    link("l2", "faction:salt", "npc:mira", { partyKnows: true }),
    link("l3", "npc:mira", "npc:oswin"),
    link("l4", "npc:ivo", "faction:salt"),
  ];
  assert.deepEqual(partyLinksAt("npc:mira", links, known).map((row) => row.id), ["l1", "l2"]);
});

await test("the count: what the party knows out of what the world holds", () => {
  const links = [link("l1", "npc:mira", "npc:ivo", { partyKnows: true }), link("l2", "npc:mira", "faction:salt"), link("l3", "npc:mira", "npc:deleted")];
  const web = partyWeb({ entries, known, links });
  assert.deepEqual(partyWebCount({ entries, links }, web), { entries: 3, ofEntries: 6, links: 1, ofLinks: 2 });
});

// ---- Every way a link is copied or carried ----

await test("inside its own campaign the mark stays: a ref remap, a deleted record", () => {
  const doc = readDoc({ ...emptyDoc(), links: [link("l1", "npc:a", "npc:b", { partyKnows: true }), link("l2", "npc:a", "npc:c")] });
  assert.equal(remapDoc(doc, (ref) => (ref === "npc:b" ? "faction:b" : ref)).links[0].partyKnows, true, "a lore entry made a god keeps what the party learned of it");
  assert.equal(pruneDoc(doc, new Set(["npc:a", "npc:b"])).links[0].partyKnows, true);
});

await test("a world leaving its table drops every mark and nothing else", () => {
  const doc = readDoc({ ...emptyDoc(), links: [link("l1", "npc:a", "npc:b", { partyKnows: true, veracity: "hidden" }), link("l2", "npc:a", "npc:c")] });
  const gone = withoutTableMarks(doc);
  assert.deepEqual(gone.links, [link("l1", "npc:a", "npc:b", { veracity: "hidden" }), link("l2", "npc:a", "npc:c")]);
  assert.equal(doc.links[0].partyKnows, true, "the document it was read from is left as it was");
  const plain = readDoc({ ...emptyDoc(), links: [link("l2", "npc:a", "npc:c")] });
  assert.equal(withoutTableMarks(plain), plain, "a world with no mark is handed back as it is");
});

await test("an imported link arrives unmarked, and a mark set here stands through the next import", () => {
  const theirs = [link("l1", "npc:a", "npc:b", { partyKnows: true })];
  const first = mergeImportedLinks([], theirs, "campaign:src");
  assert.equal(Object.hasOwn(first.links[0], "partyKnows"), false, "another party has learned nothing yet");
  const here = first.links.map((row) => withPartyMark(row, true));
  const again = mergeImportedLinks(here, [link("l1", "npc:a", "npc:b")], "campaign:src");
  assert.equal(again.links[0].partyKnows, true, "the same link brought again leaves this table's mark");
  assert.deepEqual(again.conflicts, [], "and a mark is no change to report");
  const changed = mergeImportedLinks(here, [link("l1", "npc:a", "npc:b", { veracity: "hidden" })], "campaign:src");
  assert.equal(changed.links[0].veracity, "hidden", "a change at the source still comes in");
  assert.equal(changed.links[0].partyKnows, true, "under the mark");
  assert.equal(changed.updated, 1);
});

// ---- Through the database and the routes ----

const id = world.campaignId;
world.signIn(seat.dm);
const worldRoute = await world.route("campaigns/[campaignId]/world");
const exportRoute = await world.route("campaigns/[campaignId]/world/export");
const playerViewRoute = await world.route("campaigns/[campaignId]/world/player-view");

const mira = npcs.upsertNpc({ campaignId: id, name: "Mira Vance" });
const ivo = npcs.upsertNpc({ campaignId: id, name: "Ivo Vance" });
const oswin = npcs.upsertNpc({ campaignId: id, name: "Oswin Grey" });
const mill = locations.insertKnownLocation({ campaignId: id, name: "The Old Mill" });
npcs.markNpcMet(mira.id);
npcs.markNpcMet(ivo.id);
const ref = { mira: refOf("npc", mira.id), ivo: refOf("npc", ivo.id), oswin: refOf("npc", oswin.id), mill: refOf("location", mill.id) };
const seeded = [
  link("l_wed", ref.mira, ref.ivo, { label: "spouse of" }),
  link("l_kin", ref.mira, ref.oswin, { label: "sibling of" }),
  link("l_home", ref.ivo, ref.mill, { label: "located in", oneway: true }),
];

await test("the world's route saves the mark, and the stored link reads back marked", async () => {
  const before = getWorldDoc(id);
  const added = await call(worldRoute, "PATCH", { ops: docOps(before, { links: seeded }) }, { campaignId: id });
  assert.equal(added.status, 200, JSON.stringify(added.json).slice(0, 400));
  assert.equal(getWorldDoc(id).links.some((row) => row.partyKnows), false, "links start unmarked");
  const now = getWorldDoc(id);
  const marked = await call(worldRoute, "PATCH", { ops: docOps(now, { links: now.links.map((row) => (row.id === "l_wed" ? withPartyMark(row, true) : row)) }) }, { campaignId: id });
  assert.equal(marked.status, 200, JSON.stringify(marked.json).slice(0, 400));
  assert.deepEqual(getWorldDoc(id).links.map((row) => [row.id, row.partyKnows === true]), [["l_wed", true], ["l_kin", false], ["l_home", false]]);
});

await test("the party's web at a table: drawn from the same answer View as a player gives", async () => {
  const seen = await call(playerViewRoute, "GET", undefined, { campaignId: id });
  assert.equal(seen.status, 200, JSON.stringify(seen.json).slice(0, 400));
  const partyKnown = partyKnownRefs(seen.json);
  assert.equal(partyKnown.has(ref.mira) && partyKnown.has(ref.ivo), true, "the two people the party met");
  assert.equal(partyKnown.has(ref.oswin), false, "not the one they never met");
  const doc = getWorldDoc(id);
  const web = partyWeb({ entries: Object.values(ref), links: doc.links, known: partyKnown });
  assert.deepEqual(web.links.map((row) => row.id), ["l_wed"], "the marked link, and not the one to someone unknown");
  assert.equal(web.outlines.length, web.entries.includes(ref.mill) ? 1 : 2, "a blank ring for each unknown neighbour");
  assert.equal(JSON.stringify({ links: web.links, outlines: web.outlines, ties: web.ties }).includes(oswin.id), false);
});

await test("nothing a player is answered with changes when links are marked", async () => {
  const routes = {
    "world/atlas/party": await world.route("campaigns/[campaignId]/world/atlas/party"),
    lore: await world.route("campaigns/[campaignId]/lore"),
    factions: await world.route("campaigns/[campaignId]/factions"),
    codex: await world.route("campaigns/[campaignId]/codex"),
  };
  const asPlayer = async () => {
    world.signIn(seat.player);
    const answers = {};
    for (const [name, route] of Object.entries(routes)) {
      const answer = await call(route, "GET", undefined, { campaignId: id }, `http://test/api/campaigns/${id}/${name}`);
      assert.equal(answer.status, 200, `${name}: ${JSON.stringify(answer.json).slice(0, 200)}`);
      answers[name] = JSON.stringify(answer.json);
    }
    const refused = await call(worldRoute, "GET", undefined, { campaignId: id });
    assert.notEqual(refused.status, 200, "the world's document, links and marks and all, is never a player's to read");
    const preview = await call(playerViewRoute, "GET", undefined, { campaignId: id });
    assert.notEqual(preview.status, 200, "nor is the GM's preview of their view");
    world.signIn(seat.dm);
    return answers;
  };
  const marked = await asPlayer();
  const doc = getWorldDoc(id);
  saveWorldDoc(id, { ...doc, links: doc.links.map((row) => withPartyMark(row, false)) });
  const unmarked = await asPlayer();
  saveWorldDoc(id, doc);
  assert.deepEqual(marked, unmarked, "byte for byte the same with the marks and without");
  for (const [name, text] of Object.entries(marked)) assert.equal(text.includes("l_wed"), false, `${name} carries no link`);
  // "View as a player" itself, which the GM's web reads, gained no field.
  const seenMarked = await call(playerViewRoute, "GET", undefined, { campaignId: id });
  saveWorldDoc(id, { ...doc, links: doc.links.map((row) => withPartyMark(row, false)) });
  const seenUnmarked = await call(playerViewRoute, "GET", undefined, { campaignId: id });
  saveWorldDoc(id, doc);
  assert.equal(JSON.stringify(seenMarked.json), JSON.stringify(seenUnmarked.json));
});

await test("of the world's own routes, only the party's Atlas answers a member, and it reads no link", () => {
  const root = path.join(repo, "src/app/api/campaigns/[campaignId]/world");
  const open = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const at = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(at);
      else if (/requireMember\(/.test(readFileSync(at, "utf8"))) open.push(path.relative(root, at).replaceAll("\\", "/"));
    }
  };
  walk(root);
  // The party's web is the one that reads links, and what it may answer is
  // scripts/test-party-web-players.mjs.
  assert.deepEqual(open.sort(), ["atlas/party/route.ts", "party-web/route.ts"]);
  assert.equal(/\.links\b/.test(readFileSync(path.join(repo, "src/lib/worldforge/party-atlas.ts"), "utf8")), false);
});

await test("a copy into another campaign starts unmarked, and a second copy leaves the marks made there", async () => {
  const other = createWorkshop(seat.dm.id, { title: "Another table" });
  const copies = new Map([[mira.id, npcs.upsertNpc({ campaignId: other.id, name: "Mira Vance" }).id], [ivo.id, npcs.upsertNpc({ campaignId: other.id, name: "Ivo Vance" }).id]]);
  const resolve = (_shelf, from) => copies.get(from) ?? null;
  copyWorldDoc(id, other.id, resolve);
  const landed = getWorldDoc(other.id).links;
  assert.deepEqual(landed.map((row) => row.label), ["spouse of"], "the link between the two who travelled");
  assert.equal(Object.hasOwn(landed[0], "partyKnows"), false, "unmarked: the party there has learned nothing");
  assert.equal(getWorldDoc(id).links.find((row) => row.id === "l_wed").partyKnows, true, "the source keeps its mark");
  // The other table learns it for itself; the source is then copied again
  // with its own mark taken off.
  const there = getWorldDoc(other.id);
  saveWorldDoc(other.id, { ...there, links: there.links.map((row) => withPartyMark(row, true)) });
  const doc = getWorldDoc(id);
  saveWorldDoc(id, { ...doc, links: doc.links.map((row) => withPartyMark(row, false)) });
  const second = copyWorldDoc(id, other.id, resolve);
  saveWorldDoc(id, doc);
  assert.equal(getWorldDoc(other.id).links[0].partyKnows, true);
  assert.deepEqual(second.conflicts, []);
});

await test("a bundle carries no mark out, and takes none in", () => {
  const order = { npc: [mira.id, ivo.id, oswin.id], location: [mill.id], faction: [], lore: [] };
  const bundle = worldForBundle(id, order, () => "");
  assert.ok(bundle, "the world bundles");
  assert.equal(bundle.doc.links.length, 3);
  assert.equal(JSON.stringify(bundle).includes("partyKnows\":true"), false);
  // A bundle written by hand, or by a server that kept the mark.
  const forged = { ...bundle, doc: { ...bundle.doc, links: bundle.doc.links.map((row) => ({ ...row, partyKnows: true })) } };
  const shelf = createWorkshop(seat.dm.id, { title: "Where the bundle lands" });
  const ids = { npc: order.npc.map((_, index) => npcs.upsertNpc({ campaignId: shelf.id, name: `Arrived ${index}` }).id), location: [locations.insertKnownLocation({ campaignId: shelf.id, name: "Arrived mill" }).id], faction: [], lore: [] };
  worldFromBundle(shelf.id, forged, ids);
  const arrived = getWorldDoc(shelf.id).links;
  assert.equal(arrived.length, 3);
  assert.equal(arrived.some((row) => row.partyKnows), false);
});

await test("a WorldForge file carries no mark", async () => {
  const file = await call(exportRoute, "GET", undefined, { campaignId: id });
  assert.equal(file.status, 200, JSON.stringify(file.json).slice(0, 400));
  const text = JSON.stringify(file.json);
  assert.equal(text.includes("spouse of"), true, "the link travels");
  assert.equal(text.includes("partyKnows\":true"), false);
});

await test("the switch and the tick wait for a table and for a host that keeps the mark", () => {
  const read = (file) => readFileSync(path.join(repo, file), "utf8");
  assert.match(read("src/lib/capabilities.ts"), /\n  partyWeb: true,/);
  assert.match(read("src/app/workshop/world/WorldForgePanel.tsx"), /partyOf=\{atTable && hostOffers\(capabilities, "partyWeb"\) \? campaignId : undefined\}/, "a workshop has no party to ask about");
  assert.match(read("src/app/workshop/world/LinkEditor.tsx"), /const offersMark = atTable && hostOffers\(capabilities, "partyWeb"\);/);
  assert.match(read("src/app/workshop/world/WebView.tsx"), /\{partyOf \? \(\s*<button type="button" aria-pressed=\{party\}/, "no table, no switch");
});

await finish();
