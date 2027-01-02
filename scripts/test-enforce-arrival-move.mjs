// An arrival the narration tells is the map's only when something moved the
// party (issue 1315). A German table at the signpost asked to cross the
// wooden bridge to the pasture; the narrator told the party crossing together,
// reaching "die andere Seite" and standing at the blue bench, with no
// move_party, and the map said "Der Wegweiser" before and after a reload. The
// guard of PR 1294 caught only an arrival that named the place the player's
// words named, in the few phrasings its patterns knew.
//   - a reply that tells the party arriving somewhere with nothing moving
//     them is held back and sent once to move_party (or to tell the moment
//     again without the arrival), in any language, by the claims reader;
//   - sent once only, and never asked of a reply that moves the party;
//   - a reroll's take and a continuation, told with no tools, are held to the
//     map as the turn's own narration is.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-arrival-move");
const { getCurrentLocation } = await import("../src/lib/db/locations.ts");
const { listActiveFacts } = await import("../src/lib/db/facts.ts");
const { unmovedArrivalPrompt } = await import("../src/lib/dm/engine-boundary.ts");
const { runRenarrate } = await import("../src/lib/dm/renarrate.ts");
const { runContinueScene } = await import("../src/lib/dm/continue-scene.ts");
// The notice is the table's line in its own language (tableT).
await import("../src/lib/i18n/de-catalog.ts");

const SIGNPOST = "Der Wegweiser";
const PASTURE = "Weide";
const CROSS = "Wir gehen gemeinsam über die Holzbrücke zur Weide und bleiben dort stehen.";
const NOTICE = /nicht auf der Karte bestätigt/;

const world = await openWorld({ gameSettings: { tableLanguage: "german", ttsEnabled: false, narrationGuard: true, dmMode: "ai" } });
const mira = world.addHero({ name: "Mira", class: "ranger", level: 3 });
const model = await fakeModel();
model.pointAt(world);

// The correction, among what the call was sent: a German table's language
// line rides after it.
const correction = (index) => model.requests[index]?.messages.map((message) => String(message.content ?? "")).findLast((content) => content.startsWith("[System]")) ?? "";
const asked = () => model.readerRequests.map((request) => String(request.messages?.at(-1)?.content ?? "")).filter((content) => content.startsWith("Ask:"));
const askedArrival = () => asked().filter((content) => /^Ask: [^\n]*\barrived\b/.test(content));
const atSignpost = async () => {
  if (getCurrentLocation(world.campaignId)?.name !== SIGNPOST) {
    assert.ok((await world.invoke("move_party", { name: SIGNPOST, visionClear: false, layoutDescription: "Ein Wegweiser am Bach." })).ok);
  }
};
const arrived = (quote, place = null) => ({ kind: "arrived", place, quote });
const move = () => call("move_party", { name: PASTURE, visionClear: false, layoutDescription: "Eine Weide mit einer blauen Bank." });

await test("The reported turn: the crossing told with no move stands while it is sent once to move_party, the map follows, and what the reply goes on to is read after it.", async () => {
  await atSignpost();
  const quote = "erreicht die andere Seite";
  const told = `Ihr überquert gemeinsam die Holzbrücke und ${quote}. Vor euch liegt die Weide, und mitten im Gras steht die blaue Bank.`;
  const after = "Das Gras der Weide ist feucht vom Tau, und hinter der Bank wartet eine fremde Gestalt mit einer verbeulten Laterne.";
  model.script([reply({ text: told }), reply({ text: `${told}\n\n${after}`, calls: [move()] })]);
  model.claims([{ for: "Holzbrücke", claims: [arrived(quote)] }]);
  const dm = await model.turn(world, CROSS, mira.id, mira.userId);
  const [read] = askedArrival();
  assert.ok(read, `the reply was not read for an arrival: ${asked().join("\n---\n")}`);
  assert.match(read, /Map location: "Der Wegweiser"/);
  assert.equal(correction(1), unmovedArrivalPrompt({ kind: "arrived", place: "", quote }, SIGNPOST, null, true), `the model was not sent back to move_party: ${correction(1)}`);
  // The move made the crossing true, so the telling that waited on it is the
  // turn's: told again it came back word for word, ten seconds later (full epic
  // run 2027-01-01, #9). What follows it is not lost to the correction (arc run
  // 2026-12-26, src/lib/dm/draft-keep-logic.ts).
  assert.equal(model.served(), 2);
  assert.equal(getCurrentLocation(world.campaignId)?.name, PASTURE, "the map did not follow the crossing");
  assert.equal(dm?.content, `${told}\n\n${after}`, `the crossing the move made true was lost, or told twice: ${dm?.content}`);
});

await test("Not there yet: told again without the arrival, the party stays where the map has them.", async () => {
  await atSignpost();
  const quote = "steht ihr schon auf der Weide";
  const told = `Ein paar Schritte über die Bohlen, und ${quote}.`;
  const retold = "Mira hält euch an der Brücke zurück: Eine Bohle ist gebrochen, und der Bach rauscht darunter.";
  model.script([reply({ text: told }), reply({ text: retold })]);
  model.claims([{ for: "Bohlen", claims: [arrived(quote, PASTURE)] }]);
  const dm = await model.turn(world, CROSS, mira.id, mira.userId);
  assert.equal(correction(1), unmovedArrivalPrompt({ kind: "arrived", place: PASTURE, quote }, SIGNPOST, null, true));
  assert.match(correction(1), /move_party with the place's name \(Weide\)/);
  assert.equal(model.served(), 2);
  assert.equal(getCurrentLocation(world.campaignId)?.name, SIGNPOST);
  assert.ok(dm?.content.includes(retold), `the retelling did not stand: ${dm?.content}`);
});

const arrivalNotes = () => listActiveFacts(world.campaignId).filter((fact) => /^unmoved arrival from/.test(fact.subject));
const lastPrompt = () => model.requests.at(-1)?.messages.map((message) => String(message.content ?? "")).join("\n") ?? "";

await test("Sent back once only: a reply that tells the arrival again with no move stands; it is read once more as the turn ends, and the next turn's GM reads one note that names move_party and the place.", async () => {
  await atSignpost();
  const told = "Gemeinsam überquert ihr den Bach, und schon steht ihr vor der blauen Bank.";
  const retold = "Ihr steht nun auf der Weide, gleich neben der blauen Bank.";
  model.script([reply({ text: told }), reply({ text: retold })]);
  const again = { for: "gleich neben", claims: [arrived("Ihr steht nun auf der Weide", PASTURE)] };
  model.claims([{ for: "überquert ihr den Bach", claims: [arrived("steht ihr vor der blauen Bank")] }, again, again, again]);
  const dm = await model.turn(world, CROSS, mira.id, mira.userId);
  assert.equal(model.served(), 2, "the model was sent back twice");
  assert.ok(dm?.content.includes(retold), `the second telling did not stand: ${dm?.content}`);
  const [note] = arrivalNotes();
  assert.ok(note, "no note was left for the arrival the turn could no longer correct");
  assert.equal(note.knownBy, "dm");
  assert.match(note.fact, /had the party reach Weide \("Ihr steht nun auf der Weide"\), but nothing moved them: the map still has them at Der Wegweiser\. If they are there, call move_party with that place before anything else/);
  // The next turn reads it, and a move answers it.
  model.script([reply({ text: "Der Wind streicht über das Gras." })]);
  model.claims([]);
  await model.turn(world, "Ich sehe mich um.", mira.id, mira.userId);
  assert.match(lastPrompt(), /had the party reach Weide/);
  assert.equal(arrivalNotes().length, 0, "a note lasts the one exchange it was written for");
});

await test("The turn's last reply, which no correction can follow, tells an arrival: the note is written, and a move made since takes it out of the prompt.", async () => {
  await atSignpost();
  const busy = Array.from({ length: 3 }, (_, at) => reply({ calls: [call("record_event", { characterId: mira.id, kind: "story", summary: `Mira hielt Ausschau, Moment ${at + 1} am Bach ${Date.now()}.` })] }));
  const last = "Ihr überquert die Holzbrücke und steht auf der Weide, die blaue Bank vor euch.";
  model.script([...busy, reply({ text: last })]);
  const stands = { for: "steht auf der Weide", claims: [arrived("steht auf der Weide", PASTURE)] };
  model.claims([stands, stands, stands]);
  await model.turn(world, "Ich halte Ausschau.", mira.id, mira.userId);
  assert.equal(arrivalNotes().length, 1, "the last reply's arrival left no note");
  assert.ok((await world.invoke("move_party", { name: PASTURE, visionClear: false, layoutDescription: "Eine Weide mit einer blauen Bank." })).ok);
  model.script([reply({ text: "Die Bank ist kalt vom Tau." })]);
  model.claims([]);
  await model.turn(world, "Ich setze mich.", mira.id, mira.userId);
  assert.doesNotMatch(lastPrompt(), /had the party reach/, "the note outlived the move it asked for");
});

await test("A reply that moves the party is never read for an arrival: its arrival is the map's.", async () => {
  await atSignpost();
  const told = "Ihr überquert die Holzbrücke und erreicht die Weide mit der blauen Bank.";
  model.script([reply({ text: told, calls: [move()] }), reply({ text: "Der Wind streicht über das Gras." })]);
  model.claims([]);
  await model.turn(world, CROSS, mira.id, mira.userId);
  assert.equal(askedArrival().length, 0, `a reply that moved the party was read for an arrival: ${askedArrival().join("\n---\n")}`);
  assert.equal(getCurrentLocation(world.campaignId)?.name, PASTURE);
});

await test("A reroll's take and a continuation have no tools: an arrival a reroll tells that the turn never made is cut with the table's notice, as the turn's own narration is.", async () => {
  await atSignpost();
  const stay = "Mira deutet auf die Holzbrücke. Der Bach ist hier schmal und ruhig.";
  model.script([reply({ text: stay })]);
  model.claims([]);
  const dm = await model.turn(world, CROSS, mira.id, mira.userId);
  assert.equal(getCurrentLocation(world.campaignId)?.name, SIGNPOST);

  model.script([reply({ text: "Ihr erreicht die Weide. Die blaue Bank steht mitten im Gras." })]);
  const rerolled = await runRenarrate({ campaignId: world.campaignId, messageId: dm.id, guidance: "" });
  assert.ok("message" in rerolled, `the reroll failed: ${JSON.stringify(rerolled)}`);
  assert.match(rerolled.message.content, NOTICE, `the reroll's arrival stood: ${rerolled.message.content}`);
  assert.doesNotMatch(rerolled.message.content, /blaue Bank/);
});

await test("A continuation has no tools either: its arrival the turn never made is cut the same way.", async () => {
  await atSignpost();
  model.script([reply({ text: "Mira prüft die Bohlen der Holzbrücke. Sie halten." })]);
  model.claims([]);
  const dm = await model.turn(world, CROSS, mira.id, mira.userId);
  assert.equal(getCurrentLocation(world.campaignId)?.name, SIGNPOST);
  model.script([reply({ text: "Ihr erreicht die Weide, und die blaue Bank wartet im Gras." })]);
  const continued = await runContinueScene({ campaignId: world.campaignId, messageId: dm.id });
  assert.ok("message" in continued, `the continuation failed: ${JSON.stringify(continued)}`);
  assert.match(continued.message.content, NOTICE, `the continuation's arrival stood: ${continued.message.content}`);
  assert.doesNotMatch(continued.message.content, /blaue Bank wartet/);
});

await test("A reroll of a turn that did move keeps its arrival.", async () => {
  await atSignpost();
  model.script([reply({ calls: [move()] }), reply({ text: "Ihr steht auf der Weide." })]);
  model.claims([]);
  const dm = await model.turn(world, CROSS, mira.id, mira.userId);
  assert.equal(getCurrentLocation(world.campaignId)?.name, PASTURE);
  model.script([reply({ text: "Ihr erreicht die Weide. Die blaue Bank glänzt in der Sonne." })]);
  const rerolled = await runRenarrate({ campaignId: world.campaignId, messageId: dm.id, guidance: "" });
  assert.ok("message" in rerolled, `the reroll failed: ${JSON.stringify(rerolled)}`);
  assert.match(rerolled.message.content, /blaue Bank glänzt/);
  assert.doesNotMatch(rerolled.message.content, NOTICE);
});

model.close();
world.close();
finish();
