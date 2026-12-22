// Session recaps (src/lib/dm/session-recap.ts): when a session ends its recap
// is written at once in the background, in three parts, read in parts a 48K
// local model holds; each seat gets its own recap from only what it may know,
// the GM a track of secrets, each character a dated note; no model still
// gives a recap from the record; "Previously, on..." reuses the stored one.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { fakeModel, failure } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-session-recaps");
const logic = { ...(await import("../src/lib/dm/session-recap-logic.ts")), ...(await import("../src/lib/dm/session-recap-links-logic.ts")) };
const recaps = await import("../src/lib/dm/session-recap.ts");
const store = await import("../src/lib/db/session-recaps.ts");
const hold = await import("../src/lib/dm/session-hold.ts");
const { insertFact } = await import("../src/lib/db/facts.ts");
const { insertWhisper } = await import("../src/lib/db/dm-whispers.ts");
const { listNotifications } = await import("../src/lib/db/notifications.ts");
const { listNotesVisibleTo } = await import("../src/lib/db/notes.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { estimateTokens } = await import("../src/lib/dm/context-budget.ts");
const { RECAP_PREFIX } = await import("../src/lib/campaign-types.ts");
const { pluralOf, translate } = await import("../src/lib/messages-logic.ts");
const { emptyCounts } = await import("../src/lib/tallies-logic.ts");
const { insertRoll, markRollApplied } = await import("../src/lib/db/rolls.ts");

// ---- the pure half ----

await test("a reply under the three headings is read into its parts, whatever markdown a small model wraps them in", () => {
  const recap = logic.parsePartyReply(
    "## **Where we left off:**\nThe party stands before the sealed door of the Sunken Archive, torch guttering.\n\n**IN SHORT**\n- Kara bargained with Old Mara.\n* The bridge fell.\n3. A key was found.\n\n### The full story\nThey reached the marsh at dusk.\nOld Mara met them.\n\nThe bridge gave way under Brann.",
  );
  assert.match(recap.leftOff, /sealed door/);
  assert.deepEqual(recap.inShort, ["Kara bargained with Old Mara.", "The bridge fell.", "A key was found."]);
  assert.deepEqual(recap.story, ["They reached the marsh at dusk. Old Mara met them.", "The bridge gave way under Brann."]);
});

await test("a reply with no headings is still a recap: the story, ending where the party left off", () => {
  const recap = logic.parsePartyReply("They crossed the marsh.\n\nAt the end they stood at the gate. The choice was theirs.");
  assert.equal(recap.story.length, 2);
  assert.equal(recap.leftOff, "At the end they stood at the gate. The choice was theirs.");
  assert.equal(logic.partyIsEmpty(logic.parsePartyReply("   ")), true);
});

await test("a seat's reply is read into what you did and the rest of the table", () => {
  const seat = logic.parseSeatReply("WHAT YOU DID:\n- You picked the lock.\n- You found a silver key.\nTHE REST OF THE TABLE:\n- Brann held the door.");
  assert.deepEqual(seat, { did: ["You picked the lock.", "You found a silver key."], rest: ["Brann held the door."] });
});

await test("with no model, the record still gives all three parts", () => {
  const recap = logic.recordRecap({
    chapterSummaries: ["The Marsh: the party crossed the marsh and met Old Mara."],
    highlights: [{ name: "Fight", lines: ["Victory in 3 rounds, 2 foes down"] }],
    partyFacts: ["Old Mara: she owes the party a favour."],
    narration: ["The marsh is quiet.", "You stand at the gate. Beyond it, a light moves. What do you do?"],
    location: "the Sunken Gate",
  });
  assert.match(recap.leftOff, /stand at the gate/);
  assert.match(recap.leftOff, /The party is at the Sunken Gate\./);
  assert.deepEqual(recap.inShort, ["Fight: Victory in 3 rounds, 2 foes down", "Old Mara: she owes the party a favour.", "The Marsh: the party crossed the marsh and met Old Mara."]);
  assert.deepEqual(recap.story, ["The Marsh: the party crossed the marsh and met Old Mara."]);
  // No chapter closed: the narration's opening lines tell it.
  const bare = logic.recordRecap({ chapterSummaries: [], highlights: [], partyFacts: [], narration: ["One. Two. Three.", "Four."], location: "" });
  assert.deepEqual(bare.story, ["One. Two.", "Four."]);
  assert.ok(bare.inShort.length > 0, "something in short even then");
});

await test("with no model, a seat reads its own lines, the other characters' lines, and facts said once with their subject's capital", () => {
  const seat = logic.recordSeatRecap({
    lines: ["I hail the ferrywoman.", "I pick the lock on the cask."],
    deeds: [],
    rolls: [],
    facts: [],
    others: [{ name: "Ilsa Brand", lines: ["I ask Brother Oswin who the crates are for."] }],
    partyInShort: ["The party reached the ferry."],
  });
  assert.deepEqual(seat.did, ["\u201cI hail the ferrywoman.\u201d", "\u201cI pick the lock on the cask.\u201d"]);
  assert.deepEqual(seat.rest, ["Ilsa Brand: \u201cI ask Brother Oswin who the crates are for.\u201d"]);
  // Nobody else spoke: the party's short list stands in.
  assert.deepEqual(logic.recordSeatRecap({ deeds: [], rolls: [], facts: [], partyInShort: ["The party reached the ferry."] }).rest, ["The party reached the ferry."]);
  const span = { fromSeq: 1, toSeq: 10 };
  const facts = logic.partyFactsIn(
    [
      { subject: "the sunken archive", fact: "A tunnel under the Goose Cellar leads toward the Sunken Archive.", knownBy: "party", sourceSeq: 2 },
      { subject: "old mara", fact: "She keeps the only ferry.", knownBy: "party", sourceSeq: 3 },
    ],
    span,
  );
  assert.deepEqual(facts, ["A tunnel under the Goose Cellar leads toward the Sunken Archive.", "Old mara: She keeps the only ferry."]);
  // A thin session still reads as a short list, from its own story.
  const thin = logic.recordRecap({ chapterSummaries: [], highlights: [], partyFacts: facts.slice(0, 1), narration: ["Below the inn, a door. Oswin counts crates.", "The boss surrenders."], location: "" });
  assert.equal(thin.inShort.length, 3);
});

await test("a long session is read in parts that fit a 48K local model with room to spare, and chapters it closed are read as their summaries", () => {
  const lines = Array.from({ length: 900 }, (_, index) => ({ seq: index + 10, text: `GM: ${"The rain falls on the marsh and the party presses on. ".repeat(4)}${index}` }));
  const window = 48_000;
  const spanTokens = logic.recapSpanTokens(window);
  assert.ok(spanTokens <= window / 4, "a span is at most a quarter of the window");
  const plan = logic.planSession({
    lines,
    chapters: [
      { title: "The Ford", summary: "They crossed the ford.", seqStart: 10, seqEnd: 300, status: "closed" },
      { title: "", summary: "", seqStart: 301, seqEnd: null, status: "open" },
    ],
    fromSeq: 5,
    toSeq: 2_000,
    spanTokens,
  });
  assert.deepEqual(plan.chapterSummaries, ["The Ford: They crossed the ford."]);
  const read = plan.spans.flat();
  assert.ok(!read.some((line) => line.endsWith(" 0") || line.endsWith(" 290")), "the closed chapter's lines are not read again");
  assert.ok(read.some((line) => line.endsWith(" 291")), "the lines after it are");
  for (const span of plan.spans) {
    const tokens = span.reduce((sum, line) => sum + estimateTokens(line) + 1, 0);
    assert.ok(tokens <= spanTokens, `span of ${tokens} tokens fits ${spanTokens}`);
    assert.ok(tokens + estimateTokens(logic.PART_SYSTEM) + logic.PART_REPLY_TOKENS < window / 2, "with half the window to spare");
  }
  assert.equal(logic.recapSteps(plan, 3), plan.spans.length + 1 + 3);
  // Notes too long for the recap call are merged in groups first.
  const notes = Array.from({ length: 40 }, () => "x".repeat(4_000));
  assert.equal(logic.notesFit(notes, 20_000), false);
  const groups = logic.groupNotes(notes, 20_000);
  assert.ok(groups.length > 1 && groups.every((group) => logic.notesFit(group, 20_000)));
});

await test("each seat is told only its own: party facts for all, a character's own facts to it alone, and the GM's track keeps the storyteller's secrets out", () => {
  const span = { fromSeq: 10, toSeq: 20 };
  const facts = [
    { subject: "Mara", fact: "Mara is a witch.", knownBy: "party", sourceSeq: 12 },
    { subject: "Key", fact: "The key opens the vault.", knownBy: ["kara"], sourceSeq: 13 },
    { subject: "Abbot", fact: "The abbot is a ghoul.", knownBy: "dm", sourceSeq: 14 },
    { subject: "Pact", fact: "The fiend owns the abbot.", knownBy: "storyteller", sourceSeq: 15 },
    { subject: "Old", fact: "Learned last session.", knownBy: "party", sourceSeq: 5 },
  ];
  assert.deepEqual(logic.partyFactsIn(facts, span), ["Mara is a witch."]);
  assert.deepEqual(logic.ownFactsIn(facts, "kara", span), ["The key opens the vault."]);
  assert.deepEqual(logic.ownFactsIn(facts, "brann", span), []);
  const gm = logic.gmRecap({ facts, span, arcs: [{ name: "The Drowned King", rung: 0, rungs: ["The king stirs"], status: "active" }], quests: [{ title: "Unmask the Abbot", visibility: "dm" }, { title: "Find Mara", visibility: "party" }] });
  assert.deepEqual(gm.secrets, ["The key opens the vault. (only some of the party know this)", "The abbot is a ghoul. (the party does not know this)"]);
  assert.deepEqual(gm.arcs, ["The Drowned King: The king stirs"]);
  assert.deepEqual(gm.quests, ["Unmask the Abbot"]);
});

await test("the spans of ended sessions come from the session events, and a session's length reads plainly", () => {
  const spans = logic.sessionSpans(
    [
      { seq: 40, type: "session_ended", createdAt: "2026-12-01T22:00:00Z", number: 1 },
      { seq: 41, type: "session_started", createdAt: "2026-12-08T19:00:00Z", number: 2 },
      { seq: 90, type: "session_ended", createdAt: "2026-12-08T22:10:00Z", number: 2 },
      { seq: 91, type: "session_started", createdAt: "2026-12-15T19:00:00Z", number: 3 },
    ],
    "2026-12-01T19:00:00Z",
  );
  assert.deepEqual(spans.map((span) => [span.number, span.fromSeq, span.toSeq]), [[1, 1, 40], [2, 42, 90]]);
  assert.equal(logic.sessionLength(spans[1].startedAt, spans[1].endedAt), "3 h 10 min");
  assert.equal(logic.sessionLength("2026-12-01T19:00:00Z", "2026-12-01T19:45:00Z"), "45 min");
  assert.equal(logic.sessionLength("2026-12-01T19:00:00Z", "2026-12-09T19:45:00Z"), "", "a week apart is no length");
});

await test("Previously reads where the party left off and the session in short; a character's note is dated and titled by session", () => {
  const text = logic.previouslyFromRecap({ leftOff: "You stand at the gate.", inShort: ["The bridge fell.", "Mara helped."], story: ["..."] });
  assert.equal(text, "You stand at the gate.\n\n• The bridge fell.\n• Mara helped.");
  assert.deepEqual(logic.highlightNote({ number: 3, dateLabel: "2026-12-18", recap: { did: ["You found the key."], rest: [] } }), { title: "Session 3 · 2026-12-18", body: "• You found the key." });
});

await test("names the reader's table knows are linked, whole words only, with the facts that reader may see", () => {
  const links = logic.recapLinks({
    text: "Old Mara met Kara at Mara's Hut. The marshland was quiet.",
    people: [{ name: "Old Mara" }, { name: "Mara" }, { name: "Al" }],
    places: ["Marsh", "Mara's Hut"],
    facts: [{ subject: "old mara", fact: "She owes a favour." }],
  });
  assert.deepEqual(links.map((link) => link.name), ["Mara's Hut", "Old Mara", "Mara"]);
  assert.deepEqual(links.find((link) => link.name === "Old Mara").facts, ["She owes a favour."]);
  assert.ok(!links.some((link) => link.name === "Marsh"), "no match inside 'marshland'");
  const parts = logic.splitByLinks("Old Mara and Mara", ["Mara", "Old Mara"]);
  assert.deepEqual(parts, [{ text: "Old Mara", link: "Old Mara" }, { text: " and " }, { text: "Mara", link: "Mara" }]);
});

await test("a seat's tallies close what it did, worded by code, and keep their place when the list is full", () => {
  const t = (key, vars) => translate("en", key, vars);
  const tp = pluralOf({ locale: "en" });
  const sentence = logic.sessionTallySentence(t, tp, { ...emptyCounts(), dealt: 42, downed: 2 });
  assert.equal(sentence, "This session: 42 damage, 2 foes down");
  assert.equal(logic.sessionTallySentence(t, tp, emptyCounts()), "", "nothing counted, nothing said");
  const full = { did: Array.from({ length: logic.MAX_BULLETS }, (_, index) => `Deed ${index + 1}.`), rest: ["Brann held the door."] };
  const closed = logic.withTallyLine(full, sentence);
  assert.equal(closed.did.length, logic.MAX_BULLETS);
  assert.equal(closed.did.at(-1), sentence);
  assert.deepEqual(closed.rest, full.rest);
  assert.deepEqual(logic.withTallyLine(full, ""), full);
});

await test("a roll worth a line is said without its numbers", () => {
  assert.equal(logic.rollWorthALine({ kind: "attack", detail: "Longsword vs goblin", breakdown: { crit: "nat20" }, success: true, dc: null }), "A critical hit: Longsword vs goblin.");
  assert.equal(logic.rollWorthALine({ kind: "saving_throw", detail: "Dexterity save", breakdown: {}, success: false, dc: 13 }), "Failed Dexterity save.");
  assert.equal(logic.rollWorthALine({ kind: "damage", detail: "2d6", breakdown: {}, success: null, dc: null }), null);
});

// ---- the table ----

async function table({ model = null } = {}) {
  const world = await openWorld();
  const lead = world.owner;
  const player = world.addUser("player");
  const kara = world.addHero({ user: lead, name: "Kara" });
  const brann = world.addHero({ user: player, name: "Brann" });
  if (model) {
    await model.pointAt(world);
  } else {
    getDatabase().prepare(`UPDATE campaigns SET settings_json = json_set(settings_json, '$.textProvider', 'none') WHERE id = ?`).run(world.campaignId);
  }
  async function call(user, name, method, body, params = {}) {
    world.signIn(user);
    const mod = await world.route(name);
    const init = { method, headers: { "content-type": "application/json" } };
    if (body !== undefined) init.body = JSON.stringify(body);
    const response = await mod[method](new Request("http://test/", init), { params: Promise.resolve({ campaignId: world.campaignId, ...params }) });
    return { status: response.status, json: await response.json() };
  }
  const end = (user = lead) => call(user, "campaigns/[campaignId]/session", "POST", { action: "end" });
  const start = (user = lead) => call(user, "campaigns/[campaignId]/session", "POST", { action: "start" });
  const recap = (user, number = 1) => call(user, "campaigns/[campaignId]/session-recaps/[number]", "GET", undefined, { number: String(number) });
  return { world, lead, player, kara, brann, call, end, start, recap };
}

await test("ending a session writes its recap in the background: the party's, each seat's from only what it may know, the GM's track, a dated note, and the bell", async () => {
  const model = await fakeModel();
  const t = await table({ model });
  const id = t.world.campaignId;
  t.world.say("player", "I lift the silver key from the altar.", t.brann);
  t.world.say("dm", "The key is cold. Behind you, the abbot watches. The door ahead is sealed. What do you do?");
  insertFact({ campaignId: id, category: "npc", subject: "The abbot", fact: "The abbot is secretly a ghoul.", knownBy: "dm", source: "manual" });
  insertFact({ campaignId: id, category: "lore", subject: "The key", fact: "The key opens the drowned vault.", knownBy: [t.kara.id], source: "manual" });
  insertWhisper(id, null, [{ userId: t.lead.id, characterId: t.kara.id, characterName: "Kara" }], "You alone hear the bell ring twice.");
  model.recaps([
    "The party went to the altar.",
    "WHERE WE LEFT OFF:\nThe party stands before a sealed door, the abbot watching.\nIN SHORT:\n- Brann took the silver key.\nTHE FULL STORY:\nBrann lifted the silver key from the altar.",
  ]);
  const ended = await t.end();
  assert.equal(ended.status, 200);
  await recaps.sessionRecapsSettled();

  const stored = recaps.getSessionRecap(id, 1);
  assert.equal(stored.status, "ready");
  assert.equal(stored.source, "model");
  assert.match(stored.party.leftOff, /sealed door/);
  assert.match(stored.gm.secrets.join("\n"), /secretly a ghoul/);
  const [part, party, ...seats] = model.recapRequests.map((request) => JSON.stringify(request.messages));
  assert.match(part, /silver key/, "the part read holds the session's lines");
  for (const text of [part, party]) {
    assert.doesNotMatch(text, /ghoul/, "never a GM secret");
    assert.doesNotMatch(text, /bell ring twice/, "never a whisper");
    assert.doesNotMatch(text, /drowned vault/, "never one character's fact");
  }
  assert.equal(seats.length, 2, "a recap for each player's character");
  const karaAsk = seats.find((text) => text.includes("Kara's own recap"));
  const brannAsk = seats.find((text) => text.includes("Brann's own recap"));
  assert.match(karaAsk, /bell ring twice/, "Kara's own whisper");
  assert.match(karaAsk, /drowned vault/, "Kara's own fact");
  assert.doesNotMatch(brannAsk, /bell ring twice|drowned vault|ghoul/, "Brann is told none of Kara's or the GM's");

  // The player's view: the party's recap and their own; no GM track.
  const seen = await t.recap(t.player);
  assert.equal(seen.status, 200, JSON.stringify(seen.json));
  assert.equal(seen.json.recap.unread, true);
  assert.ok(seen.json.recap.mine.did.length > 0);
  assert.equal(seen.json.recap.gm, undefined);
  assert.equal(seen.json.recap.seats, undefined);
  assert.doesNotMatch(JSON.stringify(seen.json), /ghoul|drowned vault|bell ring twice/);
  // The lead steers this AI table: the GM track and every seat.
  const gmView = await t.recap(t.lead);
  assert.match(JSON.stringify(gmView.json.recap.gm), /ghoul/);
  assert.equal(gmView.json.recap.seats.length, 2);

  // The bell, straight to the recap.
  const [bell] = listNotifications(t.player.id).filter((entry) => entry.kind === "session_recap");
  assert.equal(bell.href, `/campaigns/${id}?recap=1`);
  // A dated "Session 1" note on Brann, private to his player.
  const note = listNotesVisibleTo(id, t.player.id, false).find((entry) => entry.characterId === t.brann.id && /^Session 1/.test(entry.title));
  assert.ok(note, "Brann's notes gained the session");
  assert.equal(note.visibility, "private");
  assert.ok(!listNotesVisibleTo(id, t.lead.id, false).some((entry) => entry.id === note.id), "nobody else reads it as a note");

  // Read once, it is read; the home list says so.
  await t.call(t.player, "campaigns/[campaignId]/session-recaps/[number]", "POST", { action: "read" }, { number: "1" });
  const home = store.latestRecapsFor(t.player.id, [id]).get(id);
  assert.deepEqual({ number: home.number, unread: home.unread }, { number: 1, unread: false });
  model.close();
});

await test("with no model the recap is written from the record, and the next session's Previously reuses it without asking any model", async () => {
  const t = await table();
  const id = t.world.campaignId;
  t.world.say("dm", "The marsh closes around you. Ahead, the gate. What do you do?");
  await t.end();
  await recaps.sessionRecapsSettled();
  const stored = recaps.getSessionRecap(id, 1);
  assert.equal(stored.status, "ready");
  assert.equal(stored.source, "record");
  assert.match(stored.party.leftOff, /Ahead, the gate/);
  // A real gap since the session ended, so the next one opens with a recap.
  getDatabase()
    .prepare(`UPDATE campaign_events SET payload_json = json_set(payload_json, '$.at', ?) WHERE campaign_id = ? AND type = 'session_ended'`)
    .run(Date.now() - 7 * 60 * 60 * 1000, id);
  const started = await t.start();
  assert.equal(started.status, 200, JSON.stringify(started.json));
  const { settleQueue } = await import("./lib/enforce-narrator.mjs");
  await settleQueue(id);
  const previously = listRecentMessages(id, 20).find((message) => message.content.startsWith(RECAP_PREFIX));
  assert.ok(previously, "the session opened with a recap");
  assert.match(previously.content, /Ahead, the gate/);
});

await test("only whoever runs the story writes again, edits the party's recap or deletes it; a player edits only their own", async () => {
  const t = await table();
  t.world.say("dm", "The door groans open.");
  t.world.say("player", "I step through.", t.brann);
  await t.end();
  await recaps.sessionRecapsSettled();
  const route = "campaigns/[campaignId]/session-recaps/[number]";
  const refused = await t.call(t.player, route, "POST", { action: "regenerate" }, { number: "1" });
  assert.equal(refused.status, 403);
  const editParty = await t.call(t.player, route, "PATCH", { party: { leftOff: "x", inShort: [], story: [] } }, { number: "1" });
  assert.equal(editParty.status, 403);
  const mine = await t.call(t.player, route, "PATCH", { mine: { did: ["I stepped through first."], rest: [] } }, { number: "1" });
  assert.equal(mine.status, 200, JSON.stringify(mine.json));
  assert.deepEqual(mine.json.recap.mine.did, ["I stepped through first."]);
  const edited = await t.call(t.lead, route, "PATCH", { party: { leftOff: "Through the door at last.", inShort: ["The door opened."], story: ["It opened."] } }, { number: "1" });
  assert.equal(edited.status, 200);
  assert.equal(edited.json.recap.party.leftOff, "Through the door at last.");
  assert.ok(edited.json.recap.editedAt);
  const bad = await t.call(t.lead, route, "PATCH", { party: { leftOff: "", inShort: [], story: [] } }, { number: "1" });
  assert.equal(bad.status, 400, "an empty recap is a delete, not an edit");
  const gone = await t.call(t.lead, route, "DELETE", undefined, { number: "1" });
  assert.equal(gone.status, 200);
  assert.equal(recaps.getSessionRecap(t.world.campaignId, 1), null);
  const list = await t.call(t.lead, "campaigns/[campaignId]/session-recaps", "GET");
  assert.equal(list.json.sessions[0].status, "none");
  assert.equal(list.json.missing, 1);
});

await test("the GM writes recaps for earlier sessions quietly: no bell, nothing marked new", async () => {
  const t = await table();
  const id = t.world.campaignId;
  t.world.say("dm", "Session one's story.");
  await t.end();
  await recaps.sessionRecapsSettled();
  // As if the session ended before recaps were kept.
  store.deleteRecapRow(id, 1);
  getDatabase().prepare(`DELETE FROM notifications WHERE kind = 'session_recap'`).run();
  const player = await t.call(t.player, "campaigns/[campaignId]/session-recaps", "POST", { action: "backfill" });
  assert.equal(player.status, 403);
  const queued = await t.call(t.lead, "campaigns/[campaignId]/session-recaps", "POST", { action: "backfill" });
  assert.equal(queued.json.queued, 1);
  await recaps.sessionRecapsSettled();
  assert.equal(recaps.getSessionRecap(id, 1).status, "ready");
  assert.equal(listNotifications(t.player.id).filter((entry) => entry.kind === "session_recap").length, 0);
  assert.equal(store.latestRecapsFor(t.player.id, [id]).get(id).unread, false);
});

await test("a recap stopped while it is written stays stopped; one the last process left half written is taken up again after a restart", async () => {
  const model = await fakeModel();
  const t = await table({ model });
  const id = t.world.campaignId;
  t.world.say("dm", "A long night.");
  model.recaps([failure(500), failure(500)]);
  await t.end();
  // Stopped at once: the job notices before its next step.
  assert.equal(recaps.cancelSessionRecap(id, 1), true);
  await recaps.sessionRecapsSettled();
  assert.equal(recaps.getSessionRecap(id, 1).status, "cancelled");
  assert.equal(recaps.listSessions(id)[0].status, "cancelled");

  // A job a dead process was writing.
  store.setRecapStatus(id, 1, { status: "writing", boot: "an-old-process" });
  model.recaps([]);
  assert.ok(recaps.resumeSessionRecaps() >= 1);
  await recaps.sessionRecapsSettled();
  assert.equal(recaps.getSessionRecap(id, 1).status, "ready");
  model.close();
});

await test("a model that fails mid-recap still leaves the table a recap, from the record", async () => {
  const model = await fakeModel();
  const t = await table({ model });
  t.world.say("dm", "You reach the ford. The water is high. Do you cross?");
  model.recaps([failure(500), failure(500), failure(500), failure(500), failure(500), failure(500)]);
  await t.end();
  await recaps.sessionRecapsSettled();
  const stored = recaps.getSessionRecap(t.world.campaignId, 1);
  assert.equal(stored.status, "ready");
  assert.equal(stored.source, "record");
  assert.match(stored.party.leftOff, /Do you cross\?/);
  model.close();
});

await test("another feature hears when a recap is ready, with the party's recap only", async () => {
  const t = await table();
  const heard = [];
  const stop = recaps.onSessionRecapReady((event) => heard.push(event));
  t.world.say("dm", "The end of a quiet session.");
  await t.end();
  await recaps.sessionRecapsSettled();
  stop();
  assert.equal(heard.length, 1);
  assert.equal(heard[0].number, 1);
  assert.deepEqual(Object.keys(heard[0].recap).sort(), ["inShort", "leftOff", "story"]);
  assert.equal(hold.sessionHoldOn(t.world.campaignId)?.number, 1);
});

// A damage roll the server landed on an enemy: the tallies' "dealt".
function landedDamage(world, sheet, total) {
  const roll = insertRoll({
    campaignId: world.campaignId,
    characterId: sheet.id,
    requestedBy: "player",
    kind: "damage",
    attacker: { kind: "sheet", id: sheet.id, name: sheet.name },
    result: { expression: "1d10", total, terms: [] },
    detail: "Longsword",
  });
  markRollApplied(roll.id, "enemy-row-1");
}

await test("with no model, a character who only fought still gets their own recap, closed by the session's tallies, and their note carries it", async () => {
  const t = await table();
  const id = t.world.campaignId;
  t.world.say("dm", "The bandits charge across the ford.");
  landedDamage(t.world, t.brann, 9);
  await t.end();
  await recaps.sessionRecapsSettled();
  const seat = store.getSeat(id, 1, t.player.id);
  assert.equal(seat.seat.did.at(-1), "This session: 9 damage");
  assert.equal(store.getSeat(id, 1, t.lead.id).seat, null, "Kara did nothing this session and reads the party's recap");
  const note = listNotesVisibleTo(id, t.player.id, false).find((entry) => entry.characterId === t.brann.id && /^Session 1/.test(entry.title));
  assert.match(note.body, /This session: 9 damage/);
  const seen = await t.recap(t.player);
  assert.equal(seen.json.recap.mine.did.at(-1), "This session: 9 damage");
});

await test("a model-written seat recap ends with the tallies too, and no model is ever asked for them", async () => {
  const model = await fakeModel();
  const t = await table({ model });
  const id = t.world.campaignId;
  t.world.say("player", "I swing at the bandit captain.", t.brann);
  t.world.say("dm", "Your blade bites deep. The captain staggers back to the water.");
  landedDamage(t.world, t.brann, 7);
  const full = Array.from({ length: 8 }, (_, index) => `- Brann did deed ${index + 1}.`).join("\n");
  model.recaps([
    "Brann fought the captain.",
    "WHERE WE LEFT OFF:\nThe captain is wounded at the ford.\nIN SHORT:\n- A fight at the ford.\nTHE FULL STORY:\nBrann fought the captain.",
    `WHAT YOU DID:\n${full}\nTHE REST OF THE TABLE:\n- Kara watched.`,
  ]);
  await t.end();
  await recaps.sessionRecapsSettled();
  assert.equal(recaps.getSessionRecap(id, 1).source, "model");
  const did = store.getSeat(id, 1, t.player.id).seat.did;
  assert.equal(did.length, 8);
  assert.equal(did[0], "Brann did deed 1.");
  assert.equal(did.at(-1), "This session: 7 damage");
  assert.ok(!model.recapRequests.some((request) => JSON.stringify(request).includes("This session")), "the tallies are counted, never asked for");
  model.close();
});

finish();
