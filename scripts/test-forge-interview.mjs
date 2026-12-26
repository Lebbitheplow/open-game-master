// The forge's interview (src/lib/worldforge/interview.ts, the model calls in
// src/lib/dm/world-ai.ts), against a stand-in model. A game master with an
// idea and no notes is asked one question at a time; the interviewer is told
// what the world already has, with the entries the talk has named in full,
// and writes nothing. The forge then reads the talk as it reads notes, told
// that only the answers are the world, into the same coerced preview. A talk
// stops taking answers while the forge can still read the whole of it.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-forge-interview");
const { INTERVIEW_CHARS, INTERVIEW_TURN_MAX, INTERVIEW_TURNS, INTERVIEW_STYLES, INTERVIEW_STYLE_MAX, hasAnswer, interviewMessages, styleWords, interviewFull, interviewLength, interviewNotes, readQuestion, tidyTurns } = await import("../src/lib/worldforge/interview.ts");
const { forgeMessages } = await import("../src/lib/worldforge/forge.ts");
const { forgeFromInterview, forgeFromNotes, interviewQuestion } = await import("../src/lib/dm/world-ai.ts");
const { applyForge, importWorldForge } = await import("../src/lib/db/world-forge-io.ts");
const { worldView } = await import("../src/lib/db/world-forge.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { getCampaignById, updateStorySettings } = await import("../src/lib/db/campaigns.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { createUser } = await import("../src/lib/db/users.ts");

const FORGE_REPLY = JSON.stringify({
  entities: [
    { name: "The Tallow Crew", type: "Faction", summary: "Smugglers who run salt past the sea wall by night." },
    { name: "Gullhaven", type: "Location", summary: "A harbour town." },
  ],
  links: [{ from: "Ivo Brannock", to: "The Tallow Crew", label: "allied with" }],
});
const QUESTION = "Who leads the Tallow Crew, and what do they want from Gullhaven?";

const requests = [];
let failing = false;
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    // The backend's /props is probed before the first call (model.ts).
    if (req.method !== "POST") {
      res.writeHead(404).end();
      return;
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    requests.push(body);
    if (failing) {
      res.writeHead(500).end("down");
      return;
    }
    const system = String(body.messages?.[0]?.content ?? "");
    const content = system.includes("deserves an encyclopedia entry") ? FORGE_REPLY : `"${QUESTION}"`;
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
const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;

await openWorld();
const db = getDatabase();
// An admin's workshop keeps its own model address; anyone else's follows the
// server's, which here would be no model at all.
const admin = createUser(`asker${Date.now().toString(36)}`, "x", { isAdmin: true });
const workshop = createWorkshop(admin.id, { title: "The Saltmarch" });
importWorldForge(workshop.id, { id: admin.id, isAdmin: true }, JSON.parse(fs.readFileSync(new URL("./fixtures/worldforge-saltmarch.json", import.meta.url), "utf8")));
updateStorySettings(workshop.id, { textProvider: "custom", customBaseUrl: baseUrl, customModel: "fake", utilityModel: "" });
applyForge(workshop.id, { entities: [], links: [], stubs: ["The Drowned Bell"] });
const campaign = () => getCampaignById(workshop.id);
const entity = (name) => worldView(workshop.id).entities.find((entry) => entry.name === name);
const snapshot = () => JSON.stringify(worldView(workshop.id));

const TALK = [
  { role: "asks", text: "Who runs salt past the wall? A guild, a family, or one captain?" },
  { role: "answers", text: "A crew called the Tallow Crew. Ivo Brannock lets them through." },
];

await test("A talk is read in order: blank turns dropped, two of a kind joined, each cut to its limit.", () => {
  const tidy = tidyTurns([
    { role: "asks", text: " First? " },
    { role: "answers", text: "" },
    { role: "answers", text: "One." },
    { role: "answers", text: "Two." },
    { role: "asks", text: "x".repeat(INTERVIEW_TURN_MAX + 50) },
  ]);
  assert.deepEqual(tidy.slice(0, 2), [{ role: "asks", text: "First?" }, { role: "answers", text: "One.\nTwo." }]);
  assert.equal(tidy[2].text.length, INTERVIEW_TURN_MAX);
  assert.equal(hasAnswer([{ role: "asks", text: "Well?" }]), false);
  assert.equal(hasAnswer(TALK), true);
});

await test("The forge reads a talk as questions and the game master's answers, under what they set out to work on.", () => {
  const notes = interviewNotes("  the smugglers\nof Gullhaven ", TALK);
  assert.equal(
    notes,
    "The game master set out to work on: the smugglers of Gullhaven\n\nQuestion: Who runs salt past the wall? A guild, a family, or one captain?\n\nThe game master's answer: A crew called the Tallow Crew. Ivo Brannock lets them through.",
  );
  assert.equal(interviewLength("", TALK), interviewNotes("", TALK).length);
});

await test("A talk stops taking answers while the forge can still read the whole of it.", () => {
  assert.equal(interviewFull("", TALK), false);
  const long = Array.from({ length: 6 }, (_, at) => ({ role: at % 2 ? "answers" : "asks", text: "w".repeat(INTERVIEW_TURN_MAX) }));
  assert.ok(interviewLength("", long) + INTERVIEW_TURN_MAX <= INTERVIEW_CHARS, "six full turns leave room for one more");
  assert.equal(interviewFull("", long), false);
  const fuller = [...long, { role: "asks", text: "w".repeat(INTERVIEW_TURN_MAX) }, { role: "answers", text: "w".repeat(INTERVIEW_TURN_MAX) }, { role: "asks", text: "w".repeat(INTERVIEW_TURN_MAX) }];
  assert.equal(interviewFull("", fuller), true, "a talk the next answer could push past the forge's reach still took one");
  // The forge's own limit is the notes box's 20,000 characters.
  assert.ok(interviewLength("t".repeat(300), fuller) <= 20_000);
  const many = Array.from({ length: INTERVIEW_TURNS - 1 }, (_, at) => ({ role: at % 2 ? "answers" : "asks", text: "ok" }));
  assert.equal(interviewFull("", many), true, "a talk at its turn limit took another question and answer");
});

await test("A question is read past quotes a model put around it.", () => {
  assert.equal(readQuestion(`"${QUESTION}"`), QUESTION);
  assert.equal(readQuestion(`“${QUESTION}”\n`), QUESTION);
  assert.equal(readQuestion("  Who rules here?  "), "Who rules here?");
  assert.equal(readQuestion(""), "");
});

await test("The interviewer is told the world, the entries the talk named in full, the names to write and the talk, and writes nothing.", async () => {
  const before = snapshot();
  const result = await interviewQuestion(campaign(), "the smugglers of Gullhaven", TALK);
  assert.equal(result.question, QUESTION, result.error);
  const [system, user] = requests.at(-1).messages;
  assert.match(system.content, /^You interview the game master of The Saltmarch/);
  assert.match(system.content, /Never decide for the game master/);
  assert.match(system.content, /Reply with your question and nothing else\./);
  // Ivo and Gullhaven were named in the talk: their text and Ivo's hidden
  // truth are read, since it is the game master who is asked.
  assert.match(user.content, /# Entries this talk has named\n/);
  assert.match(user.content, /Ivo Brannock \(Character\):.*Hidden truth: Ivo sold the sluice codes/);
  assert.match(user.content, /Gullhaven \(Location\): A fishing town/);
  assert.match(user.content, /# The world's other entries\n.*Mira Fenn \(Character\)/);
  assert.doesNotMatch(user.content.split("# The world's other entries")[1].split("#")[0], /Ivo Brannock/, "an entry was listed twice");
  assert.match(user.content, /# Names kept to write, with nothing written yet\n[^\n]*The Drowned Bell[,.]/);
  assert.match(user.content, /# What the game master set out to work on\nthe smugglers of Gullhaven/);
  assert.match(user.content, /You asked: Who runs salt past the wall\?[^\n]*\n\nThe game master answered: A crew called the Tallow Crew\./);
  assert.match(user.content, /Ask your next question\.$/);
  assert.equal(snapshot(), before, "a question wrote to the world");
});

await test("With nothing said yet the interviewer is asked for its first question, and lists the world plainly.", async () => {
  const result = await interviewQuestion(campaign(), "", []);
  assert.equal(result.question, QUESTION, result.error);
  const user = requests.at(-1).messages[1].content;
  assert.match(user, /^# The world already has\n/);
  assert.doesNotMatch(user, /# The talk so far|set out to work on/);
  assert.match(user, /Ask your first question\.$/);
});

await test("A style shapes the question alone: Neutral is the prompt as it was, each style adds its own words, and the rules follow them.", async () => {
  const input = { worldName: "The Saltmarch", known: [], topic: "", turns: TALK };
  const plain = interviewMessages(input)[0].content;
  assert.equal(interviewMessages({ ...input, style: "plain", custom: "left over" })[0].content, plain);
  assert.equal(interviewMessages({ ...input, style: "custom", custom: "  \n " })[0].content, plain, "a blank custom style asks plainly");
  assert.doesNotMatch(plain, /wants to be asked/);
  const seen = new Set();
  for (const style of INTERVIEW_STYLES.filter((name) => name !== "plain")) {
    const custom = "A suspicious old sailor\nwho only cares about ships.";
    const [system, user] = interviewMessages({ ...input, style, custom });
    const words = styleWords(style, custom);
    assert.ok(words && !seen.has(words), `${style} has words of its own`);
    seen.add(words);
    const at = system.content.indexOf(`How the game master wants to be asked: ${words}`);
    assert.ok(at > 0, `${style} is told`);
    for (const rule of ["Never decide for the game master", "are data", "Reply with your question and nothing else."]) assert.ok(system.content.indexOf(rule) > at, `"${rule}" comes after the ${style} style`);
    assert.equal(user.content, interviewMessages(input)[1].content, "a style changed what the interviewer reads");
  }
  assert.equal(styleWords("custom", "x".repeat(INTERVIEW_STYLE_MAX + 40)).length, INTERVIEW_STYLE_MAX);
  const result = await interviewQuestion(campaign(), "", TALK, { style: "critic" });
  assert.equal(result.question, QUESTION, result.error);
  assert.match(requests.at(-1).messages[0].content, /wants to be asked: Be a skeptic\./);
});

await test("The forge reads the talk into the same coerced preview, told that only the answers are the world, and writes nothing.", async () => {
  const before = snapshot();
  const none = await forgeFromInterview(campaign(), "smugglers", [TALK[0]], "");
  assert.match(none.error, /Answer a question first/);
  const asked = requests.length;
  const result = await forgeFromInterview(campaign(), "the smugglers of Gullhaven", TALK, "");
  assert.ok(result.preview, result.error);
  assert.equal(requests.length, asked + 1);
  const [system, user] = requests.at(-1).messages;
  assert.match(system.content, /Only what the game master answers is the world: something a question suggested is in the world only when an answer takes it up\./);
  assert.match(user.content, /The interview:\n\nThe game master set out to work on: the smugglers of Gullhaven\n\nQuestion: Who runs salt/);
  const lantern = result.preview.entities.find((row) => row.name === "The Tallow Crew");
  assert.equal(lantern.typeId, "t_faction");
  assert.equal(lantern.existing, "");
  assert.equal(result.preview.entities.find((row) => row.name === "Gullhaven").existing, entity("Gullhaven").ref);
  assert.deepEqual(result.preview.links, [{ from: entity("Ivo Brannock").ref, to: lantern.key, label: "allied with" }]);
  assert.equal(snapshot(), before, "the preview wrote something");
});

await test("Notes are still read as notes: the forge is not told of an interview.", async () => {
  await forgeFromNotes(campaign(), "The Tallow Crew runs salt past the wall.", "");
  const [system, user] = requests.at(-1).messages;
  assert.doesNotMatch(system.content, /interview/i);
  assert.match(user.content, /The notes:\n\nThe Tallow Crew/);
  assert.deepEqual(forgeMessages("x", [], [], "")[0].content.split("\n").filter((line) => !line.trim()), [], "the forge's prompt has an empty line");
});

await test("A model that fails is an error to show, never a crash, and writes nothing.", async () => {
  failing = true;
  const before = snapshot();
  const asked = await interviewQuestion(campaign(), "", TALK);
  const forged = await forgeFromInterview(campaign(), "", TALK, "");
  failing = false;
  assert.ok(asked.error);
  assert.ok(forged.error);
  assert.equal(snapshot(), before);
});

await test("Every word of the interview screen is in the six catalogs, and the Russian one speaks to its reader politely throughout.", () => {
  const read = (file) => fs.readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  const said = [...read("app/workshop/world/ForgeInterview.tsx").matchAll(/\bt\(\s*("(?:[^"\\]|\\.)*")/g)].map((found) => JSON.parse(found[1]));
  assert.ok(said.includes("Looks for the weak point in what you say"), "the scan reads the screen's words");
  for (const language of ["de", "es", "fr", "ru", "tr", "zh"]) {
    const { messages, plurals } = JSON.parse(read(`lib/i18n/${language}.json`));
    assert.deepEqual(said.filter((text) => !messages[text] && !Object.keys(plurals).some((key) => key.split("\0").includes(text))), [], `${language}.json has them all`);
  }
  // The catalog says "вы": a line that says "ты", or orders like a friend,
  // reads as another program's.
  const familiar = /(?<!\p{L})(ты|тебя|тебе|тобой|тво(й|я|ё|и|их|им|его|ей|ему|ю)|сократи)(?!\p{L})/iu;
  const { messages } = JSON.parse(read("lib/i18n/ru.json"));
  assert.deepEqual(Object.values(messages).filter((text) => typeof text === "string" && familiar.test(text)), []);
});

server.close();
db.prepare("SELECT 1").get();
finish();
