// A chapter's summary and an act's recap are held to what the server recorded
// (full campaign of 2026-12-28): a six-round fight was left out of both, and a
// recap had the party pull a captain out of a jar she was never in.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-recap-record-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
register("./lib/register-alias.mjs", import.meta.url);

const { correctionLines, foeList, greatestFight, parseFixedText, parseRecapFaults, recordBlock, strangeNames, untoldFights, withoutFaults } = await import("../src/lib/dm/recap-record-logic.ts");
const ok = (name) => console.log(`ok: ${name}`);

// The run's own texts: chapter 7's summary, act III's recap and act II's.
const SUMMARY = "In the fog-choked yard of the Third Lamp garrison, Sarnivax negotiated through a shuttered window with Sergeant Thessaly, presenting Captain Ibbeth as a parole prisoner and offering a mutual truce, wounded for wounded, herbs for safe passage. Wren distributed leftover herbs to the garrison's injured. Ode asked Thessaly to refrain from shooting Ibbeth until she had finished questioning her; the shutter stayed open. The party held their ground with wounded dire wolves, a downed warhorse, and blood from temple and blade, while the garrison held the eastern quarters with its banner still burning.";
const RECAP3 = "You left the Halfway Cistern eastward along the maker's road and arrived at the Tower of the Third Lamp, dark and silent, but alive with soldiers' fires and Sergeant Thessaly's burning holdout banner. After Sarnivax claimed the command cloak and issued his ultimatum, you brokered a parley through a shuttered window: wounded for wounded, herbs for safe passage, and a promise that Ibbeth would carry her witness to the binding. Wren gave the garrison her leftover herbs, Sennar Vok declared he would go to the Convergence regardless, and Ibbeth agreed to go east.";
const RECAP2 = "You pulled Captain Ibbeth from the jars, not the caravan's, not even yours, but hers, and took her sword in return for her freedom. Underneath the Halfway Cistern you bound every voice in the chamber with a truth-oath, and Sennar Vok spoke plainly.";
const CHAPTER4 = "The party entered the Third Lamp tower and found Captain Ibbeth alive in the glass-jar chamber, holding an empty lamp-niche open. She refused chains; Sarnivax took her sword on condition and allowed her to walk with them east. Beneath the Halfway Cistern Sarnivax cast a truth-oath, and Sennar Vok revealed his plan.";
const YARD = { foes: ["Converted Garrison Soldier 1", "Converted Garrison Soldier 2", "Converted Garrison Soldier 3"], rounds: 6, slain: 2, fled: 0, place: "", falls: [] };
const PLAY = "The converted garrison soldiers break from the fires and come at the gate. Two of them fall in the fog.";

{
  assert.equal(foeList([...YARD.foes, "Dire Wolf"]), "Converted Garrison Soldier (3), Dire Wolf");
  assert.deepEqual(untoldFights(SUMMARY, [YARD], PLAY, "english"), [YARD], "the run's summary leaves the fight out, though it speaks of the garrison");
  assert.deepEqual(untoldFights(RECAP3, [YARD], PLAY, "english"), [YARD], "and so does the act's recap, though it speaks of soldiers");
  assert.deepEqual(untoldFights(`${SUMMARY} Two converted soldiers fell in the yard before the shutter opened.`, [YARD], PLAY, "english"), [], "however the writer puts it");
  assert.deepEqual(untoldFights(SUMMARY, [YARD], "Die bekehrten Wachen stürmen das Tor.", "english"), [], "a foe the GM never called by that name cannot be missed by it");
  assert.deepEqual(untoldFights("Quiet days.", [], PLAY, "english"), []);
  assert.deepEqual(greatestFight([{ ...YARD, rounds: 2 }, YARD]), [YARD]);
  assert.deepEqual(greatestFight([]), []);
  ok("a fight the text leaves out is found, and one it tells in its own words is not");
}
{
  const block = recordBlock({ fights: [YARD], met: ["Sergeant Thessaly"], deeds: ["[death] Joram died at the gate."] });
  assert.match(block, /^What the server recorded in this stretch\./);
  assert.match(block, /^- A fight of 6 rounds with Converted Garrison Soldier \(3\): 2 slain, 0 driven off, 1 still standing or spared at its end\.$/m);
  assert.match(block, /^- First met: Sergeant Thessaly\.$/m);
  assert.equal(recordBlock({ fights: [], met: [], deeds: [] }), "", "nothing recorded costs nothing");

  assert.deepEqual(strangeNames(RECAP2, CHAPTER4, "english"), [], "every name of a true recap is known");
  assert.deepEqual(strangeNames(RECAP3, SUMMARY, "english").filter((name) => /Thessaly|Ibbeth|Wren/.test(name)), []);
  assert.deepEqual(strangeNames("The party was led out by Brother Aldwin and the garrison.", CHAPTER4, "english"), ["Brother Aldwin"]);
  assert.deepEqual(strangeNames("Die Gruppe fand den Schlüssel im Turm.", "", "german"), [], "a language that writes every noun so is not read");
  ok("a name nothing on record holds is found, and the story's own are not");
}
{
  const found = parseRecapFaults(JSON.stringify([
    { wrong: "You pulled Captain Ibbeth from the jars", shown: "found Captain Ibbeth alive in the glass-jar chamber" },
    { wrong: "you never said this at all", shown: "found Captain Ibbeth alive in the glass-jar chamber" },
    { wrong: "you bound every voice in the chamber", shown: "words that stand in no chapter anywhere" },
  ]), RECAP2, CHAPTER4);
  assert.deepEqual(found.map((fault) => fault.wrong), ["You pulled Captain Ibbeth from the jars"], "both quotes have to stand where they are said to");
  assert.deepEqual(parseRecapFaults("[]", RECAP2, CHAPTER4), []);
  assert.equal(parseRecapFaults('[{"wrong": "she says "it is done" and leaves", "shown": "she says "not yet" and stays"}]', 'At dawn she says "it is done" and leaves.', 'At dawn she says "not yet" and stays.').length, 1, "speech copied with its marks unescaped");
  assert.deepEqual(parseRecapFaults("The recap is fine.", RECAP2, CHAPTER4), []);
  assert.match(correctionLines([YARD], found, ["Brother Aldwin"]), /^- Missing: A fight of 6 rounds[^\n]*\n- Wrong: "You pulled Captain Ibbeth from the jars"\. What happened: "found Captain Ibbeth alive[^\n]*\n- Wrong: Brother Aldwin\./);
  assert.equal(withoutFaults(RECAP2, found), "Underneath the Halfway Cistern you bound every voice in the chamber with a truth-oath, and Sennar Vok spoke plainly.");
  assert.equal(withoutFaults("You pulled Captain Ibbeth from the jars.", found), "You pulled Captain Ibbeth from the jars.", "a recap is never emptied");
  const long = [{ wrong: "you bound every voice in the chamber with a truth-oath, and Sennar Vok spoke plainly", shown: "x" }];
  const righted = "Underneath the Halfway Cistern you bound every voice in the chamber with a truth-oath, and Sennar Vok would not speak.";
  assert.equal(withoutFaults(righted, long), righted, "a sentence put right keeps most of its words and stays");
  assert.equal(parseFixedText('{"text": " As it was. "}'), "As it was.");
  assert.equal(parseFixedText("no"), "");
  ok("a contradiction counts when both sides of it are quoted from the text and its sources");
}

// ---- the writers, on the server ------------------------------------------------------------
const requests = [];
const script = { fix: "", check: [], recap: RECAP2 };
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    const system = String(body.messages?.[0]?.content ?? "");
    const kinds = [["closing a chapter", "chapter"], ["closing an act", "recap"], ["You check the recap", "check"], ["You correct a short account", "fix"]];
    const kind = kinds.find(([words]) => system.includes(words))?.[1] ?? "other";
    requests.push({ kind, user: String(body.messages?.[1]?.content ?? "") });
    const content = JSON.stringify(
      { chapter: { title: "The Banner and the Bargain", summary: SUMMARY, highlights: ["The shutter stayed open."], facts: [] }, recap: { title: "Another Name", recap: script.recap }, check: script.check, fix: { text: script.fix } }[kind] ?? {},
    );
    if (body.stream) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content }, finish_reason: null }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
      res.end("data: [DONE]\n\n");
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ choices: [{ message: { content }, finish_reason: "stop" }] }));
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;

const { createUser } = await import("../src/lib/db/users.ts");
const { allocateSeq, createCampaign, getCampaignById, setCampaignStatus, setStoryArc, updateStorySettings } = await import("../src/lib/db/campaigns.ts");
const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
const { ensureOpenChapter, listChapters } = await import("../src/lib/db/chapters.ts");
const { createEncounter, endEncounter, insertEnemy, patchEnemyHp, saveEncounter, getEncounter } = await import("../src/lib/db/encounters.ts");
const { maybeCloseChapter } = await import("../src/lib/dm/chapter-close.ts");
const { chapterUpkeepSettled } = await import("../src/lib/dm/chapter-upkeep.ts");

const lead = createUser("lead", "x", { isAdmin: true });
const pause = () => new Promise((resolve) => setTimeout(resolve, 5));
async function played({ fight, arc } = {}) {
  const campaign = createCampaign(lead.id, { title: "The Glass Waste", description: "d", theme: "t", maxPlayers: 4, startingLevel: 1, difficulty: "normal", gameSettings: { ttsEnabled: false } });
  updateStorySettings(campaign.id, { textProvider: "custom", customBaseUrl: baseUrl, customModel: "fake", imageGenerationEnabled: false, autoImages: false });
  setCampaignStatus(campaign.id, "active");
  if (arc) {
    setStoryArc(campaign.id, arc);
  }
  ensureOpenChapter(campaign.id);
  const say = (authorType, content) => insertCampaignMessage({ campaignId: campaign.id, seq: allocateSeq(campaign.id), authorType, userId: authorType === "player" ? lead.id : null, content });
  for (let round = 0; round < 10; round += 1) {
    say("player", "I hold the gate.");
    say("dm", round === 4 ? `${CHAPTER4}\n\n${PLAY}\n\n${SUMMARY}` : "Fog fills the yard of the Third Lamp.");
    if (fight && round === 4) {
      await pause();
      const encounter = createEncounter(campaign.id, "The yard", "fight");
      for (const name of YARD.foes) {
        const foe = insertEnemy({ encounterId: encounter.id, campaignId: campaign.id, slug: "guard", displayName: name, initiative: 9, stats: { ac: 16, maxHp: 11, dexMod: 1, speed: "30 ft.", attacks: [], traits: [], resist: "", immune: "", vulnerable: "", conditionImmune: "", cr: 0.125, xp: 25 } });
        if (!name.endsWith("3")) {
          patchEnemyHp(foe.id, 0, "dead");
        }
      }
      saveEncounter({ ...getEncounter(encounter.id), round: 6 });
      endEncounter(encounter.id, "victory");
      await pause();
    }
  }
  requests.length = 0;
  await maybeCloseChapter(campaign.id, { beatCompleted: false, manual: true });
  await chapterUpkeepSettled(campaign.id);
  return { id: campaign.id, chapter: listChapters(campaign.id).find((chapter) => chapter.status === "closed") };
}
const sent = (kind) => requests.filter((request) => request.kind === kind);

try {
  // A writer that puts it right when told.
  script.fix = `${SUMMARY} Before the shutter opened, two converted garrison soldiers fell in six rounds in the fog.`;
  let game = await played({ fight: true });
  assert.match(sent("chapter")[0].user, /- A fight of 6 rounds with Converted Garrison Soldier \(3\): 2 slain/, "the writer has the record from the first");
  assert.equal(sent("fix").length, 1);
  assert.match(sent("fix")[0].user, /- Missing: A fight of 6 rounds[\s\S]*Passages of the play:\n[^\n]*converted garrison soldiers break from the fires/);
  assert.equal(game.chapter.summary, script.fix);

  // One that will not: the server tells it.
  script.fix = "";
  game = await played({ fight: true });
  assert.ok(game.chapter.summary.startsWith(SUMMARY));
  assert.match(game.chapter.summary, /There was a fight with Converted Garrison Soldier \(3\) \(rounds: 6, slain: 2, driven off: 0\)\.$/);

  // No fight, nothing to put right, no second call.
  game = await played();
  assert.equal(game.chapter.summary, SUMMARY);
  assert.equal(sent("fix").length, 0);
  assert.doesNotMatch(sent("chapter")[0].user, /What the server recorded/);
  ok("a chapter's summary tells its fights: the writer is given them, asked once more, and then the server tells them");

  // The act's recap: read against its chapters, under the act's own title.
  const arc = {
    version: 3, premise: "p", stakes: "s", antagonist: "", acts: 1, finale: "",
    beats: [{ text: "The tower is reached", act: 1, status: "done" }, { text: "The captain is found", act: 1, status: "done" }],
    saga: { title: "The Glass Waste", plannedActs: 1, sagaIndex: 1, priorSagas: [], finaleBoss: null, sketches: [{ act: 1, title: "The Halfway Cistern", milestone: "m", boss: null, allies: [], hooks: [], status: "detailed" }] },
    cast: [], events: [], subArcs: [], worldArcs: [], actRecaps: [], updatedAt: "2026-01-01T00:00:00.000Z",
  };
  script.check = [{ wrong: "You pulled Captain Ibbeth from the jars", shown: "found Captain Ibbeth alive in the glass-jar chamber" }];
  script.fix = "You found Captain Ibbeth alive in the glass-jar chamber and took her sword in return for her freedom. Underneath the Halfway Cistern you bound every voice in the chamber with a truth-oath, and Sennar Vok spoke plainly.";
  game = await played({ arc });
  const ended = getCampaignById(game.id).storyArc;
  assert.equal(sent("recap").length, 1, "the act ended and was recapped");
  assert.equal(sent("check").length, 1);
  assert.equal(ended.actRecaps[0].recap, script.fix);
  assert.equal(ended.actRecaps[0].title, "The Halfway Cistern", "under the name its card opened with, not the recap's");
  assert.equal(ended.saga.sketches[0].status, "done");

  // A writer that will not put it right: the false sentence goes.
  script.fix = "";
  game = await played({ arc, fight: true });
  const recap = getCampaignById(game.id).storyArc.actRecaps[0].recap;
  assert.doesNotMatch(recap, /from the jars/);
  assert.match(recap, /^Underneath the Halfway Cistern/);
  assert.match(recap, /There was a fight with Converted Garrison Soldier \(3\)/);
  ok("an act's recap says who was where as the chapters do, and tells the act's biggest fight");

  // A chapter's sentence pasted into the act's ending (full campaign of
  // 2027-01-01): asked for once more in its own words, and else left out.
  const pasted = SUMMARY.match(/[^.]+\./)[0];
  const own = "You stood before a shuttered window and came away with a truce that neither side had looked for that morning.";
  script.check = [];
  script.recap = `${pasted} ${own}`;
  game = await played({ arc });
  assert.match(sent("fix")[0].user, /- Copied: "In the fog-choked yard[^\n]*"\. Tell it in words of your own, shorter\./);
  assert.equal(getCampaignById(game.id).storyArc.actRecaps[0].recap, own);
  script.fix = `In the fog you bargained with Sergeant Thessaly for a truce. ${own}`;
  game = await played({ arc });
  assert.equal(getCampaignById(game.id).storyArc.actRecaps[0].recap, script.fix);
  ok("an act's ending carries no sentence copied whole from a chapter's summary");
} finally {
  server.close();
  removeTempDir(dir);
}
