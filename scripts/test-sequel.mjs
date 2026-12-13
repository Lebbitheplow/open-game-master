// Continuing a campaign in a new one (issue 1352: "start a new campaign in
// said other world with the same cast/facts"). One more choice in the Start
// from picker, "Continue the story", brings the cast as the party met them,
// the facts the party holds, the story so far as a pinned prologue, every
// land with its map, each hero's standing with the cast (moved onto the
// hero's sheet when its player brings the same library character) and each
// hero's earlier deeds, which the new GM reads and which outlive the old
// campaign's deletion.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";


const { test, finish } = suite("test-sequel");
const world = await openWorld();
const { getDatabase } = await import("../src/lib/db/core.ts");
const { createCampaign, deleteCampaign } = await import("../src/lib/db/campaigns.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const sheets = await import("../src/lib/db/sheets.ts");
const { closeChapterRow, ensureOpenChapter } = await import("../src/lib/db/chapters.ts");
const { upsertNpc, markNpcMet, listNpcs } = await import("../src/lib/db/npcs.ts");
const { insertFact, listActiveFacts } = await import("../src/lib/db/facts.ts");
const { ensureRelationship, listRelationships } = await import("../src/lib/db/relationships.ts");
const { insertCharacterEvent, listRecentEventsForCampaign, listRecentCampaignEvents, eventsForPrompt, listEventsForLibraryCharacter } = await import(
  "../src/lib/db/character-events.ts"
);
const { createRealm, listRealms } = await import("../src/lib/db/realms.ts");
const { insertKnownLocation, listLocations } = await import("../src/lib/db/locations.ts");
const { getOverworld } = await import("../src/lib/db/overworld.ts");
const { planContentImport, readImportSource, runContentImport } = await import("../src/lib/db/content-import.ts");
const { cloneCampaign } = await import("../src/lib/db/campaign-clone.ts");
const { prologueBody, mergeEarlierEvents } = await import("../src/lib/sequel-logic.ts");

const db = getDatabase();
const owner = world.owner.id;
const source = world.campaignId;
const LIBRARY = "lib-brannoc";

// ---- the first campaign, played ----
const hero = world.addHero({ name: "Brannoc" });
db.prepare(`UPDATE character_sheets SET library_character_id = ? WHERE id = ?`).run(LIBRARY, hero.id);
const chapter = ensureOpenChapter(source);
closeChapterRow(chapter.id, { title: "The Salt Caves", summary: "The party drove the wyrm from the Salt Caves.\n\nMarla Venn paid them in pearls.", highlights: ["The wyrm fled north."], seqEnd: 10 });
const marla = upsertNpc({ campaignId: source, name: "Marla Venn", attitude: "friendly" });
markNpcMet(marla.id);
upsertNpc({ campaignId: source, name: "Old Tobin" });
insertFact({ campaignId: source, category: "world", subject: "the wyrm", fact: "The wyrm fled north over the sea.", source: "chapter" });
insertFact({ campaignId: source, category: "npc", subject: "Marla Venn", fact: "Marla Venn secretly serves the wyrm.", knownBy: "dm", source: "chapter" });
const bond = ensureRelationship({ campaignId: source, characterId: hero.id, characterName: "Brannoc", subjectKind: "npc", subjectName: "Marla Venn", subjectId: marla.id });
db.prepare(`UPDATE relationships SET approval = 40 WHERE id = ?`).run(bond.id);
insertCharacterEvent({ libraryCharacterId: LIBRARY, campaignCharacterId: hero.id, campaignId: source, seq: 5, kind: "achievement", summary: "Drove the wyrm from the Salt Caves" });
insertCharacterEvent({ libraryCharacterId: LIBRARY, campaignCharacterId: hero.id, campaignId: source, seq: 6, kind: "level_up", summary: "Reached level 2" });
const isles = createRealm(source, { name: "The Ember Isles", kind: "island", discovered: true });
insertKnownLocation({ campaignId: source, name: "Saltreach", realmId: "" });
insertKnownLocation({ campaignId: source, name: "Cinder Quay", realmId: isles.id });
getOverworld(source);
getOverworld(source, isles.id);

await test("Only a played campaign offers its story; a workshop has none, and choosing a campaign never ticks it for you.", () => {
  assert.equal(readImportSource(source).story.length, 1);
  assert.equal(readImportSource(createWorkshop(owner, { title: "Prep only" }).id).story.length, 0);
  const fresh = createCampaign(owner, { title: "Unplayed", description: "", theme: "", maxPlayers: 4, startingLevel: 1, difficulty: "normal" });
  assert.equal(readImportSource(fresh.id).story.length, 0);
});

const sequel = createCampaign(owner, { title: "The Wyrm's Wake", description: "", theme: "", maxPlayers: 4, startingLevel: 2, difficulty: "normal" }).id;

await test("The plan says what continuing brings, in plain words, and brings the cast, places and lands with it.", () => {
  const plan = planContentImport(source, sequel, ["story"]);
  const note = plan.notes.find((entry) => entry.kind === "story")?.message ?? "";
  assert.match(note, /as the party met them/);
  assert.match(note, /pinned prologue/);
  assert.match(note, /brings npcs, places, region map with it/i);
  assert.ok(plan.counts.npcs > 0 && plan.counts.locations > 0 && plan.counts.overworld === 1);
});

await test("Continuing brings the cast as met, the party's facts, a prologue and every land.", () => {
  const result = runContentImport({ sourceId: source, campaignId: sequel, selection: ["story"], houseRulesMode: "replace" });
  assert.ok(!("error" in result), result.error);
  const cast = listNpcs(sequel);
  assert.ok(cast.find((npc) => npc.name === "Marla Venn")?.metAt, "the party met Marla and still has");
  assert.equal(cast.find((npc) => npc.name === "Old Tobin")?.metAt, "", "nobody met Tobin");
  const facts = listActiveFacts(sequel).map((fact) => fact.fact);
  assert.ok(facts.includes("The wyrm fled north over the sea."));
  assert.ok(!facts.some((fact) => /secretly/.test(fact)), "the GM's secret stayed behind");
  const prologue = db.prepare(`SELECT * FROM lore_entries WHERE campaign_id = ? AND title LIKE 'Prologue:%'`).get(sequel);
  assert.ok(prologue, "no prologue was written");
  assert.equal(prologue.pinned, 1);
  assert.equal(prologue.visibility, "party");
  assert.match(prologue.body, /Chapter 1: The Salt Caves/);
  assert.match(prologue.body, /drove the wyrm/);
  const isle = listRealms(sequel).find((realm) => realm.name === "The Ember Isles");
  assert.ok(isle, "the isles came along");
  assert.equal(listLocations(sequel).find((place) => place.name === "Cinder Quay")?.realmId, isle.id);
  assert.ok(getOverworld(sequel, isle.id).terrain, "with its map");
});

await test("Each hero's standing waits for its library character, and moves onto its sheet when the player brings it.", () => {
  const waiting = listRelationships(sequel);
  assert.equal(waiting.length, 1);
  assert.equal(waiting[0].characterId, `library:${LIBRARY}`);
  assert.equal(waiting[0].approval, 40);
  const subject = listNpcs(sequel).find((npc) => npc.name === "Marla Venn");
  assert.equal(waiting[0].subjectId, subject.id, "the bond points at Marla as she is here");
  const seated = sheets.createSheet(sequel, owner, 2, sheets.getSheetById(hero.id), LIBRARY);
  const bound = listRelationships(sequel);
  assert.equal(bound.length, 1);
  assert.equal(bound[0].characterId, seated.id, "the bond moved onto the hero's sheet");
  assert.equal(bound[0].approval, 40);
});

await test("The new GM reads the hero's earlier deeds, capped, and the sequel never counts them as its own.", () => {
  assert.equal(listRecentEventsForCampaign(sequel).size, 0, "copied deeds are not this table's events");
  assert.equal(listRecentCampaignEvents(sequel).length, 0, "nor in its session log");
  const seated = sheets.listSheets(sequel)[0];
  const lines = eventsForPrompt(sequel, sheets.listSheets(sequel), 3).get(seated.id) ?? [];
  assert.deepEqual(lines, ["Before this story: Drove the wyrm from the Salt Caves"], "level-ups are left out; the sheet says the level");
  assert.deepEqual(mergeEarlierEvents(["a", "b", "c"], ["old"], 3), ["a", "b", "c"], "a hero with a full line here reads no earlier deeds");
  assert.equal(listEventsForLibraryCharacter(LIBRARY).filter((event) => /Salt Caves/.test(event.summary)).length, 1, "the library shows the deed once");
});

await test("Deleting the first campaign leaves the sequel its deeds.", () => {
  deleteCampaign(source);
  const seated = sheets.listSheets(sequel)[0];
  assert.deepEqual(eventsForPrompt(sequel, sheets.listSheets(sequel), 3).get(seated.id), ["Before this story: Drove the wyrm from the Salt Caves"]);
  assert.ok(listEventsForLibraryCharacter(LIBRARY).some((event) => /Salt Caves/.test(event.summary)), "the library character still has its history");
});

await test("A plain copy of a campaign is its world, never its play.", async () => {
  const other = await openWorld();
  const tobin = upsertNpc({ campaignId: other.campaignId, name: "Tobin" });
  markNpcMet(tobin.id);
  const copy = cloneCampaign(other.owner.id, other.campaignId);
  assert.ok("campaign" in copy, copy.error);
  assert.equal(listNpcs(copy.campaign.id).find((npc) => npc.name === "Tobin")?.metAt, "", "a copy met nobody");
  assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM lore_entries WHERE campaign_id = ? AND title LIKE 'Prologue:%'`).get(copy.campaign.id).n, 0);
});

await test("A prologue is the story told at the door, kept short, or the running summary before any chapter closed.", () => {
  const story = { passages: [{ kind: "chapter", key: "c", index: 3, title: "Ash", paragraphs: ["One. ".repeat(500)], whole: true }], earlier: 0, openChapter: null };
  const body = prologueBody(story, "");
  assert.ok(body.length <= 1_500 && body.startsWith("Chapter 3: Ash"));
  assert.equal(prologueBody({ passages: [], earlier: 0, openChapter: 1 }, "They met at the inn."), "They met at the inn.");
  assert.equal(prologueBody({ passages: [], earlier: 0, openChapter: null }, ""), "");
});

finish();
