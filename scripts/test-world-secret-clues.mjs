// A WorldForge secret and a "Something hidden" card are the same idea, so a
// secret is listed as a revelation instead of being typed a second time on
// the board: clues hang on it by its id, and "the party knows" is one answer
// in WorldForge, in the Secrets and clues panel and in what the storyteller
// is told. A mark made in play is kept in story_learned, which a reverted
// turn and a rewound chapter take back, and never written into the world's
// document, which they do not.
import assert from "node:assert/strict";
import { call, seats } from "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-world-secret-clues");

const world = await openWorld({ gameSettings: { dmMode: "human" } });
const seat = await seats(world);
const { getDatabase } = await import("../src/lib/db/core.ts");
const { getCampaignById } = await import("../src/lib/db/campaigns.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { getWorldDoc, worldView } = await import("../src/lib/db/world-forge.ts");
const { listStoryClues } = await import("../src/lib/db/story-clues.ts");
const { insertBeat } = await import("../src/lib/db/workshop-beats.ts");
const { learnRevelation } = await import("../src/lib/dm/story-progress.ts");
const { readStoryList } = await import("../src/lib/dm/story-tool.ts");
const { worldForPrompt } = await import("../src/lib/dm/world-prompt.ts");
const { exportWorkshopBundle } = await import("../src/lib/db/workshop-bundle-export.ts");
const { importWorkshopBundle } = await import("../src/lib/db/workshop-bundle.ts");
const { rowHash } = await import("../src/lib/worldforge/ops.ts");

const worldRoute = await world.route("campaigns/[campaignId]/world");
const cluesRoute = await world.route("campaigns/[campaignId]/dm/clues");
const learnedRoute = await world.route("campaigns/[campaignId]/dm/clues/learned");
const boardRoute = await world.route("campaigns/[campaignId]/dm/storyboard");
const playerViewRoute = await world.route("campaigns/[campaignId]/world/player-view");

const id = world.campaignId;
const campaign = () => getCampaignById(id);
const stored = (secretId, campaignId = id) => getWorldDoc(campaignId).secrets.find((secret) => secret.id === secretId);
const seen = (secretId) => worldView(id).doc.secrets.find((secret) => secret.id === secretId);
const marks = () => getDatabase().prepare(`SELECT revelation_id FROM story_learned WHERE campaign_id = ?`).all(id).map((row) => row.revelation_id);

world.signIn(seat.dm);
const secrets = [
  { id: "sec_codes", title: "The warden sold the codes", subject: "", notes: "Comes out in the tower.", knownBy: [], partyKnows: false },
  { id: "sec_bell", title: "The bell rings for the drowned", subject: "", notes: "", knownBy: [], partyKnows: false },
];
const seeded = await call(worldRoute, "PATCH", { secrets }, { campaignId: id });
assert.equal(seeded.status, 200, JSON.stringify(seeded.json));

const payload = async (campaignId = id) => (await call(cluesRoute, "GET", undefined, { campaignId })).json;

await test("a WorldForge secret is a revelation, and takes a clue by its own id", async () => {
  const before = await payload();
  const listed = before.revelations.find((entry) => entry.id === "sec_codes");
  assert.ok(listed, "the secret is listed with the board's hidden cards");
  assert.equal(listed.source, "world");
  assert.equal(listed.title, "The warden sold the codes");
  const made = await call(cluesRoute, "POST", { revelationId: "sec_codes", text: "The ledger has a page torn out" }, { campaignId: id });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  assert.equal(made.json.clue.revelationId, "sec_codes", "the clue keeps pointing at the secret");
  const after = await payload();
  assert.equal(after.revelations.find((entry) => entry.id === "sec_codes").clues, 1);
  assert.deepEqual(after.warnings.filter((warning) => warning.kind === "orphan"), [], "a clue on a secret is not an orphan");
  const board = await call(boardRoute, "GET", undefined, { campaignId: id });
  assert.deepEqual(board.json.compiled.clueWarnings.filter((warning) => warning.kind === "orphan"), [], "nor in the board's own preview");
});

await test("the storyteller reads the clue with the secret it reveals", () => {
  const read = readStoryList(campaign(), "clues");
  assert.deepEqual(read.clues.map((entry) => entry.reveals), ["The warden sold the codes"]);
});

await test("worked out in play: one answer everywhere, and the document is not written", async () => {
  const known = learnRevelation(campaign(), "The warden sold the codes", "they read the ledger");
  assert.ok(!("error" in known), known.error);
  assert.deepEqual(marks(), ["sec_codes"], "the mark of play is in the table a rewind takes back");
  assert.equal(stored("sec_codes").partyKnows, false, "the world's document was not written from play");
  assert.equal(seen("sec_codes").partyKnows, true, "WorldForge shows the party knows");
  const block = worldForPrompt(id).block;
  assert.match(block, /Learned: The warden sold the codes/);
  assert.doesNotMatch(block, /Secret: The warden sold the codes/, "the storyteller is no longer told it is unlearned");
  assert.match(block, /Secret: The bell rings for the drowned/);
  const asPlayer = await call(playerViewRoute, "GET", undefined, { campaignId: id });
  assert.deepEqual(asPlayer.json.secrets.map((secret) => secret.id), ["sec_codes"]);
  assert.deepEqual(readStoryList(campaign(), "clues").clues, [], "its spare clue is spent");
});

await test("a rewind that takes the mark back takes the knowing back", () => {
  // What restoreSnapshot and a turn's revert do to the table.
  getDatabase().prepare(`DELETE FROM story_learned WHERE campaign_id = ?`).run(id);
  assert.equal(seen("sec_codes").partyKnows, false);
  assert.match(worldForPrompt(id).block, /Secret: The warden sold the codes/);
});

await test("an edit in WorldForge keeps a mark of play; its switch turned off takes it away", async () => {
  learnRevelation(campaign(), "sec_codes", "");
  const row = seen("sec_codes");
  // The editor's own save: the row as it saw it, with new notes.
  const edited = await call(worldRoute, "PATCH", { ops: { secrets: { upsert: [{ row: { ...row, notes: "Comes out in the tower, at night." }, base: rowHash(row) }] } } }, { campaignId: id });
  assert.equal(edited.status, 200, JSON.stringify(edited.json));
  assert.deepEqual(edited.json.conflicts ?? [], [], "the row it saw is the row it edits");
  assert.equal(stored("sec_codes").notes, "Comes out in the tower, at night.");
  assert.equal(stored("sec_codes").partyKnows, false, "still a mark of play alone, so a rewind can still take it back");
  assert.deepEqual(marks(), ["sec_codes"]);
  assert.equal(seen("sec_codes").partyKnows, true);
  const now = seen("sec_codes");
  const off = await call(worldRoute, "PATCH", { ops: { secrets: { upsert: [{ row: { ...now, partyKnows: false }, base: rowHash(now) }] } } }, { campaignId: id });
  assert.equal(off.status, 200, JSON.stringify(off.json));
  assert.deepEqual(marks(), [], "The party does not know: the mark is gone");
  assert.equal(seen("sec_codes").partyKnows, false);
});

await test("WorldForge's switch and the panel's tick are the same answer", async () => {
  const row = seen("sec_bell");
  await call(worldRoute, "PATCH", { ops: { secrets: { upsert: [{ row: { ...row, partyKnows: true }, base: rowHash(row) }] } } }, { campaignId: id });
  assert.ok((await payload()).revelations.find((entry) => entry.id === "sec_bell").learnedAt, "switched on in WorldForge, worked out in the panel");
  const untick = await call(learnedRoute, "POST", { revelationId: "sec_bell", learned: false }, { campaignId: id });
  assert.equal(untick.status, 200, JSON.stringify(untick.json));
  assert.equal(stored("sec_bell").partyKnows, false, "unticked in the panel, switched off in WorldForge");
  assert.equal((await payload()).revelations.find((entry) => entry.id === "sec_bell").learnedAt, null);
});

await test("the same secret written on the board and in WorldForge is learned once", () => {
  const card = insertBeat(id, { kind: "secret", title: "the bell rings for the drowned", body: "", links: {}, edges: [], routes: {}, x: 0, y: 0 });
  assert.ok(card && !("error" in card), JSON.stringify(card));
  const known = learnRevelation(campaign(), "The bell rings for the drowned", "");
  assert.ok(!("error" in known), known.error);
  assert.equal(marks().length, 2, "the card and the secret are both marked");
  assert.equal(seen("sec_bell").partyKnows, true);
  assert.doesNotMatch(worldForPrompt(id).block, /Secret: The bell rings for the drowned/);
});

await test("a clue on a secret travels with its workshop in a bundle", async () => {
  const workshop = createWorkshop(seat.dm.id, { title: "Harbour workshop" });
  const seededWorkshop = await call(worldRoute, "PATCH", { secrets: [secrets[0]] }, { campaignId: workshop.id });
  assert.equal(seededWorkshop.status, 200, JSON.stringify(seededWorkshop.json));
  const made = await call(cluesRoute, "POST", { revelationId: "sec_codes", text: "A sailor saw the warden at the smugglers' cove" }, { campaignId: workshop.id });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  const out = exportWorkshopBundle(workshop.id, { name: "Harbour", blurb: "A harbour.", inspiredBy: "Original work" });
  assert.ok(!("error" in out), out.error);
  assert.equal(out.bundle.clues[0].secret, "sec_codes");
  const back = importWorkshopBundle(seat.dm.id, JSON.parse(JSON.stringify(out.bundle)));
  assert.ok(!("error" in back), back.error);
  const arrived = back.workshopId;
  assert.ok(stored("sec_codes", arrived), "the secret arrived under its id");
  assert.deepEqual(listStoryClues(arrived).map((clue) => clue.revelationId), ["sec_codes"], "and its clue still points at it");
});

await test("in a copied workshop two hidden cards, or two hooks, of one title keep what is theirs", async () => {
  const { cloneCampaign } = await import("../src/lib/db/campaign-clone.ts");
  const { insertStoryClue } = await import("../src/lib/db/story-clues.ts");
  const { insertStoryClock, listStoryClocks } = await import("../src/lib/db/story-clocks.ts");
  const { normalizeClock } = await import("../src/lib/story/clocks-logic.ts");
  const { listBeats } = await import("../src/lib/db/workshop-beats.ts");
  const workshop = createWorkshop(seat.dm.id, { title: "Two doors" });
  const add = (kind, title) => insertBeat(workshop.id, { kind, title, body: "", links: {}, edges: [], routes: {}, x: 0, y: 0 });
  for (const words of ["Scratches on the sill", "Cold air"]) {
    insertStoryClue(workshop.id, { revelationId: add("secret", "A sealed door").id, text: words, target: null });
  }
  const hooks = [add("hook", "The bell tolls"), add("hook", "The bell tolls")];
  insertStoryClock(workshop.id, normalizeClock({ name: "The tide", segments: 4, fills: "The road floods.", attachKind: "quest", attachId: hooks[0].id }, new Date().toISOString()));
  const made = cloneCampaign(seat.dm.id, workshop.id);
  assert.ok(!("error" in made), made.error);
  const copy = made.campaign.id;
  const cards = listBeats(copy);
  const words = (card) => listStoryClues(copy).filter((clue) => clue.revelationId === card.id).map((clue) => clue.text);
  assert.deepEqual(cards.filter((card) => card.kind === "secret").map(words), [["Scratches on the sill"], ["Cold air"]]);
  assert.equal(listStoryClocks(copy)[0].attachId, cards.find((card) => card.kind === "hook").id, "the clock is on the first hook's copy");
});

await test("a god made in Factions reads as a god, with its ranks, on its WorldForge entry", async () => {
  const { insertFaction } = await import("../src/lib/db/factions.ts");
  const god = insertFaction(id, { name: "The Drowned Queen", blurb: "She keeps what the sea takes.", kind: "deity", ranks: [{ id: "r1", at: 2, name: "Tide-sworn" }, { id: "r2", at: 4, name: "Voice of the Deep" }] });
  const guild = insertFaction(id, { name: "The Chandlers", blurb: "Rope and tallow." });
  const entities = worldView(id).entities;
  const table = (factionId) => entities.find((entity) => entity.ref === `faction:${factionId}`).table;
  assert.equal(table(god.id).god, true);
  assert.equal(table(god.id).ranks, "Tide-sworn, Voice of the Deep");
  assert.equal("god" in table(guild.id), false, "a faction is not a god");
  assert.equal("ranks" in table(guild.id), false);
});

await test("a place has one list of other names: the wiki's and the table's", async () => {
  const { getLocationByName } = await import("../src/lib/db/locations.ts");
  const entitiesRoute = await world.route("campaigns/[campaignId]/world/entities");
  const entityRoute = await world.route("campaigns/[campaignId]/world/entities/[ref]");
  const made = await call(entitiesRoute, "POST", { typeId: "t_location", name: "Saltmarsh Light" }, { campaignId: id });
  assert.equal(made.status, 200, JSON.stringify(made.json));
  const ref = made.json.entity.ref;
  const placeId = ref.slice("location:".length);
  // What "Rename everywhere" leaves on the row: the name the place went by.
  getDatabase().prepare(`UPDATE locations SET aliases_json = ? WHERE id = ?`).run(JSON.stringify(["The Old Light"]), placeId);
  const shown = () => worldView(id).entities.find((entity) => entity.ref === ref).aliases;
  assert.deepEqual(shown(), ["The Old Light"], "WorldForge shows the name the table already goes by");
  const saved = await call(entityRoute, "PATCH", { aliases: ["The Old Light", "The Lantern"] }, { campaignId: id, ref });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.deepEqual(shown(), ["The Old Light", "The Lantern"]);
  assert.equal(getLocationByName(id, "the lantern")?.id, placeId, "and the table finds the place by a name typed in the wiki");
});

await finish();
