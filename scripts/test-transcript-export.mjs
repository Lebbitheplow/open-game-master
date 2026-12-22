// The table's voice transcript and the story export (the notes and
// recordings wave, X1): a transcript read by session, searched, corrected by
// the GM and trimmed by whoever spoke; an export in five formats whose
// player copy never holds a GM secret and whose GM copy marks them; one
// session exported alone; and a long export run as a job that says how far
// it got.
import assert from "node:assert/strict";
import JSZip from "jszip";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-transcript-export");

const logic = await import("../src/lib/voice/transcript-view-logic.ts");
const transcript = await import("../src/lib/db/voice-transcript.ts");
const facts = await import("../src/lib/db/facts.ts");
const lore = await import("../src/lib/db/lore.ts");
const quests = await import("../src/lib/db/quests.ts");
const notes = await import("../src/lib/db/notes.ts");
const npcs = await import("../src/lib/db/npcs.ts");
const locations = await import("../src/lib/db/locations.ts");
const chapters = await import("../src/lib/db/chapters.ts");
const { publishPersisted } = await import("../src/lib/events.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { collectExport, sectionCounts } = await import("../src/lib/export/export-collect.ts");
const { renderStoryHtml } = await import("../src/lib/export/html.ts");
const { renderStoryMarkdown } = await import("../src/lib/export/markdown.ts");
const { renderStoryDocx } = await import("../src/lib/export/docx.ts");
const { renderStoryOdt } = await import("../src/lib/export/odt.ts");
const { renderStoryPdf } = await import("../src/lib/export/pdf.ts");
// The book's typefaces from the tree, as the adventure book's suite reads
// them: the server reads them from its own public folder.
const { readFileSync } = await import("node:fs");
const font = (name) => new Uint8Array(readFileSync(new URL(`../public/assets/fonts/book/${name}.ttf`, import.meta.url)));
const bookFonts = { serif: font("book-serif"), bold: font("book-serif-bold"), italic: font("book-serif-italic"), display: font("book-display"), displayBold: font("book-display-bold") };
const { pickSections, EXPORT_SECTION_IDS } = await import("../src/lib/export/export-model.ts");
const { startExportJob, getExportJob, exportJobFile } = await import("../src/lib/export/export-jobs.ts");
const { PDFDocument } = await import("pdf-lib");

// ---- pure rules ----

await test("a session runs to its end, and what is said after it belongs to the next one", () => {
  const spans = logic.sessionSpans([
    { type: "session_ended", number: 1, at: "2026-12-01T23:00:00.000Z", seq: 40 },
    { type: "session_started", number: 2, at: "2026-12-08T19:00:00.000Z", seq: 41 },
    { type: "session_ended", number: 2, at: "2026-12-08T23:00:00.000Z", seq: 90 },
  ]);
  assert.deepEqual(spans.map((span) => [span.number, span.ended, span.fromSeq, span.toSeq]), [[1, true, 1, 40], [2, true, 41, 90], [3, false, 91, null]]);
  assert.equal(logic.sessionAt(spans, "2026-12-01T20:00:00.000Z"), 1);
  assert.equal(logic.sessionAt(spans, "2026-12-08T18:55:00.000Z"), 2, "the talk before a session starts is that session's");
  assert.equal(logic.sessionAt(spans, "2026-12-09T10:00:00.000Z"), 3);
  // An uploaded session names its own number, whenever it was stored.
  assert.equal(logic.sessionOfLine(spans, { createdAt: "2026-12-20T10:00:00.000Z", sessionNumber: 1 }), 1);
});

await test("a search finds every word anywhere, accents and case aside", () => {
  const words = logic.searchWords("  MIRA  cle ");
  assert.ok(logic.lineMatches({ speaker: "Mira", text: "The clé is under the bell." }, words));
  assert.ok(!logic.lineMatches({ speaker: "Brann", text: "The clé is under the bell." }, words));
  assert.ok(logic.lineMatches({ speaker: "x", text: "anything" }, logic.searchWords("")));
});

await test("the GM may remove any line; a player only their own", () => {
  const line = { userId: "u1" };
  assert.ok(logic.mayDeleteLine(line, { userId: "u1", steersStory: false }));
  assert.ok(!logic.mayDeleteLine(line, { userId: "u2", steersStory: false }));
  assert.ok(logic.mayDeleteLine(line, { userId: "u2", steersStory: true }));
  assert.ok(!logic.mayDeleteLine({ userId: "" }, { userId: "", steersStory: false }), "a line nobody owns is the GM's to remove");
});

await test("speaker choices list the characters, then GM, then voices heard, once each", () => {
  assert.deepEqual(logic.speakerChoices({ characters: ["Mira", "Brann"], people: [], heard: ["Speaker", "mira", "GM"], gmLabel: "GM" }), ["Mira", "Brann", "GM", "Speaker"]);
});

await test("the export asks for every section unless it names some", () => {
  assert.deepEqual(pickSections([]), [...EXPORT_SECTION_IDS]);
  assert.deepEqual(pickSections(["transcript", "nonsense", "story"]), ["story", "transcript"]);
});

// ---- a table with secrets, two sessions and a transcript ----

const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const gmUser = world.owner;
const playerA = world.addUser("alice");
const playerB = world.addUser("bram");
const mira = world.addHero({ user: playerA, name: "Mira" });
const brann = world.addHero({ user: playerB, name: "Brann" });
const id = world.campaignId;
const at = (iso) => iso;

// Session 1.
chapters.ensureOpenChapter?.(id);
world.say("dm", "The bell of Saltmere tolls at midnight, though no one rings it.");
world.say("player", "I climb the tower to look.", mira);
transcript.insertTranscriptLines(id, playerA.id, [{ speaker: "Mira", text: "Who rings a bell at midnight?", startedAt: at("2026-12-01T20:00:00.000Z"), clockLabel: "" }]);
transcript.insertTranscriptLines(id, playerB.id, [{ speaker: "Brann", text: "Nobody honest.", startedAt: at("2026-12-01T20:00:05.000Z"), clockLabel: "" }]);
publishPersisted(id, "session_ended", { at: Date.now(), userId: gmUser.id, name: "gm", number: 1 });
// The server stamps lines and events with its own clock; push session 2's
// lines past the end so they land in it.
await new Promise((resolve) => setTimeout(resolve, 15));
publishPersisted(id, "session_started", { at: Date.now(), userId: gmUser.id, name: "gm", number: 2 });
world.say("dm", "In the bell tower you find a rope cut clean.");
transcript.insertTranscriptLines(id, playerA.id, [{ speaker: "Mira", text: "The rope was cut with a silver blade.", startedAt: at("2026-12-08T20:00:00.000Z"), clockLabel: "" }]);

const SECRET_FACT = "The harbourmaster rings the bell to signal smugglers.";
const SECRET_LORE = "The bell was cast from a drowned god's crown.";
facts.insertFact({ campaignId: id, category: "world", subject: "The bell", fact: "It tolls at midnight.", source: "manual" });
facts.insertFact({ campaignId: id, category: "world", subject: "The harbourmaster", fact: SECRET_FACT, knownBy: "dm", source: "manual" });
facts.insertFact({ campaignId: id, category: "party", subject: "Mira", fact: "Mira saw a shadow on the stair.", knownBy: [mira.id], source: "manual" });
lore.insertLoreEntry({ campaignId: id, category: "history", title: "The Saltmere Bell", body: `Cast a century ago.\n:::secret\n${SECRET_LORE}\n:::\nIt hangs in the sea tower.`, tags: [] });
lore.insertLoreEntry({ campaignId: id, category: "history", title: "The Smugglers' Code", body: "Three tolls mean the coast is clear.", tags: [], visibility: "dm" });
quests.insertQuest({ campaignId: id, title: "Find who rings the bell", visibility: "party", objectives: [{ id: "o1", text: "Climb the tower", done: true }] });
quests.insertQuest({ campaignId: id, title: "Unmask the harbourmaster", visibility: "dm" });
notes.insertNote({ campaignId: id, characterId: null, authorUserId: playerA.id, visibility: "public", status: "active", title: "Bell times", body: "Midnight, every night.", seq: 1 });
notes.insertNote({ campaignId: id, characterId: null, authorUserId: playerB.id, visibility: "private", status: "active", title: "Brann's suspicion", body: "I think Mira is lying.", seq: 2 });
notes.insertNote({ campaignId: id, characterId: null, authorUserId: gmUser.id, authorKind: "dm", visibility: "private", status: "active", title: "Prep", body: "The smugglers arrive in session 4.", seq: 3 });
const met = npcs.upsertNpc({ campaignId: id, name: "Old Tamsin", role: "bell-keeper" });
npcs.markNpcMet(met.id);
npcs.upsertNpc({ campaignId: id, name: "Harbourmaster Quell", role: "smuggler" });
locations.upsertCurrentLocation({ campaignId: id, name: "Saltmere", layoutDescription: "A grey harbour town." });
locations.insertKnownLocation({ campaignId: id, name: "The Drowned Vault", layoutDescription: "Under the harbour." });

const spans = transcript.campaignSessionSpans(id);
const reader = (user, over = {}) => ({ userId: user.id, steersStory: false, gmCopy: false, storytellerSecrets: false, fullMap: false, ...over });
const gmReader = reader(gmUser, { steersStory: true, gmCopy: true, storytellerSecrets: true, fullMap: true });
const everything = [...EXPORT_SECTION_IDS];

await test("the transcript is placed in the session it was said in", () => {
  assert.equal(spans.length, 2);
  const lines = transcript.listAllTranscriptLines(id);
  const bySession = logic.summarizeSessions(spans, lines);
  assert.deepEqual(bySession.map((session) => [session.number, session.lines]), [[2, 1], [1, 2]]);
});

await test("a player's copy holds nothing the GM keeps from them", async () => {
  const doc = await collectExport({ campaignId: id, reader: reader(playerB), scope: { kind: "campaign" }, sections: everything });
  const html = renderStoryHtml(doc);
  for (const secret of [SECRET_FACT, SECRET_LORE, "Smugglers' Code", "Unmask the harbourmaster", "Harbourmaster Quell", "The Drowned Vault", "arrive in session 4", "Mira saw a shadow"]) {
    assert.ok(!html.includes(secret.replace(/'/g, "&apos;")) && !html.includes(secret), `leaked: ${secret}`);
  }
  // What they may read is there: the party's fact, the lore without its
  // secret, the party quest, the public note and their own private one, who
  // they met, where they are, and what was said aloud.
  for (const shown of ["It tolls at midnight.", "Cast a century ago.", "Find who rings the bell", "Bell times", "Brann&apos;s suspicion", "Old Tamsin", "Saltmere", "Nobody honest.", "rope was cut"]) {
    assert.ok(html.includes(shown), `missing: ${shown}`);
  }
  assert.equal(doc.copy, "player");
  assert.ok(!html.includes('<p class="gm-copy">'));
});

await test("another player's private note is in nobody else's copy, the GM's included", async () => {
  const forA = renderStoryMarkdown(await collectExport({ campaignId: id, reader: reader(playerA), scope: { kind: "campaign" }, sections: ["notes", "facts"] }));
  assert.ok(!forA.includes("Mira is lying"));
  assert.ok(forA.includes("Mira saw a shadow"), "what only your character knows is in your copy");
  const forGm = renderStoryMarkdown(await collectExport({ campaignId: id, reader: gmReader, scope: { kind: "campaign" }, sections: ["notes"] }));
  assert.ok(!forGm.includes("Mira is lying"));
  assert.ok(forGm.includes("arrive in session 4"), "the GM's own prep is in the GM's copy");
});

await test("the GM's copy holds the secrets and marks each one", async () => {
  const doc = await collectExport({ campaignId: id, reader: gmReader, scope: { kind: "campaign" }, sections: everything });
  const md = renderStoryMarkdown(doc);
  assert.equal(doc.copy, "gm");
  assert.ok(md.includes("GM copy"));
  assert.ok(md.toLowerCase().includes(`\\[secret\\] the harbourmaster: ${SECRET_FACT}`.toLowerCase()));
  assert.ok(md.includes(SECRET_LORE));
  assert.ok(md.includes("Unmask the harbourmaster"));
  assert.ok(md.includes("Harbourmaster Quell") && md.includes("The party has not met them"));
  assert.ok(md.includes("The Drowned Vault") && md.includes("The party has not been here"));
  assert.ok(/Unmask the harbourmaster \*\(Secret\)\*/.test(md));
});

await test("a reader who does not steer the story never gets the GM's copy, even if asked", async () => {
  const doc = await collectExport({ campaignId: id, reader: reader(playerA, { gmCopy: true }), scope: { kind: "campaign" }, sections: ["facts"] });
  assert.equal(doc.copy, "player");
  assert.ok(!renderStoryMarkdown(doc).includes(SECRET_FACT));
});

await test("one session's export holds that session's story and talk only", async () => {
  const scope = { kind: "session", span: spans[0] };
  const md = renderStoryMarkdown(await collectExport({ campaignId: id, reader: reader(playerA), scope, sections: ["chronicle", "transcript"] }));
  assert.ok(md.includes("bell of Saltmere tolls"));
  assert.ok(!md.includes("rope cut clean"), "session 2's narration is not in session 1");
  assert.ok(md.includes("Who rings a bell at midnight"));
  assert.ok(!md.includes("silver blade"));
  const two = await collectExport({ campaignId: id, reader: reader(playerA), scope: { kind: "session", span: spans[1] }, sections: ["transcript"] });
  assert.equal(two.scopeLabel, "Session 2");
});

await test("the checklist counts what each section holds for this reader, the recaps row included before any recap is written", () => {
  const player = sectionCounts({ campaignId: id, reader: reader(playerB), scope: { kind: "campaign" } });
  const gm = sectionCounts({ campaignId: id, reader: gmReader, scope: { kind: "campaign" } });
  const count = (list, key) => list.find((entry) => entry.id === key)?.count;
  assert.equal(count(player, "recaps"), 0, "offered, with nothing in it yet");
  assert.equal(count(player, "quests"), 1);
  assert.equal(count(gm, "quests"), 2);
  assert.equal(count(player, "transcript"), 2, "two sessions with talk");
  assert.ok(player.every((entry) => entry.title && entry.hint));
});

// ---- the session recaps and the Codex in the export ----

const recapStore = await import("../src/lib/db/session-recaps.ts");
const { setCodexMark } = await import("../src/lib/db/codex.ts");
const { forgetCodexScan } = await import("../src/lib/codex/codex.ts");
const { recapItems, codexItems } = await import("../src/lib/export/export-sections-logic.ts");
const RECAP_GM_SECRET = "The harbourmaster cut the rope himself.";
const MIRA_DEED = "Mira climbed the sea tower alone.";
const BRANN_DEED = "Brann pocketed a silver blade.";

function writeRecap() {
  const span = spans.find((entry) => entry.number === 1);
  recapStore.upsertRecapJob({ campaignId: id, number: 1, fromSeq: span.fromSeq, toSeq: span.toSeq ?? span.fromSeq, startedAt: "2026-12-01T19:00:00.000Z", endedAt: "2026-12-01T22:00:00.000Z", boot: "test" });
  recapStore.saveRecapText(id, 1, {
    party: { leftOff: "The bell rope hangs cut and the tower is dark.", inShort: ["The bell tolled with no ringer."], story: ["At midnight the bell of Saltmere tolled.", "The party climbed to look."] },
    gm: { secrets: [RECAP_GM_SECRET], arcs: ["The smugglers' landing: the boats gather"], quests: ["Unmask the harbourmaster"] },
    source: "record",
    attendees: [
      { userId: playerA.id, name: "alice", characterId: mira.id, characterName: "Mira" },
      { userId: playerB.id, name: "bram", characterId: brann.id, characterName: "Brann" },
    ],
  });
  recapStore.saveSeat({ campaignId: id, number: 1, userId: playerA.id, characterId: mira.id, characterName: "Mira", seat: { did: [MIRA_DEED, "This session: 9 damage, 1 foe down"], rest: [] }, read: false });
  recapStore.saveSeat({ campaignId: id, number: 1, userId: playerB.id, characterId: brann.id, characterName: "Brann", seat: { did: [BRANN_DEED], rest: [] }, read: false });
}

await test("a recap reads as one session: when, who, in short, what you did, where the party left off, the full story; the GM's track only in the GM's copy", () => {
  const session = {
    number: 2,
    playedAt: "2026-12-08T19:00:00.000Z",
    attendees: ["Mira"],
    party: { leftOff: "At the gate.", inShort: ["A gate."], story: ["One.", "Two."] },
    mine: { characterName: "Mira", did: ["Picked the lock.", "This session: 4 damage"] },
    gm: null,
  };
  const t = (key, vars = {}) => key.replace(/\{(\w+)\}/g, (_, name) => String(vars[name]));
  const [first, second] = recapItems(t, [session, { ...session, number: 1, mine: null }], "en");
  assert.equal(first.heading, "Session 1", "oldest first");
  assert.equal(second.heading, "Session 2");
  assert.match(second.meta, /2026/);
  assert.match(second.meta, /With Mira/);
  assert.deepEqual(second.bullets, ["A gate."]);
  assert.equal(second.body, "What Mira did\n• Picked the lock.\n• This session: 4 damage\n\nWhere we left off\nAt the gate.\n\nThe full story\nOne.\n\nTwo.");
  const gm = recapItems(t, [{ ...session, mine: null, gm: { secrets: ["S"], arcs: ["A"], quests: ["Q"] } }], "en")[0];
  assert.match(gm.body, /\[Secret\] For the GM\n• S\n• World arc: A\n• Quest kept from the party: Q$/);
});

await test("a player's export holds the session's recap and their own seat's, never another seat's or the GM's track; the GM's holds the track", async () => {
  writeRecap();
  const forA = renderStoryMarkdown(await collectExport({ campaignId: id, reader: reader(playerA), scope: { kind: "campaign" }, sections: everything }));
  for (const shown of ["Session recaps", "The bell rope hangs cut", "The bell tolled with no ringer", "At midnight the bell of Saltmere tolled", "Mira climbed the sea tower alone", "This session: 9 damage, 1 foe down", "With Mira, Brann"]) {
    assert.ok(forA.includes(shown), `missing: ${shown}`);
  }
  for (const leaked of [RECAP_GM_SECRET, BRANN_DEED, "smugglers' landing", "For the GM", "Unmask the harbourmaster"]) {
    assert.ok(!forA.includes(leaked), `leaked: ${leaked}`);
  }
  const forB = renderStoryHtml(await collectExport({ campaignId: id, reader: reader(playerB), scope: { kind: "campaign" }, sections: ["recaps"] }));
  assert.ok(forB.includes(BRANN_DEED) && !forB.includes(MIRA_DEED) && !forB.includes("9 damage"));
  // The lead of an AI table steers the story but asked for a player's copy.
  const lead = renderStoryMarkdown(await collectExport({ campaignId: id, reader: reader(gmUser, { steersStory: true }), scope: { kind: "campaign" }, sections: ["recaps"] }));
  assert.ok(!lead.includes(RECAP_GM_SECRET));
  const gm = renderStoryMarkdown(await collectExport({ campaignId: id, reader: gmReader, scope: { kind: "campaign" }, sections: ["recaps"] }));
  assert.ok(gm.includes(RECAP_GM_SECRET) && gm.includes("For the GM") && gm.includes("World arc: The smugglers"));
  assert.ok(!gm.includes(MIRA_DEED) && !gm.includes(BRANN_DEED), "a seat's own recap stays with its player");
  // The checklist offers the row with the sessions it holds.
  const count = sectionCounts({ campaignId: id, reader: reader(playerA), scope: { kind: "campaign" } }).find((entry) => entry.id === "recaps").count;
  assert.equal(count, 1);
  // One session's export holds that session's recap; the next, none yet.
  const one = renderStoryMarkdown(await collectExport({ campaignId: id, reader: reader(playerA), scope: { kind: "session", span: spans[0] }, sections: ["recaps"] }));
  assert.ok(one.includes("The bell rope hangs cut"));
  const two = await collectExport({ campaignId: id, reader: reader(playerA), scope: { kind: "session", span: spans[1] }, sections: ["recaps"] });
  assert.equal(two.sections.length, 0, "a session with no recap is skipped cleanly");
});

await test("people and places are the reader's Codex: an entry the GM hid is in no player's copy, and the GM's copy marks it", async () => {
  const keeper = npcs.upsertNpc({ campaignId: id, name: "Widow Pell", trait: "Counts the smugglers' boats by lamplight." });
  npcs.markNpcMet(keeper.id);
  world.say("dm", "Widow Pell lights the harbour lamps and says nothing.");
  forgetCodexScan(id);
  const before = renderStoryMarkdown(await collectExport({ campaignId: id, reader: reader(playerA), scope: { kind: "campaign" }, sections: ["people"] }));
  assert.ok(before.includes("Widow Pell"));
  assert.ok(before.includes("Last seen: Session 2"), "when the Codex last saw her");
  assert.ok(!before.includes("Counts the smugglers"), "what only the GM reads of her stays out of a player's copy");
  setCodexMark(id, "person", keeper.id, { hidden: true });
  const after = renderStoryMarkdown(await collectExport({ campaignId: id, reader: reader(playerA), scope: { kind: "campaign" }, sections: ["people"] }));
  assert.ok(!after.includes("Widow Pell"), "hidden from the players' Codex, hidden from their export");
  const gm = renderStoryMarkdown(await collectExport({ campaignId: id, reader: gmReader, scope: { kind: "campaign" }, sections: ["people"] }));
  assert.match(gm, /Widow Pell \*\(Secret\)\*/);
  assert.ok(gm.includes("Hidden from players") && gm.includes("Counts the smugglers"));
  // The section keeps its id, so a saved checklist still names it.
  const counts = sectionCounts({ campaignId: id, reader: reader(playerA), scope: { kind: "campaign" } });
  assert.ok(counts.some((entry) => entry.id === "people" && entry.count >= 2));
  // Only what the reader's Codex says: the pure builder never adds a GM line to a player's item.
  const t = (key, vars = {}) => key.replace(/\{(\w+)\}/g, (_, name) => String(vars[name]));
  const tp = (one, many, vars) => t(vars.count === 1 ? one : many, vars);
  const entry = { kind: "person", name: "X", subtitle: "", seen: null, lastPlace: "", facts: [{ text: "F", secret: true }], lore: [], places: [], people: [], gm: { trait: "T", whereabouts: "W" } };
  const [, playerItem] = codexItems(t, tp, { entries: [entry], unit: "session", gmCopy: false });
  assert.deepEqual(playerItem.bullets, ["F"]);
  assert.equal(playerItem.body, undefined);
  assert.equal(playerItem.secret, false);
});

await test("every format writes a file with the credit, and Markdown keeps the table's words from turning into markup", async () => {
  const doc = await collectExport({ campaignId: id, reader: reader(playerA), scope: { kind: "campaign" }, sections: everything });
  const md = renderStoryMarkdown(doc);
  assert.ok(md.startsWith("# "));
  assert.ok(md.includes("[Open Game Master]("));
  assert.ok(!/^#{1,6} The rope/m.test(md));
  const docx = await JSZip.loadAsync(await renderStoryDocx(doc));
  assert.ok((await docx.file("word/document.xml").async("string")).includes("Old Tamsin"));
  const odt = await JSZip.loadAsync(await renderStoryOdt(doc));
  assert.ok((await odt.file("content.xml").async("string")).includes("Nobody honest."));
  const pdf = await renderStoryPdf(doc, { fonts: bookFonts });
  const reread = await PDFDocument.load(pdf.bytes);
  assert.ok(reread.getPageCount() >= 3, "a title page and its sections");
  assert.equal(pdf.missingLetters, false);
});

await test("an export runs as a job that ends with the file and a name that says what it is", async () => {
  const job = startExportJob({ campaignId: id, reader: gmReader, scope: { kind: "session", span: spans[0] }, sections: everything }, "md");
  for (let tries = 0; tries < 200 && getExportJob(job.id, gmUser.id, id).state === "running"; tries += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  const file = exportJobFile(getExportJob(job.id, gmUser.id, id));
  assert.ok(file, getExportJob(job.id, gmUser.id, id).error);
  assert.match(file.filename, /session_1-gm\.md$/);
  assert.equal(getExportJob(job.id, playerA.id, id), null, "another reader cannot fetch it");
});

// ---- the routes ----

async function call(method, name, user, { body, query = "", lineId } = {}) {
  world.signIn(user);
  const mod = await world.route(name);
  const response = await mod[method](
    new Request(`http://test/x${query}`, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }),
    { params: Promise.resolve({ campaignId: id, ...(lineId ? { lineId } : {}) }) },
  );
  return { status: response.status, json: await response.json() };
}

await test("every member reads the transcript, a session at a time, and a search spans them all", async () => {
  const page = await call("GET", "campaigns/[campaignId]/transcript", playerB);
  assert.equal(page.status, 200);
  assert.equal(page.json.session, 2, "the newest session opens first");
  assert.deepEqual(page.json.sessions.map((session) => session.number), [2, 1]);
  assert.equal(page.json.canEdit, false);
  assert.deepEqual(page.json.speakerChoices, []);
  const one = await call("GET", "campaigns/[campaignId]/transcript", playerB, { query: "?session=1" });
  assert.deepEqual(one.json.lines.map((line) => [line.speaker, line.removable]), [["Mira", false], ["Brann", true]]);
  const found = await call("GET", "campaigns/[campaignId]/transcript", playerB, { query: "?q=silver" });
  assert.equal(found.json.search.lines.length, 1);
  assert.equal(found.json.search.lines[0].session, 2);
});

await test("a player removes their own line and is refused another's; the GM corrects the speaker and the words", async () => {
  const lines = transcript.listAllTranscriptLines(id);
  const mine = lines.find((line) => line.speaker === "Brann");
  const hers = lines.find((line) => line.text.startsWith("Who rings"));
  assert.equal((await call("DELETE", "campaigns/[campaignId]/transcript/[lineId]", playerB, { lineId: hers.id })).status, 403);
  assert.equal((await call("PATCH", "campaigns/[campaignId]/transcript/[lineId]", playerB, { lineId: hers.id, body: { text: "x" } })).status, 403);
  assert.equal((await call("DELETE", "campaigns/[campaignId]/transcript/[lineId]", playerB, { lineId: mine.id })).status, 200);
  assert.equal(transcript.getTranscriptLine(id, mine.id), null);
  const fixed = await call("PATCH", "campaigns/[campaignId]/transcript/[lineId]", gmUser, { lineId: hers.id, body: { speaker: "Brann", text: "Who rings a bell at midnight, then?" } });
  assert.equal(fixed.status, 200);
  const after = transcript.getTranscriptLine(id, hers.id);
  assert.equal(after.speaker, "Brann");
  assert.equal(after.userId, playerB.id, "the line is now Brann's player's to remove");
  assert.ok(after.editedAt);
  assert.equal((await call("PATCH", "campaigns/[campaignId]/transcript/[lineId]", gmUser, { lineId: hers.id, body: { text: "   " } })).status, 400);
});

await test("the GM renames a speaker across a session in one go", async () => {
  transcript.insertTranscriptLines(id, gmUser.id, [
    { speaker: "Speaker", text: "Line one.", startedAt: "2026-12-08T21:00:00.000Z", clockLabel: "" },
    { speaker: "Speaker", text: "Line two.", startedAt: "2026-12-08T21:00:10.000Z", clockLabel: "" },
  ], { session: 2 });
  assert.equal((await call("POST", "campaigns/[campaignId]/transcript/speakers", playerA, { body: { session: 2, from: "Speaker", to: "Mira" } })).status, 403);
  const renamed = await call("POST", "campaigns/[campaignId]/transcript/speakers", gmUser, { body: { session: 2, from: "Speaker", to: "Mira" } });
  assert.equal(renamed.json.changed, 2);
  assert.ok(transcript.listAllTranscriptLines(id).filter((line) => line.text.startsWith("Line ")).every((line) => line.speaker === "Mira" && line.userId === playerA.id));
});

await test("the story around a line is the chronicle told just before and after it", async () => {
  const line = transcript.listAllTranscriptLines(id).find((entry) => entry.text.includes("silver blade"));
  const story = await call("GET", "campaigns/[campaignId]/transcript/story", playerB, { query: `?line=${line.id}` });
  assert.equal(story.status, 200);
  assert.ok(story.json.before.some((message) => message.text.includes("rope cut clean")));
});

await test("the export job route refuses a player the GM's copy and starts their own", async () => {
  assert.equal((await call("POST", "campaigns/[campaignId]/export/jobs", playerA, { body: { format: "html", copy: "gm" } })).status, 403);
  const started = await call("POST", "campaigns/[campaignId]/export/jobs", playerA, { body: { format: "html", sections: ["quests"] } });
  assert.equal(started.status, 202);
  assert.equal(started.json.job.state, "running");
  assert.equal((await call("POST", "campaigns/[campaignId]/export/jobs", playerA, { body: { format: "exe" } })).status, 400);
  const sections = await call("GET", "campaigns/[campaignId]/export/sections", playerA);
  assert.equal(sections.json.canGmCopy, false);
  assert.deepEqual(sections.json.sessions.map((session) => session.number), [1, 2]);
});

getDatabase();
finish();
