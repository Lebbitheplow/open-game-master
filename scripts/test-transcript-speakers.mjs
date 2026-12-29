// Who said what, in the transcript a helper call reads (audit 2026-12-06,
// E10). The rolling summary, the fact extraction, a chapter's close, the
// "Previously, on..." recap and the scenes kept for recall were all handed
// the table's lines with every player's as "Player:", and in compaction the
// server's own table notes as "Player:" too. At a table of two the summary
// could not say who pocketed the amulet or who swore the oath, and that
// summary is what is left once the lines leave the window.
//
// Each line now carries its character's name, and a table note says it is
// one (src/lib/dm/scene-logic.ts transcriptLine). Every check reads what the
// scripted model was sent, or the scenes the index stored.
process.env.DM_COMPACT_THRESHOLD = "6";
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-transcript-speakers");

// One vector for every text: the scenes are indexed with no model on disk.
globalThis.__odmEmbedderPromise = Promise.resolve((texts) => Promise.resolve({ tolist: () => texts.map(() => new Array(384).fill(0.1)) }));

const { chunkScenes, transcriptLine } = await import("../src/lib/dm/scene-logic.ts");
const { maybeCompactHistory } = await import("../src/lib/dm/compaction.ts");
const { maybeCloseChapter: sealChapter } = await import("../src/lib/dm/chapter-close.ts");
const { chapterUpkeepSettled } = await import("../src/lib/dm/chapter-upkeep.ts");
// The close as these checks read it: the chapter sealed, and what is written
// about it behind play (its summary, its facts, the arc's refresh) landed.
const maybeCloseChapter = async (campaignId, signals) => {
  await sealChapter(campaignId, signals);
  await chapterUpkeepSettled(campaignId);
};
const { runResumeRecap } = await import("../src/lib/dm/recap.ts");
const { indexChapter } = await import("../src/lib/dm/memory-index.ts");
const { listChapters } = await import("../src/lib/db/chapters.ts");
const { listSceneChunksForChapters } = await import("../src/lib/db/scene-chunks.ts");

const model = await fakeModel();

// A table of two in the baron's study. A table of its own for each reader:
// a chapter's close reads only the play its rolling summary has not folded.
async function study() {
  const world = await openWorld({ gameSettings: { ttsEnabled: false } });
  model.pointAt(world);
  const brom = world.addHero({ name: "Brom", class: "fighter", level: 1 });
  const kaia = world.addHero({ user: world.addUser("kaia"), name: "Kaia", class: "rogue", level: 1 });
  world.say("dm", "The baron's study is dark. An amulet glints on the desk, and the baron's steward watches from the door.");
  world.say("player", "I pocket the amulet while the steward looks away.", kaia);
  world.say("player", "I swear to the steward that I will bring the baron's son home.", brom);
  world.say("system", "Kaia gains Amulet of the Tide.");
  world.say("dm", "The steward nods slowly. \"Bring him back before the new moon, and the debt is forgiven.\"");
  world.say("player", "The password for the postern is 'ashfall', right? I write it down.", kaia);
  world.say("dm", "It is. The steward repeats it once: ashfall.");
  world.say("player", "We leave by the postern.", brom);
  return world;
}

// Everything a request carried, as one text.
const sentIn = (request) => request.messages.map((message) => String(message.content ?? "")).join("\n");
// The request that carried these words, among those the model was sent.
const requestWith = (words) => model.requests.find((request) => sentIn(request).includes(words));
const named = (text, what) => {
  assert.match(text, /Kaia: I pocket the amulet while the steward looks away\./, `${what} does not say who pocketed the amulet`);
  assert.match(text, /Brom: I swear to the steward/, `${what} does not say who swore the oath`);
  assert.match(text, /GM: The steward nods slowly\./, `${what} lost the GM's own label`);
  assert.doesNotMatch(text, /^Player: /m, `${what} still has a line by nobody`);
};

await test("A line is named for who wrote it: the GM, the character a player wrote it as, or the table's own note; a player's line with no character on record stays a player's.", () => {
  const names = new Map([["k", "Kaia"]]);
  assert.equal(transcriptLine({ authorType: "dm", content: "Rain." }, names), "GM: Rain.");
  assert.equal(transcriptLine({ authorType: "player", characterId: "k", content: "I wait." }, names), "Kaia: I wait.");
  assert.equal(transcriptLine({ authorType: "player", characterId: "gone", content: "I wait." }, names), "Player: I wait.");
  assert.equal(transcriptLine({ authorType: "player", content: "I wait." }), "Player: I wait.");
  assert.equal(transcriptLine({ authorType: "system", content: "Kaia gains a rope." }, names), "Table note: Kaia gains a rope.");
  const [scene] = chunkScenes(
    [
      { seq: 1, authorType: "dm", content: "The gate creaks open." },
      { seq: 2, authorType: "player", characterId: "k", content: "I step through." },
    ],
    names,
  );
  assert.equal(scene.text, "GM: The gate creaks open.\n\nKaia: I step through.");
});

await test("The rolling summary and the fact extraction read each player's line under its character's name, and a table note as a table note.", async () => {
  const world = await study();
  model.script([reply({ text: "The party visited the baron's study." }), reply({ text: '{"events":[],"facts":[]}' })]);
  assert.equal(await maybeCompactHistory(world.campaignId, {}), true);
  const summary = requestWith("New passages to fold in:");
  assert.ok(summary, "no summary was asked for");
  const passages = sentIn(summary).split("New passages to fold in:\n")[1];
  named(passages, "the summary's transcript");
  assert.match(passages, /^Table note: Kaia gains Amulet of the Tide\.$/m, "the server's own note is not told apart from a player's line");
  const facts = requestWith("Transcript:\n");
  assert.ok(facts, "no fact extraction was asked for");
  named(sentIn(facts).split("Transcript:\n")[1], "the fact extraction's transcript");
  world.close();
});

await test("The recap reads the latest lines under their characters' names.", async () => {
  const world = await study();
  model.script([reply({ text: "Previously: the party left the baron's study by the postern." })]);
  await runResumeRecap(world.campaignId);
  const recap = requestWith("We leave by the postern.");
  assert.ok(recap, "no recap was asked for");
  named(sentIn(recap), "the recap's transcript");
  assert.match(sentIn(recap), /Brom: We leave by the postern\./);
  world.close();
});

await test("A chapter's close reads its play under the characters' names, and the scenes kept for recall are stored the same way.", async () => {
  const world = await study();
  model.script([reply({ text: JSON.stringify({ title: "The Baron's Study", summary: "Kaia took the amulet and Brom swore to bring the baron's son home.", highlights: ["Kaia pocketed the amulet.", "Brom swore the oath.", "The party left by the postern."], facts: [] }) })]);
  await maybeCloseChapter(world.campaignId, { beatCompleted: false, manual: true });
  const close = requestWith("closing a chapter");
  assert.ok(close, "no chapter close was asked for");
  named(sentIn(close), "the chapter close's transcript");
  const closed = listChapters(world.campaignId).filter((chapter) => chapter.status === "closed").at(-1);
  assert.ok(closed, "the chapter did not close");
  await indexChapter(world.campaignId, closed.id);
  const scenes = listSceneChunksForChapters(world.campaignId, [closed.id]).map((chunk) => chunk.text).join("\n\n");
  named(scenes, "the scenes kept for recall");
  world.close();
});

model.close();
finish();
