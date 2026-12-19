// A name said in play and left out of its chapter's summary is still found:
// recall chose its chapters from their summaries alone, so the tavern the
// party slept at in chapter 5 could not be asked for by name once the story
// had moved on. And what recall hands back says when it is from: an excerpt
// is the past in the present tense, and the GM was told only to stay
// consistent with it.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-recall-named-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");

register("./lib/register-alias.mjs", import.meta.url);

const QUERY = "the Gilded Eel";
// An embedder that cannot tell one invented name from another, as a small
// one cannot: asked for the Gilded Eel, it lands beside everything about the
// harbour and nowhere near the scene that names the place.
const near = Array.from({ length: 384 }, (_, at) => (at === 0 ? 1 : 0));
const far = Array.from({ length: 384 }, (_, at) => (at === 1 ? 1 : 0));
globalThis.__odmEmbedderPromise = Promise.resolve((texts) =>
  Promise.resolve({ tolist: () => texts.map((text) => (text === QUERY || text.includes("harbour") ? near : far)) }),
);

const { createUser } = await import("../src/lib/db/users.ts");
const { createCampaign, getCampaignById, setCampaignStatus, updateStorySettings, allocateSeq } = await import("../src/lib/db/campaigns.ts");
const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
const { insertLoreEntry, embedPendingLore } = await import("../src/lib/db/lore.ts");
const { ensureOpenChapter, closeChapterRow } = await import("../src/lib/db/chapters.ts");
const { indexChapter, searchScenes } = await import("../src/lib/dm/memory-index.ts");
const { handleRecallStory } = await import("../src/lib/dm/recall.ts");
const { handleSearchLore } = await import("../src/lib/dm/lore-search.ts");
const { removeTempDir } = await import("./lib/remove-temp-dir.mjs");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const lead = createUser(`lead-${randomBytes(3).toString("hex")}`, "x");
function table(title) {
  const id = createCampaign(lead.id, {
    title, description: "", theme: "", maxPlayers: 4, startingLevel: 1, difficulty: "normal", gameSettings: {},
  }).id;
  updateStorySettings(id, { textProvider: "harness", imageGenerationEnabled: false, autoImages: false });
  setCampaignStatus(id, "active");
  return id;
}

// Six sealed chapters. The first three are about the harbour, in summary and
// in play. The fifth is the only place the tavern is named, and its summary
// does not name it.
const campaignId = table("Named in play");
const chapters = [
  { title: "The harbour", summary: "The party reached the harbour.", play: "The harbour is thick with fog and the gulls are loud." },
  { title: "The harbour watch", summary: "The harbour watch questioned the party.", play: "The harbour watch asks for papers at the chain." },
  { title: "The harbour fire", summary: "A fire took the harbour sheds.", play: "The harbour sheds burn through the night." },
  { title: "The hill road", summary: "The party took the hill road north.", play: "The hill road climbs through wet pines." },
  { title: "A night's rest", summary: "The party rested and bought supplies.", play: "They sleep at the Gilded Eel, where Marla keeps the taps and counts the coin twice." },
  { title: "The pass", summary: "The party crossed the pass in snow.", play: "Snow closes the pass behind them." },
];
for (const { title, summary, play } of chapters) {
  const chapter = ensureOpenChapter(campaignId);
  const seq = allocateSeq(campaignId);
  insertCampaignMessage({ campaignId, seq, authorType: "dm", content: play });
  closeChapterRow(chapter.id, { title, summary, highlights: [], seqEnd: seq });
  await indexChapter(campaignId, chapter.id);
}

await test("a place named only in play is found, whatever the summaries and the vectors say", async () => {
  const scenes = await searchScenes(campaignId, QUERY);
  const found = scenes.find((scene) => scene.text.includes("Gilded Eel"));
  assert.ok(found, `no scene names the place: ${JSON.stringify(scenes.map((scene) => scene.chapterIndex))}`);
  assert.equal(found.chapterIndex, 5);
  assert.equal(scenes[0], found, "the scene that names it comes first");
});

await test("recall_story says which chapter the story is in, and that a later change holds", async () => {
  const sealed = await handleRecallStory(getCampaignById(campaignId), JSON.stringify({ query: QUERY }));
  assert.ok(sealed.scenes.some((scene) => scene.chapter === 5 && scene.transcript.includes("Gilded Eel")));
  assert.ok(sealed.chapters.some((chapter) => chapter.chapter === 5));
  // Six sealed and the seventh not opened yet: play is in the seventh.
  assert.match(sealed.note, /the story is now in chapter 7:/);
  assert.match(sealed.note, /Stay strictly consistent with every one that does: it happened as written\./);
  assert.match(sealed.note, /where your game state or a later chapter says something has changed since .*, the change is how things stand now\./);

  ensureOpenChapter(campaignId);
  const open = await handleRecallStory(getCampaignById(campaignId), JSON.stringify({ query: QUERY }));
  assert.match(open.note, /the story is now in chapter 7:/);
});

await test("search_lore says the same of a past chapter's scene, and only when one answers", async () => {
  const past = /A past chapter result is the play of that chapter, as things stood then: .* the change is how things stand now\./;
  const withScene = await handleSearchLore(campaignId, JSON.stringify({ query: QUERY }));
  assert.ok(withScene.results.some((result) => result.source === "past chapter" && result.text.includes("Gilded Eel")), JSON.stringify(withScene.results));
  assert.match(withScene.note, past);

  // A table with lore and no sealed chapter: nothing is from the past.
  const fresh = table("Lore only");
  insertLoreEntry({ campaignId: fresh, category: "geography", title: "The Gilded Eel", body: "A tavern on the hill road.", tags: [] });
  await embedPendingLore(fresh);
  const loreOnly = await handleSearchLore(fresh, JSON.stringify({ query: QUERY }));
  assert.ok(loreOnly.results.length > 0);
  assert.doesNotMatch(loreOnly.note, past);
});

removeTempDir(dir);
console.log(`test-recall-named-in-play: ${passed} passed`);
