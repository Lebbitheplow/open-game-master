// The campaign's chapters on its world's Timeline
// (src/lib/worldforge/chapter-band.ts):
//   - the band lists the closed chapters in play order, each with its date
//     label and its act, and nothing while no chapter has closed;
//   - a chapter is kept as a draft event made from its title and summary;
//   - the event says which chapter it came from, so the band can say a
//     chapter is kept, and stops saying so once the event is gone;
//   - that mark is saved with the event through the world's row operations
//     and survives a ref remap inside the campaign;
//   - it stays behind when the world leaves the campaign: a copy into
//     another campaign, a workshop bundle, a WorldForge file;
//   - the chapters route gives whoever runs the story what the band reads,
//     and says which chapter's summary is still being written.
import assert from "node:assert/strict";
import { call, seats } from "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-timeline-chapters");

const world = await openWorld({ gameSettings: { dmMode: "human" } });
const seat = await seats(world);
const { chapterBand, eventFromChapter } = await import("../src/lib/worldforge/chapter-band.ts");
const { LIMITS, emptyDoc, pruneDoc, readDoc, readSlice, remapDoc, withoutChapterMarks } = await import("../src/lib/worldforge/model.ts");
const { docOps, applyRowOps } = await import("../src/lib/worldforge/ops.ts");
const { ensureOpenChapter, closeChapterRow, listChapters, setChapterUpkeep } = await import("../src/lib/db/chapters.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { getWorldDoc } = await import("../src/lib/db/world-forge.ts");
const { copyWorldDoc } = await import("../src/lib/db/world-forge-io.ts");
const { worldForBundle } = await import("../src/lib/db/world-forge-bundle.ts");

const chaptersRoute = await world.route("campaigns/[campaignId]/chapters");
const worldRoute = await world.route("campaigns/[campaignId]/world");
const exportRoute = await world.route("campaigns/[campaignId]/world/export");

const id = world.campaignId;
world.signIn(seat.dm);

const chapter = (index, extra = {}) => ({ id: `ch-${index}`, index, title: `Chapter title ${index}`, summary: `What happened in ${index}.`, status: "closed", clockLabel: `Day ${index}, dusk`, act: null, ...extra });
const event = (extra = {}) => ({ id: "ev_hand", title: "The Wall Breaks", body: "", era: "", when: { calendarId: "", yearNum: 12, year: "" }, refs: [], canon: "canon", ...extra });

// ---- Which chapters the band shows ----

await test("the band lists closed chapters only, in play order, with date and act", () => {
  const rows = chapterBand([chapter(3, { act: 2 }), chapter(1, { act: 1 }), chapter(4, { status: "open", title: "", summary: "", clockLabel: "" }), chapter(2, { act: 1, clockLabel: "" })], []);
  assert.deepEqual(rows.map((row) => row.index), [1, 2, 3], "the open chapter is left out and the rest read in the order they were played");
  assert.deepEqual(rows.map((row) => row.when), ["Day 1, dusk", "", "Day 3, dusk"], "each under the day it closed on, or none where none was recorded");
  assert.deepEqual(rows.map((row) => row.act), [1, 1, 2]);
  assert.equal(rows[0].title, "Chapter title 1");
  assert.equal(rows[0].summary, "What happened in 1.");
});

await test("no closed chapter, no band", () => {
  assert.deepEqual(chapterBand([], []), []);
  assert.deepEqual(chapterBand([chapter(1, { status: "open" })], [event()]), []);
});

await test("a chapter with no act has none", () => {
  assert.equal(chapterBand([chapter(1)], [])[0].act, null);
});

// ---- The event made from a chapter ----

await test("a chapter is kept as a draft event from its title and summary", () => {
  const [row] = chapterBand([chapter(2)], []);
  const made = eventFromChapter(row, "cal_tides", "Chapter 2");
  assert.match(made.id, /^ev_/);
  assert.equal(made.title, "Chapter title 2");
  assert.equal(made.body, "What happened in 2.");
  assert.equal(made.canon, "draft", "a draft, for the game master to edit");
  assert.equal(made.fromChapter, "ch-2", "it says which chapter it came from");
  assert.deepEqual(made.when, { calendarId: "cal_tides", yearNum: null, year: "" }, "undated: the chapter's day is the table clock's, not a year");
  assert.deepEqual(made.refs, []);
  assert.equal(made.era, "");
  assert.deepEqual(readSlice("events", [made]), [made], "the world's own reader keeps it whole");
});

await test("an untitled chapter is kept under the name the reader sees, and long text is cut to what an event holds", () => {
  const [row] = chapterBand([chapter(5, { title: "  ", summary: "s".repeat(LIMITS.note + 50) })], []);
  assert.equal(row.title, "");
  const made = eventFromChapter(row, "", "Chapitre 5");
  assert.equal(made.title, "Chapitre 5");
  assert.equal(made.body.length, LIMITS.note);
  assert.equal(readSlice("events", [made]).length, 1, "the reader does not refuse it");
});

// ---- Kept once ----

await test("the band says which chapters are kept, by the event's mark", () => {
  const chapters = [chapter(1), chapter(2), chapter(3)];
  const kept = eventFromChapter(chapterBand(chapters, [])[1], "", "x");
  const rows = chapterBand(chapters, [event(), kept, event({ id: "ev_stale", fromChapter: "ch-gone" }), event({ id: "ev_twin", fromChapter: "ch-2" })]);
  assert.deepEqual(rows.map((row) => row.keptAs), [null, kept.id, null], "only the chapter an event names, and the first such event");
  assert.equal(chapterBand(chapters, [event({ title: "Chapter title 1" })])[0].keptAs, null, "an event that only shares the chapter's title is not its copy");
  assert.deepEqual(chapterBand(chapters, []).map((row) => row.keptAs), [null, null, null], "the event deleted, the chapter can be kept again");
});

// ---- The mark in the world document ----

await test("the reader keeps the mark, cleans it, and adds none to a hand-written event", () => {
  const [marked, plain, dirty, empty] = readSlice("events", [event({ fromChapter: "0b2c9a3e-1111-4222-8333-444455556666" }), event({ id: "ev_2" }), event({ id: "ev_3", fromChapter: "ch 9<script>" }), event({ id: "ev_4", fromChapter: 7 })]);
  assert.equal(marked.fromChapter, "0b2c9a3e-1111-4222-8333-444455556666", "a chapter's id reads back as written");
  assert.equal(Object.hasOwn(plain, "fromChapter"), false, "a hand-written event's row reads as it always has");
  assert.equal(dirty.fromChapter, "ch9script");
  assert.equal(empty.fromChapter, "7");
  assert.equal(Object.hasOwn(readSlice("events", [event({ fromChapter: "" })])[0], "fromChapter"), false);
  assert.equal(Object.hasOwn(readSlice("events", [event({ fromChapter: { id: "x" } })])[0], "fromChapter"), false);
});

await test("row operations save the mark, and an edit of the kept event keeps it", () => {
  const before = emptyDoc();
  const kept = eventFromChapter(chapterBand([chapter(1)], [])[0], "", "x");
  const added = applyRowOps(before, docOps(before, { events: [kept] })).doc;
  assert.equal(added.events[0].fromChapter, "ch-1");
  const edited = { ...added.events[0], title: "The Fall of the Gate", canon: "canon" };
  const after = applyRowOps(added, docOps(added, { events: [edited] }));
  assert.deepEqual(after.conflicts, []);
  assert.equal(after.doc.events[0].fromChapter, "ch-1");
  assert.equal(after.doc.events[0].title, "The Fall of the Gate");
});

await test("a remap inside the campaign keeps the mark; a world leaving it drops the mark", () => {
  const doc = readDoc({ ...emptyDoc(), events: [event({ fromChapter: "ch-1" }), event({ id: "ev_2" })] });
  assert.equal(remapDoc(doc, (ref) => ref).events[0].fromChapter, "ch-1", "merging a lore entry into a god leaves kept chapters kept");
  assert.equal(pruneDoc(doc, new Set()).events[0].fromChapter, "ch-1", "and so does a deleted record");
  const gone = withoutChapterMarks(doc);
  assert.deepEqual(gone.events.map((entry) => Object.hasOwn(entry, "fromChapter")), [false, false]);
  assert.deepEqual(gone.events.map((entry) => entry.title), doc.events.map((entry) => entry.title), "nothing else of the events changes");
  assert.equal(doc.events[0].fromChapter, "ch-1", "the document it was read from is left as it was");
  const plain = readDoc({ ...emptyDoc(), events: [event()] });
  assert.equal(withoutChapterMarks(plain), plain, "a world with no kept chapter is handed back as it is");
});

// ---- Through the database and the routes ----

let closedId = "";
await test("the chapters route gives the story's lead what the band reads", async () => {
  const open = ensureOpenChapter(id);
  const closed = closeChapterRow(open.id, { title: "The Road to Saltmarsh", summary: "They left the mill and reached the coast.", highlights: ["The mill burns"], seqEnd: 10, clockLabel: "Greening 3, dusk", act: 1, saga: 1 });
  assert.ok(closed, "a chapter closed");
  closedId = closed.closed.id;
  const answer = await call(chaptersRoute, "GET", undefined, { campaignId: id });
  assert.equal(answer.status, 200, JSON.stringify(answer.json));
  const rows = chapterBand(answer.json.chapters, getWorldDoc(id).events);
  assert.deepEqual(rows, [{ id: closedId, index: 1, title: "The Road to Saltmarsh", when: "Greening 3, dusk", act: 1, summary: "They left the mill and reached the coast.", owed: false, keptAs: null }]);
  assert.deepEqual(answer.json.summariesOwed, []);
});

await test("a chapter whose summary is still being written is not offered yet; one closed with none is", async () => {
  // Sealed the way play seals it (src/lib/dm/chapter-upkeep.ts): a stand-in
  // title, no summary, and the words owed.
  const other = await openWorld({ gameSettings: { dmMode: "human" } });
  other.signIn((await seats(other)).dm);
  const sealed = closeChapterRow(ensureOpenChapter(other.campaignId).id, { title: "Chapter 1", summary: "", highlights: [], seqEnd: 10, clockLabel: "", act: 1, saga: 1, upkeep: "summary" }).closed;
  const read = async () => {
    const answer = await call(chaptersRoute, "GET", undefined, { campaignId: other.campaignId });
    return chapterBand(answer.json.chapters, [], answer.json.summariesOwed)[0];
  };
  assert.equal((await read()).owed, true);
  // Written, or summaries switched off at this table: nothing more is coming.
  setChapterUpkeep(sealed.id, "arc");
  assert.equal((await read()).owed, false);
  world.signIn(seat.dm);
});

await test("keeping a chapter saves a draft event through the world's route, and the band then reads it as kept", async () => {
  const before = getWorldDoc(id);
  const [row] = chapterBand(listChapters(id), before.events);
  const made = eventFromChapter(row, "", "Chapter 1");
  const saved = await call(worldRoute, "PATCH", { ops: docOps(before, { events: [...before.events, made] }) }, { campaignId: id });
  assert.equal(saved.status, 200, JSON.stringify(saved.json).slice(0, 400));
  const stored = getWorldDoc(id).events.find((entry) => entry.id === made.id);
  assert.deepEqual(stored, made, "the event is stored as it was made, mark and all");
  assert.equal(chapterBand(listChapters(id), getWorldDoc(id).events)[0].keptAs, made.id);
});

await test("the mark stays behind in a copy to another campaign, a bundle and a WorldForge file", async () => {
  assert.equal(getWorldDoc(id).events.filter((entry) => entry.fromChapter === closedId).length, 1, "the campaign's own world holds the mark");
  const other = createWorkshop(seat.dm.id, { title: "Where the world is copied" });
  copyWorldDoc(id, other.id, () => null);
  const copied = getWorldDoc(other.id).events;
  assert.deepEqual(copied.map((entry) => entry.title), ["The Road to Saltmarsh"], "the event travels");
  assert.equal(Object.hasOwn(copied[0], "fromChapter"), false, "without the chapter of the campaign it left");
  const bundle = worldForBundle(id, { npc: [], location: [], faction: [], lore: [] }, () => "");
  assert.ok(bundle, "the world bundles");
  assert.equal(JSON.stringify(bundle).includes("The Road to Saltmarsh"), true);
  assert.equal(JSON.stringify(bundle).includes("fromChapter"), false, "a bundle carries no chapter mark");
  const file = await call(exportRoute, "GET", undefined, { campaignId: id });
  assert.equal(file.status, 200, JSON.stringify(file.json).slice(0, 400));
  assert.equal(JSON.stringify(file.json).includes("The Road to Saltmarsh"), true);
  assert.equal(JSON.stringify(file.json).includes("fromChapter"), false, "nor does a WorldForge file");
});

await finish();
