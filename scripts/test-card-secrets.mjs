// A "Something hidden" Storyboard card that uses a secret written in
// WorldForge (src/lib/db/card-secrets.ts): the two are one thing. The same
// words, one set of clues, one "the party knows", listed once; unlinking or
// deleting either side leaves the other whole; and the link comes through
// every road a workshop travels.
import assert from "node:assert/strict";
import { call, seats } from "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-card-secrets");

const world = await openWorld({ gameSettings: { dmMode: "human" } });
const seat = await seats(world);
const { getDatabase } = await import("../src/lib/db/core.ts");
const { getCampaignById } = await import("../src/lib/db/campaigns.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { setCommonWorkshop } = await import("../src/lib/db/workshop-common.ts");
const { getWorldDoc, worldView } = await import("../src/lib/db/world-forge.ts");
const { insertStoryClue, listRevelations, listStoryClues, setRevelationLearned } = await import("../src/lib/db/story-clues.ts");
const { deleteBeat, getBeat, listBeats } = await import("../src/lib/db/workshop-beats.ts");
const { listPrepCards } = await import("../src/lib/db/prep-cards.ts");
const { runContentImport } = await import("../src/lib/db/content-import.ts");
const { cloneCampaign } = await import("../src/lib/db/campaign-clone.ts");
const { listRecordVersions } = await import("../src/lib/db/record-versions.ts");
const { exportWorkshopBundle } = await import("../src/lib/db/workshop-bundle-export.ts");
const { importWorkshopBundle } = await import("../src/lib/db/workshop-bundle.ts");
const { workshopBundleSchema } = await import("../src/lib/workshop/bundle-schema.ts");
const { handleReadCard } = await import("../src/lib/dm/prep-card-tool.ts");
const { learnRevelation } = await import("../src/lib/dm/story-progress.ts");

const worldRoute = await world.route("campaigns/[campaignId]/world");
const boardRoute = await world.route("campaigns/[campaignId]/dm/storyboard");
const beatRoute = await world.route("campaigns/[campaignId]/dm/storyboard/[beatId]");
const cluesRoute = await world.route("campaigns/[campaignId]/dm/clues");
const playerViewRoute = await world.route("campaigns/[campaignId]/world/player-view");

const secretRow = (id, title, notes = "", extra = {}) => ({ id, title, subject: "", notes, knownBy: [], partyKnows: false, ...extra });
const stored = (campaignId, id) => getWorldDoc(campaignId).secrets.find((secret) => secret.id === id);
const cluesOf = (campaignId, revelationId) => listStoryClues(campaignId).filter((clue) => clue.revelationId === revelationId).map((clue) => clue.text).sort();
const revelations = (campaignId) => listRevelations(campaignId).map((entry) => [entry.id, entry.title, entry.source]);
const marks = (campaignId) => getDatabase().prepare(`SELECT revelation_id AS id FROM story_learned WHERE campaign_id = ? ORDER BY revelation_id`).all(campaignId).map((row) => row.id);

async function setSecrets(campaignId, rows) {
  const answer = await call(worldRoute, "PATCH", { secrets: rows }, { campaignId });
  assert.equal(answer.status, 200, JSON.stringify(answer.json));
}
async function addCard(campaignId, card) {
  const answer = await call(boardRoute, "POST", card, { campaignId });
  assert.equal(answer.status, 201, JSON.stringify(answer.json));
  return answer.json.beat;
}
async function saveCard(campaignId, id, change) {
  const card = getBeat(id);
  const answer = await call(beatRoute, "PATCH", { ...card, ...change }, { campaignId, beatId: id });
  assert.equal(answer.status, 200, JSON.stringify(answer.json));
  return answer.json.beat;
}
const clue = (campaignId, revelationId, text, extra = {}) => insertStoryClue(campaignId, { revelationId, text, target: null, ...extra });

world.signIn(seat.dm);

// A workshop with a secret, a hidden card that uses it, a card it opens the
// way to, and a clue from each side.
async function linkedWorkshop(title) {
  const workshop = createWorkshop(seat.dm.id, { title });
  await setSecrets(workshop.id, [secretRow("sec_reeve", "The reeve sold her", "To the river cult."), secretRow("sec_barrow", "The mill stands on a barrow")]);
  const next = await addCard(workshop.id, { kind: "event", title: "Confront the reeve" });
  const card = await addCard(workshop.id, { kind: "secret", title: "Who did it", body: "Decide later.", edges: [next.id] });
  clue(workshop.id, card.id, "A torn ledger page");
  clue(workshop.id, "sec_reeve", "River mud on his boots");
  const linked = await saveCard(workshop.id, card.id, { links: { secretId: "sec_reeve" } });
  return { id: workshop.id, cardId: card.id, linked };
}

await test("linking makes them one: the secret's words, both sets of clues, listed once", async () => {
  const shop = await linkedWorkshop("One");
  assert.equal(shop.linked.title, "The reeve sold her", "a card linked with its words unchanged takes the secret's");
  assert.equal(shop.linked.body, "To the river cult.");
  assert.deepEqual(cluesOf(shop.id, "sec_reeve"), ["A torn ledger page", "River mud on his boots"]);
  assert.deepEqual(cluesOf(shop.id, shop.cardId), []);
  assert.deepEqual(revelations(shop.id), [
    ["sec_reeve", "The reeve sold her", "board"],
    ["sec_barrow", "The mill stands on a barrow", "world"],
  ]);
  assert.ok(listRecordVersions("card", shop.id, shop.cardId).some((version) => version.name === "Who did it"), "the card's own words are an earlier version");
  const payload = (await call(cluesRoute, "GET", undefined, { campaignId: shop.id })).json;
  const thin = payload.warnings.filter((warning) => warning.kind === "thin");
  assert.equal(thin.length, 1, JSON.stringify(payload.warnings));
  assert.match(thin[0].message, /only 2 clues lead to it/, "warned about once, counting the clues of both");
  assert.deepEqual(payload.warnings.filter((warning) => warning.kind === "orphan"), []);
  const listed = payload.revelations.find((entry) => entry.id === "sec_reeve");
  assert.deepEqual(listed.neededBy, ["Confront the reeve"]);
});

await test("an arrow into the card is a way in to the secret", async () => {
  const shop = await linkedWorkshop("Arrows");
  await addCard(shop.id, { kind: "event", title: "The ferryman talks", edges: [shop.cardId] });
  const payload = (await call(cluesRoute, "GET", undefined, { campaignId: shop.id })).json;
  assert.equal(payload.revelations.find((entry) => entry.id === "sec_reeve").scenes, 1);
  assert.deepEqual(payload.warnings.filter((warning) => warning.kind === "thin"), [], "two clues and a scene are three ways in");
});

await test("a clue both sides had in the same words is one clue", async () => {
  const workshop = createWorkshop(seat.dm.id, { title: "Twice" });
  await setSecrets(workshop.id, [secretRow("s1", "The heir lives")]);
  const card = await addCard(workshop.id, { kind: "secret", title: "Heir" });
  clue(workshop.id, "s1", "A royal seal");
  clue(workshop.id, card.id, "a ROYAL seal");
  await saveCard(workshop.id, card.id, { links: { secretId: "s1" } });
  assert.deepEqual(cluesOf(workshop.id, "s1"), ["A royal seal"]);
});

await test("an edit in either place is an edit of both", async () => {
  const shop = await linkedWorkshop("Words");
  await saveCard(shop.id, shop.cardId, { title: "The reeve sold her for salt" });
  assert.equal(stored(shop.id, "sec_reeve").title, "The reeve sold her for salt");
  await setSecrets(shop.id, getWorldDoc(shop.id).secrets.map((secret) => (secret.id === "sec_reeve" ? { ...secret, notes: "Three sacks of it." } : secret)));
  assert.equal(getBeat(shop.cardId).body, "Three sacks of it.");
  assert.equal(getBeat(shop.cardId).title, "The reeve sold her for salt");
});

await test("words written in the same save as the pick are the words of both, and the secret's are kept", async () => {
  const workshop = createWorkshop(seat.dm.id, { title: "Mine" });
  await setSecrets(workshop.id, [secretRow("s1", "Old words", "Old notes")]);
  const card = await addCard(workshop.id, { kind: "secret", title: "Card" });
  await saveCard(workshop.id, card.id, { title: "New words", body: "New notes", links: { secretId: "s1" } });
  assert.equal(stored(workshop.id, "s1").title, "New words");
  assert.ok(listRecordVersions("card", workshop.id, card.id).some((version) => version.name === "Old words"));
});

await test("unlinking leaves the card its words and clues, and the secret its own", async () => {
  const shop = await linkedWorkshop("Apart");
  const both = ["A torn ledger page", "River mud on his boots"];
  await saveCard(shop.id, shop.cardId, { links: {} });
  assert.equal(getBeat(shop.cardId).title, "The reeve sold her");
  assert.deepEqual(cluesOf(shop.id, shop.cardId), both);
  assert.deepEqual(cluesOf(shop.id, "sec_reeve"), both);
  await saveCard(shop.id, shop.cardId, { title: "Only the card" });
  assert.equal(stored(shop.id, "sec_reeve").title, "The reeve sold her", "and an edit of one no longer reaches the other");
  assert.equal(revelations(shop.id).length, 3);
});

await test("deleting the secret leaves the card whole; deleting the card leaves the secret whole", async () => {
  const both = ["A torn ledger page", "River mud on his boots"];
  const shop = await linkedWorkshop("Deleted secret");
  await setSecrets(shop.id, getWorldDoc(shop.id).secrets.filter((secret) => secret.id !== "sec_reeve"));
  assert.equal(getBeat(shop.cardId).links.secretId, undefined);
  assert.equal(getBeat(shop.cardId).title, "The reeve sold her");
  assert.deepEqual(cluesOf(shop.id, shop.cardId), both);
  assert.equal(listStoryClues(shop.id).length, 2, "moved, not left behind under the deleted secret");
  const other = await linkedWorkshop("Deleted card");
  deleteBeat(other.id, other.cardId);
  assert.equal(stored(other.id, "sec_reeve").notes, "To the river cult.");
  assert.deepEqual(cluesOf(other.id, "sec_reeve"), both);
});

await test("one card a secret: a second pick of it is stored without the link", async () => {
  const shop = await linkedWorkshop("Second");
  const second = await addCard(shop.id, { kind: "secret", title: "Another", links: { secretId: "sec_reeve" } });
  assert.equal(second.links.secretId, undefined);
  assert.equal(second.title, "Another");
});

await test("a card turned into something the players read lets go, and takes no more of the secret's words", async () => {
  const shop = await linkedWorkshop("Turned");
  await saveCard(shop.id, shop.cardId, { kind: "setting", title: "The mill", body: "By the river." });
  assert.equal(stored(shop.id, "sec_reeve").title, "The reeve sold her", "its new words are not the secret's");
  assert.equal(getBeat(shop.cardId).links.secretId, undefined);
  await setSecrets(shop.id, [secretRow("sec_reeve", "Something worse")]);
  assert.equal(getBeat(shop.cardId).title, "The mill");
});

await test("a secret of another world cannot be picked", async () => {
  const mine = createWorkshop(seat.dm.id, { title: "Mine alone" });
  await linkedWorkshop("Elsewhere");
  const card = await addCard(mine.id, { kind: "secret", title: "Card", links: { secretId: "sec_reeve" } });
  assert.equal(card.links.secretId, undefined);
});

function newTable(title) {
  const id = crypto.randomUUID();
  const db = getDatabase();
  const row = { ...db.prepare(`SELECT * FROM campaigns WHERE id = ?`).get(world.campaignId), id, title, invite_code: id.slice(0, 8), story_arc_json: "" };
  const columns = Object.keys(row);
  db.prepare(`INSERT INTO campaigns (${columns.join(",")}) VALUES (${columns.map(() => "?").join(",")})`).run(...Object.values(row));
  for (const member of db.prepare(`SELECT * FROM campaign_members WHERE campaign_id = ?`).all(world.campaignId)) {
    const copy = { ...member, campaign_id: id, ...("id" in member ? { id: crypto.randomUUID() } : {}) };
    const names = Object.keys(copy);
    db.prepare(`INSERT INTO campaign_members (${names.join(",")}) VALUES (${names.map(() => "?").join(",")})`).run(...Object.values(copy));
  }
  return id;
}
function bring(sourceId, campaignId, selection) {
  const result = runContentImport({ sourceId, campaignId, selection });
  assert.ok(!("error" in result), result.error);
  return result;
}
const gmNotes = (campaignId) => getDatabase().prepare(`SELECT title FROM campaign_notes WHERE campaign_id = ?`).all(campaignId).map((row) => row.title);
const prepOf = (campaignId, cardId) => listPrepCards(campaignId).find((card) => card.cardId === cardId);

for (const [name, steps] of [
  ["together", [["storyboard", "world"]]],
  ["the Storyboard first", [["storyboard"], ["world"]]],
  ["the World first", [["world"], ["storyboard"]]],
]) {
  await test(`brought into a campaign, ${name}: still one, with one set of clues`, async () => {
    const shop = await linkedWorkshop(`Import ${name}`);
    const table = newTable(`Table ${name}`);
    for (const step of steps) bring(shop.id, table, step);
    const kept = prepOf(table, shop.cardId);
    assert.ok(kept.secretId, "the kept card knows its secret");
    assert.ok(stored(table, kept.secretId));
    assert.deepEqual(revelations(table).filter(([, title]) => title === "The reeve sold her").map(([id]) => id), [kept.secretId]);
    assert.deepEqual(cluesOf(table, kept.secretId), ["A torn ledger page", "River mud on his boots"]);
    assert.equal(listStoryClues(table).length, 2);
  });
}

await test("with its secret here there is no GM note repeating it; alone, the card brings its words and its clues", async () => {
  const shop = await linkedWorkshop("Notes");
  const both = newTable("Both");
  bring(shop.id, both, ["storyboard", "world"]);
  assert.deepEqual(gmNotes(both), []);
  const alone = newTable("Alone");
  bring(shop.id, alone, ["storyboard"]);
  assert.deepEqual(gmNotes(alone), ["The reeve sold her"]);
  assert.equal(prepOf(alone, shop.cardId).secretId, "");
  assert.deepEqual(cluesOf(alone, shop.cardId), ["A torn ledger page", "River mud on his boots"]);
});

await test("at the table: learned marks both, an edit in WorldForge reaches the kept card, and players read only what they learned", async () => {
  const shop = await linkedWorkshop("Play");
  const table = newTable("Play table");
  bring(shop.id, table, ["storyboard", "world"]);
  const secretId = prepOf(table, shop.cardId).secretId;
  const doc = getWorldDoc(table).secrets;
  await setSecrets(table, doc.map((secret) => (secret.id === secretId ? { ...secret, notes: "Edited at the table." } : secret)));
  assert.equal(prepOf(table, shop.cardId).body, "Edited at the table.");
  const unread = await call(playerViewRoute, "GET", undefined, { campaignId: table });
  assert.equal(JSON.stringify(unread.json).includes("reeve"), false, "nothing of it before it is learned");
  const learned = learnRevelation(getCampaignById(table), "The reeve sold her", "the ferryman talked");
  assert.ok(!("error" in learned), learned.error);
  assert.deepEqual(marks(table), [secretId]);
  assert.equal(worldView(table).doc.secrets.find((secret) => secret.id === secretId).partyKnows, true);
  assert.ok(listRevelations(table).find((entry) => entry.id === secretId).learnedAt);
  const read = handleReadCard(getCampaignById(table), JSON.stringify({ ref: "The reeve sold her" }));
  assert.deepEqual((read.cluesToGive ?? []).map((entry) => entry.clue).sort(), ["A torn ledger page", "River mud on his boots"], "read_card gives the storyteller the clues of both");
  // Deleted from the world, the kept card takes the mark and the clues.
  await setSecrets(table, getWorldDoc(table).secrets.filter((secret) => secret.id !== secretId));
  assert.deepEqual(marks(table), [shop.cardId]);
  assert.equal(cluesOf(table, shop.cardId).length, 2);
});

await test("a rewind to before the link: the clues and the mark come back onto the secret", async () => {
  const { captureBoundarySnapshot, getBoundarySnapshot, restoreSnapshot } = await import("../src/lib/db/snapshots.ts");
  const table = newTable("Rewound");
  await setSecrets(table, [secretRow("s1", "The heir lives")]);
  const card = await addCard(table, { kind: "secret", title: "Heir" });
  clue(table, card.id, "A royal seal");
  setRevelationLearned(table, { id: card.id, title: "Heir" }, "");
  captureBoundarySnapshot(table, 1, 0);
  await saveCard(table, card.id, { links: { secretId: "s1" } });
  restoreSnapshot(table, getBoundarySnapshot(table, 1).payload);
  assert.deepEqual(cluesOf(table, "s1"), ["A royal seal"]);
  assert.deepEqual(marks(table), ["s1"]);
  assert.equal(listRevelations(table).length, 1);
});

await test("a copied workshop's card uses the copy's own secret", async () => {
  const shop = await linkedWorkshop("Original");
  const made = cloneCampaign(seat.dm.id, shop.id);
  assert.ok(!("error" in made), made.error);
  const copy = made.campaign.id;
  const card = listBeats(copy).find((beat) => beat.title === "The reeve sold her");
  assert.ok(stored(copy, card.links.secretId), "linked to a secret the copy holds");
  assert.deepEqual(cluesOf(copy, card.links.secretId), ["A torn ledger page", "River mud on his boots"]);
  assert.equal(listStoryClues(copy).length, 2);
  await saveCard(copy, card.id, { title: "Changed in the copy" });
  assert.equal(stored(shop.id, "sec_reeve").title, "The reeve sold her", "and the original is left alone");
});

await test("a bundle carries the link, and a card without its secret arrives whole", async () => {
  const shop = await linkedWorkshop("Bundled");
  const out = exportWorkshopBundle(shop.id, { name: "Mill", blurb: "A mill.", inspiredBy: "Original work" });
  assert.ok(!("error" in out), out.error);
  const wire = workshopBundleSchema.parse(JSON.parse(JSON.stringify(out.bundle)));
  const back = importWorkshopBundle(seat.dm.id, wire);
  assert.ok(!("error" in back), back.error);
  const card = listBeats(back.workshopId).find((beat) => beat.kind === "secret");
  assert.equal(card.links.secretId, "sec_reeve");
  assert.deepEqual(cluesOf(back.workshopId, "sec_reeve"), ["A torn ledger page", "River mud on his boots"]);
  const without = importWorkshopBundle(seat.dm.id, { ...wire, world: null });
  assert.ok(!("error" in without), without.error);
  const lone = listBeats(without.workshopId).find((beat) => beat.kind === "secret");
  assert.equal(lone.links.secretId, undefined);
  assert.equal(lone.title, "The reeve sold her");
  assert.deepEqual(cluesOf(without.workshopId, lone.id), ["A torn ledger page", "River mud on his boots"]);
});

await test("a chapter's card uses a secret of the shared workshop, and meets it in the campaign", async () => {
  const common = createWorkshop(seat.dm.id, { title: "Common" });
  await setSecrets(common.id, [secretRow("shared_1", "The queen is dead", "Since winter.")]);
  clue(common.id, "shared_1", "The palace buys no wine");
  const chapter = createWorkshop(seat.dm.id, { title: "Chapter" });
  assert.deepEqual(setCommonWorkshop(chapter, common.id), { ok: true });
  const offered = (await call(boardRoute, "GET", undefined, { campaignId: chapter.id })).json.inventory.secrets;
  assert.deepEqual(offered.map((entry) => [entry.id, entry.from]), [["shared_1", "Common"]]);
  const card = await addCard(chapter.id, { kind: "secret", title: "Queen", links: { secretId: "shared_1" } });
  assert.equal(card.title, "The queen is dead");
  clue(chapter.id, "shared_1", "Black ribbon on the gate");
  await setSecrets(common.id, [secretRow("shared_1", "The queen is dead", "Since autumn.")]);
  assert.equal(getBeat(card.id).body, "Since autumn.", "an edit in the shared workshop reaches the chapter");
  // The chapter's board first, the shared World after it.
  const table = newTable("Chapter table");
  bring(chapter.id, table, ["storyboard"]);
  bring(common.id, table, ["world"]);
  const kept = prepOf(table, card.id);
  assert.ok(stored(table, kept.secretId), "linked when the shared World arrives");
  assert.deepEqual(cluesOf(table, kept.secretId), ["Black ribbon on the gate", "The palace buys no wine"]);
  // A copied chapter keeps pointing at the same shared secret.
  const copy = cloneCampaign(seat.dm.id, chapter.id);
  assert.equal(listBeats(copy.campaign.id)[0].links.secretId, "shared_1");
  await setSecrets(common.id, []);
  assert.equal(getBeat(card.id).links.secretId, undefined);
  assert.deepEqual(cluesOf(chapter.id, card.id), ["Black ribbon on the gate"]);
});

await test("a chapter's co-author sees no secret of a shared workshop they have no part in, and cannot rewrite one", async () => {
  const common = createWorkshop(seat.dm.id, { title: "Private" });
  await setSecrets(common.id, [secretRow("p1", "The queen is dead"), secretRow("p2", "The king knows")]);
  const chapter = createWorkshop(seat.dm.id, { title: "Shared chapter" });
  setCommonWorkshop(chapter, common.id);
  const card = await addCard(chapter.id, { kind: "secret", title: "Queen", links: { secretId: "p1" } });
  const coauthor = seat.player;
  getDatabase().prepare(`INSERT INTO workshop_coauthors (workshop_id, user_id, status, invited_by, invited_at, answered_at) VALUES (?, ?, 'active', ?, ?, ?)`).run(chapter.id, coauthor.id, seat.dm.id, new Date().toISOString(), new Date().toISOString());
  getDatabase().prepare(`INSERT OR IGNORE INTO campaign_members (campaign_id, user_id, joined_at) VALUES (?, ?, ?)`).run(chapter.id, coauthor.id, new Date().toISOString());
  world.signIn(coauthor);
  try {
    const board = await call(boardRoute, "GET", undefined, { campaignId: chapter.id });
    assert.equal(board.status, 200, JSON.stringify(board.json));
    assert.deepEqual(board.json.inventory.secrets.map((entry) => entry.id), ["p1"], "only the one the board already shows");
    const rewrite = await call(beatRoute, "PATCH", { ...getBeat(card.id), title: "Rewritten" }, { campaignId: chapter.id, beatId: card.id });
    assert.equal(rewrite.status, 403, JSON.stringify(rewrite.json));
    assert.equal(stored(common.id, "p1").title, "The queen is dead");
    const moved = await call(beatRoute, "PATCH", { ...getBeat(card.id), x: 300 }, { campaignId: chapter.id, beatId: card.id });
    assert.equal(moved.status, 200, JSON.stringify(moved.json));
    assert.equal(getBeat(card.id).links.secretId, "p1");
  } finally {
    world.signIn(seat.dm);
  }
});

await test("a safety copy put back is still one with the secret as it now reads", async () => {
  const snapshots = await import("../src/lib/db/workshop-snapshots.ts");
  const shop = await linkedWorkshop("Safety");
  const taken = snapshots.takeWorkshopSnapshot(shop.id, "bring-in", "Before");
  await saveCard(shop.id, shop.cardId, { links: {} });
  await setSecrets(shop.id, []);
  assert.ok(snapshots.restoreWorkshopSnapshot(shop.id, taken.id));
  assert.equal(getBeat(shop.cardId).links.secretId, "sec_reeve");
  assert.equal(stored(shop.id, "sec_reeve").title, "The reeve sold her");
  assert.deepEqual(cluesOf(shop.id, "sec_reeve"), ["A torn ledger page", "River mud on his boots"]);
});

await finish();
