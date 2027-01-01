// The Game Master's notes for a scene (src/lib/dm/scene-notes-logic.ts): what
// a scene still lacks, what a reply's notes are kept as, what the narrator is
// told, and the call after a turn that makes them (scene-notes.ts).
import assert from "node:assert/strict";
import { fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
const logic = await import("../src/lib/dm/scene-notes-logic.ts");
const { momentAhead, momentBlock, momentNote, readMomentNote, NO_SCENE_NOTES, sceneNotesOwed, sceneNotesRequest, readSceneNotes, withSceneNotes, castInScene, sceneNotesBlock, PLACE_DETAIL_REPLIES } = logic;

const { test, finish } = suite("test-scene-notes");
const BEAT = "Find who sold the ferry's bell";
const pella = { name: "Pella Roke", about: "ferrywoman" };
const written = { places: [{ name: "The Low Quay", detail: "Every mooring post wears a child's shoe." }], people: [{ name: "Pella Roke", manner: "Answers in prices.", wants: "Her oar back before the tide.", beat: BEAT }], moments: [] };

await test("A scene is asked about once: what has its notes is not asked for again.", () => {
  const scene = { places: ["The Low Quay"], people: [pella], beat: BEAT };
  assert.deepEqual(sceneNotesOwed(NO_SCENE_NOTES, scene), { places: ["The Low Quay"], people: [pella] });
  assert.equal(sceneNotesOwed(written, scene), null);
  assert.equal(sceneNotesOwed(NO_SCENE_NOTES, { places: [], people: [], beat: BEAT }), null);
});

await test("A new beat asks again for what someone wants, and keeps how they talk.", () => {
  const ask = sceneNotesOwed(written, { places: ["The Low Quay"], people: [pella], beat: "Catch the buyer" });
  assert.deepEqual(ask, { places: [], people: [{ ...pella, manner: "Answers in prices." }] });
  const read = readSceneNotes(JSON.stringify({ people: [{ name: "Pella Roke", manner: "Sings everything.", wants: "Passage out tonight." }] }), ask, "Catch the buyer");
  const kept = withSceneNotes(written, read);
  assert.deepEqual(kept.people, [{ name: "Pella Roke", manner: "Answers in prices.", wants: "Passage out tonight.", beat: "Catch the buyer" }]);
  assert.deepEqual(kept.places, written.places);
});

await test("A crowd is asked about a few at a time, and nobody twice.", () => {
  const people = ["Ada", "Bo", "ada", "Cy", "Di", "Ed"].map((name) => ({ name, about: "" }));
  assert.deepEqual(sceneNotesOwed(NO_SCENE_NOTES, { places: ["A", "B", "C"], people, beat: "" }), { places: ["A", "B"], people: [people[0], people[1], people[3], people[4]] });
});

await test("A reply is read for who was asked about, whatever else it names; one that cannot be read is not asked for again.", () => {
  const ask = { places: ["The Low Quay"], people: [pella, { name: "Ott", about: "" }] };
  const read = readSceneNotes('Here you go:\n```json\n{"places":[{"name":"the low quay","detail":"A gull with a ribbon."}],"people":[{"name":"PELLA ROKE","manner":"Counts aloud."},{"name":"A Stranger","manner":"Whispers.","wants":"You."}]}\n```', ask, BEAT);
  assert.deepEqual(read, {
    places: [{ name: "The Low Quay", detail: "A gull with a ribbon." }],
    people: [{ name: "Pella Roke", manner: "Counts aloud.", wants: "", beat: BEAT }, { name: "Ott", manner: "", wants: "", beat: BEAT }],
    moments: [],
  });
  const blank = withSceneNotes(NO_SCENE_NOTES, readSceneNotes("I cannot do that.", ask, BEAT));
  assert.equal(sceneNotesOwed(blank, { ...ask, beat: BEAT }), null);
  assert.equal(sceneNotesBlock(blank, { place: "The Low Quay", people: ["Pella Roke", "Ott"], repliesHere: 0 }), "");
});

await test("The narrator is told of who is here, and of the place while it is new.", () => {
  const cast = [
    { name: "Ott", location: "The Low Quay" },
    { name: "Pella Roke", location: "Elsewhere", aliases: ["Pell"] },
    { name: "Sorrel", location: "Elsewhere" },
    { name: "Bound Man", location: "", inView: true },
  ];
  const { named, present } = castInScene(cast, "the low quay", "Pell waves you over.");
  assert.deepEqual([named, present].map((list) => list.map((person) => person.name)), [["Pella Roke"], ["Ott", "Bound Man"]]);
  const told = (repliesHere, people = ["Pella Roke"]) => sceneNotesBlock(written, { place: "The Low Quay", people, repliesHere });
  assert.match(told(0), /^Your notes for this scene \(yours alone[^\n]*\n- Here: Every mooring post wears a child's shoe\.\n- Pella Roke talks like this: Answers in prices\. Wants now: Her oar back before the tide\.$/);
  assert.doesNotMatch(told(PLACE_DETAIL_REPLIES), /mooring/);
  assert.equal(told(PLACE_DETAIL_REPLIES, []), "");
});

await test("The big moments are the opening, and an act's last beat while it is played.", () => {
  const beats = (now, later) => [{ text: "Meet", status: "done", act: 1 }, { text: "Unmask her", status: now, act: 1 }, { text: "Flee", status: later, act: 1 }, { text: "Sail", status: "pending", act: 2 }];
  assert.deepEqual(momentAhead(beats("active", "pending"), false), { kind: "opening", beat: "" });
  assert.equal(momentAhead(beats("active", "pending"), true), null);
  assert.deepEqual(momentAhead(beats("active", "skipped"), true), { kind: "climax", beat: "Unmask her" });
  assert.equal(momentAhead([], true), null);
});

await test("A moment's note is told for its own beat; one that cannot be read is told to nobody and not asked for again.", () => {
  const climax = { kind: "climax", beat: "Unmask her" };
  const read = withSceneNotes(written, readMomentNote('{"first":"The bell rings under water.","line":"Pella: \\"I was paid.\\"","press":"Let her row or lose the bell.","kind":"opening"}', climax));
  assert.deepEqual(read.people, written.people);
  assert.match(momentBlock(momentNote(read, climax)), /^How this act comes to a head \(yours alone: hold it until play gets there[^\n]*\n- What happens: The bell rings under water\.\n- What is said: Pella: "I was paid\."\n- What it asks of them: Let her row or lose the bell\.$/);
  assert.equal(momentNote(read, { kind: "climax", beat: "Flee" }), undefined);
  const blank = readMomentNote("No.", climax);
  assert.ok(momentNote(blank, climax));
  assert.equal(momentBlock(momentNote(blank, climax)), "");
});

await test("The request says who each person is and what was told; empty parts are left out.", () => {
  const text = sceneNotesRequest({ places: [], people: [{ ...pella, manner: "Answers in prices." }] }, { story: "The bell was sold.", known: "The bell is gone.", beat: "", recent: "You step ashore." });
  assert.equal(text, "The story as planned (secret):\nThe bell was sold.\n\nWhat the players were told:\nThe bell is gone.\n\nThe last things told at the table:\nYou step ashore.\n\nPeople to note:\n- Pella Roke: ferrywoman [manner: Answers in prices.]");
});

// Through the engine: the notes are made after a turn and told on the next.
const { setStoryArc } = await import("../src/lib/db/campaigns.ts");
const { getSceneNotes } = await import("../src/lib/db/scene-notes.ts");
const { CAMPAIGN_SNAPSHOT_COLUMNS } = await import("../src/lib/dm/rollback-logic.ts");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const model = await fakeModel();
model.pointAt(world);
const hero = world.addHero({ name: "Rowan" });
const promptText = (body) => body.messages.map((message) => String(message.content ?? "")).join("\n");
const askedPeople = (text) => [...(text.split("People to note:\n")[1] ?? "").matchAll(/^- ([^:\n]+)/gm)].map((match) => match[1]);
const saga = (text) => ({ premise: "A bell was sold.", stakes: "The crossing.", acts: 1, beats: [{ act: 1, text, status: "active" }, { act: 1, text: "Ring the bell", status: "pending" }], cast: [{ id: "np1", name: "Hesk Tarrow", role: "bell buyer", agenda: "Drown the proof", status: "active" }] });
const said = async (words, told) => {
  model.script([reply({ text: told })]);
  await model.turn(world, words, hero.id, hero.userId);
  await settleQueue(world.campaignId);
};
const until = async (done) => {
  for (let wait = 0; wait < 80 && !done(); wait += 1) await new Promise((resolve) => setTimeout(resolve, 25));
};

await test("With no story planned nothing is asked.", async () => {
  model.sceneNotes([]);
  await said("I look about.", "Planks and rope.");
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(model.sceneNoteRequests.length, 0);
});

await test("After a turn the notes are made for who is here and who the story names next, and the next turn is told of who is here.", async () => {
  await world.invoke("move_party", { name: "The Low Quay", description: "A jetty." });
  await world.invoke("set_npc", { name: "Pella Roke", attitude: "indifferent", trait: "Ferrywoman with a torn sleeve.", location: "The Low Quay" });
  setStoryArc(world.campaignId, saga("Hesk Tarrow offers to buy the party off"));
  const beat = world.campaign().storyArc.beats[0].text;
  model.sceneNotes([{ places: [{ name: "The Low Quay", detail: "Every mooring post wears a child's shoe." }], people: [{ name: "Pella Roke", manner: "Answers in prices.", wants: "Her oar back." }, { name: "Hesk Tarrow", manner: "Never finishes a sum.", wants: "Silence." }] }]);
  await said("I step onto the quay.", "Pella Roke looks up from her boat.");
  await until(() => getSceneNotes(world.campaignId).people.length);
  assert.equal(model.sceneNoteRequests.length, 1);
  assert.equal(model.sceneNoteRequests[0].response_format?.json_schema.name, "scene_notes", "the reply's shape goes with the ask");
  const asked = promptText(model.sceneNoteRequests[0]);
  assert.match(asked, /- Pella Roke: Ferrywoman with a torn sleeve\.; indifferent to the party/);
  assert.match(asked, /- Hesk Tarrow: bell buyer; secretly after: Drown the proof/);
  assert.deepEqual(askedPeople(asked).slice(0, 2), ["Pella Roke", "Hesk Tarrow"], "the story's own come before the bystanders the place was peopled with");
  assert.equal(getSceneNotes(world.campaignId).people.find((note) => note.name === "Hesk Tarrow").beat, beat);
  await said("I ask her about the bell.", "She names a figure.");
  const told = promptText(model.requests[0]);
  assert.match(told, /- Here: Every mooring post wears a child's shoe\.\n- Pella Roke talks like this: Answers in prices\. Wants now: Her oar back\./);
  assert.doesNotMatch(told, /Never finishes a sum/, "someone who is not here is not told of");
  const again = model.sceneNoteRequests.slice(1).flatMap((body) => askedPeople(promptText(body)));
  assert.deepEqual(again.filter((name) => askedPeople(asked).includes(name)), [], "nobody is asked about twice, one the reply left out included");
});

await test("The notes are no part of the campaign the routes read, and are rewound with their chapter.", () => {
  assert.doesNotMatch(JSON.stringify(world.campaign()), /mooring post/);
  assert.ok(CAMPAIGN_SNAPSHOT_COLUMNS.includes("scene_notes_json"));
});

model.close();
await finish();
