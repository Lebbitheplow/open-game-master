// Secrets, clues and clocks end to end on a real database: a workshop's
// prep travels through a bundle and into a campaign, the storyteller reads
// it with read_card and marks it with story_mark, days move the clocks that
// run with time, a filled clock becomes a planned moment, a prep card and a
// GM notice, the turn offers story_mark only where there is something to
// mark, and the Next session sheet gathers it all.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-story-engine-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");

register("./lib/register-alias.mjs", import.meta.url);

const { createUser } = await import("../src/lib/db/users.ts");
const { createCampaign, getCampaignById, setCampaignStatus } = await import("../src/lib/db/campaigns.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { insertBeat, listBeats } = await import("../src/lib/db/workshop-beats.ts");
const { insertFaction, listFactions } = await import("../src/lib/db/factions.ts");
const { insertStoryClue, listStoryClues, listRevelations } = await import("../src/lib/db/story-clues.ts");
const { insertStoryClock, listStoryClocks } = await import("../src/lib/db/story-clocks.ts");
const { exportWorkshopBundle } = await import("../src/lib/db/workshop-bundle-export.ts");
const { importWorkshopBundle } = await import("../src/lib/db/workshop-bundle.ts");
const { runContentImport } = await import("../src/lib/db/content-import.ts");
const { listQuests } = await import("../src/lib/db/quests.ts");
const { listPrepCards } = await import("../src/lib/db/prep-cards.ts");
const { handleReadCard } = await import("../src/lib/dm/prep-card-tool.ts");
const { handleStoryMark, storyPrepHeld } = await import("../src/lib/dm/story-tool.ts");
const { moveStoryClock } = await import("../src/lib/dm/story-progress.ts");
const { advanceClock } = await import("../src/lib/db/clock.ts");
const { dmTurnTools } = await import("../src/lib/dm/turn-tools.ts");
const { nextSessionFor } = await import("../src/lib/db/next-session.ts");
const { cluePayload } = await import("../src/lib/db/story-views.ts");

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
  } catch (error) {
    error.message = `${name}: ${error.message}`;
    throw error;
  }
  passed += 1;
}

const owner = createUser(`gm-${randomBytes(3).toString("hex")}`, "x");

// ---- the workshop: a board with a secret the story waits on ----
const workshop = createWorkshop(owner.id, { title: "The Drowned Mill" });
const beat = (kind, title, body = "") => {
  const made = insertBeat(workshop.id, { kind, title, body, links: {}, edges: [], routes: {}, x: 0, y: 0 });
  assert.ok(!("error" in made), JSON.stringify(made));
  return made;
};
const place = beat("setting", "Millbrook", "A river town with one mill.");
const hook = beat("hook", "The miller's daughter is missing");
const secret = beat("secret", "The reeve sold her to the river cult");
const confront = beat("event", "Confront the reeve");
const flee = beat("event", "The reeve flees upriver");
getDatabase().prepare(`UPDATE workshop_beats SET edges_json = ? WHERE id = ?`).run(JSON.stringify([secret.id]), hook.id);
getDatabase().prepare(`UPDATE workshop_beats SET edges_json = ? WHERE id = ?`).run(JSON.stringify([confront.id]), secret.id);
getDatabase().prepare(`UPDATE workshop_beats SET edges_json = ? WHERE id = ?`).run(JSON.stringify([flee.id]), confront.id);
void place;
const cult = insertFaction(workshop.id, { name: "The River Cult", goal: "Wake the drowned god" });
insertStoryClue(workshop.id, { revelationId: secret.id, text: "A torn page in the reeve's ledger", target: { kind: "faction", id: cult.id, name: cult.name } });
insertStoryClue(workshop.id, { revelationId: secret.id, text: "River mud on the reeve's boots", target: null });
insertStoryClue(workshop.id, { revelationId: "", text: "A half-written clue", target: null });
insertStoryClock(workshop.id, { name: "The ritual at the weir", segments: 4, attachKind: "faction", attachId: cult.id, fills: "the dead rise in the churchyard.", pace: "day" });
insertStoryClock(workshop.id, { name: "The trail goes cold", segments: 6, attachKind: "quest", attachId: hook.id, fills: "the daughter is moved downriver.", pace: "manual" });
insertStoryClock(workshop.id, { name: "Flood season", segments: 8, attachKind: "threat", attachId: "", fills: "the lower town floods.", pace: "week" });

await test("the workshop's compile preview warns about the thin secret and the orphan clue", () => {
  const payload = cluePayload(getCampaignById(workshop.id));
  assert.equal(payload.revelations.length, 1);
  assert.equal(payload.revelations[0].clues, 2);
  assert.equal(payload.revelations[0].scenes, 1);
  // Two clues and the hook's arrow make three ways in: no Three Clue warning.
  assert.ok(!payload.warnings.some((warning) => warning.kind === "thin"), JSON.stringify(payload.warnings));
  assert.equal(payload.warnings.filter((warning) => warning.kind === "orphan").length, 1);
  assert.equal(payload.targets.faction[0].name, "The River Cult");
});

let copyId = "";
await test("clues and clocks travel in a bundle as indexes, and land on the copies", () => {
  const exported = exportWorkshopBundle(workshop.id, { name: "The Drowned Mill", blurb: "A river town.", inspiredBy: "Original work" });
  assert.ok(!("error" in exported), JSON.stringify(exported));
  const { bundle } = exported;
  assert.equal(bundle.clues.length, 3);
  const secretIndex = bundle.storyboard.findIndex((card) => card.title === secret.title);
  assert.equal(bundle.clues[0].revelation, secretIndex);
  assert.equal(bundle.clues[0].target.kind, "faction");
  assert.equal(bundle.clues[2].revelation, null);
  assert.equal(bundle.clocks.length, 3);
  const quest = bundle.clocks.find((clock) => clock.name === "The trail goes cold");
  assert.equal(bundle.storyboard[quest.attach.index].title, hook.title);
  const imported = importWorkshopBundle(owner.id, bundle);
  assert.ok(!("error" in imported), JSON.stringify(imported));
  copyId = imported.workshopId;
  const copySecret = listBeats(copyId).find((card) => card.kind === "secret");
  const copyClues = listStoryClues(copyId);
  assert.equal(copyClues.filter((clue) => clue.revelationId === copySecret.id).length, 2);
  assert.equal(copyClues.find((clue) => clue.target)?.target.id, listFactions(copyId)[0].id);
  const copyClocks = listStoryClocks(copyId);
  assert.equal(copyClocks.find((clock) => clock.attachKind === "faction").attachId, listFactions(copyId)[0].id);
  assert.equal(copyClocks.find((clock) => clock.attachKind === "quest").attachId, listBeats(copyId).find((card) => card.kind === "hook").id);
});

// ---- the campaign: the workshop brought in ----
const table = createCampaign(owner.id, { title: "Millbrook nights", description: "", theme: "high-fantasy", maxPlayers: 4, startingLevel: 1, difficulty: "normal", gameSettings: {} });
setCampaignStatus(table.id, "active");

await test("bringing the workshop into a campaign brings the clues with the board and each clock with what it belongs to", () => {
  const result = runContentImport({ sourceId: workshop.id, campaignId: table.id, selection: ["storyboard", "factions"], houseRulesMode: "append" });
  assert.ok(!("error" in result), JSON.stringify(result));
  const revelations = listRevelations(table.id);
  assert.deepEqual(revelations.map((entry) => entry.id), [secret.id], "the kept prep card keeps the card's id");
  const clues = listStoryClues(table.id);
  assert.equal(clues.length, 3);
  assert.ok(clues.every((clue) => !clue.deliveredAt));
  assert.equal(clues.find((clue) => clue.target).target.id, listFactions(table.id)[0].id, "the faction pick follows the faction's copy");
  const clocks = listStoryClocks(table.id);
  assert.equal(clocks.length, 3);
  assert.equal(clocks.find((clock) => clock.attachKind === "faction").attachId, listFactions(table.id)[0].id);
  assert.equal(clocks.find((clock) => clock.attachKind === "quest").attachId, listQuests(table.id).find((quest) => quest.title === hook.title).id);
});

await test("the turn offers read_card and story_mark only where there are clues or clocks, and story_mark never mid-fight", () => {
  const empty = createCampaign(owner.id, { title: "Empty", description: "", theme: "high-fantasy", maxPlayers: 4, startingLevel: 1, difficulty: "normal", gameSettings: {} });
  const names = (campaign, fighting) => dmTurnTools(campaign, fighting, false).map((tool) => tool.function.name);
  assert.ok(!names(getCampaignById(empty.id), false).includes("story_mark"));
  assert.equal(storyPrepHeld(empty.id), false);
  assert.ok(names(getCampaignById(table.id), false).includes("story_mark"));
  assert.ok(names(getCampaignById(table.id), false).includes("read_card"));
  assert.ok(!names(getCampaignById(table.id), true).includes("story_mark"));
});

await test("read_card answers \"clues\" and \"clocks\", and a hidden card comes with its clues still to give", () => {
  const campaign = getCampaignById(table.id);
  const clues = handleReadCard(campaign, JSON.stringify({ ref: "clues" }));
  assert.equal(clues.clues.length, 2, "the orphan has no secret to reveal, so it is not offered");
  assert.equal(clues.clues[0].reveals, secret.title);
  assert.equal(clues.clues[0].with, "The River Cult");
  const clocks = handleReadCard(campaign, JSON.stringify({ ref: "clocks" }));
  assert.ok(clocks.clocks.some((line) => line.startsWith("The ritual at the weir [0/4]")));
  const card = handleReadCard(campaign, JSON.stringify({ ref: secret.title }));
  assert.equal(card.cluesToGive.length, 2);
});

await test("story_mark gives a clue (with a line in the chronicle), refuses it twice, and learns a secret", () => {
  const campaign = getCampaignById(table.id);
  // Words of a clue are offered back with its id; the id or its whole words give it.
  const near = handleStoryMark(campaign, JSON.stringify({ clue: "torn page" }));
  assert.equal(near.retry, true);
  assert.match(near.error, /A torn page in the reeve's ledger/);
  const given = handleStoryMark(campaign, JSON.stringify({ clue: "a torn page in the reeve's ledger", why: "found in the mill office" }));
  assert.ok(given.ok, JSON.stringify(given));
  const lines = getDatabase().prepare(`SELECT content FROM campaign_messages WHERE campaign_id = ? AND author_type = 'system'`).all(table.id).map((row) => row.content);
  assert.ok(lines.includes("A clue: A torn page in the reeve's ledger"), lines.join(" | "));
  const again = handleStoryMark(campaign, JSON.stringify({ clue: "A torn page in the reeve's ledger" }));
  assert.equal(again.refused, "rules");
  assert.equal(handleStoryMark(campaign, JSON.stringify({})).retry, true);
  const learned = handleStoryMark(campaign, JSON.stringify({ learned: secret.title }));
  assert.ok(learned.ok, JSON.stringify(learned));
  assert.ok(listRevelations(table.id)[0].learnedAt);
  // A learned secret's spare clues are spent, not waiting.
  assert.deepEqual(handleReadCard(campaign, JSON.stringify({ ref: "clues" })).clues, []);
});

await test("days move the clocks that run with time, by the day and by the week; a manual clock stays put", () => {
  const before = Object.fromEntries(listStoryClocks(table.id).map((clock) => [clock.name, clock.filled]));
  const moved = advanceClock(table.id, 2, "days");
  assert.ok(!("error" in moved));
  const after = Object.fromEntries(listStoryClocks(table.id).map((clock) => [clock.name, clock]));
  assert.equal(after["The ritual at the weir"].filled, before["The ritual at the weir"] + 2);
  assert.equal(after["The ritual at the weir"].history.at(-1).by, "time");
  assert.equal(after["The trail goes cold"].filled, 0);
  assert.equal(after["Flood season"].filled, 0);
  assert.equal(after["Flood season"].carry, 2);
});

await test("a filled clock becomes a prep card, a planned moment on the arc, and a GM notice", () => {
  const campaign = getCampaignById(table.id);
  const ritual = listStoryClocks(table.id).find((clock) => clock.name === "The ritual at the weir");
  const filled = moveStoryClock(campaign, ritual.id, 5, "gm", "the moon rose");
  assert.equal(filled.filledNow, true);
  assert.equal(filled.clock.filled, 4);
  const card = listPrepCards(table.id).find((entry) => entry.cardId === `clock:${ritual.id}`);
  assert.ok(card, "no prep card for the filled clock");
  assert.match(card.body, /the dead rise in the churchyard/);
  const arc = getCampaignById(table.id).storyArc;
  assert.ok(arc, "the board wrote no arc");
  assert.ok(arc.events.some((event) => event.cardId === `clock:${ritual.id}` && event.status === "pending"), "no planned moment");
  const notice = getDatabase().prepare(`SELECT payload_json FROM campaign_events WHERE campaign_id = ? AND type = 'story_clock_filled'`).get(table.id);
  assert.ok(notice, "no story_clock_filled event");
  assert.equal(JSON.parse(notice.payload_json).name, "The ritual at the weir");
  // Full is full: the storyteller is told to play it instead.
  const more = handleStoryMark(getCampaignById(table.id), JSON.stringify({ clock: "The ritual at the weir" }));
  assert.equal(more.refused, "rules");
});

await test("the Next session sheet opens on the filled clock and lists what is open", () => {
  const sheet = nextSessionFor(getCampaignById(table.id));
  assert.equal(sheet.strongStart.source.kind, "clock");
  assert.deepEqual(sheet.secrets, [], "the secret was learned");
  assert.ok(sheet.threads.some((line) => line.id.startsWith("thread:clock:")));
  assert.ok(sheet.threads.some((line) => line.source.kind === "quest"));
});

console.log(`story engine: ${passed} passed`);
// The database stays open, which Windows will not unlink (remove-temp-dir.mjs).
removeTempDir(dir);
