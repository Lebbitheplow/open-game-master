// The party split up, through the engine the way a table reaches it (issue
// 951): a table split up and the GM folded both groups into one passage,
// because nothing kept who was where once move_party had answered.
//   - move_party naming who goes keeps the rest as a group elsewhere, and the
//     table reads the split as a line of its own;
//   - a turn's prompt says who the scene is with, and holds none of the lines
//     of those elsewhere; their reply is its own passage, after the scene has
//     cut to them;
//   - a call reaches only who is in the scene;
//   - a fight, a rest and a group check are the scene's;
//   - going where the others are ends the split.
import assert from "node:assert/strict";
import "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { aiEngine, call, fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-party-split");
const { getParty } = await import("../src/lib/db/party.ts");
const { getClock } = await import("../src/lib/db/clock.ts");
const { getCurrentLocation, listLocations } = await import("../src/lib/db/locations.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { getNpcByName, upsertNpc } = await import("../src/lib/db/npcs.ts");
const model = await fakeModel();

// Four at the docks; Kael and Mira go to the mill, Bram and Tovin stay.
async function table({ split = true } = {}) {
  const world = await openWorld({ gameSettings: { ttsEnabled: false } });
  model.pointAt(world);
  const [kael, mira, bram, tovin] = ["Kael", "Mira", "Bram", "Tovin"].map((name) => world.addHero({ name, class: "fighter", level: 3, maxHp: 30 }));
  const move = async (args) => {
    const out = await world.invoke("move_party", { visionClear: false, ...args });
    assert.equal(out.ok, true, out.error);
    return out.result;
  };
  await move({ name: "The Docks", layoutDescription: "A long quay under gulls, a chandler's shed at its end." });
  const splitNote = split ? (await move({ name: "The Old Mill", layoutDescription: "A leaning mill by a dry race.", characterIds: [kael.id, mira.id] })).note : "";
  const away = () => getParty(world.campaignId).away.map((group) => [group.place, group.ids]);
  const lines = (authorType) => listRecentMessages(world.campaignId, 60).filter((message) => message.authorType === authorType);
  const here = () => getCurrentLocation(world.campaignId)?.name;
  return { world, kael, mira, bram, tovin, move, away, lines, here, splitNote };
}

const prompt = (request) => request.messages.map((message) => (typeof message.content === "string" ? message.content : "")).join("\n");

await test("naming who goes keeps the rest elsewhere, and the table reads the split", async () => {
  const { world, kael, mira, bram, tovin, away, lines, here, splitNote } = await table();
  assert.deepEqual(away(), [["The Docks", [bram.id, tovin.id]]]);
  assert.equal(here(), "The Old Mill");
  assert.equal(world.campaign().party.away.length, 1, "the campaign the table loads carries it");
  assert.match(splitNote, /The party has split up: Kael and Mira went to The Old Mill, and Bram and Tovin stayed behind\./);
  assert.match(splitNote, /Elsewhere now: Bram and Tovin at The Docks\./);
  assert.deepEqual(lines("system").map((message) => message.content).filter((content) => /splits up/.test(content)), [
    "The party splits up: Kael and Mira go to The Old Mill, and Bram and Tovin stay at The Docks.",
  ]);
  void kael;
  void mira;
});

await test("the whole party moving, named or not, keeps nothing and says nothing", async () => {
  const { world, kael, mira, bram, tovin, move, away, lines } = await table({ split: false });
  await move({ name: "The Old Mill" });
  await move({ name: "The Crossroads", characterIds: [kael.id, mira.id, bram.id, tovin.id] });
  assert.deepEqual(away(), []);
  assert.equal(lines("system").some((message) => /splits up|Meanwhile|together again/.test(message.content)), false);
  void world;
});

// The read's reply: each character the words place, the way they go (0 stays) and where.
const parted = (to) => ({
  who: [
    { name: "Kael", way: 1, to, near: false, quote: "I go on alone" },
    { name: "Bram", way: 0, to: "", near: false, quote: "I wait on the quay" },
    { name: "Mira", way: 0, to: "", near: false, quote: "Mira and Tovin stay with Bram" },
    { name: "Tovin", way: 0, to: "", near: false, quote: "Mira and Tovin stay with Bram" },
  ],
  done: true,
});
const STAYS = parted("the old mill");

await test("the players' own words part the party: the storyteller is told, and its move of everyone is a move of those who go", async () => {
  const { world, kael, bram, away, lines, here } = await table({ split: false });
  world.say("player", "I wait on the quay and ask the fishermen about the tide.", bram);
  model.script([
    reply({ calls: [call("move_party", { name: "The Old Mill", layoutDescription: "A leaning mill by a dry race." })] }),
    reply({ text: "Kael slips through the mill's broken door." }),
    reply({ text: "The fishermen shrug: the tide turns at dusk." }),
  ]);
  model.parting([STAYS]);
  const dm = await model.turn(world, "Mira and Tovin stay with Bram. I go on alone to the old mill.", kael.id, kael.userId);
  assert.equal(dm.content, "Kael slips through the mill's broken door.");
  assert.equal(model.partingRequests.length, 1, "one read, as the turn opened");
  assert.match(model.partingRequests[0].messages[1].content, /^The party: Kael, Mira, Bram, Tovin\nThey are at: The Docks\nThe players' words:\n\[Bram\] I wait on the quay/);
  assert.match(prompt(model.requests[0]), /By the players' own words the party parts ways this turn: Mira, Bram and Tovin do not go with Kael\. When that one goes anywhere, your first call is move_party with the place and characterIds \["/);
  // Its move named nobody, and was read as Kael's.
  const told = model.results(model.requests[1]).at(-1).result.note;
  assert.match(told, /The party has split up: Kael went to The Old Mill, and Mira, Bram and Tovin stayed behind\./);
  assert.ok(lines("system").some((message) => message.content === "The party splits up: Kael goes to The Old Mill, and Mira, Bram and Tovin stay at The Docks."));
  // What Bram said in the same beat is still owed: the scene cuts to the docks for it.
  await settleQueue(world.campaignId);
  assert.equal(here(), "The Docks");
  assert.deepEqual(away(), [["The Old Mill", [kael.id]]]);
  assert.deepEqual(lines("dm").map((message) => message.content), ["Kael slips through the mill's broken door.", "The fishermen shrug: the tide turns at dusk."]);
  assert.equal(getParty(world.campaignId).parting, null, "the read is spent");
});

await test("a storyteller that records no move at all is put right by the server, at a place on record the players named", async () => {
  const { world, kael, mira, bram, tovin, move, away, lines, here } = await table({ split: false });
  // The mill is a place the story has: the party has been there and back.
  await move({ name: "The Old Mill", layoutDescription: "A leaning mill by a dry race." });
  await move({ name: "The Docks" });
  model.script([reply({ text: "Kael slips off along the dry race toward the mill." })]);
  model.parting([STAYS]);
  const dm = await model.turn(world, "Mira and Tovin stay with Bram, I wait on the quay he says. I go on alone to the old mill.", kael.id, kael.userId);
  assert.equal(dm.content, "Kael slips off along the dry race toward the mill.");
  assert.equal(here(), "The Old Mill", "by the name the record has it under");
  assert.deepEqual(away(), [["The Docks", [mira.id, bram.id, tovin.id]]]);
  assert.ok(lines("system").some((message) => message.content === "The party splits up: Kael goes to The Old Mill, and Mira, Bram and Tovin stay at The Docks."));
  assert.equal(getParty(world.campaignId).parting, null);
  // With no place named there is nowhere to put the scene: the party stays as it was.
  const unnamed = await table({ split: false });
  model.script([reply({ text: "Kael slips off into the dusk." })]);
  model.parting([parted("")]);
  await model.turn(unnamed.world, "Mira and Tovin stay with Bram, I wait on the quay he says. I go on alone.", unnamed.kael.id, unnamed.kael.userId);
  assert.deepEqual(unnamed.away(), []);
  assert.equal(getParty(unnamed.world.campaignId).parting, null);
});

// Nobody's words are on any list here, so the storyteller starts at once. The
// reading is made where its answer first matters, and the parting still stands.
await test("a parting in words no list knows is read where everyone is moved, or as the turn ends, and nowhere else", async () => {
  const words = "I walk down to the old mill.";
  const mind = "I mind the boat.";
  const reading = () => ({
    who: [
      { name: "Kael", way: 1, to: "the old mill", near: false, quote: words },
      { name: "Bram", way: 0, to: "", near: false, quote: mind },
      { name: "Mira", way: 0, to: "", near: false, quote: "I help Bram." },
      { name: "Tovin", way: 0, to: "", near: false, quote: "I splice a rope." },
    ],
    done: true,
  });
  const posts = (run) => {
    run.world.say("player", mind, run.bram);
    run.world.say("player", "I help Bram.", run.mira);
    run.world.say("player", "I splice a rope.", run.tovin);
  };
  // A place the story has not got: asked when the storyteller moves everyone.
  const moved = await table({ split: false });
  posts(moved);
  model.script([
    reply({ calls: [call("move_party", { name: "The Old Mill", layoutDescription: "A leaning mill by a dry race." })] }),
    reply({ text: "Kael slips through the mill's broken door." }),
    reply({ text: "On the quay the rope comes together." }),
  ]);
  model.parting([reading()]);
  await model.turn(moved.world, words, moved.kael.id, moved.kael.userId);
  assert.equal(model.partingRequests.length, 1, "one read, at the move");
  assert.doesNotMatch(prompt(model.requests[0]), /parts ways/, "the storyteller did not wait for it");
  assert.ok(moved.lines("system").some((message) => message.content === "The party splits up: Kael goes to The Old Mill, and Mira, Bram and Tovin stay at The Docks."));
  await settleQueue(moved.world.campaignId);
  // No move in the whole turn, and a place on record was named: read at the end.
  const told = await table({ split: false });
  await told.move({ name: "The Old Mill", layoutDescription: "A leaning mill by a dry race." });
  await told.move({ name: "The Docks" });
  posts(told);
  const later = "I walk down the steps. The old mill has to be looked at.";
  model.script([reply({ text: "Kael slips off along the dry race toward the mill." }), reply({ text: "On the quay the rope comes together." })]);
  const late = reading();
  late.who[0].quote = later;
  model.parting([late]);
  await model.turn(told.world, later, told.kael.id, told.kael.userId);
  assert.equal(model.partingRequests.length, 1, "one read, as the turn ended");
  assert.ok(told.lines("system").some((message) => message.content === "The party splits up: Kael goes to The Old Mill, and Mira, Bram and Tovin stay at The Docks."));
  await settleQueue(told.world.campaignId);
  // A round nobody is moved in asks for nothing at all.
  const quiet = await table({ split: false });
  posts(quiet);
  model.parting([]);
  model.script([reply({ text: "Kael looks over the steps." })]);
  await model.turn(quiet.world, "I walk down the steps and look at the water.", quiet.kael.id, quiet.kael.userId);
  assert.equal(model.partingRequests.length, 0);
  assert.deepEqual(quiet.away(), []);
});

// Arc run 2026-12-26: the reader answered "through the door" for a hero who
// stood in front of one, the server moved her there by itself, and a place
// called "Through the door" stood on the map and in the export from then on.
await test("the server never makes a place out of the reader's words: a place the story does not have is the storyteller's to name", async () => {
  const { world, kael, away, here } = await table({ split: false });
  model.script([reply({ text: "Kael slips off along the dry race toward the mill." })]);
  model.parting([STAYS]);
  await model.turn(world, "Mira and Tovin stay with Bram, I wait on the quay he says. I go on alone to the old mill.", kael.id, kael.userId);
  assert.equal(here(), "The Docks");
  assert.deepEqual(away(), []);
  assert.deepEqual(listLocations(world.campaignId).map((location) => location.name), ["The Docks"], "no place was made");
  assert.equal(getParty(world.campaignId).parting, null);
  // The run's own turn: nobody wrote "through", so nobody parts, nothing is
  // told of a parting, and the map keeps its one place.
  const run = await table({ split: false });
  const [grusha, , , pip] = [run.kael, run.mira, run.bram, run.tovin];
  run.world.say("player", "Tovin nocks an arrow and stands off to one side, out of the line of whatever comes out.", pip);
  model.script([reply({ text: "The ward-light gutters, and the door swings in." })]);
  model.parting([
    {
      who: [
        { name: "Kael", way: 1, to: "through the door", near: false, quote: `Kael plants herself in front of the door, axe raised, between it and everyone else. "Orsk. I'm coming."` },
        { name: "Tovin", way: 0, to: "", near: true, quote: "Tovin nocks an arrow and stands off to one side, out of the line of whatever comes out." },
      ],
      done: true,
    },
  ]);
  await model.turn(run.world, `Kael plants herself in front of the door, axe raised, between it and everyone else. "Orsk. I'm coming."`, grusha.id, grusha.userId);
  assert.doesNotMatch(prompt(model.requests[0]), /parts ways/);
  assert.deepEqual(run.away(), []);
  assert.deepEqual(listLocations(run.world.campaignId).map((location) => location.name), ["The Docks"]);
});

await test("the read is asked only where it can matter: not of speech alone, a party of one, or a table whose outcome check is off", async () => {
  const { world, kael, away } = await table({ split: false });
  model.script([reply({ calls: [call("move_party", { name: "The Old Mill" })] }), reply({ text: "The mill leans over its dry race." })]);
  model.parting([]);
  // Nobody's post speaks of staying, going alone or a second place, so the
  // round does not wait for the answer.
  await model.turn(world, "We all walk up to the old mill.", kael.id, kael.userId);
  assert.equal(model.partingRequests.length, 0);
  assert.deepEqual(away(), []);
  assert.doesNotMatch(prompt(model.requests[0]), /parts ways/);
  model.script([reply({ text: "The miller's cat watches." })]);
  model.parting([]);
  await model.turn(world, '"Is anyone home?"', kael.id, kael.userId);
  assert.equal(model.partingRequests.length, 0, "words spoken aloud move nobody");
  const alone = await openWorld({ gameSettings: { ttsEnabled: false } });
  model.pointAt(alone);
  const hero = alone.addHero({ name: "Sola", class: "fighter", level: 3 });
  model.script([reply({ text: "Sola walks up to the mill." })]);
  model.parting([]);
  await model.turn(alone, "I walk up to the old mill.", hero.id, hero.userId);
  assert.equal(model.partingRequests.length, 0, "one character cannot part");
  const spoken = await table({ split: false });
  model.script([reply({ text: "The mill leans over its dry race." })]);
  model.parting([]);
  await model.turn(spoken.world, "I scout ahead to the old mill.", spoken.kael.id, spoken.kael.userId);
  assert.equal(model.partingRequests.length, 1, "one who scouts ahead may have left the others");
  // No list of words reads another language, so there the reader is asked.
  const german = await openWorld({ gameSettings: { ttsEnabled: false, tableLanguage: "german" } });
  model.pointAt(german);
  const [erste] = ["Ada", "Bo"].map((name) => german.addHero({ name, class: "fighter", level: 3 }));
  model.script([reply({ text: "Die Mühle lehnt sich über den trockenen Graben." })]);
  model.parting([]);
  await model.turn(german, "Ich gehe zur alten Mühle.", erste.id, erste.userId);
  assert.equal(model.partingRequests.length, 1);
  const unchecked = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: false } });
  model.pointAt(unchecked);
  const [first] = ["Ada", "Bo"].map((name) => unchecked.addHero({ name, class: "fighter", level: 3 }));
  model.script([reply({ text: "They walk up to the mill." })]);
  model.parting([]);
  await model.turn(unchecked, "I walk up to the old mill.", first.id, first.userId);
  assert.equal(model.partingRequests.length, 0);
});

await test("the AI's own second move may say that only some came", async () => {
  const { world, kael, bram, away } = await table({ split: false });
  const ai = await aiEngine(world);
  const whole = await ai.invoke("move_party", { name: "The Old Mill", visionClear: false });
  assert.equal(whole.ok, true, whole.error);
  assert.deepEqual(away(), []);
  const only = await ai.invoke("move_party", { name: "The Old Mill", visionClear: false, characterIds: [kael.id] });
  assert.equal(only.ok, true, only.error);
  assert.deepEqual(away().map(([place, ids]) => [place, ids.length]), [["The Docks", 3]]);
  assert.ok(away()[0][1].includes(bram.id));
  assert.match(only.result.note, /The party has split up: Kael went to The Old Mill, and Mira, Bram and Tovin stayed behind\./);
});

// Play-test 2026-12-19 (round 1, turn 29): in a real turn Qwen sent
// move_party with a character id cut short in its middle, and the engine
// answered ok: the turn ran its location calls straight into their handler,
// past the argument door every other call passes (turn.ts
// modelCallArguments), and a ref that names nobody was read as no ref at all.
await test("a move_party in a turn whose who-goes ref names nobody is sent back, and nothing moves", async () => {
  const { world, kael, away, here } = await table({ split: false });
  const cut = `${kael.id.slice(0, 24)}000000000000`;
  model.script([
    reply({ calls: [call("move_party", { name: "The Old Mill", visionClear: true, layoutDescription: "A leaning mill by a dry race.", connections: ["The Docks"], characterIds: [cut], scene: "town" })] }),
    reply({ text: "The gulls wheel over the quay." }),
  ]);
  await model.turn(world, "I look along the quay.", kael.id, kael.userId);
  const told = model.results(model.requests[1]).at(-1).result;
  assert.match(String(told.error), /Unknown characterIds/);
  assert.equal(here(), "The Docks");
  assert.deepEqual(away(), []);
});

// Cut short in its middle it can still mean one hero only, and since
// 2026-12-28 it is read as them (id-copy-logic.ts idMeant).
await test("a move_party whose who-goes ref is one hero's id cut short takes that hero", async () => {
  const { world, kael, away } = await table({ split: false });
  const cut = kael.id.slice(0, 19) + kael.id.slice(24);
  model.script([
    reply({ calls: [call("move_party", { name: "The Old Mill", visionClear: true, layoutDescription: "A leaning mill by a dry race.", connections: ["The Docks"], characterIds: [cut], scene: "town" })] }),
    reply({ text: "The gulls wheel over the quay." }),
  ]);
  await model.turn(world, "I go to the mill alone.", kael.id, kael.userId);
  const told = model.results(model.requests[1]).at(-1).result;
  assert.equal(told.error, undefined, told.error);
  assert.equal(away().length, 1);
  assert.ok(!away()[0][1].includes(kael.id), "Kael did not go");
});

// An id of nobody in a whisper's list: the turn ran send_whisper past the
// door too, and its handler told the secret to whoever of the list it could
// find, so one hero of two read it and the model was answered ok.
await test("a send_whisper in a turn whose list names somebody and nobody is sent back, and nobody is told", async () => {
  const { world, kael, mira } = await table({ split: false });
  const { listWhispersForUser } = await import("../src/lib/db/dm-whispers.ts");
  const cut = `${kael.id.slice(0, 24)}000000000000`;
  model.script([
    reply({ calls: [call("send_whisper", { characterIds: [mira.id, cut], message: "A hooded figure is watching you both from the chandler's shed." })] }),
    reply({ text: "The gulls wheel over the quay." }),
  ]);
  await model.turn(world, "I look along the quay.", kael.id, kael.userId);
  const told = model.results(model.requests[1]).at(-1).result;
  assert.match(String(told.error), /Unknown characterIds/);
  assert.equal(told.retry, true);
  assert.deepEqual(listWhispersForUser(world.campaignId, mira.userId), [], "the hero the list did name was told nothing either");
});

// Full epic run 2027-01-01, seq 1196: Fen went to the ship, the other three
// had walked to the tavern, and the second move, which named nobody, took Fen
// along to it and left them on record at the quay.
await test("after a move of one, a second move in the same turn that names nobody is the others', where their posts put them", async () => {
  const { world, kael, mira, bram, tovin, away, lines, here } = await table({ split: false });
  world.say("player", "I play for pennies at the Keel and watch who winces.", bram);
  world.say("player", "I take a corner table and watch who is watching him.", mira);
  world.say("player", "I sit by the Keel door with my back to the wall.", tovin);
  model.script([
    reply({
      calls: [
        call("move_party", { name: "Second Chance", characterIds: [kael.id], layoutDescription: "A black hull at the east berth." }),
        call("move_party", { name: "The Salted Keel", layoutDescription: "A low tavern two streets up." }),
      ],
    }),
    reply({ text: "Bram's second verse is wrong, and one man winces." }),
  ]);
  model.parting([]);
  await model.turn(world, "I get the lads aboard the ship and bring her to the lower steps.", kael.id, kael.userId);
  assert.equal(here(), "The Salted Keel");
  assert.deepEqual(away(), [["Second Chance", [kael.id]]]);
  assert.equal(lines("system").some((message) => /Kael goes to The Salted Keel/.test(message.content)), false);
  void mira;
});

await test("but one who walks on into the next room is still the scene's own", async () => {
  const { world, kael, mira, bram, tovin, away, here } = await table({ split: false });
  world.say("player", "I mend the net.", bram);
  const ai = await aiEngine(world);
  await ai.invoke("move_party", { name: "Second Chance", characterIds: [kael.id] });
  await ai.invoke("move_party", { name: "The Captain's Cabin" });
  assert.equal(here(), "The Captain's Cabin");
  assert.deepEqual(away(), [["The Docks", [mira.id, bram.id, tovin.id]]]);
});

await test("a call for a hero whose own post puts them in this scene runs, and the record follows the post", async () => {
  const { world, kael, mira, bram, tovin, move, away } = await table({ split: false });
  await move({ name: "The Salted Keel", characterIds: [kael.id] });
  world.say("player", "I play for pennies at the Keel and watch who winces.", bram);
  world.say("player", "I take a corner table and watch who is watching him.", mira);
  world.say("player", "I stay with the boat.", tovin);
  const ai = await aiEngine(world);
  const rolled = await ai.invoke("request_roll", { characterId: mira.id, kind: "skill_check", skill: "Perception", by: "hearing", dc: 10, reason: "who is watching Bram" });
  assert.doesNotMatch(String(rolled.error ?? rolled.result?.error ?? ""), /not in this scene/);
  assert.deepEqual(away(), [["The Docks", [tovin.id]]], "the one whose own words stay is still there");
  const refused = await ai.invoke("request_roll", { characterId: tovin.id, kind: "skill_check", skill: "Perception", by: "hearing", dc: 10, reason: "the water" });
  assert.match(String(refused.error ?? refused.result?.error), /Tovin is not in this scene/);
});

await test("a room-to-room move while split moves those in the scene; going where the others are ends the split", async () => {
  const { bram, tovin, move, away, lines, here } = await table();
  const cellar = await move({ name: "The Mill Cellar" });
  assert.deepEqual(away(), [["The Docks", [bram.id, tovin.id]]]);
  assert.match(cellar.note, /Elsewhere now: Bram and Tovin at The Docks\./);
  const back = await move({ name: "The Docks" });
  assert.deepEqual(away(), []);
  assert.equal(here(), "The Docks");
  assert.match(back.note, /The party is back together at The Docks: everyone is in this scene again\./);
  assert.equal(lines("system").at(-1).content, "The party is together again at The Docks.");
});

await test("a turn's prompt says who the scene is with, and holds none of the lines of those elsewhere", async () => {
  const { world, kael, bram, away, lines } = await table();
  world.say("player", "I pick the lock on the chandler's shed.", bram);
  model.script([reply({ text: "Dust hangs in the mill's one shaft of light." }), reply({ text: "The shed's lock gives with a dry click." })]);
  const first = await model.turn(world, "I search the mill for tracks.", kael.id, kael.userId);
  assert.equal(first.content, "Dust hangs in the mill's one shaft of light.");
  const asked = prompt(model.requests[0]);
  assert.match(asked, /The party is split up\. In this scene, at The Old Mill: Kael and Mira\. Elsewhere: Bram and Tovin at The Docks\./);
  assert.match(asked, /NOT IN THIS SCENE: elsewhere, at The Docks\./);
  assert.match(asked, /I search the mill for tracks\./);
  assert.doesNotMatch(asked, /I pick the lock/, "Bram's move waits for the scene to come to him");

  // The reply owed to the docks follows as its own passage, after a cut.
  await settleQueue(world.campaignId);
  assert.equal(model.requests.length, 2, "one model call a group");
  assert.deepEqual(away(), [["The Old Mill", [kael.id, world.sheets().find((sheet) => sheet.name === "Mira").id]]]);
  const second = prompt(model.requests[1]);
  assert.match(second, /In this scene, at The Docks: Bram and Tovin\. Elsewhere: Kael and Mira at The Old Mill\./);
  assert.match(second, /Current location: The Docks/);
  const tail = model.requests[1].messages.slice(-3).map((message) => message.content);
  assert.match(tail.join("\n"), /\[Table note\] Meanwhile, at The Docks: Bram and Tovin\.[\s\S]*I pick the lock on the chandler's shed\./, "his move is the newest line, after the cut");
  assert.deepEqual(lines("dm").map((message) => message.content), ["Dust hangs in the mill's one shaft of light.", "The shed's lock gives with a dry click."]);
});

await test("a move by someone elsewhere, alone, cuts the scene to them before the reply", async () => {
  const { world, kael, bram, away, here } = await table();
  model.script([reply({ text: "Bram shoulders the shed door open." })]);
  const dm = await model.turn(world, "I force the shed door.", bram.id, bram.userId);
  assert.equal(dm.content, "Bram shoulders the shed door open.");
  assert.equal(here(), "The Docks");
  assert.deepEqual(away().map(([place]) => place), ["The Old Mill"]);
  assert.equal(model.requests.length, 1);
  assert.match(prompt(model.requests[0]), /In this scene, at The Docks: Bram and Tovin\./);
  void kael;
});

// Arc run 2026-12-26, turn 6b083b: the lone hero walked back to the others,
// and their door check, search and watch got no word and no roll.
await test("a hero who walks back to the others does not take the turn from them: what they waited to have answered is handed over", async () => {
  const { world, kael, mira, bram, away, here } = await table();
  // The scene is at the mill with Kael and Mira; Bram waits at the docks.
  world.say("player", "I check the chandler's door for tricks.", bram);
  model.script([reply({ calls: [call("move_party", { name: "The Docks" })] }), reply({ text: "Kael and Mira come down the quay as Bram runs a thumb along the door-frame." })]);
  await model.turn(world, "Mira and I walk back down to the docks.", kael.id, kael.userId);
  assert.deepEqual(away(), []);
  assert.equal(here(), "The Docks");
  const told = model.results(model.requests[1]).at(-1).result.note;
  assert.match(told, /The party is back together at The Docks: everyone is in this scene again\. Waiting on an answer here: \[Bram\] I check the chandler's door for tricks\./);
  await settleQueue(world.campaignId);
  assert.equal(model.requests.length, 2, "one turn, and no second one for a line already handed over");
  void mira;
});

// Arc run 2026-12-26, seq 1852 to 1865: the others moved into the bell
// chamber, the hero the record had elsewhere wrote that she stepped into it
// with them, and she was kept elsewhere for another turn of her own.
await test("whoever is elsewhere and writes that they go where the scene goes arrives with it, in one reply", async () => {
  const { world, kael, bram, tovin, away, lines, here } = await table();
  world.say("player", `Bram steps through the gate into the weir house itself with the others at his back. "Orsk!"`, bram);
  world.say("player", "Tovin follows him into the Weir House.", tovin);
  model.script([reply({ calls: [call("move_party", { name: "The Weir House", layoutDescription: "A low house over the sluice." })] }), reply({ text: "All four stand in the weir house." })]);
  await model.turn(world, "Mira and I go in after Bram, all together, into the Weir House.", kael.id, kael.userId);
  assert.equal(here(), "The Weir House");
  assert.deepEqual(away(), []);
  assert.equal(lines("system").at(-1).content, "The party is together again at The Weir House.");
  assert.match(model.results(model.requests[1]).at(-1).result.note, /Waiting on an answer here: \[Bram\] Bram steps through the gate/);
  await settleQueue(world.campaignId);
  assert.equal(model.requests.length, 2, "no Meanwhile turn");
  assert.equal(lines("system").some((message) => /^Meanwhile/.test(message.content)), false);
});

// Seq 1872: "Grusha is standing in the Bell Chamber right beside Tobin,
// Ilvane, Pip and Vesh" was answered in a scene of her own.
await test("whoever is elsewhere and writes that they stand where the scene is joins it before the turn, with no model asked", async () => {
  const { world, bram, tovin, away, lines, here } = await table();
  model.script([reply({ text: "Bram stands with them under the mill's one shaft of light." })]);
  model.rejoin([]);
  await model.turn(world, "Bram is standing in the Old Mill right beside Kael and Mira. He walks to the race with them.", bram.id, bram.userId);
  assert.equal(here(), "The Old Mill", "the scene stayed where it was");
  assert.deepEqual(away(), [["The Docks", [tovin.id]]], "and only the one who said so came");
  assert.ok(lines("system").some((message) => message.content === "Bram joins the others at The Old Mill."));
  assert.equal(model.rejoinRequests.length, 1, "the reader is still asked about the rest");
  const asked = prompt(model.requests[0]);
  assert.match(asked, /In this scene, at The Old Mill: Kael, Mira and Bram\. Elsewhere: Tovin at The Docks\./);
  assert.match(asked, /Bram is standing in the Old Mill right beside Kael and Mira/, "and his line is this reply's to answer");
  // Both of those elsewhere saying so ends the split with nobody asked.
  const both = await table();
  both.world.say("player", "Tovin walks up to the Old Mill.", both.tovin);
  model.script([reply({ text: "The four of them stand in the mill." })]);
  model.rejoin([]);
  await model.turn(both.world, "Bram walks up to the old mill too.", both.bram.id, both.bram.userId);
  assert.deepEqual(both.away(), []);
  assert.equal(both.lines("system").at(-1).content, "The party is together again at The Old Mill.");
  assert.equal(model.rejoinRequests.length, 0);
});

// Seq 1928: "walks through ... and joins Tobin, Ilvane and Pip there" is a
// coming together in words that name no place the record has.
await test("the reader's answer puts together those the words put together, and only those", async () => {
  const { world, bram, tovin, away, here, lines } = await table();
  model.script([reply({ text: "Bram comes up the race and falls in beside them." })]);
  model.rejoin([{ who: [{ name: "Bram", with: "Kael", quote: "Bram walks up the race and joins the others" }] }]);
  await model.turn(world, "Bram walks up the race and joins the others. They are all in one place again.", bram.id, bram.userId);
  assert.equal(model.rejoinRequests.length, 1);
  assert.match(model.rejoinRequests[0].messages[1].content, /^Group 1, at The Old Mill: Kael, Mira\nGroup 2, at The Docks: Bram, Tovin\nThe players' words:\n\[Bram\] Bram walks up the race/);
  assert.equal(here(), "The Old Mill");
  assert.deepEqual(away(), [["The Docks", [tovin.id]]]);
  assert.ok(lines("system").some((message) => message.content === "Bram joins the others at The Old Mill."));
  // A reply that names words nobody wrote changes nothing: the scene cuts to
  // him as it always did.
  const apart = await table();
  model.script([reply({ text: "Bram shoulders the shed door open." })]);
  model.rejoin([{ who: [{ name: "Bram", with: "Kael", quote: "Bram goes to the mill" }] }]);
  await model.turn(apart.world, "I force the shed door.", apart.bram.id, apart.bram.userId);
  assert.equal(apart.here(), "The Docks");
  assert.deepEqual(apart.away().map(([place]) => place), ["The Old Mill"]);
  // And when everyone the scene is with goes to the others, the scene goes.
  const gone = await table();
  model.script([reply({ text: "Kael and Mira come down the quay to the others." })]);
  model.rejoin([{ who: [{ name: "Kael", with: "Bram", quote: "Mira and Kael walk back and join Bram and Tovin" }] }]);
  await model.turn(gone.world, "Mira and Kael walk back and join Bram and Tovin.", gone.kael.id, gone.kael.userId);
  assert.equal(gone.here(), "The Docks");
  assert.deepEqual(gone.away(), []);
  assert.equal(gone.lines("system").at(-1).content, "The party is together again at The Docks.");
});

// F129: the GM agreed to put a mistaken split right and called
// update_location. One call does it now, from either scene, with no ids.
await test("move_party with characterIds [\"everyone\"] puts the whole party together where it names, for the storyteller and at the console", async () => {
  const { world, kael, away, here, lines } = await table();
  const asked = [];
  model.script([reply({ calls: [call("move_party", { name: "The Old Mill", characterIds: ["everyone"] })] }), reply({ text: "They are all in the mill, and were all along." })]);
  await model.turn(world, "I look over the millstones.", kael.id, kael.userId);
  asked.push(prompt(model.requests[0]));
  assert.match(asked[0], /One call ends the split, also when it was a mistake: move_party with name "The Old Mill" and characterIds \["everyone"\]\./);
  assert.equal(model.results(model.requests[1]).at(-1).result.ok, true, "a look moves nobody, and this call walks nobody");
  assert.deepEqual(away(), []);
  assert.equal(here(), "The Old Mill");
  assert.equal(lines("system").at(-1).content, "The party is together again at The Old Mill.");
  // At the console, from the scene of the other group.
  const other = await table();
  const out = await other.world.invoke("move_party", { name: "The Docks", characterIds: ["everyone"], visionClear: false });
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(other.away(), []);
  assert.equal(other.here(), "The Docks");
  // A party that is together is moved whole by it, and nothing is said.
  const whole = await table({ split: false });
  const moved = await whole.world.invoke("move_party", { name: "The Old Mill", characterIds: ["everyone"], visionClear: false });
  assert.equal(moved.ok, true, moved.error);
  assert.deepEqual(whole.away(), []);
  assert.equal(whole.lines("system").some((message) => /splits up|together again/.test(message.content)), false);
});

// The ruling: a split made by mistake is cheap to undo, and the place it made
// leaves the map. The run's "Through the door" stayed on the map, in every
// later prompt and in the export.
await test("a split taken back takes the place it made off the map; a party that walks back together keeps it", async () => {
  const places = (world) => listLocations(world.campaignId).map((location) => location.name).sort();
  // The mill was made by the move that split the party. The story is with
  // the two at the docks when the split is taken back there.
  const { world, bram, tovin, move, away, here, lines } = await table();
  // A passage told while the scene stood at the mill keeps that place
  // (campaign_messages.told_at_location_id).
  const { getDatabase } = await import("../src/lib/db/core.ts");
  const mill = getCurrentLocation(world.campaignId).id;
  world.say("dm", "The mill's wheel hangs still over the dry race.");
  const toldAtMill = () => getDatabase().prepare("SELECT COUNT(*) AS n FROM campaign_messages WHERE campaign_id = ? AND told_at_location_id = ?").get(world.campaignId, mill).n;
  assert.equal(toldAtMill(), 1, "the passage knows where it was told");
  await move({ name: "The Docks", characterIds: [bram.id, tovin.id] });
  assert.deepEqual(places(world), ["The Docks", "The Old Mill"]);
  assert.equal(getParty(world.campaignId).made.length, 1, "the record knows which place the split made");
  const undone = await world.invoke("move_party", { name: "The Docks", characterIds: ["everyone"], visionClear: false });
  assert.equal(undone.ok, true, undone.error);
  assert.deepEqual(away(), []);
  assert.equal(here(), "The Docks");
  assert.deepEqual(places(world), ["The Docks"], "the mill was only ever a place of that split");
  assert.match(undone.result.note, /The party is back together at The Docks: everyone is in this scene again\. The Old Mill was only ever a place of that split, and is off the map\./);
  assert.equal(lines("system").at(-1).content, "The party is together again at The Docks.");
  assert.deepEqual(getParty(world.campaignId).made, []);
  assert.ok(!getCurrentLocation(world.campaignId).connections.includes("The Old Mill"), "and no place still leads to it");
  assert.equal(toldAtMill(), 0, "and no passage still says it was told at a place that is gone");
  // Taken back where the split-off two stand, their place is where everyone is: kept.
  const there = await table();
  const kept = await there.world.invoke("move_party", { name: "The Old Mill", characterIds: ["everyone"], visionClear: false });
  assert.equal(kept.ok, true, kept.error);
  assert.deepEqual(places(there.world), ["The Docks", "The Old Mill"]);
  assert.doesNotMatch(kept.result.note, /off the map/);
  // A party that walks back together was really apart: the mill stays.
  const walked = await table();
  await walked.move({ name: "The Docks" });
  assert.deepEqual(walked.away(), []);
  assert.deepEqual(places(walked.world), ["The Docks", "The Old Mill"]);
  assert.deepEqual(getParty(walked.world.campaignId).made, [], "and the record forgets what the split made");
  // Somebody the story has put there keeps the place on the map.
  const peopled = await table();
  upsertNpc({ campaignId: peopled.world.campaignId, name: "The Miller", location: "The Old Mill" });
  await peopled.move({ name: "The Docks", characterIds: [peopled.bram.id, peopled.tovin.id] });
  await peopled.world.invoke("move_party", { name: "The Docks", characterIds: ["everyone"], visionClear: false });
  assert.deepEqual(peopled.away(), []);
  assert.deepEqual(places(peopled.world), ["The Docks", "The Old Mill"]);
  // And a place the story had before the split is never the split's.
  const known = await table({ split: false });
  await known.move({ name: "The Old Mill" });
  await known.move({ name: "The Docks" });
  await known.move({ name: "The Old Mill", characterIds: [known.kael.id] });
  await known.move({ name: "The Docks", characterIds: [known.mira.id, known.bram.id, known.tovin.id] });
  await known.world.invoke("move_party", { name: "The Docks", characterIds: ["everyone"], visionClear: false });
  assert.deepEqual(known.away(), []);
  assert.deepEqual(places(known.world), ["The Docks", "The Old Mill"]);
  void tovin;
});

await test("a call reaches only who is in the scene, whoever sends it", async () => {
  const { world, kael, bram, tovin } = await table();
  const ai = await aiEngine(world);
  const refused = await ai.invoke("request_roll", { characterId: bram.id, kind: "skill_check", skill: "perception", dc: 12, reason: "listening at the door" });
  assert.equal(refused.ok, false);
  assert.match(refused.error, /^Bram is not in this scene: the party is split up, and they are at The Docks\./);
  assert.match(refused.error, /move_party \(name "The Docks", characterIds /);
  const console = await world.invoke("heal", { characterId: tovin.id, amount: 4 });
  assert.equal(console.ok, false);
  assert.match(console.error, /^Tovin is not in this scene/);
  // Those in the scene, and the bookkeeping that reaches nowhere.
  const here = await world.invoke("heal", { characterId: kael.id, amount: 1 });
  assert.equal(here.ok, true, here.error);
  const xp = await world.invoke("party_award", { characterIds: [kael.id, bram.id], xp: 50, reason: "the night's work" });
  assert.equal(xp.ok, true, xp.error);
});

await test("a fight is where the scene is: those elsewhere are not at it", async () => {
  const { world, bram, tovin, away } = await table();
  const started = await world.invoke("start_encounter", { enemies: [{ monster: "goblin", count: 1 }] });
  assert.equal(started.ok, true, started.error);
  assert.deepEqual([...world.encounter().awayIds].sort(), [bram.id, tovin.id].sort());
  const rolled = () => world.encounter().order.flatMap((entry) => entry.characterId ?? []);
  assert.equal(rolled().some((id) => id === bram.id || id === tovin.id), false, "nobody elsewhere was asked to roll");
  // Bram runs in: his initiative roll brings him to the fight, and so to the scene.
  const arrived = await world.invoke("request_roll", { characterId: bram.id, kind: "initiative", reason: "initiative" });
  assert.equal(arrived.ok, true, arrived.error);
  assert.deepEqual(world.encounter().awayIds, [tovin.id]);
  assert.deepEqual(away(), [["The Docks", [tovin.id]]]);
});

await test("a rest is the scene's, and one taken while the scene was elsewhere passes no more time", async () => {
  const { world, kael, mira, bram, tovin, move, away } = await table();
  for (const hero of [kael, mira, bram, tovin]) {
    world.patch(hero.id, { currentHp: 5 });
  }
  const before = getClock(world.campaignId).instant;
  const night = await world.invoke("take_rest", { kind: "long" });
  assert.equal(night.ok, true, night.error);
  assert.equal(getClock(world.campaignId).instant - before, 480);
  assert.equal(world.sheet(kael.id).currentHp, 30);
  assert.equal(world.sheet(bram.id).currentHp, 5, "Bram is at the docks: this was not his rest");
  // The scene cuts to the docks, eight hours behind.
  await move({ name: "The Docks", characterIds: [bram.id, tovin.id] });
  assert.deepEqual(away().map(([place]) => place), ["The Old Mill"]);
  assert.equal(getParty(world.campaignId).cut.behind, 480);
  const theirs = await world.invoke("take_rest", { kind: "long" });
  assert.equal(theirs.ok, true, theirs.error);
  assert.equal(getClock(world.campaignId).instant - before, 480, "their night was the same night");
  assert.match(theirs.result.note, /They took the 8 hours while the scene was elsewhere, so no more time passed\./);
  assert.equal(world.sheet(bram.id).currentHp, 30);
  // That time is spent: another rest passes its own hours.
  const again = await world.invoke("take_rest", { kind: "short" });
  assert.equal(again.ok, true, again.error);
  assert.equal(getClock(world.campaignId).instant - before, 540);
});

await test("who travels with the party stays with whoever is left where they were", async () => {
  const { world, kael, mira, bram, tovin, move } = await table({ split: false });
  upsertNpc({ campaignId: world.campaignId, name: "Old Hobb", location: "The Docks" });
  const state = await world.invoke("npc_state", { name: "Old Hobb", withParty: true });
  assert.equal(state.ok, true, state.error);
  const place = () => getNpcByName(world.campaignId, "Old Hobb").location;
  await move({ name: "The Old Mill", characterIds: [kael.id, mira.id] });
  assert.equal(place(), "The Docks", "a scout going ahead takes nobody");
  await move({ name: "The Mill Cellar" });
  assert.equal(place(), "The Docks", "he is with those at the docks");
  // The scene cuts to the docks, and they set out with him.
  await move({ name: "The Docks", characterIds: [bram.id, tovin.id] });
  await move({ name: "The Lighthouse" });
  assert.equal(place(), "The Lighthouse");
});

// Arc run 2026-12-26: a guide stood with the three in the bell chamber on the
// record, and in the lone hero's scene her line still read "with the party".
// The storyteller put her at the hero's side, then told the three that she
// "went through the door" with the hero.
await test("in a scene the others are not in, who travels with them is told as with them and not here", async () => {
  const { world, kael, bram } = await table({ split: false });
  upsertNpc({ campaignId: world.campaignId, name: "Old Hobb", location: "The Docks" });
  await world.invoke("npc_state", { name: "Old Hobb", withParty: true });
  model.script([reply({ text: "The docks are quiet." })]);
  await model.turn(world, "I look along the quay.", kael.id, kael.userId);
  assert.match(prompt(model.requests[0]), /- Old Hobb: [^\n]*with the party, at The Docks/, "together, the line reads as it always did");
  // Kael and Mira go to the mill; Hobb stays with Bram and Tovin.
  await world.invoke("move_party", { name: "The Old Mill", visionClear: false, characterIds: [kael.id, world.sheets().find((sheet) => sheet.name === "Mira").id] });
  model.script([reply({ text: "Dust hangs in the mill." })]);
  await model.turn(world, "I search the mill for tracks.", kael.id, kael.userId);
  const mill = prompt(model.requests[0]);
  assert.match(mill, /- Old Hobb: [^\n]*with Bram and Tovin, NOT IN THIS SCENE, at The Docks/);
  assert.doesNotMatch(mill, /Old Hobb: [^\n]*with the party/);
  // In the scene he is in, he is with the party as before.
  model.script([reply({ text: "Hobb spits over the quay." })]);
  await model.turn(world, "I ask Hobb about the tide.", bram.id, bram.userId);
  assert.match(prompt(model.requests[0]), /- Old Hobb: [^\n]*with the party, at The Docks/);
});

model.close();
finish();
