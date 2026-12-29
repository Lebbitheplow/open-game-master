// A long text through the forge (src/lib/worldforge/forge-reading.ts, the
// model calls in src/lib/dm/world-ai.ts), against a stand-in model. The forge
// took 20,000 characters and one call, so the rest of a long talk about the
// world was cut off without a word, and what the notes said about an entry
// the world already had was thrown away. Now the text is read whole, a part
// at a time, each part told what the ones before it found; and news of an
// entry the world has is a note, with the line that says it, put after the
// entry's own words when the game master ticks it.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-forge-long-notes");
const { FORGE_APPLY, FORGE_LIST_FULL, NO_LIST, addToList, forgeParts, foundSoFar, newThings, partsLeft } = await import("../src/lib/worldforge/forge-reading.ts");
const { CHUNK_CHARS, chunkLines } = await import("../src/lib/worldforge/session-proposals-logic.ts");
const { forgeReport } = await import("../src/lib/worldforge/forge.ts");
const { importWorldForge } = await import("../src/lib/db/world-forge-io.ts");
const { updateWorldEntity, worldView } = await import("../src/lib/db/world-forge.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { updateStorySettings } = await import("../src/lib/db/campaigns.ts");
const { createUser } = await import("../src/lib/db/users.ts");
const { SERVER_FEATURES } = await import("../src/lib/capabilities.ts");

const requests = [];
// What the stand-in answers next, in order; the last one repeats.
let replies = [];
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    if (req.method !== "POST") {
      res.writeHead(404).end();
      return;
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    requests.push(body.messages);
    const next = replies.length > 1 ? replies.shift() : replies[0];
    const content = typeof next === "string" ? next : JSON.stringify(next);
    if (body.stream) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content }, finish_reason: null }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
      res.end("data: [DONE]\n\n");
    } else {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }] }));
    }
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

const world = await openWorld();
const admin = createUser(`reader${Date.now().toString(36)}`, "x", { isAdmin: true });
const workshop = createWorkshop(admin.id, { title: "The Saltmarch" });
importWorldForge(workshop.id, { id: admin.id, isAdmin: true }, JSON.parse(fs.readFileSync(new URL("./fixtures/worldforge-saltmarch.json", import.meta.url), "utf8")));
updateStorySettings(workshop.id, { textProvider: "custom", customBaseUrl: `http://127.0.0.1:${server.address().port}/v1`, customModel: "fake", utilityModel: "" });
const aiRoute = await world.route("campaigns/[campaignId]/world/ai");
const post = async (body) => {
  world.signIn({ id: admin.id });
  const response = await aiRoute.POST(new Request("http://test/", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ campaignId: workshop.id }) });
  return { status: response.status, json: await response.json() };
};
const entity = (name) => worldView(workshop.id).entities.find((entry) => entry.name === name);
const loreEntry = () => worldView(workshop.id).entities.find((entry) => entry.shelf === "lore");
const row = (over) => ({ key: "new:0", name: "A", typeId: "t_other", summary: "", aliases: [], hiddenTruth: "", existing: "", ...over });

await test("A long text is read whole: every word is in one part, in order, and no part is over the size.", () => {
  const talk = Array.from({ length: 900 }, (_, at) => `Speaker ${at % 2}: line ${at} says a thing about the marsh.`).join("\n");
  assert.ok(talk.length > 40_000);
  const parts = forgeParts(talk);
  assert.ok(parts.length > 5, `${parts.length} parts`);
  assert.ok(parts.every((part) => part.length <= CHUNK_CHARS));
  assert.deepEqual(parts.join("\n").split(/\s+/), talk.split(/\s+/));
  assert.equal(partsLeft(parts, 0).replace(/\s+/g, " "), talk.replace(/\s+/g, " "));
  assert.equal(partsLeft(parts, parts.length), "");
  assert.deepEqual(forgeParts("Ivo keeps the wall.\r\n\r\nMira sails."), ["Ivo keeps the wall.\n\nMira sails."], "a short text is one part, as written");
  assert.deepEqual(forgeParts(" \n \n"), []);
});

await test("A talk with no full stop in it is cut between words, never inside a name.", () => {
  const spoken = "then Gullhaven sent the Tallow Crew out past the wall again ".repeat(400).trim();
  const parts = forgeParts(spoken);
  assert.ok(parts.length > 2);
  const known = new Set(spoken.split(" "));
  for (const part of parts) for (const word of part.split(" ")) assert.ok(known.has(word), `a word was cut: ${word}`);
  assert.equal(parts.join(" "), spoken);
  assert.ok(parts.slice(0, -1).every((part) => part.length > CHUNK_CHARS * 0.9), "a part stops half way for want of a full stop");
  // One word longer than a part still ends.
  assert.equal(chunkLines([{ seq: 0, who: "", text: "x".repeat(2_500) }], 1_000).flat().map((line) => line.text).join("").length, 2_500);
});

await test("A later part adds to the list: new things get rows, more on a thing found before goes onto its row, and the author's own choices stay.", () => {
  let list = addToList(NO_LIST, {
    entities: [row({ key: "new:0", name: "The Tallow Crew", summary: "Smugglers." }), row({ key: "new:1", name: "Gullhaven", existing: "location:1" })],
    links: [{ from: "new:0", to: "location:1", label: "located in" }],
    notes: [{ key: "", ref: "location:1", name: "Gullhaven", text: "It floods in spring.", secret: false, quote: "q" }],
  });
  assert.deepEqual(list.rows.map((entry) => entry.keep), [true, false], "an entry the world has is shown, not ticked");
  list = { ...list, rows: list.rows.map((entry, at) => (at ? entry : { ...entry, name: "The Tallow Company", keep: false })) };
  assert.deepEqual(foundSoFar(list), [{ key: "new:0", name: "The Tallow Company", aliases: ["The Tallow Crew"] }], "a renamed row is not found again by the name the text gives it");
  list = addToList(list, {
    entities: [row({ key: "new:2", name: "Captain Orla" }), row({ key: "new:3", name: "The Tallow Crew", summary: "They sail at night.", hiddenTruth: "Orla sold them.", existing: "new:0" }), row({ key: "new:4", name: "Gullhaven", existing: "location:1" })],
    links: [{ from: "new:0", to: "location:1", label: "located in" }, { from: "new:2", to: "new:0", label: "rules" }],
    notes: [
      { key: "", ref: "new:0", name: "The Tallow Crew", text: "Tallow hides the salt.", secret: false, quote: "q" },
      { key: "", ref: "new:0", name: "The Tallow Crew", text: "The reeve is one of them.", secret: true, quote: "q" },
      { key: "", ref: "new:0", name: "The Tallow Crew", text: "smugglers.", secret: false, quote: "q" },
      { key: "", ref: "location:1", name: "Gullhaven", text: "It floods in spring.", secret: false, quote: "q" },
    ],
  });
  assert.deepEqual(list.rows.map((entry) => entry.name), ["The Tallow Company", "Gullhaven", "Captain Orla"]);
  assert.equal(list.rows[0].keep, false, "an unticked row was ticked again");
  assert.equal(list.rows[0].summary, "Smugglers. They sail at night. Tallow hides the salt.");
  assert.equal(list.rows[0].hiddenTruth, "Orla sold them. The reeve is one of them.");
  assert.equal(list.links.length, 2);
  assert.equal(list.notes.length, 1, "one note twice");
  assert.equal(newThings(list), 3);
  assert.ok(FORGE_APPLY.entities >= FORGE_LIST_FULL - 1 + 60 && FORGE_APPLY.notes >= FORGE_LIST_FULL - 1 + 60, "a full list and one more part is more than an apply takes");
});

await test("A part is told what the world says of the entries it names and what earlier parts found; its new rows, links and notes come back under keys of their own.", async () => {
  const before = JSON.stringify(worldView(workshop.id));
  replies = [
    {
      entities: [{ name: "Captain Orla", type: "Character", summary: "She leads the crew." }],
      links: [{ from: "Captain Orla", to: "The Tallow Crew", label: "rules" }],
      notes: [
        { entry: "Ivo Brannock", note: "He takes a tenth of the salt.", secret: true, quote: "Ivo Brannock takes a tenth of the salt" },
        { entry: "The Tallow Crew", note: "They winter in the caves.", secret: false, quote: "" },
        { entry: "Mira Fenn", note: "She is a queen.", secret: false, quote: "Mira is a queen of the sea" },
        { entry: "Nobody At All", note: "Not in the world.", quote: "Captain Orla came back" },
      ],
    },
  ];
  const text = "Captain Orla came back.\nIvo Brannock takes a tenth of the salt, and nobody knows. The Tallow Crew winters in the caves.";
  const { status, json } = await post({ tool: "forge", text, reading: { found: [{ key: "new:4", name: "The Tallow Crew", aliases: [] }], from: 5 } });
  assert.equal(status, 200, JSON.stringify(json));
  const [system, user] = requests.at(-1);
  assert.match(system.content, /"notes":\[\{"entry":"","note":"","secret":false,"quote":""\}\]/);
  assert.match(system.content, /one part of a longer text/);
  assert.match(user.content, /The world already has: Ivo Brannock, /, "the entry this part names is not first");
  assert.match(user.content, /What the world already says of the entries named here:\nIvo Brannock \(Character\):/);
  assert.match(user.content, /Listed from earlier parts: The Tallow Crew\./);
  assert.deepEqual(json.preview.entities.map((entry) => [entry.key, entry.name, entry.quote]), [["new:5", "Captain Orla", "Captain Orla came back."]]);
  assert.deepEqual(json.preview.links, [{ from: "new:5", to: "new:4", label: "rules" }]);
  assert.deepEqual(
    json.preview.notes.map((note) => [note.ref, note.text, note.secret, note.quote]),
    [
      [entity("Ivo Brannock").ref, "He takes a tenth of the salt.", true, "Ivo Brannock takes a tenth of the salt, and nobody knows."],
      ["new:4", "They winter in the caves.", false, "The Tallow Crew winters in the caves."],
    ],
    "a note the text does not show, or about nobody, was offered",
  );
  assert.equal(JSON.stringify(worldView(workshop.id)), before, "reading wrote to the world");
});

await test("A part with nothing in it is an answer; a reply that is no list is asked for once more, then said.", async () => {
  const reading = { found: [], from: 0 };
  replies = [{ entities: [], links: [] }];
  const empty = await post({ tool: "forge", text: "Hello. Can you hear me?", reading });
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.json.preview, { entities: [], links: [], notes: [] });
  let asked = requests.length;
  replies = ["Sorry, let me think.", { entities: [{ name: "The Drowned Bell", type: "Location" }], links: [] }];
  const second = await post({ tool: "forge", text: "The Drowned Bell rings.", reading });
  assert.equal(second.json.preview.entities[0].name, "The Drowned Bell");
  assert.equal(requests.length, asked + 2);
  asked = requests.length;
  replies = ["Sorry, let me think."];
  const never = await post({ tool: "forge", text: "The Drowned Bell rings.", reading });
  assert.equal(never.status, 502, "a part the model never listed was passed over in silence");
  assert.ok(never.json.error);
  assert.equal(requests.length, asked + 2);
});

await test("An app from before this asks as it did and gets the list it knows.", async () => {
  assert.equal(SERVER_FEATURES.forgeReading, true);
  replies = [{ entities: [{ name: "Captain Orla", type: "Character" }], links: [] }];
  const { json } = await post({ tool: "forge", text: "Captain Orla came back." });
  assert.equal("notes" in json.preview, false);
  assert.doesNotMatch(requests.at(-1)[0].content, /"notes"/);
  replies = [{ entities: [], links: [] }];
  assert.equal((await post({ tool: "forge", text: "Hello." })).status, 502);
});

await test("An interview gives notes too, quoted from the answers and never from a question.", async () => {
  replies = [{ entities: [], links: [], notes: [{ entry: "Ivo Brannock", note: "He is tired of it.", quote: "Ivo Brannock is a secret king" }] }];
  const turns = [
    { role: "asks", text: "Perhaps Ivo Brannock is a secret king?" },
    { role: "answers", text: "No. Ivo Brannock is only tired of it." },
  ];
  const { json } = await post({ tool: "forge_interview", turns, reading: { found: [], from: 0 } });
  assert.deepEqual(json.preview.notes.map((note) => note.quote), ["Ivo Brannock is only tired of it."]);
});

await test("A ticked note goes after the entry's own words, a secret one after its hidden truth, and one with no room or no entry is named.", async () => {
  const ivo = entity("Ivo Brannock");
  const lore = loreEntry();
  const full = entity("Mira Fenn");
  updateWorldEntity(workshop.id, full.ref, { article: "w".repeat(19_990) });
  const { status, json } = await post({
    tool: "apply",
    entities: [],
    links: [],
    notes: [
      { ref: ivo.ref, name: ivo.name, text: "He drinks alone.", secret: false },
      { ref: ivo.ref, name: ivo.name, text: "He takes a tenth.", secret: true },
      { ref: lore.ref, name: lore.name, text: "It rang again last night.", secret: false },
      { ref: full.ref, name: full.name, text: "There is no room for this.", secret: false },
      { ref: "npc:gone", name: "Old Tam", text: "He is dead.", secret: false },
    ],
  });
  assert.equal(status, 200, JSON.stringify(json));
  assert.equal(json.notes, 3);
  const now = entity("Ivo Brannock");
  assert.equal(now.entry.article, [ivo.entry.article.trim(), "He drinks alone."].filter(Boolean).join("\n\n"));
  assert.equal(now.entry.hiddenTruth, `${ivo.entry.hiddenTruth.trim()}\n\nHe takes a tenth.`);
  assert.ok(ivo.entry.hiddenTruth, "the fixture's Ivo has a hidden truth to keep");
  assert.equal(loreEntry().text, `${lore.text.trim()}\n\nIt rang again last night.`);
  assert.equal(entity("Mira Fenn").entry.article.length, 19_990, "a note cut the entry short");
  const report = forgeReport(json);
  assert.equal(report.partial, true);
  assert.deepEqual(report.lines.map((line) => line.text), ["Added 3 notes.", "Notes not added: Mira Fenn (its text has no room left); Old Tam (it is no longer in the world)."]);
  assert.equal(forgeReport({ created: 2, links: 1, notes: 1, stubs: 0, skipped: [], made: [], failed: [], linksLeft: [], stubsLeft: [] }).lines[0].text, "Added 2 entries, 1 link and 1 note.");
});

await test("A row whose name was emptied is still told to the next part, by the name the text gave it.", async () => {
  const list = addToList(NO_LIST, { entities: [{ key: "new:0", name: "Captain Orla", typeId: "character", summary: "", aliases: ["Orla"], hiddenTruth: "", existing: "" }], links: [], notes: [] });
  const emptied = { ...list, rows: list.rows.map((row) => ({ ...row, name: "  " })) };
  assert.deepEqual(foundSoFar(emptied), [{ key: "new:0", name: "Captain Orla", aliases: ["Orla"] }]);
  replies = [{ entities: [], links: [] }];
  const { status, json } = await post({ tool: "forge", text: "Orla is back.", reading: { found: foundSoFar(emptied), from: 1 } });
  assert.equal(status, 200, JSON.stringify(json));
});

server.close();
world.close();
finish();
