// Quests by hand (docs/vtt-parity-implementation-plan.md section 5.7): the
// arc mirrors into the log and keeps the DM's ticks, hand-written quests
// stand beside them, the tools write and tick, and a player's log has no
// DM-only rows. Issue 581: what the table does to an arc quest stands
// against the arc, the table hears of every change, and the glance and the
// campaign payload read the log itself.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-quests-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");

register("./lib/register-alias.mjs", import.meta.url);

const { createUser } = await import("../src/lib/db/users.ts");
const { createCampaign, getCampaignById, publicCampaign, setStoryArc } = await import("../src/lib/db/campaigns.ts");
const { copyQuests, listQuests, retireArcQuests, syncArcQuests, insertQuest } = await import("../src/lib/db/quests.ts");
const { editQuest } = await import("../src/lib/db/quest-arc.ts");
const { handleSetQuest, handleTickObjective } = await import("../src/lib/dm/binder-tools.ts");
const { subscribe } = await import("../src/lib/events.ts");
const { holdSpoilerThreads, normalizeStoryArc, spoilerTerms } = await import("../src/lib/dm/arc-logic.ts");
const { releaseHeldThreads } = await import("../src/lib/dm/held-threads.ts");
const { ADVENTURE_BEGINS_NOTE, OPENING_SCENE_CUE, openingSceneCue } = await import("../src/lib/campaign-types.ts");
const {
  arcQuestStatus,
  fillerLine,
  normalizeObjectives,
  questGlanceOf,
  questLogForExport,
  questLogLines,
  questsVisibleTo,
  reconcileSubArcs,
  renderQuestsForPrompt,
  subArcAfterQuestEdit,
  tickObjective,
} = await import("../src/lib/dm/quest-logic.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const dm = createUser("dm", "x");
const campaign = createCampaign(dm.id, { title: "T", description: "", theme: "", maxPlayers: 4, startingLevel: 1, difficulty: "normal" });
const live = () => getCampaignById(campaign.id);

test("objectives normalise from strings and objects, capped", () => {
  const list = normalizeObjectives(["Ask at the mill", "", { id: "keep", text: "Search the weir", done: true }, 7]);
  assert.deepEqual(list, [
    { id: "o1", text: "Ask at the mill", done: false },
    { id: "keep", text: "Search the weir", done: true },
  ]);
  assert.equal(normalizeObjectives(Array.from({ length: 20 }, (_, i) => `step ${i}`)).length, 12);
  assert.deepEqual(tickObjective(list, "o1", true)[0].done, true);
});

test("the arc mirrors into quests and a re-sync keeps the DM's ticks", () => {
  const subArcs = [
    { id: "sa1", name: "The Miller", goal: "Find out who burned the mill.", status: "active" },
    { id: "sa2", name: "Old Debts", goal: "Pay Osric.", status: "resolved" },
  ];
  syncArcQuests(campaign.id, subArcs);
  const first = listQuests(campaign.id);
  assert.equal(first.length, 2);
  assert.equal(first.find((q) => q.sourceRef === "sa2").status, "done");
  const miller = first.find((q) => q.sourceRef === "sa1");
  const ticked = handleTickObjective(live(), JSON.stringify({ quest: miller.id, objective: "goal" }));
  assert.equal(ticked.complete, true);
  insertQuest({ campaignId: campaign.id, title: "Gone thread", source: "arc", sourceRef: "sa9" });
  syncArcQuests(campaign.id, [subArcs[0]]);
  const after = listQuests(campaign.id).filter((quest) => quest.source === "arc");
  assert.ok(!after.some((quest) => quest.sourceRef === "sa9"), "an open quest whose sub-arc left takes its row");
  // A long arc sheds its settled threads (setStoryArc's size cap); the quest
  // the party finished stays on the log as what they did (issue 581).
  const settled = after.find((quest) => quest.title === "Old Debts");
  assert.equal(settled?.status, "done", "a settled quest outlives its sub-arc");
  assert.equal(settled.sourceRef, "", "and no longer answers to its id");
  assert.equal(after.find((quest) => quest.sourceRef === "sa1").objectives[0].done, true, "the tick survives the re-sync");
});

test("set_quest writes a hand quest, edits it, and the console's lines become objectives", () => {
  const made = handleSetQuest(live(), JSON.stringify({ title: "Find the daughter", objectives: "Ask at the mill\nSearch the weir" }));
  assert.equal(made.ok, true);
  assert.equal(made.quest.objectives.length, 2);
  assert.equal(made.quest.source, "dm");
  const edited = handleSetQuest(live(), JSON.stringify({ quest: made.quest.id, status: "failed" }));
  assert.equal(edited.quest.status, "failed");
  assert.ok("error" in handleSetQuest(live(), JSON.stringify({ quest: "nope", title: "x" })));
  assert.ok("error" in handleSetQuest(live(), "{}"), "a new quest needs a title");
});

test("tick_objective refuses a stranger's quest and an unknown objective", () => {
  const quest = insertQuest({ campaignId: campaign.id, title: "Secret errand", objectives: normalizeObjectives(["a", "b"]), visibility: "dm" });
  assert.ok("error" in handleTickObjective(live(), JSON.stringify({ quest: quest.id, objective: "o9" })));
  const other = createCampaign(dm.id, { title: "Other", description: "", theme: "", maxPlayers: 4, startingLevel: 1, difficulty: "normal" });
  assert.ok("error" in handleTickObjective(getCampaignById(other.id), JSON.stringify({ quest: quest.id, objective: "o1" })));
  const ok = handleTickObjective(live(), JSON.stringify({ quest: quest.id, objective: "o1" }));
  assert.equal(ok.complete, false);
});

test("the quest tools take a quest by its title and an objective by its text, as the prompt block shows them", () => {
  insertQuest({ campaignId: campaign.id, title: "Clear the Cellar", objectives: normalizeObjectives(["Find the rats", "Burn the nest"]), visibility: "party" });
  const ticked = handleTickObjective(live(), JSON.stringify({ quest: "clear the cellar", objective: "Find the rats" }));
  assert.equal(ticked.ok, true, ticked.error);
  assert.deepEqual(ticked.quest.objectives.map((objective) => objective.done), [true, false]);
  insertQuest({ campaignId: campaign.id, title: "Hidden debt", objectives: normalizeObjectives(["Pay it", "Hide it"]), visibility: "dm" });
  const secret = handleTickObjective(live(), JSON.stringify({ quest: "[GM only] Hidden debt", objective: "Pay it" }));
  assert.equal(secret.ok, true, secret.error);
  const before = listQuests(campaign.id).length;
  const edited = handleSetQuest(live(), JSON.stringify({ quest: "Clear the Cellar", status: "done" }));
  assert.equal(edited.quest.status, "done");
  assert.equal(listQuests(campaign.id).length, before, "an edit by title adds no quest");
  const unknown = handleTickObjective(live(), JSON.stringify({ quest: "Clear the Cellar", objective: "Kill the cat" }));
  assert.match(unknown.error, /Find the rats/, "the refusal lists the objectives");
  const other = createCampaign(dm.id, { title: "Elsewhere", description: "", theme: "", maxPlayers: 4, startingLevel: 1, difficulty: "normal" });
  const stranger = handleTickObjective(getCampaignById(other.id), JSON.stringify({ quest: "Clear the Cellar", objective: "Burn the nest" }));
  assert.ok("error" in stranger, "another campaign cannot reach it by title");
  assert.doesNotMatch(stranger.error, /Cellar \(/, "nor sees it listed");
});

test("restating a quest's objectives keeps the ticks of the lines it keeps, and adds the new ones open", () => {
  const made = handleSetQuest(live(), JSON.stringify({ title: "Mend the bridge", objectives: ["Buy the planks", "Hire the carpenter"] }));
  handleTickObjective(live(), JSON.stringify({ quest: "Mend the bridge", objective: "Buy the planks" }));
  const restated = handleSetQuest(live(), JSON.stringify({ quest: "Mend the bridge", objectives: ["buy the planks", "Hire the carpenter", "Pay the toll"] }));
  assert.equal(restated.ok, true, restated.error);
  assert.deepEqual(
    restated.quest.objectives.map((objective) => [objective.text, objective.done]),
    [["buy the planks", true], ["Hire the carpenter", false], ["Pay the toll", false]],
    "the tick on the kept line survives",
  );
  const ids = restated.quest.objectives.map((objective) => objective.id);
  assert.equal(ids[0], made.quest.objectives[0].id, "a kept line keeps its id");
  assert.equal(new Set(ids).size, ids.length, "no two objectives share an id");
});

test("set_quest with the title of a quest in the log updates it rather than adding it twice", () => {
  const before = listQuests(campaign.id).length;
  const first = handleSetQuest(live(), JSON.stringify({ title: "Find the smuggler", objectives: ["Ask at the docks", "Watch the tide"] }));
  handleTickObjective(live(), JSON.stringify({ quest: "Find the smuggler", objective: "Ask at the docks" }));
  const again = handleSetQuest(live(), JSON.stringify({ title: "find the smuggler", objectives: ["Ask at the docks", "Search the warehouse"] }));
  assert.equal(again.quest.title, "Find the smuggler", "the log keeps the title it had");
  assert.equal(again.ok, true, again.error);
  assert.equal(listQuests(campaign.id).length, before + 1, "one quest, not two");
  assert.equal(again.quest.id, first.quest.id);
  assert.deepEqual(again.quest.objectives.map((objective) => objective.done), [true, false]);
  assert.match(again.note, /already in the log/);
  // A quest the party failed can be taken up again as a new one.
  handleSetQuest(live(), JSON.stringify({ quest: "Find the smuggler", status: "failed" }));
  const retry = handleSetQuest(live(), JSON.stringify({ title: "Find the smuggler" }));
  assert.notEqual(retry.quest.id, first.quest.id);
  assert.equal(retry.quest.status, "active");
});

test("a player's log drops the DM's rows and the prompt block shows the ticks", () => {
  const all = listQuests(campaign.id);
  const mine = questsVisibleTo(all, false);
  assert.ok(mine.every((quest) => quest.visibility === "party"));
  assert.ok(all.some((quest) => quest.visibility === "dm"));
  const block = renderQuestsForPrompt(all);
  assert.ok(block.includes("[x] a"));
  assert.ok(block.includes("[GM only] Secret errand"));
  assert.ok(!block.includes("Find the daughter"), "a failed quest is out of the block");
});

// ---- issue 581: the arc's quests, the glance, the payload ----

const arcTable = createCampaign(dm.id, { title: "Brackenford", description: "", theme: "", maxPlayers: 4, startingLevel: 1, difficulty: "normal" });
const arcLive = () => getCampaignById(arcTable.id);
const storyArc = (subArcs) =>
  normalizeStoryArc({
    premise: "A waystone fails.",
    stakes: "The town falls.",
    antagonist: "The Ashen Choir.",
    beats: [{ text: "The stone dims", status: "active" }, { text: "The Choir comes" }],
    subArcs,
  });
const waystone = { id: "sa1", name: "Light for Brackenford", goal: "Restore the Crimson Waystone's protection.", hook: "The Choir drains it.", beats: ["Find the shard"], status: "active" };
const ferry = { id: "sa2", name: "The Ferryman's Toll", goal: "Pay or outwit the ferryman.", hook: "He serves the Choir.", beats: [], status: "pending" };
const heard = [];
const stopHearing = subscribe(arcTable.id, (chunk) => heard.push(/^event: (.+)$/m.exec(chunk)?.[1] ?? ""));
const arcRow = (ref) => listQuests(arcTable.id).find((quest) => quest.sourceRef === ref);
const subArcOf = (ref) => arcLive().storyArc.subArcs.find((subArc) => subArc.id === ref);

test("the arc's quests carry names and goals, never the GM's hooks or beats", () => {
  setStoryArc(arcTable.id, storyArc([waystone, ferry]));
  const rows = listQuests(arcTable.id);
  assert.equal(rows.length, 2);
  const text = JSON.stringify(rows);
  assert.ok(text.includes("Restore the Crimson Waystone's protection."));
  assert.ok(!text.includes("drains it") && !text.includes("Find the shard") && !text.includes("serves the Choir"));
});

test("a quest the GM marks done stays done through the next write of the arc, and the arc closes the thread (issue 581)", () => {
  const stale = arcLive().storyArc;
  heard.length = 0;
  const done = handleSetQuest(arcLive(), JSON.stringify({ quest: "Light for Brackenford", status: "done" }));
  assert.equal(done.ok, true, done.error);
  assert.ok(heard.includes("quests_updated"), "the table is told the log changed");
  assert.equal(subArcOf("sa1").status, "resolved", "the arc the storyteller steers by closes the thread");
  // A waypoint tick, a beat, or a chapter close that read the arc before the
  // edit writes its copy back.
  setStoryArc(arcTable.id, stale);
  assert.equal(arcRow("sa1").status, "done", "the quest did not come back");
  assert.equal(subArcOf("sa1").status, "resolved", "the older copy did not reopen the thread");
});

test("a renamed or hidden arc quest keeps its name and its mark", () => {
  handleSetQuest(arcLive(), JSON.stringify({ quest: "The Ferryman's Toll", title: "Cross the Black River" }));
  assert.equal(subArcOf("sa2").name, "Cross the Black River", "the arc calls it that too");
  editQuest(arcRow("sa2").id, { status: "hidden" });
  setStoryArc(arcTable.id, storyArc([{ ...waystone, status: "resolved" }, ferry]));
  assert.equal(arcRow("sa2").title, "Cross the Black River", "the old name did not come back");
  assert.equal(arcRow("sa2").status, "hidden", "a hidden quest stays hidden");
  assert.equal(subArcOf("sa2").name, "Cross the Black River");
});

test("reopening an arc quest reopens its thread, and the arc's own refresh still closes one", () => {
  editQuest(arcRow("sa1").id, { status: "active" });
  assert.equal(subArcOf("sa1").status, "active");
  assert.equal(arcRow("sa1").status, "active");
  // The chapter-close refresh settles a thread the table left open.
  const arc = arcLive().storyArc;
  const changed = setStoryArc(arcTable.id, { ...arc, subArcs: arc.subArcs.map((subArc) => (subArc.id === "sa1" ? { ...subArc, status: "resolved" } : subArc)) });
  assert.equal(changed, true, "setStoryArc says the log changed, for the caller to publish");
  assert.equal(arcRow("sa1").status, "done");
  assert.equal(setStoryArc(arcTable.id, arcLive().storyArc), false, "a write that changes no quest says so");
});

// Play-test 2026-12-19: quests the story finished stood on the log as done
// with every step still open, since nothing but tick_objective ticks a step
// and the storyteller seldom calls it. A quest settled done has done its
// steps; one failed keeps the steps it got to.
test("a quest settled done shows its steps done, whether the arc or set_quest settled it", () => {
  editQuest(arcRow("sa1").id, { status: "active", objectives: arcRow("sa1").objectives.map((objective) => ({ ...objective, done: false })) });
  const arc = arcLive().storyArc;
  setStoryArc(arcTable.id, { ...arc, subArcs: arc.subArcs.map((subArc) => (subArc.id === "sa1" ? { ...subArc, status: "resolved" } : subArc)) });
  assert.equal(arcRow("sa1").status, "done");
  assert.ok(arcRow("sa1").objectives.every((objective) => objective.done), "the arc closing the thread ticks its goal");
  handleSetQuest(arcLive(), JSON.stringify({ title: "Escort the cart", objectives: ["Meet at the gate", "Reach Holt"] }));
  const finished = handleSetQuest(arcLive(), JSON.stringify({ quest: "Escort the cart", status: "done" }));
  assert.equal(finished.ok, true, finished.error);
  assert.deepEqual(finished.quest.objectives.map((objective) => objective.done), [true, true], "set_quest done ticks the steps");
  const restated = handleSetQuest(arcLive(), JSON.stringify({ title: "Guard the well", objectives: ["Watch at dusk", "Catch the thief"], status: "done" }));
  assert.deepEqual(restated.quest.objectives.map((objective) => objective.done), [true, true], "and so does a quest written done");
  handleSetQuest(arcLive(), JSON.stringify({ title: "Save the mill", objectives: ["Reach the mill", "Put out the fire"] }));
  handleTickObjective(arcLive(), JSON.stringify({ quest: "Save the mill", objective: "Reach the mill" }));
  const lost = handleSetQuest(arcLive(), JSON.stringify({ quest: "Save the mill", status: "failed" }));
  assert.deepEqual(lost.quest.objectives.map((objective) => objective.done), [true, false], "a failed quest keeps the steps it got to");
});

// The rule is how a done quest reads, not ticks written when it is settled:
// written then, a person's Done in the Quests panel (the quests route calls
// editQuest with the status alone) still read 1 of 2, so did every quest a
// table had settled before, and a quest opened again stood open with every
// step done, an arc quest's goal among them.
test("a done quest reads with its steps done however it was settled, and opened again shows the steps it had reached", () => {
  const steps = (quest) => quest.objectives.map((objective) => objective.done);
  const { quest: ferry } = handleSetQuest(arcLive(), JSON.stringify({ title: "Find the ferryman", objectives: ["Ask at the docks", "Cross at dusk"] }));
  handleTickObjective(arcLive(), JSON.stringify({ quest: "Find the ferryman", objective: "Ask at the docks" }));
  assert.deepEqual(steps(editQuest(ferry.id, { status: "done" })), [true, true], "the panel's Done reads as the storyteller's does");
  assert.deepEqual(steps(listQuests(arcTable.id).find((quest) => quest.id === ferry.id)), [true, true], "and so on the log every screen loads");
  assert.deepEqual(steps(editQuest(ferry.id, { title: "Find the old ferryman" })), [true, true]);
  assert.deepEqual(steps(editQuest(ferry.id, { status: "active" })), [true, false], "marked Active again, it shows the steps the party had reached");
  handleSetQuest(arcLive(), JSON.stringify({ quest: "Find the old ferryman", status: "done" }));
  const reopened = handleSetQuest(arcLive(), JSON.stringify({ quest: "Find the old ferryman", status: "active" }));
  assert.deepEqual(steps(reopened.quest), [true, false], "and so when set_quest settles it and opens it again");
  assert.match(renderQuestsForPrompt(listQuests(arcTable.id)), /Find the old ferryman \(\[x\] Ask at the docks; \[ \] Cross at dusk\)/, "the storyteller reads the open step as open");
  // The arc closed sa1 above with its goal never ticked: reopened, the goal is open.
  assert.deepEqual(steps(arcRow("sa1")), [true]);
  assert.deepEqual(steps(editQuest(arcRow("sa1").id, { status: "active" })), [false], "a reopened arc quest's goal is open again");
  // A row as a table settled it before the rule: done, its steps open.
  const old = insertQuest({ campaignId: arcTable.id, title: "Clear the cellar", status: "done", objectives: [{ id: "o1", text: "Kill the rats", done: false }, { id: "o2", text: "Tell the innkeeper", done: false }] });
  assert.deepEqual(steps(old), [true, true], "a quest settled before reads done with no migration");
  assert.deepEqual(steps(editQuest(old.id, { status: "failed" })), [false, false], "a failed quest never reads its steps done");
  assert.deepEqual(steps(editQuest(old.id, { status: "hidden" })), [false, false]);
});

test("ticking an arc quest's last step closes the thread too", () => {
  editQuest(arcRow("sa1").id, { status: "active", objectives: arcRow("sa1").objectives.map((objective) => ({ ...objective, done: false })) });
  heard.length = 0;
  const ticked = handleTickObjective(arcLive(), JSON.stringify({ quest: "Light for Brackenford", objective: "Restore the Crimson Waystone's protection." }));
  assert.equal(ticked.complete, true, ticked.error);
  assert.ok(heard.includes("quests_updated"));
  assert.equal(subArcOf("sa1").status, "resolved");
});

test("a thread given a shed sub-arc's id is a quest of its own, not the old one (issue 581)", () => {
  // The arc numbers threads from its highest id, so once the cap sheds the
  // last settled thread its id can be handed out again.
  const table = createCampaign(dm.id, { title: "Ids", description: "", theme: "", maxPlayers: 4, startingLevel: 1, difficulty: "normal" });
  setStoryArc(table.id, storyArc([{ ...waystone, status: "resolved" }]));
  setStoryArc(table.id, storyArc([]));
  setStoryArc(table.id, storyArc([{ ...ferry, id: "sa1", status: "active" }]));
  const rows = listQuests(table.id);
  const fresh = rows.find((quest) => quest.sourceRef === "sa1");
  assert.equal(fresh.title, "The Ferryman's Toll", "the new thread keeps its own name");
  assert.equal(fresh.status, "active", "and is open");
  assert.equal(fresh.objectives[0].text, "Pay or outwit the ferryman.", "with its own step");
  assert.equal(getCampaignById(table.id).storyArc.subArcs[0].name, "The Ferryman's Toll", "the arc was not renamed after the old quest");
  assert.ok(rows.some((quest) => quest.title === "Light for Brackenford" && quest.status === "done"), "the old quest stays as what the party did");
});

test("a regenerated arc's threads start their own quests; the old arc's open ones go and its settled ones stay", () => {
  const table = createCampaign(dm.id, { title: "Regenerate", description: "", theme: "", maxPlayers: 4, startingLevel: 1, difficulty: "normal" });
  setStoryArc(table.id, storyArc([{ ...waystone, status: "resolved" }, { ...ferry, status: "active" }]));
  assert.equal(retireArcQuests(table.id), true);
  setStoryArc(table.id, storyArc([{ id: "sa1", name: "The Drowned Bell", goal: "Raise the bell.", hook: "", beats: [], status: "active" }]));
  const rows = listQuests(table.id);
  assert.deepEqual(rows.filter((quest) => quest.sourceRef).map((quest) => [quest.sourceRef, quest.title, quest.status]), [["sa1", "The Drowned Bell", "active"]]);
  assert.ok(rows.some((quest) => quest.title === "Light for Brackenford" && quest.status === "done" && !quest.sourceRef));
  assert.ok(!rows.some((quest) => quest.title === "The Ferryman's Toll"), "an open quest of the thrown-away arc goes");
});

test("a job that read the arc before a quest was reopened keeps the reopen, and its own changes", () => {
  const table = createCampaign(dm.id, { title: "Stale", description: "", theme: "", maxPlayers: 4, startingLevel: 1, difficulty: "normal" });
  setStoryArc(table.id, storyArc([{ ...waystone, status: "resolved" }, { ...ferry, status: "active" }]));
  // A chapter-close refresh reads the arc and waits on the model...
  const read = getCampaignById(table.id).storyArc;
  // ...meanwhile the GM reopens the finished quest...
  editQuest(listQuests(table.id).find((quest) => quest.sourceRef === "sa1").id, { status: "active" });
  // ...and the refresh writes back what it read, having closed the ferry.
  const written = { ...read, subArcs: read.subArcs.map((subArc) => (subArc.id === "sa2" ? { ...subArc, status: "resolved" } : subArc)) };
  setStoryArc(table.id, written, read);
  const rows = listQuests(table.id);
  assert.equal(rows.find((quest) => quest.sourceRef === "sa1").status, "active", "the reopen stands");
  assert.equal(rows.find((quest) => quest.sourceRef === "sa2").status, "done", "and so does what the refresh decided");
});

test("a sequel's thread that reuses an id with a goal of its own does not take the old quest", () => {
  const table = createCampaign(dm.id, { title: "Sequel", description: "", theme: "", maxPlayers: 4, startingLevel: 1, difficulty: "normal" });
  setStoryArc(table.id, storyArc([{ ...waystone, status: "resolved" }, { ...ferry, status: "active" }]));
  // A chained saga numbers its threads from sa1 again.
  setStoryArc(table.id, storyArc([{ id: "sa1", name: "The Drowned Bell", goal: "Raise the bell.", hook: "", beats: [], status: "active" }, { ...ferry, id: "sa3" }]));
  const rows = listQuests(table.id);
  const bell = rows.find((quest) => quest.sourceRef === "sa1");
  assert.equal(bell.title, "The Drowned Bell");
  assert.equal(bell.status, "active");
  assert.equal(getCampaignById(table.id).storyArc.subArcs[0].name, "The Drowned Bell", "the new thread keeps its name in the arc");
  assert.ok(rows.some((quest) => quest.title === "Light for Brackenford" && quest.status === "done" && !quest.sourceRef), "the old quest stays as history");
});

test("a hidden arc quest shown again after its thread closed shows as the story left it, and outlives the thread", () => {
  const table = createCampaign(dm.id, { title: "Hidden", description: "", theme: "", maxPlayers: 4, startingLevel: 1, difficulty: "normal" });
  setStoryArc(table.id, storyArc([{ ...waystone, status: "active" }]));
  const row = () => listQuests(table.id).find((quest) => quest.title === "Light for Brackenford");
  editQuest(row().id, { status: "hidden" });
  setStoryArc(table.id, storyArc([{ ...waystone, status: "resolved" }]));
  assert.equal(row().status, "hidden", "still the GM's");
  editQuest(row().id, { status: "active" });
  assert.equal(row().status, "done", "shown, it is done, not reopened");
  assert.equal(getCampaignById(table.id).storyArc.subArcs[0].status, "resolved");
  editQuest(row().id, { status: "hidden" });
  setStoryArc(table.id, storyArc([]));
  assert.equal(row()?.status, "hidden", "a hidden quest stays when its thread is shed");
});

test("the status rules: a settled or hidden row keeps its own word, an open one follows the arc", () => {
  assert.equal(arcQuestStatus("active", "done"), "done");
  assert.equal(arcQuestStatus("abandoned", "done"), "done");
  assert.equal(arcQuestStatus("resolved", "hidden"), "hidden");
  assert.equal(arcQuestStatus("resolved", "active"), "done");
  assert.equal(arcQuestStatus("abandoned", undefined), "failed");
  assert.equal(arcQuestStatus("pending", undefined), "active");
  const subArc = { id: "x", name: "A", status: "active" };
  assert.equal(subArcAfterQuestEdit(subArc, { title: "A", status: "hidden" }), subArc, "hiding says nothing about the story");
  assert.equal(subArcAfterQuestEdit(subArc, { title: "A", status: null }), subArc);
  assert.equal(subArcAfterQuestEdit({ ...subArc, status: "resolved" }, { title: "A", status: "active" }).status, "active");
  const rows = [{ source: "arc", sourceRef: "x", title: "A", status: "active" }];
  assert.equal(reconcileSubArcs([{ ...subArc, status: "resolved" }], rows)[0].status, "resolved", "an open row leaves a closed thread closed");
});

test("the glance shows the oldest open party quest and its next step, and nothing once all are done (issue 581)", () => {
  const quests = [
    { title: "Old", status: "done", visibility: "party", objectives: [] },
    { title: "Secret", status: "active", visibility: "dm", objectives: [] },
    { title: "Kept from players", status: "hidden", visibility: "party", objectives: [] },
    { title: "Light", status: "active", visibility: "party", objectives: [{ id: "a", text: "Find the shard", done: true }, { id: "b", text: "Relight the stone", done: false }] },
    { title: "Later", status: "active", visibility: "party", objectives: [] },
  ];
  assert.deepEqual(questGlanceOf(quests), { title: "Light", step: "Relight the stone" });
  assert.deepEqual(questGlanceOf(quests.map((quest) => ({ ...quest, status: quest.status === "active" ? "done" : quest.status }))), null);
  assert.deepEqual(questLogLines(quests), ["Light: Relight the stone", "Later"]);
  assert.deepEqual(questLogForExport(quests), ["Old (done)", "Light", "Later"]);
});

test("the campaign payload's questLog is the live log, so an older app's glance shows the live quest when it loads (issue 581)", () => {
  for (const quest of listQuests(arcTable.id)) {
    editQuest(quest.id, { status: "done" });
  }
  assert.deepEqual(publicCampaign(arcLive()).questLog, []);
  insertQuest({ campaignId: arcTable.id, title: "Warn the reeve", objectives: normalizeObjectives(["Ride to Holt"]) });
  assert.deepEqual(publicCampaign(arcLive()).questLog, ["Warn the reeve: Ride to Holt"]);
});

test("a copied campaign keeps its quest log, ticks and all", () => {
  const copy = createCampaign(dm.id, { title: "Copy", description: "", theme: "", maxPlayers: 4, startingLevel: 1, difficulty: "normal" });
  copyQuests(arcTable.id, copy.id);
  const from = listQuests(arcTable.id).map(({ title, status, objectives, source, sourceRef, visibility }) => ({ title, status, objectives, source, sourceRef, visibility }));
  const to = listQuests(copy.id).map(({ title, status, objectives, source, sourceRef, visibility }) => ({ title, status, objectives, source, sourceRef, visibility }));
  assert.deepEqual(to, from);
});
// Issue 1318: the arc render lists four open threads, and the quest block
// left out every unticked arc quest as "in the arc render", so a fifth open
// thread was on the party's log while the GM saw it nowhere and could never
// settle it.
const { buildDmMessages, buildGameStateBlock } = await import("../src/lib/dm/prompt.ts");
test("an open arc quest past the arc render's four is listed in the quest block", () => {
  const table = createCampaign(dm.id, { title: "Five threads", description: "", theme: "", maxPlayers: 4, startingLevel: 1, difficulty: "normal" });
  const threads = ["Find the bell", "Calm the miller", "Map the weir", "Burn the nest", "Ask Tom the time"];
  setStoryArc(table.id, storyArc(threads.map((name, index) => ({ id: `sa${index + 1}`, name, goal: `${name}, done`, hook: "", beats: [], status: "active" }))));
  assert.equal(listQuests(table.id).length, 5);
  const block = buildGameStateBlock({ campaign: getCampaignById(table.id), members: [], sheets: [], recentRolls: [], storySummary: "" });
  const arcLines = block.split("\n").filter((line) => /^- \[sa\d\] /.test(line));
  assert.deepEqual(arcLines.map((line) => /^- \[sa\d\] ([^|]+) \|/.exec(line)[1].trim()), threads.slice(0, 4), "the arc render lists four");
  const questBlock = block.slice(block.indexOf("Quests (the party's log"));
  assert.match(questBlock, /^- Ask Tom the time \(\[ \] Ask Tom the time, done\)$/m, "the fifth is in the quest block");
  for (const name of threads.slice(0, 4)) {
    assert.ok(!questBlock.includes(`- ${name} (`), `${name} is listed twice`);
  }
});

// Live table of 2026-12-12: before the opening narration the party's log
// read "The Hidden Tower: Descend into the underground tower and collect
// moonstone fragments" and "The River Spirit: Stop Malin and the summoned
// river spirit before the flood": the last act's place and the villain's
// name, from a planner asked for opening threads.
test("a thread that names what the plan is keeping stays off the party's log until the story says the name", () => {
  const mill = createCampaign(dm.id, { title: "The Drowned Mill", description: "The miller of Harrow Ford has not been seen in three days.", theme: "a river village in autumn", maxPlayers: 4, startingLevel: 1, difficulty: "normal" });
  const planned = normalizeStoryArc({
    premise: "The miller of Harrow Ford has vanished.",
    stakes: "The river will flood.",
    antagonist: "Malin Thorne, a disgraced wizard trapped beneath the mill",
    beats: [{ text: "The elder hires the party", status: "active", act: 1 }, { text: "The party visits the mill", act: 1 }],
    saga: {
      title: "Whispers on Harrow Ford",
      plannedActs: 3,
      sagaIndex: 1,
      priorSagas: [],
      finaleBoss: { name: "Malin Thorne", detail: "Bound to the moonstone." },
      sketches: [
        { act: 1, status: "detailed", title: "The Silent Wheel", place: "Harrow Ford", milestone: "The party takes the job.", boss: null },
        { act: 2, status: "sketch", title: "Under the Wheel", place: "Hidden Tower Beneath the Mill", milestone: "The party descends.", boss: { name: "The Sprite Wardens", detail: "Corrupted sprites." } },
        { act: 3, status: "sketch", title: "The Flood", place: "The Moonstone Vault", milestone: "The spirit is freed.", boss: { name: "Malin Thorne", detail: "At last." } },
      ],
    },
    subArcs: [
      { id: "sa1", name: "The Missing Miller", goal: "Investigate the miller's disappearance.", hook: "", beats: [], status: "active" },
      { id: "sa2", name: "The Crystal Mystery", goal: "Determine the source of the crystalline shells on the sheep.", hook: "", beats: [], status: "active" },
      { id: "sa3", name: "The Hidden Tower", goal: "Descend into the underground tower and collect moonstone fragments.", hook: "", beats: [], status: "active" },
      { id: "sa4", name: "The River Spirit", goal: "Stop Malin and the summoned river spirit before the flood.", hook: "", beats: [], status: "active" },
    ],
  });
  assert.ok(planned.saga, "the saga did not parse");
  const open = [mill.title, "The miller of Harrow Ford has not been seen in three days.", "a river village in autumn"].join("\n");
  assert.deepEqual(spoilerTerms({ antagonist: planned.antagonist, sketches: planned.saga.sketches, finaleBoss: planned.saga.finaleBoss }, open).sort(), ["hidden tower beneath the mill", "malin", "malin thorne", "moonstone vault", "sprite", "sprite wardens", "thorne", "wardens"]);
  const held = holdSpoilerThreads(planned, open);
  assert.deepEqual(held.subArcs.map((subArc) => [subArc.id, subArc.status, subArc.heldFor ?? []]), [
    ["sa1", "active", []],
    ["sa2", "active", []],
    ["sa3", "pending", ["hidden tower"]],
    ["sa4", "pending", ["malin"]],
  ]);
  // A word the table's own premise says is no secret, and the first thread is
  // the job the story opens on, whatever it names.
  const told = holdSpoilerThreads(planned, `${open}\nThey say Malin Thorne sleeps under the wheel, in the hidden tower.`);
  assert.ok(told.subArcs.every((subArc) => subArc.status === "active"));
  const first = holdSpoilerThreads({ ...planned, subArcs: [planned.subArcs[3], planned.subArcs[0]] }, open);
  assert.equal(first.subArcs[0].status, "active");

  setStoryArc(mill.id, held);
  const log = () => questLogLines(listQuests(mill.id));
  assert.deepEqual(log(), ["The Missing Miller: Investigate the miller's disappearance.", "The Crystal Mystery: Determine the source of the crystalline shells on the sheep."]);
  assert.deepEqual(getCampaignById(mill.id).storyArc.subArcs.map((subArc) => subArc.heldFor ?? []), [[], [], ["hidden tower"], ["malin"]], "the held words are kept with the arc");
  // A narration that names neither opens nothing.
  assert.equal(releaseHeldThreads(mill.id, "The wheel turns in the dark, and the runes on its rim glow faintly."), false);
  assert.equal(log().length, 2);
  // The elder speaks the wizard's name: that thread opens, the other stays.
  assert.equal(releaseHeldThreads(mill.id, "“It was Malin who cut those runes,” the elder says at last."), true);
  assert.deepEqual(log().map((line) => line.split(":")[0]), ["The Missing Miller", "The Crystal Mystery", "The River Spirit"]);
  assert.equal(getCampaignById(mill.id).storyArc.subArcs.find((subArc) => subArc.id === "sa4").status, "active");
  assert.equal(releaseHeldThreads(mill.id, "Malin again."), false, "an open thread is not opened twice");
  // The party finds the hatch: the hidden tower is said, and its quest is on the log.
  assert.equal(releaseHeldThreads(mill.id, "Beneath the hatch a stair winds down into a hidden tower."), true);
  assert.equal(log().length, 4);
  // The arc's own refresh opening a held thread puts it on the log too.
  const again = createCampaign(dm.id, { title: "The Drowned Mill II", description: "", theme: "", maxPlayers: 4, startingLevel: 1, difficulty: "normal" });
  setStoryArc(again.id, held);
  assert.equal(questLogLines(listQuests(again.id)).length, 2);
  const refreshed = getCampaignById(again.id).storyArc;
  setStoryArc(again.id, { ...refreshed, subArcs: refreshed.subArcs.map((subArc) => (subArc.id === "sa3" ? { ...subArc, status: "active" } : subArc)) }, refreshed);
  assert.equal(questLogLines(listQuests(again.id)).length, 3);
});

test("a list of filler lines never replaces a quest's steps, and a new quest keeps only its real lines", () => {
  // A live table's opening turn (2026-12-12): gpt-oss-20b restated the arc's
  // quest with {"objectives":["Accept the job … … ……","We ... ....?",".. …..?"]},
  // and the party's log showed those three lines in place of its goal.
  const made = handleSetQuest(live(), JSON.stringify({ title: "The Missing Miller", objectives: ["Find out what took the miller"] }));
  const garbled = handleSetQuest(live(), JSON.stringify({ title: "The Missing Miller", objectives: ["Accept the job … … ……", "We ... ....?", ".. …..?"] }));
  assert.equal(garbled.ok, true);
  assert.deepEqual(garbled.quest.objectives.map((objective) => objective.text), ["Find out what took the miller"], "the steps it had stand");
  assert.match(garbled.note, /keeps the steps it had/);
  assert.equal(garbled.quest.id, made.quest.id);
  // Named by quest, the same.
  const named = handleSetQuest(live(), JSON.stringify({ quest: "The Missing Miller", objectives: ["...", "…"] }));
  assert.deepEqual(named.quest.objectives.map((objective) => objective.text), ["Find out what took the miller"]);
  assert.match(named.note, /keeps the steps it had/);
  // A new quest has no steps to keep: the real lines are its steps, each
  // without the dots it trailed off into.
  const fresh = handleSetQuest(live(), JSON.stringify({ title: "The Crystal Sheep", objectives: ["Look at a carcass … ……", ".. …..?", "Ask the shepherd"] }));
  assert.deepEqual(fresh.quest.objectives.map((objective) => objective.text), ["Look at a carcass", "Ask the shepherd"]);
  // A line that only pauses, or ends on an ellipsis after real words, is a line.
  assert.equal(fillerLine("Find out who... or what took the sheep"), false);
  assert.equal(fillerLine("Wait..."), false);
  assert.equal(fillerLine("We ... ....?"), true);
  assert.equal(fillerLine(".. …..?"), true);
  assert.equal(fillerLine("Search the mill."), false);
  const whole = handleSetQuest(live(), JSON.stringify({ quest: "The Crystal Sheep", objectives: ["Look at a carcass", "Find out who... or what took the sheep"] }));
  assert.deepEqual(whole.quest.objectives.map((objective) => objective.text), ["Look at a carcass", "Find out who... or what took the sheep"]);
  assert.equal(whole.note, undefined);
});

test("the opening cue asks for the premise's job on the log only while the log holds no open quest", () => {
  assert.equal(openingSceneCue(false), OPENING_SCENE_CUE);
  assert.match(openingSceneCue(false), /add it with set_quest/);
  assert.ok(!openingSceneCue(true).includes("set_quest"), "a log that holds the job is not asked about one");
  assert.ok(OPENING_SCENE_CUE.startsWith(openingSceneCue(true)), "the rest of the cue is the same either way");
  // As the opening turn reads it: the note the adventure begins on carries
  // the cue, with the quest sentence only at a table whose log is empty.
  const noteOf = (campaignId) => {
    const begins = { id: "m1", seq: 1, authorType: "system", content: ADVENTURE_BEGINS_NOTE, characterId: null, userId: null, createdAt: new Date().toISOString() };
    const rendered = buildDmMessages({ campaign: getCampaignById(campaignId), members: [], sheets: [], recentRolls: [], storySummary: "" }, [begins]);
    return rendered.findLast((message) => message.role === "user" && message.content.includes(ADVENTURE_BEGINS_NOTE)).content;
  };
  const empty = createCampaign(dm.id, { title: "No plan yet", description: "", theme: "", maxPlayers: 4, startingLevel: 1, difficulty: "normal", gameSettings: {} });
  assert.match(noteOf(empty.id), /add it with set_quest/);
  insertQuest({ campaignId: empty.id, title: "The job", objectives: [], status: "active", visibility: "party", source: "dm" });
  assert.ok(!noteOf(empty.id).includes("set_quest"));
});

stopHearing();

console.log(`test-quests: ${passed} passed`);
