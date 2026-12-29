// The story of an imported adventure (src/lib/pdf-import/story-logic.ts) and
// where it goes: a one-shot's background, premise and scenes read from its
// headings with no model, landed as the GM's own, carried into a campaign
// (its premise, its arc, its lore out of the players' sight) and answered by
// Ask the GM. A player's imported one-shot had no backstory at any of these.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { adventurePdf, oneShotPdf, ownFaces, withoutLetters } from "./lib/pdf-fixture.mjs";
import { readPdfInNode } from "./lib/pdf-read-node.mjs";

const { test, finish } = suite("test-pdf-story");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "odm-pdf-story-"));
process.chdir(scratch);

const PITCH = "Ships are steering onto the rocks in clear weather, and the harbour master will pay to learn why.";
const requests = [];
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    if (req.method !== "POST") return void res.writeHead(404).end();
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    requests.push(body);
    const system = String(body.messages[0].content);
    const content = system.includes("answering a question at the table")
      ? '{"answer":"There is one.","scope":"story","citations":[]}'
      : JSON.stringify({ pitch: PITCH, scenes: [{ title: "The keeper's grief", kind: "backstory", summary: "A retelling." }] });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }] }));
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
process.env.DEFAULT_TEXT_PROVIDER = "custom";
process.env.OPENAI_COMPAT_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`;
process.env.OPENAI_COMPAT_MODEL = "stand-in";

const world = await openWorld({ status: "lobby" });
const { withoutShadows } = await import("../src/lib/pdf-import/runs-logic.ts");
const { buildDraft } = await import("../src/lib/pdf-import/draft-logic.ts");
const { partyOf } = await import("../src/lib/pdf-import/party-logic.ts");
const { letteringOf, withStory, wordlessPages } = await import("../src/lib/pdf-import/story-logic.ts");
const { runningText } = await import("../src/lib/pdf-import/coded-font-logic.ts");
const { judgeFont } = await import("../src/lib/pdf-import/coded-text-logic.ts");
const { startImportJob } = await import("../src/lib/pdf-import/job.ts");
const { landImport } = await import("../src/lib/pdf-import/land.ts");
const { reviewView } = await import("../src/lib/pdf-import/view.ts");
const pdfImports = await import("../src/lib/db/pdf-imports.ts");
const { runContentImport } = await import("../src/lib/db/content-import.ts");
const { PREP_KINDS } = await import("../src/lib/workshop/import-kinds.ts");
const { getCampaignById, joinByInviteCode, updateCampaignInfo } = await import("../src/lib/db/campaigns.ts");
const { insertLoreEntry, listLoreEntries } = await import("../src/lib/db/lore.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { insertBeat } = await import("../src/lib/db/workshop-beats.ts");
const { runAsk } = await import("../src/lib/dm/ask.ts");

const reading = await readPdfInNode(await oneShotPdf(), { fileName: "salt-lantern.pdf" });
const read = (from) => withStory(buildDraft(from, []));
const beatsOf = (draft) => draft.records.filter((record) => record.kind === "beat");
const section = (id, title, body, more = {}) => ({ id, title, path: [title], level: 1, pageStart: id, pageEnd: id, text: body, ...more });
const drafted = (sections, more = {}) => ({ title: "The Test", premise: "", party: null, system: "5e", sections, records: [], ...more });
const LONG = "The old king buried his brother alive beneath the hall, and told the court that he had sailed west. ";

await test("A one-shot read with no model has its background, its scenes and a premise its players may read.", () => {
  const draft = read(reading);
  const [first, ...scenes] = beatsOf(draft);
  assert.equal(first.data.beatKind, "backstory");
  assert.equal(first.name, "Background");
  assert.match(first.data.body, /Orsolya Venn put out the lamp[\s\S]*walked into the sea/);
  assert.match(first.data.body, /They call the light the Salt Lantern\./, "slanted words were dropped as turned ones");
  assert.doesNotMatch(first.data.body, /two hundred gold/);
  assert.deepEqual(first.check, []);
  assert.deepEqual(scenes.map((beat) => beat.name), ["A Light Under the Water", "The Drowned Stair", "What the Smugglers Kept", "Conclusion"]);
  assert.ok(scenes.every((beat) => beat.data.beatKind === "event"));
  // Words read to the players, never the background, the credits or a
  // sidebar for the GM in the same tinted box.
  assert.match(draft.premise, /^A green light swells/);
  assert.deepEqual([draft.party?.level, draft.party?.levelTo], [4, 5]);
  assert.deepEqual(beatsOf(withStory(draft)).map((beat) => beat.name), beatsOf(draft).map((beat) => beat.name), "a second pass changed the story");
});

await test("A title printed twice for its shadow is read once; words that only look alike are kept.", () => {
  const run = (s, x, y, z = 20, w = s.length * 10) => ({ s, x, y, z, w });
  const kept = (runs) => withoutShadows(runs).map((entry) => entry.s);
  assert.deepEqual(kept([run("Background", 50, 100), run("Background", 51, 101)]), ["Background"]);
  assert.deepEqual(kept([run("The", 50, 100), run("The Mill", 50, 100), run("Mill", 91, 101)]), ["The Mill"]);
  assert.deepEqual(kept([run("l", 50, 100, 20, 4), run("l", 54, 100, 20, 4)]), ["l", "l"]);
  assert.deepEqual(kept([run("no", 50, 100), run("no", 80, 100), run("no", 50, 125)]), ["no", "no", "no"]);
});

await test("A background is found by its name in the book's language; without one the book's summary stands in and says so.", () => {
  for (const title of ["Adventure Background", "Backstory", "The Story So Far", "What Happened Before", "Vorgeschichte", "Trasfondo", "Contexte"]) {
    const [card] = beatsOf(withStory(drafted([section(1, "Welcome", LONG.repeat(4)), section(2, title, LONG.repeat(4))])));
    assert.deepEqual([card.data.beatKind, card.pages, card.check.length], ["backstory", [2], 0], title);
  }
  const [guess] = beatsOf(withStory(drafted([section(1, "Credits", "Editor: A. Layout: B. Copyright C. ".repeat(8)), section(2, "Synopsis", LONG.repeat(4))])));
  assert.deepEqual([guess.name, guess.pages], ["Background", [2]]);
  assert.match(guess.check[0], /no section named Background/);
  // A bold notice under the heading is part of it, not a heading of its own.
  const [intro] = beatsOf(withStory(drafted([section(1, "The Adventure", LONG.repeat(4)), section(2, "Adventure Introduction", `**If you are a player, stop reading here! The rest of this document**\n\nis for the Game Master only.\n\n${"The dragon's eggs were moved to the cave by a storm. ".repeat(6)}`)])));
  assert.match(intro.data.body, /^The dragon's eggs/);
  // A skill on a hero's sheet, and a form's field, are not the story.
  const sheet = withStory(drafted([section(1, "Synopsis", LONG.repeat(4)), section(9, "History", LONG.repeat(4)), section(10, "Background", "Soldier")]));
  assert.deepEqual(beatsOf(sheet)[0].pages, [1]);
});

await test("A premise gives nothing away: with nothing read aloud it names the adventure, and notes on a world are not made into scenes.", () => {
  const story = [section(1, "Background", LONG.repeat(4)), section(2, "The Hall", LONG.repeat(3)), section(3, "The Vault", LONG.repeat(3))];
  const draft = withStory(drafted(story, { party: { size: 4, level: 3 } }));
  assert.equal(draft.premise, "The Test, an adventure for characters of level 3.");
  const notes = withStory(drafted([section(1, "The Hall", LONG.repeat(3)), section(2, "The Vault", LONG.repeat(3))], { format: "notes", premise: "The duke is the lich." }));
  assert.deepEqual([beatsOf(notes).length, notes.premise], [0, ""], "a GM's first note is no premise");
});

await test("With the model's scenes the story still opens on what came before, and a creature's name set as a chapter is no card.", () => {
  const card = (name, beatKind, order, from, body = LONG) => ({ key: `beat:${name}`, kind: "beat", name, pages: [1], source: "", check: [], include: true, from, data: { beatKind, body, place: "", npc: "", order } });
  const records = [card("The Hall", "setting", 1, "book"), card("Guz", "setting", 2, "book", "**Medium humanoid (half-orc), chaotic neutral** **Armor Class** 14"), card("A knock", "event", 3, "model"), card("The vault opens", "event", 4, "model"), card("The brother's grave", "backstory", 5, "model")];
  const draft = withStory(drafted([], { records }));
  assert.deepEqual(beatsOf(draft).map((beat) => beat.name), ["The brother's grave", "The Hall", "A knock", "The vault opens"]);
});

await test("The party's levels are read the ways one-shots print them.", () => {
  assert.deepEqual([partyOf("A fourth/fifth level adventure").level, partyOf("A fourth/fifth level adventure").levelTo], [4, 5]);
  const spread = partyOf("for three to seven characters, levels 1 and 2");
  assert.deepEqual([spread.level, spread.levelTo], [1, 2]);
  assert.equal(partyOf("The second level of the tower is dark."), null);
});

await test("The numbered book keeps its chapters and gets a card for what came before.", async () => {
  const draft = read(await readPdfInNode(await adventurePdf(), { fileName: "sunken-mill.pdf" }));
  assert.equal(beatsOf(draft)[0].data.beatKind, "backstory");
  assert.ok(beatsOf(draft).some((beat) => beat.name === "Chapter 1: The Drowned Village"));
});

// ---- the job, the landing and a campaign ----

const account = { id: world.owner.id, isAdmin: true };
async function imported(from, useModel) {
  const item = pdfImports.createPdfImport({ userId: account.id, campaignId: null, fileName: "salt-lantern.pdf", title: "", pageCount: from.pageCount, outline: from.outline });
  pdfImports.savePages(item.id, from.fonts, from.pages);
  pdfImports.setImportState(item.id, { useModel });
  startImportJob(item.id);
  const started = Date.now();
  while (["working", "ready"].includes(pdfImports.getPdfImport(item.id).state)) {
    if (Date.now() - started > 30_000) throw new Error("the import never finished");
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  const done = pdfImports.getPdfImport(item.id);
  assert.equal(done.state, "review", done.reason);
  return done;
}

let workshopId = "";
await test("Landed, the background is the GM's own page, pinned for the storyteller.", async () => {
  const item = await imported(reading, false);
  const landed = landImport(item, account, "workshop");
  assert.ok(landed.workshopId, landed.error);
  workshopId = landed.workshopId;
  const page = listLoreEntries(workshopId).find((entry) => entry.body.includes("Orsolya Venn put out the lamp"));
  assert.deepEqual([page.pinned, page.visibility, page.category], [true, "dm", "history"]);
});

const player = world.addUser("player");
joinByInviteCode(player.id, world.campaign().inviteCode);
await test("A campaign made from it opens with its premise, its arc and its background once, none of it on a player's screen.", () => {
  const outcome = runContentImport({ sourceId: workshopId, campaignId: world.campaignId, selection: PREP_KINDS, houseRulesMode: "replace" });
  assert.ok(!("error" in outcome), outcome.error);
  const campaign = getCampaignById(world.campaignId);
  assert.match(campaign.description, /^A green light swells/);
  assert.match(campaign.storyArc.premise, /Orsolya Venn/);
  assert.equal(campaign.storyArc.beats.length, 4);
  const lore = listLoreEntries(world.campaignId);
  assert.equal(lore.filter((entry) => entry.body.includes("Orsolya Venn put out the lamp")).length, 1, "the background came twice");
  assert.deepEqual(lore.filter((entry) => entry.visibility !== "dm").map((entry) => entry.title), []);
});

await test("The storyboard alone still keeps a book's background from the players; a premise the table wrote is kept.", async () => {
  const table = await openWorld({ status: "lobby", campaign: { description: "Our own words." } });
  runContentImport({ sourceId: workshopId, campaignId: table.campaignId, selection: ["storyboard"], houseRulesMode: "replace" });
  const [entry] = listLoreEntries(table.campaignId);
  assert.deepEqual([entry.visibility, entry.pinned], ["dm", true]);
  assert.equal(getCampaignById(table.campaignId).description, "Our own words.");
  // A workshop of the GM's own is shared with the table as before.
  const own = createWorkshop(world.owner.id, { title: "Mine" });
  insertBeat(own.id, { kind: "backstory", title: "The old war", body: "Everyone at the table knows how the old war ended at the bridge.", links: {}, edges: [], x: 0, y: 0 });
  runContentImport({ sourceId: own.id, campaignId: table.campaignId, selection: ["storyboard"], houseRulesMode: "replace" });
  assert.equal(listLoreEntries(table.campaignId).find((page) => page.title === "The old war").visibility, "party");
});

await test("A workshop whose description is a page the GM keeps gives a campaign no premise; words of its own, or read aloud, are one.", async () => {
  // What an import left there before a premise was words the players may read.
  const secret = "The duke has been dead for a year, and what sits on his throne is the lich he paid to save him.";
  const aloud = "The bells of Cold Quay ring by themselves as your boat comes in, and nobody on the pier looks up.";
  const premiseFrom = async (description) => {
    const table = await openWorld({ status: "lobby", campaign: { description: "" } });
    const old = createWorkshop(world.owner.id, { title: "Old import" });
    updateCampaignInfo(old.id, { description });
    insertLoreEntry({ campaignId: old.id, category: "history", title: "Opening", body: `**The duke.** ${secret}\n\n> ${aloud}`, tags: [], visibility: "dm" });
    runContentImport({ sourceId: old.id, campaignId: table.campaignId, selection: ["lore"], houseRulesMode: "replace" });
    const { description: premise } = getCampaignById(table.campaignId);
    table.close();
    return premise;
  };
  assert.equal(await premiseFrom(secret), "", "the background is on every player's screen");
  assert.equal(await premiseFrom(aloud), aloud);
  assert.equal(await premiseFrom("A cold harbour, a missing duke."), "A cold harbour, a missing duke.");
});

await test("Asked for the backstory, the GM has it: whole for the lead, only that there is one for a player or an answer the table reads.", async () => {
  insertLoreEntry({ campaignId: world.campaignId, category: "history", title: "The harbour", body: "Cold Quay was built on the bones of an older harbour.\n\n:::secret\nThe bones are giants.\n:::", tags: [], visibility: "party" });
  const asked = async (userId, more = {}) => {
    const before = requests.length;
    const result = await runAsk({ campaignId: world.campaignId, userId, question: "What is the backstory of the harbour?", scope: "auto", ...more });
    assert.equal(result.answer, "There is one.", JSON.stringify(result));
    assert.ok(requests.length > before);
    return requests.at(-1).messages.at(-1).content;
  };
  const lead = await asked(world.owner.id);
  assert.match(lead, /\[premise\] What this campaign is about: A green light/);
  assert.match(lead, /\[lore:Background\][^\n]*Orsolya Venn put out the lamp[^\n]*walked into the sea/);
  assert.doesNotMatch(lead, /GM keeps more background/);
  for (const seen of [await asked(player.id), await asked(world.owner.id, { forTable: true })]) {
    assert.match(seen, /\[premise\] What this campaign is about: A green light/);
    assert.match(seen, /older harbour/);
    assert.doesNotMatch(seen, /Orsolya|giants|\[lore:Background\]/);
    assert.match(seen, /The GM keeps more background to this story than the players have been told\. It exists/);
  }
  updateCampaignInfo(world.campaignId, { description: "" });
  assert.doesNotMatch(await asked(player.id), /\[premise\]/);
});

await test("With a model the premise is its spoiler-free pitch, and the book's own background still opens the story.", async () => {
  const item = await imported(reading, true);
  const draft = pdfImports.readDraft(item.id);
  assert.equal(draft.premise, PITCH);
  assert.equal(beatsOf(draft)[0].name, "Background");
  assert.match(beatsOf(draft)[0].data.body, /Orsolya Venn/);
});

const wordsOf = (from) => from.pages.flatMap((page) => page.runs.flatMap((run) => run.s.trim().split(/\s+/)));
const plain = await oneShotPdf({ faces: ownFaces() });
const named = await readPdfInNode(plain);

await test("A book whose fonts do not say which letters they hold is read by the shapes, story and all.", async () => {
  // Printed to PDF on a Mac (a byte a letter), and as other printers do it.
  for (const oneByte of [true, false]) {
    const coded = await readPdfInNode(await withoutLetters(plain, { oneByte }), { fileName: "salt-lantern.pdf" });
    const wanted = wordsOf(named);
    const got = wordsOf(coded);
    assert.equal(got.length, wanted.length);
    const wrong = wanted.filter((word, index) => word.toLowerCase() !== got[index].toLowerCase());
    assert.ok(wrong.length <= wanted.length * 0.01, `${wrong.length} of ${wanted.length} words misread: ${wrong.slice(0, 8).join(", ")}`);
    assert.deepEqual(letteringOf(coded.pages), { shapes: 6, lost: 0, of: 6 });
    const item = await imported(coded, false);
    const review = reviewView(pdfImports.readDraft(item.id));
    assert.deepEqual(review.lettering, { shapes: 6, lost: 0, of: 6 });
    const [first, ...scenes] = beatsOf(pdfImports.readDraft(item.id));
    assert.equal(first.data.beatKind, "backstory");
    assert.match(first.data.body, /Orsolya Venn put out the lamp/);
    assert.equal(scenes.length, 4);
  }
});

await test("A book that names its letters is left as it reads, dots, bullets and figures too.", async () => {
  assert.equal(letteringOf(named.pages), null);
  for (const text of ["The old mill stands by the river.", "MAREN, SEA-BORN SCOUT", "Стара мельница стоит у реки", "被淹没的磨坊", "Karczma stoi nad brzegiem rzeki, a poszukiwacze szukają skarbów", "12 14 +2 1d6 2d8+4", "", "\u2022 \u2022 \u2022"]) {
    assert.ok(runningText(text) || text.includes("\u2022"), text);
  }
  for (const text of ["!\"#$%#&'#!%$()$%*+\"(',$ -./\"!\"(0%#$", "7KH 6HFUHWV RI WKH ROG PLOO E\\ WKH ULYHU", "\u0001\u0002\u0003\u0004\u0002\u0005\u0003\u0006\u0007"]) assert.ok(!runningText(text), text);
});

await test("Letters no shape explains are left out and said to be, never imported as signs.", async () => {
  const runs = [{ font: "f", codes: [33, 34, 35, 36, 37, 35, 38], transform: [10, 0, 0, 10, 50, 700], width: 60 }];
  const font = { shapes: new Map([33, 34, 35, 36, 37, 38].map((code) => [code, String(code)])), named: new Map([33, 34, 35, 36, 37, 38].map((code) => [code, String.fromCharCode(code)])) };
  const blot = { cells: new Array(256).fill(1 / 16), filled: new Array(256).fill(1 / 16), top: 2, bottom: -1, width: 3 };
  const slim = { ...blot, cells: [1, ...new Array(255).fill(0)], filled: [1, ...new Array(255).fill(0)], top: 0.7, bottom: 0, width: 0.4 };
  assert.deepEqual(judgeFont(runs, font, () => blot, [{ letter: "a", ink: slim }]), { kind: "lost" });
  const lost = { ...named, pages: named.pages.map((page) => ({ ...page, runs: [], lettering: "lost" })) };
  const draft = pdfImports.readDraft((await imported(lost, false)).id);
  assert.deepEqual(reviewView(draft).lettering, { shapes: 0, lost: 6, of: 6 });
});

await test("A scan with no words says so instead of failing or looking like a book with no story.", async () => {
  const blank = await PDFDocument.create();
  for (let page = 0; page < 3; page += 1) blank.addPage([612, 792]);
  const scan = await readPdfInNode(await blank.save(), { fileName: "scan.pdf" });
  for (const useModel of [false, true]) {
    const item = await imported(scan, useModel);
    assert.deepEqual(reviewView(pdfImports.readDraft(item.id)).wordless, { pages: 3, of: 3 });
    assert.equal(pdfImports.readDraft(item.id).premise, "");
  }
  assert.deepEqual(wordlessPages([{ runs: [] }, { runs: [{ s: "A page with its words on it." }] }]), { pages: 1, of: 2 });
  // A cover and a map are any book's.
  assert.equal(reviewView({ ...pdfImports.readDraft((await imported(reading, false)).id), wordless: { pages: 2, of: 6 } }).wordless, undefined);
});

world.close();
server.close();
finish();
