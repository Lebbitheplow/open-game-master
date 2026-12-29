// Play feeds the world: after a session ends, the storyteller's helper
// reads it in chunks and proposes WorldForge changes (people met, places
// visited, links learned, notes on entries, secrets revealed, faction
// standing), each quoting the session line it came from. Nothing is written
// until the GM applies a proposal; a quote the session does not hold drops
// its proposal; the model only chooses among what code offers. With no
// model the names the session says that the world lacks are offered.
import assert from "node:assert/strict";
import http from "node:http";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-session-proposals");
const logic = await import("../src/lib/worldforge/session-proposals-logic.ts");

const LINES = [
  { seq: 1, who: "Storyteller", text: "Rain lashes the docks of Gullhaven. A hooded woman named Sela Marrow waits by the bell tower." },
  { seq: 2, who: "Brann", text: "I ask Sela who she works for." },
  { seq: 3, who: "Storyteller", text: "Sela Marrow answers that she serves the Order of the Gilded Gate, and that Captain Ivo owes her a debt." },
  { seq: 4, who: "Storyteller", text: "Then she hands you a brass key stamped with a tide mark: the Tidewarden's Key." },
  { seq: 5, who: "Storyteller", text: "The harbour guard salute you now that you saved their sergeant." },
];

const WORLD = {
  entries: [
    { ref: "npc:ivo", name: "Captain Ivo", aliases: ["Ivo"] },
    { ref: "location:gull", name: "Gullhaven", aliases: [] },
    { ref: "faction:guard", name: "Harbour Guard", aliases: [] },
  ],
  types: [
    { id: "t_character", name: "Character", shelf: "npc" },
    { id: "t_location", name: "Location", shelf: "location" },
    { id: "t_faction", name: "Faction", shelf: "faction" },
    { id: "t_other", name: "Other", shelf: "lore" },
  ],
  secrets: [{ id: "s1", title: "Ivo is in debt to the Order" }],
  factions: ["Harbour Guard"],
};

await test("the session becomes lines without its system lines, and a long one is cut into chunks a small model reads", () => {
  const lines = logic.transcriptLines([
    { seq: 1, authorType: "system", who: "", content: "Session 1 has started." },
    { seq: 2, authorType: "dm", who: "Storyteller", content: "**The rain** falls." },
  ]);
  assert.deepEqual(lines, [{ seq: 2, who: "Storyteller", text: "The rain falls." }]);
  const long = Array.from({ length: 80 }, (_, n) => ({ seq: n + 1, who: "Storyteller", text: `Line ${n} of a long session, with enough words in it to matter. `.repeat(3) }));
  const chunks = logic.chunkLines(long, 2_000);
  assert.ok(chunks.length > 5, "a long session is several chunks");
  for (const chunk of chunks) assert.ok(chunk.reduce((sum, line) => sum + line.text.length, 0) <= 2_000 + 400);
  assert.deepEqual(chunks.flat().map((line) => line.seq), long.map((line) => line.seq), "every line is read, in order");
  const huge = logic.chunkLines([{ seq: 1, who: "Storyteller", text: "A sentence. ".repeat(2_000) }], 1_000);
  assert.ok(huge.length > 10 && huge.every((chunk) => chunk[0].text.length <= 1_000));
});

await test("with no model, the names the session says that the world does not have are offered, each with its line", () => {
  const found = logic.namesNotInWorld(LINES, ["Captain Ivo", "Ivo", "Gullhaven", "Harbour Guard"], ["Brann"]);
  const names = found.map((row) => row.name);
  assert.ok(names.includes("Sela Marrow"), names.join(", "));
  assert.ok(names.includes("Order of the Gilded Gate"), names.join(", "));
  assert.ok(names.includes("Tidewarden's Key"), names.join(", "));
  assert.ok(!names.includes("Sela") && !names.includes("Order"), "a short form of a longer name is not offered again");
  assert.ok(!names.includes("Then") && !names.includes("Rain"), "a sentence's first word is not a name");
  assert.ok(!names.includes("Gullhaven") && !names.includes("Captain Ivo") && !names.includes("Brann"), "what the world or the party has is left out");
  assert.ok(!names.some((name) => /^Ivo$/.test(name)));
  const sela = found.find((row) => row.name === "Sela Marrow");
  assert.equal(sela.quote.seq, 1);
  assert.match(sela.quote.text, /hooded woman named Sela Marrow/);
  const proposals = logic.fallbackProposals(LINES, WORLD, ["Brann"]);
  assert.ok(proposals.every((proposal) => proposal.kind === "new" && proposal.source === "names" && proposal.typeId === "t_other"));
  // A world whose first lore type is narrower still files a bare name as Other.
  const narrow = { ...WORLD, types: [{ id: "t_artifact", name: "Artifact", shelf: "lore" }, ...WORLD.types] };
  assert.equal(logic.catchAllType(narrow).id, "t_other");
  assert.deepEqual(proposals.map((proposal) => proposal.id).slice(0, 2), ["p1", "p2"]);
});

const REPLY = [
  "Sure:",
  "```json",
  JSON.stringify({
    new: [
      { name: "Sela Marrow", type: "character", summary: "A hooded agent of the Order.", quote: "A hooded woman named Sela Marrow waits by the bell tower" },
      { name: "Tidewarden's Key", type: "Relic", summary: "A brass key.", quote: "hands you a brass key stamped with a tide mark" },
      { name: "Invented Person", type: "Character", summary: "Not in the session.", quote: "Nobody ever said this line at the table" },
      { name: "Gullhaven", type: "Location", summary: "Already known.", quote: "Rain lashes the docks of Gullhaven" },
    ],
    links: [
      { from: "Sela Marrow", to: "Captain Ivo", label: "enemy of", quote: "Captain Ivo owes her a debt" },
      { from: "Sela Marrow", to: "Captain Ivo", label: "owes money to", quote: "Captain Ivo owes her a debt" },
    ],
    notes: [{ entry: "Captain Ivo", note: "He owes a debt to Sela Marrow.", quote: "Captain Ivo owes her a debt" }],
    secrets: [{ secret: 1, quote: "she serves the Order of the Gilded Gate, and that Captain Ivo owes her a debt" }, { secret: 9, quote: "x" }],
    standing: [{ faction: "Harbour Guard", change: "up", quote: "The harbour guard salute you now that you saved their sergeant" }, { faction: "Nobody", change: "up", quote: "x" }],
  }),
  "```",
].join("\n");

await test("a model's answer is held to the session and the world: a quote not said drops it, a known name is not new, an unknown type or word falls away", () => {
  const read = logic.readProposalReply(REPLY, LINES, WORLD);
  const news = read.filter((proposal) => proposal.kind === "new");
  assert.deepEqual(news.map((proposal) => proposal.name), ["Sela Marrow", "Tidewarden's Key"]);
  assert.equal(news[0].typeId, "t_character");
  assert.equal(news[1].typeId, "t_other", "a type the world lacks falls to its catch-all");
  assert.equal(news[0].quote.seq, 1);
  const links = read.filter((proposal) => proposal.kind === "link");
  assert.equal(links.length, 1, "a link word WorldForge does not use is dropped");
  assert.equal(links[0].from, logic.newRef("Sela Marrow"));
  assert.equal(links[0].to, "npc:ivo");
  const note = read.find((proposal) => proposal.kind === "note");
  assert.equal(note.ref, "npc:ivo");
  assert.equal(logic.entryNamed(WORLD, "ivo").ref, "npc:ivo", "an alias finds the entry");
  const secrets = read.filter((proposal) => proposal.kind === "secret");
  assert.deepEqual(secrets.map((proposal) => proposal.secretId), ["s1"], "a secret is chosen by its number, and only from the list");
  const standing = read.filter((proposal) => proposal.kind === "standing");
  assert.deepEqual(standing.map((proposal) => [proposal.faction, proposal.direction]), [["Harbour Guard", "up"]]);
  assert.match(standing[0].quote.text, /saved their sergeant/);
  assert.deepEqual(logic.readProposalReply("not json", LINES, WORLD), []);
});

await test("two chunks' lists merge with the first of each kept, and a note lands after the entry's words", () => {
  const read = logic.readProposalReply(REPLY, LINES, WORLD);
  const merged = logic.mergeProposals([read, read]);
  assert.equal(merged.length, read.length);
  assert.deepEqual(merged.map((proposal) => proposal.id), read.map((_, index) => `p${index + 1}`));
  assert.equal(logic.appendNote("He keeps the sea wall.", "He owes a debt.", 3), "He keeps the sea wall.\n\nFrom session 3: He owes a debt.");
  assert.equal(logic.appendNote("", "He owes a debt.", 3), "From session 3: He owes a debt.");
});

// ---- the whole path, against a stand-in model ----

let failing = false;
const requests = [];
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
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
    const content = REPLY;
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

const world = await openWorld();
const { updateStorySettings, getCampaignById, allocateSeq } = await import("../src/lib/db/campaigns.ts");
const { setUserAdmin } = await import("../src/lib/db/users.ts");
const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
const { endSession, startSession } = await import("../src/lib/dm/session-hold.ts");
const { createWorldEntity, worldView, patchWorldDoc, revealSecret } = await import("../src/lib/db/world-forge.ts");
const { readSession, applyProposals } = await import("../src/lib/dm/session-proposals.ts");
const { claimProposalRun, finishProposalRun, endedSessions } = await import("../src/lib/db/session-proposals.ts");
const { getParty } = await import("../src/lib/db/party.ts");

const campaignId = world.campaignId;
setUserAdmin(world.owner.id, true);
updateStorySettings(campaignId, { textProvider: "custom", customBaseUrl: baseUrl, customModel: "fake", utilityModel: "" });
const typeOf = (shelf) => worldView(campaignId).doc.types.find((type) => type.shelf === shelf).id;
const ivo = createWorldEntity(campaignId, { typeId: typeOf("npc"), name: "Captain Ivo", tagline: "Keeps the sea wall." });
assert.ok(!("error" in ivo), JSON.stringify(ivo));
const guard = createWorldEntity(campaignId, { typeId: typeOf("faction"), name: "Harbour Guard" });
assert.ok(!("error" in guard), JSON.stringify(guard));
patchWorldDoc(campaignId, { ops: { secrets: { upsert: [{ row: { id: "sec1", title: "Ivo is in debt to the Order", subject: "", notes: "", knownBy: [], partyKnows: false }, base: null }], remove: [] } } });
// And one that a single character was told.
patchWorldDoc(campaignId, { ops: { secrets: { upsert: [{ row: { id: "sec2", title: "The bell rings for the drowned", subject: "", notes: "", knownBy: [], partyKnows: false }, base: null }], remove: [] } } });
const told = revealSecret(campaignId, "sec2", { title: "The bell", body: "It rings for the drowned." }, [world.addHero({ class: "fighter", level: 1 }).id]);
assert.ok(!("error" in told), JSON.stringify(told));
for (const line of LINES) {
  const seq = allocateSeq(campaignId);
  insertCampaignMessage({ campaignId, seq, authorType: line.who === "Storyteller" ? "dm" : "player", content: line.text });
}
endSession(campaignId, { id: world.owner.id, username: world.owner.username });
const campaign = () => getCampaignById(campaignId);

await test("an ended session is found with its stretch of the table, and read through the helper model", async () => {
  const spans = endedSessions(campaignId);
  assert.equal(spans.length, 1);
  assert.equal(spans[0].number, 1);
  const before = worldView(campaignId).entities.length;
  const outcome = await readSession(campaign(), 1);
  assert.ok(!("error" in outcome), outcome.error);
  assert.equal(outcome.source, "model");
  assert.ok(outcome.proposals.length >= 5, JSON.stringify(outcome.proposals.map((proposal) => proposal.kind)));
  assert.ok(outcome.proposals.every((proposal) => proposal.quote.text.length > 0));
  assert.equal(worldView(campaignId).entities.length, before, "reading wrote nothing to the world");
  // The proposals' own read, by its opening words: a session's end also
  // starts its recap (src/lib/dm/session-recap.ts), whose read can reach the
  // stand-in model after this one (it did on the Windows runners).
  const asked = requests.findLast((body) => String(body.messages?.[0]?.content ?? "").startsWith("You read part of a tabletop game session"));
  const prompt = JSON.stringify(asked?.messages ?? []);
  assert.match(prompt, /Sela Marrow/);
  assert.match(prompt, /1\. Ivo is in debt to the Order/, "the secrets are offered by number");
  assert.doesNotMatch(prompt, /The bell rings for the drowned/, "one told to a character is not offered as the party's");
  claimProposalRun(campaignId, 1);
  finishProposalRun(campaignId, 1, outcome);
});

await test("applying the ticked proposals, edited, writes them through the world's own paths and marks them applied", async () => {
  const { getProposalRun } = await import("../src/lib/db/session-proposals.ts");
  const proposals = getProposalRun(campaignId, 1).proposals;
  const idOf = (kind, name) => proposals.find((proposal) => proposal.kind === kind && (!name || proposal.name === name)).id;
  const outcome = applyProposals(campaign(), 1, [
    { id: idOf("new", "Sela Marrow"), name: "Sela Marrow of the Gate", summary: "An agent of the Order." },
    { id: idOf("link") },
    { id: idOf("note"), text: "He owes Sela a debt he cannot pay." },
    { id: idOf("secret") },
    { id: idOf("standing") },
  ]);
  assert.ok(!("error" in outcome), JSON.stringify(outcome));
  const entities = worldView(campaignId).entities;
  assert.ok(entities.some((entity) => entity.name === "Sela Marrow of the Gate"), "the edited name was kept");
  // A model's proposal is drafted by a model, said the way a WorldForge
  // entry keeps it: the ai-draft tag, read back as the one drafted provenance.
  const { taggedProvenance } = await import("../src/lib/provenance/provenance-logic.ts");
  const sela = entities.find((entity) => entity.name === "Sela Marrow of the Gate");
  assert.ok(sela.tags.includes("ai-draft"), JSON.stringify(sela.tags));
  assert.deepEqual(taggedProvenance(sela.tags), { origin: "drafted", ai: true });
  const ivoNow = entities.find((entity) => entity.name === "Captain Ivo");
  assert.match(ivoNow.entry.article, /From session 1: He owes Sela a debt he cannot pay\./);
  assert.equal(ivoNow.tagline, "Keeps the sea wall.", "the GM's own words stay");
  assert.ok(!ivoNow.tags.includes("ai-draft"), "a note added to the GM's own entry leaves its tags alone");
  const { doc } = worldView(campaignId);
  assert.equal(doc.secrets.find((secret) => secret.id === "sec1").partyKnows, true);
  const party = getParty(campaignId);
  const guardId = guard.entity.id;
  assert.equal(party.reputation[guardId], 1, "standing moved by one step, code's number");
  assert.ok(outcome.applied.includes(idOf("note")));
  assert.equal(outcome.failed.length, 0, JSON.stringify(outcome.failed));
  const after = getProposalRun(campaignId, 1).proposals;
  assert.equal(after.find((proposal) => proposal.id === idOf("note")).status, "applied");
  assert.equal(after.find((proposal) => proposal.kind === "new" && proposal.name === "Tidewarden's Key").status, "open", "an unticked proposal stays open");
  const linked = worldView(campaignId).doc.links.find((link) => link.label === "enemy of");
  assert.ok(linked, "the link joined the new entry to Ivo");
});

await test("a secret told to one character since the session was read is not told to everyone by applying it", async () => {
  const { getProposalRun, saveProposals } = await import("../src/lib/db/session-proposals.ts");
  const run = getProposalRun(campaignId, 1);
  const learned = run.proposals.find((proposal) => proposal.kind === "secret");
  saveProposals(campaignId, 1, [...run.proposals, { ...learned, id: "late", secretId: "sec2", status: "open" }]);
  const outcome = applyProposals(campaign(), 1, [{ id: "late" }]);
  assert.equal(outcome.applied.length, 0);
  assert.match(outcome.failed[0]?.why ?? "", /told to some characters only/);
  const secret = worldView(campaignId).doc.secrets.find((entry) => entry.id === "sec2");
  assert.equal(secret.partyKnows, false);
  assert.equal(secret.toldTo.length, 1);
  saveProposals(campaignId, 1, run.proposals);
});

await test("a model that does not answer gives the names the session says instead", async () => {
  failing = true;
  const outcome = await readSession(campaign(), 1);
  failing = false;
  assert.ok(!("error" in outcome));
  assert.equal(outcome.source, "names");
  assert.ok(outcome.proposals.some((proposal) => proposal.kind === "new" && proposal.name === "Order of the Gilded Gate"));
  assert.ok(!outcome.proposals.some((proposal) => proposal.kind === "new" && proposal.name === "Captain Ivo"));
});

await test("the route: only whoever steers the story reads and applies; a session not ended is refused; a GM may read any past one", async () => {
  startSession(campaignId, { id: world.owner.id, username: world.owner.username });
  const player = world.addUser("reader");
  const { joinByInviteCode, setCampaignStatus } = await import("../src/lib/db/campaigns.ts");
  setCampaignStatus(campaignId, "lobby");
  joinByInviteCode(player.id, campaign().inviteCode);
  setCampaignStatus(campaignId, "active");
  const route = await world.route("campaigns/[campaignId]/world/proposals");
  const call = async (user, method, body, query = "") => {
    world.signIn(user);
    const response = await route[method](new Request(`http://test/${query}`, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }), { params: Promise.resolve({ campaignId }) });
    return { status: response.status, json: await response.json() };
  };
  const listed = await call(world.owner, "GET", undefined, "?session=1");
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.json.sessions.map((row) => row.number), [1]);
  assert.equal(listed.json.run.status, "ready");
  assert.equal((await call(player, "GET")).status, 403);
  assert.equal((await call(player, "POST", { action: "run", session: 1 })).status, 403);
  assert.equal((await call(world.owner, "POST", { action: "run", session: 2 })).status, 404, "session 2 has not ended");
  assert.equal((await call(world.owner, "POST", { action: "apply", session: 1, items: [] })).status, 400);
  const again = await call(world.owner, "POST", { action: "run", session: 1 });
  assert.equal(again.status, 202);
  const dismissed = await call(world.owner, "POST", { action: "dismiss", session: 1, ids: ["p2"] });
  assert.ok(dismissed.status === 200 || dismissed.status === 404);
});

server.close();
world.close();
finish();
