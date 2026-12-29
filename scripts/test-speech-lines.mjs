// Who speaks each quoted line, stored with the message when it is written
// (src/lib/dm/speech-lines.ts): the claims reader names the speakers of a
// model's narration, in any language; a person's prose is read from its
// words, with English pronouns at an English table only. A reroll or an edit
// keeps the speakers of the lines it left alone. Runs whole turns against a
// scripted fake model on a real database.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-speech-lines");
const world = await openWorld({ gameSettings: { ttsEnabled: false, tableLanguage: "italian" } });
const english = await openWorld({ gameSettings: { ttsEnabled: false } });
const later = await openWorld({ gameSettings: { ttsEnabled: false } });

const npcs = await import("../src/lib/db/npcs.ts");
const messages = await import("../src/lib/db/messages.ts");
const { narratedLines, personLines } = await import("../src/lib/dm/speech-lines.ts");
const { mergeLines } = await import("../src/lib/dm/speech.ts");
const { runRenarrate, selectRenarrateVariant } = await import("../src/lib/dm/renarrate.ts");
const { setStoryArc } = await import("../src/lib/db/campaigns.ts");
const { normalizeStoryArc } = await import("../src/lib/dm/arc-logic.ts");
const { rereadSpeakers } = await import("../src/lib/dm/speech-reread.ts");
const { castForSeat } = await import("../src/lib/dm/cast.ts");
// The cast's touch is weighed on the next turn of the event loop, and the
// re-read it starts reads in batches: wait until `done` holds.
async function until(done, ms = 3000) {
  for (const started = Date.now(); Date.now() - started < ms; ) {
    if (done()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

const kara = world.addHero({ name: "Kara", class: "fighter", level: 3 });
const marla = npcs.upsertNpc({ campaignId: world.campaignId, name: "Marla Venn", gender: "Female" });
const said = (message) => message.speech.map((entry) => `${entry.speaker.name}: ${entry.line}`);

const model = await fakeModel();
model.pointAt(world);

await test("A turn stores who the reader says speaks each line, and never a person the prose does not name.", async () => {
  model.script([reply({ text: "Marla alza lo sguardo. «Sei tornato.»" })]);
  model.claims([[{ kind: "speaker", ref: marla.id, quote: "Sei tornato" }]]);
  const message = await model.turn(world, "Entro nella locanda.", kara.id);
  assert.deepEqual(message.speech, [{ line: "Sei tornato.", speaker: { kind: "npc", id: marla.id, name: "Marla Venn" } }]);
  const turnRead = model.readerRequests.find((request) => /Ask: .+, speaker/.test(request.messages[1].content));
  assert.match(turnRead.messages[0].content, /a speaker claim for every quoted line/, "a turn asks who speaks beside the other kinds");

  model.script([reply({ text: "Una figura incappucciata sussurra: «Fuggite.»" })]);
  model.claims([[{ kind: "speaker", ref: marla.id, quote: "Fuggite" }]]);
  const hidden = await model.turn(world, "Chi c'è?", kara.id);
  assert.deepEqual(hidden.speech, [], "the hooded figure stays nobody's, whoever the reader guesses");
});

await test("How a line is said is stored beside its speaker, never in its words, and an edit keeps it.", async () => {
  const text = "Marla si china verso di te. «Non fidarti di lui.» Poi si raddrizza. «Un'altra birra?»";
  model.script([reply({ text })]);
  model.claims([[
    { kind: "speaker", ref: marla.id, quote: "Non fidarti di lui", how: "whisper" },
    { kind: "speaker", ref: marla.id, quote: "Un'altra birra", how: "growly" },
  ]]);
  const told = await model.turn(world, "Chi è quello?", kara.id);
  assert.equal(told.content, text, "the story reads as the storyteller wrote it");
  assert.deepEqual(told.speech.map((entry) => [entry.line, entry.speaker.name, entry.how]), [
    ["Non fidarti di lui.", "Marla Venn", "whisper"],
    ["Un'altra birra?", "Marla Venn", undefined],
  ]);
  const edited = text.replace("Poi si raddrizza.", "Poi ride.");
  const kept = messages.updateMessageContent(told.id, edited, mergeLines(told.speech, personLines(world.campaign(), edited)));
  assert.equal(kept.speech.find((entry) => entry.line === "Non fidarti di lui.").how, "whisper");
});

await test("A line the reader leaves out gets the structural reading, so a split line and an unread reply still find their speaker.", async () => {
  model.script([reply({ text: "«Partiamo all'alba», disse Marla, «e non un momento dopo.»" })]);
  model.claims([[{ kind: "speaker", ref: marla.id, quote: "Partiamo all'alba" }]]);
  const split = await model.turn(world, "Quando partiamo?", kara.id);
  assert.deepEqual(said(split), ["Marla Venn: Partiamo all'alba", "Marla Venn: e non un momento dopo."]);
  model.script([reply({ text: "«Silenzio», ordina Marla." })]);
  model.claims([[]]);
  const unread = await model.turn(world, "Parlo forte.", kara.id);
  assert.deepEqual(said(unread), ["Marla Venn: Silenzio"]);
});

await test("The structural reading never gives a model's line to a party character; the reader still may.", async () => {
  const text = "Kara guarda la porta, poi Marla si avvicina. «Andiamo.»";
  assert.deepEqual(personLines(world.campaign(), text).map((entry) => entry.speaker.name), ["Kara"], "a person's prose reads the first name");
  model.script([reply({ text })]);
  model.claims([[]]);
  const unread = await model.turn(world, "Aspetto.", kara.id);
  assert.deepEqual(unread.speech, [], "left to the narrator, not given to Kara");
  // Words the player gave her: a line no player wrote is cut from the story
  // (pc-speech-logic.ts).
  model.script([reply({ text: "Kara alza la spada. «Andiamo.»" })]);
  model.claims([[{ kind: "speaker", ref: kara.id, quote: "Andiamo" }]]);
  const read = await model.turn(world, "Dico: andiamo.", kara.id);
  assert.deepEqual(said(read), ["Kara: Andiamo."]);
});

await test("An NPC the same reply registers speaks their first line under their new row.", async () => {
  model.script([
    reply({ text: "Bruno apre la porta. «Benvenuti alla forgia.»", calls: [call("set_npc", { name: "Bruno", gender: "Male" })] }),
    reply({ text: "Il fuoco crepita." }),
  ]);
  model.claims([[{ kind: "speaker", ref: "new:Bruno", quote: "Benvenuti alla forgia" }]]);
  const message = await model.turn(world, "Saluto il fabbro.", kara.id);
  const bruno = npcs.getNpcByName(world.campaignId, "Bruno");
  assert.ok(bruno);
  assert.deepEqual(message.speech, [{ line: "Benvenuti alla forgia.", speaker: { kind: "npc", id: bruno.id, name: "Bruno" } }]);
});

// Issue 1027: the story plan named Captain Mira, GAME STATE listed her, and the
// narrator brought her on stage without set_npc. With no row she was nobody
// the table knew, so her lines had no face, no theatre insert and no voice.
await test("The story plan's cast speaks before the narrator registers them, and is registered by the line.", async () => {
  const jason = english.addHero({ name: "Jason", class: "rogue", level: 3 });
  setStoryArc(
    english.campaignId,
    normalizeStoryArc({
      premise: "A bandit lord raids Blackhaven.",
      beats: [{ text: "Take the contract.", status: "active", act: 1 }, { text: "Find Kethan.", act: 1 }],
      cast: [
        { name: "Captain Mira", role: "town protector", agenda: "End Kethan's raids." },
        { name: "Old Sabel", role: "fence", agenda: "Stay rich." },
      ],
    }),
  );
  const [mira, sabel] = english.campaign().storyArc.cast;
  const text =
    "Across from you, a stout clerk—Captain Mira, the town’s unofficial protector—leans back in a chair. Her eyes narrow as she watches you. She slides a parchment across the table, her voice low and urgent. “Word’s that the bandit lord has been raiding the outskirts.”\n\nShe hands you the contract. “Pay’s enough to keep you off the streets.”";
  model.pointAt(english);
  model.script([reply({ text })]);
  model.claims([[{ kind: "speaker", ref: `plan:${mira.id}`, quote: "Word’s that the bandit lord" }]]);
  const message = await model.turn(english, "I head to the tavern.", jason.id);
  const turnRead = model.readerRequests.findLast((request) => /Speaker refs:/.test(request.messages[1].content));
  assert.match(turnRead.messages[1].content, new RegExp(`"plan:${mira.id}" for Captain Mira`), "the reader is offered the planned speaker");
  const row = npcs.getNpcByName(english.campaignId, "Captain Mira");
  assert.ok(row, "the line registered her");
  assert.equal(row.arcCastId, mira.id, "linked to the plan's cast, as set_npc links her");
  assert.equal(row.agency.goals.ambition, "End Kethan's raids.");
  assert.deepEqual(said(message), [
    "Captain Mira: Word’s that the bandit lord has been raiding the outskirts.",
    "Captain Mira: Pay’s enough to keep you off the streets.",
  ]);
  assert.ok(message.speech.every((entry) => entry.speaker.id === row.id), "both lines carry her row, so they find her face and voice");
  assert.equal(npcs.getNpcByName(english.campaignId, "Old Sabel"), null, "a planned person who never speaks is not registered");

  // Left to the structural reading when the reader gives nobody, the set-off
  // name still finds a planned speaker.
  model.script([reply({ text: "At the counter, a thin man—Old Sabel—counts his coins. He does not look up. “No credit.”" })]);
  model.claims([[]]);
  const unread = await model.turn(english, "I ask the fence for credit.", jason.id);
  const fence = npcs.getNpcByName(english.campaignId, "Old Sabel");
  assert.ok(fence);
  assert.deepEqual(unread.speech, [{ line: "No credit.", speaker: { kind: "npc", id: fence.id, name: "Old Sabel" } }]);
  assert.equal(fence.arcCastId, sabel.id);
});

await test("A planned person the story has written out, or one sharing a hero's name, is never registered by a line.", () => {
  const gone = normalizeStoryArc({
    premise: "A bandit lord raids Blackhaven.",
    beats: [{ text: "Take the contract.", status: "active", act: 1 }, { text: "Find Kethan.", act: 1 }],
    cast: [{ name: "Brother Tam", role: "priest", agenda: "Pray." }, { name: "Jason", role: "a hero's double", agenda: "None." }],
  });
  gone.cast[0].status = "gone";
  setStoryArc(english.campaignId, gone);
  assert.deepEqual(personLines(english.campaign(), "“Pray with me,” says Brother Tam."), []);
  assert.equal(npcs.getNpcByName(english.campaignId, "Brother Tam"), null);
  const lines = personLines(english.campaign(), "“Follow me,” says Jason.");
  assert.equal(lines[0]?.speaker.kind, "pc", "the hero speaks as their sheet");
  assert.equal(npcs.getNpcByName(english.campaignId, "Jason"), null);
});

// Issue 1027, the rest of it: a newcomer the narrator makes up and never
// registers. The reader names them; the prose, read with that name, must agree.
await test("A newcomer the narration names speaks as themselves once the prose agrees with the reader, and is registered.", async () => {
  const pell = later.addHero({ name: "Pell", class: "rogue", level: 2 });
  model.pointAt(later);
  model.script([reply({ text: "Behind the counter a broad smith wipes his hands. “Iron’s dear this season,” says Tomas Reed. He nods at the rack. “Swords are in the back.”" })]);
  model.claims([[{ kind: "speaker", name: "Tomas Reed", quote: "Iron’s dear this season" }]]);
  const message = await model.turn(later, "I ask about swords.", pell.id);
  const tomas = npcs.getNpcByName(later.campaignId, "Tomas Reed");
  assert.ok(tomas, "the line registered him");
  assert.deepEqual(message.speech, [
    { line: "Iron’s dear this season,", speaker: { kind: "npc", id: tomas.id, name: "Tomas Reed" } },
    { line: "Swords are in the back.", speaker: { kind: "npc", id: tomas.id, name: "Tomas Reed" } },
  ], "the line the reader named and the one the prose carries on to him");
  const asked = model.readerRequests.findLast((request) => /Ask: .*speaker/.test(request.messages[1].content));
  assert.match(asked.messages[0].content, /give their name instead of a ref/, "the reader may name someone the table does not list");
  assert.match(asked.messages[1].content, /Speaker refs: \(none\)/, "asked though the passage names nobody listed");

  // The prose does not give the line to the name, so nobody is registered.
  model.script([reply({ text: "The Rusted Flagon is quiet tonight. “Welcome,” a voice calls from the back." })]);
  model.claims([[{ kind: "speaker", name: "Rusted Flagon", quote: "Welcome" }]]);
  const place = await model.turn(later, "I step inside.", pell.id);
  assert.deepEqual(place.speech, [], "a place is nobody's voice");
  assert.equal(npcs.getNpcByName(later.campaignId, "Rusted Flagon"), null);
  model.script([reply({ text: "A guard leans on his spear. “Move along.”" })]);
  model.claims([[{ kind: "speaker", name: "guard", quote: "Move along" }]]);
  const guard = await model.turn(later, "I loiter.", pell.id);
  assert.deepEqual(guard.speech, [], "someone only described is not named");
  model.script([reply({ text: "“Halt,” says Captain Orla." })]);
  model.claims([[{ kind: "speaker", name: "Captain Vey", quote: "Halt" }]]);
  const wrong = await model.turn(later, "I stop.", pell.id);
  assert.equal(npcs.getNpcByName(later.campaignId, "Captain Vey"), null, "a name the prose never writes is nobody");
  assert.deepEqual(wrong.speech, []);
});

// Issue 1679: the reader said nothing of an innkeeper the narration introduced
// by name, and his first lines were told in the story's own voice.
await test("A newcomer the narration introduces by name speaks as themselves though the reader left them out.", async () => {
  model.pointAt(later);
  model.script([reply({ text: "The innkeeper — a broad, grey-haired man named Osric Penn who has run this place for years — wipes a mug and looks at Pell.\n\n“Take it off my hands, you mean.” He sets the mug down. “That’s not mine to give.”" })]);
  model.claims([[]]);
  const message = await model.turn(later, "I ask about the bounty.");
  const osric = npcs.getNpcByName(later.campaignId, "Osric Penn");
  assert.ok(osric, "he is among the people the table knows");
  assert.deepEqual((message.speech ?? []).map((entry) => [entry.line, entry.speaker.id]), [["Take it off my hands, you mean.", osric.id], ["That’s not mine to give.", osric.id]]);
});

await test("Lines already in the transcript find their speaker once the table knows them, and a stored line keeps its own.", async () => {
  castForSeat(later.campaignId, true);
  const old = later.say("dm", "Old Brannoc squints at you. “Haven’t seen your face before.” He spits.");
  assert.deepEqual(old.speech ?? [], []);
  const kept = messages.insertCampaignMessage({
    campaignId: later.campaignId,
    seq: (await import("../src/lib/db/campaigns.ts")).allocateSeq(later.campaignId),
    authorType: "dm",
    content: "“Out,” says Old Brannoc. “And take Pell with you.”",
    // Stored under someone the passage names, as every reading stores a line.
    speech: [{ line: "And take Pell with you.", speaker: { kind: "npc", id: "someone", name: "Pell the Elder" } }],
  });
  const brannoc = npcs.upsertNpc({ campaignId: later.campaignId, name: "Old Brannoc" });
  await until(() => (messages.getCampaignMessage(old.id).speech ?? []).length > 0);
  assert.deepEqual(messages.getCampaignMessage(old.id).speech, [{ line: "Haven’t seen your face before.", speaker: { kind: "npc", id: brannoc.id, name: "Old Brannoc" } }]);
  await until(() => (messages.getCampaignMessage(kept.id).speech ?? []).length > 1);
  assert.deepEqual(
    messages.getCampaignMessage(kept.id).speech.map((entry) => `${entry.speaker.name}: ${entry.line}`),
    ["Pell the Elder: And take Pell with you.", "Old Brannoc: Out,"],
    "the stored speaker stands; only the line nobody spoke is read",
  );

  // The backfill reads the whole transcript, the story plan's cast with it,
  // and gives a party character no line.
  setStoryArc(
    later.campaignId,
    normalizeStoryArc({
      premise: "Smugglers in the harbour.",
      beats: [{ text: "Find the boat.", status: "active", act: 1 }, { text: "Sink it.", act: 1 }],
      cast: [{ name: "Wren Halloway", role: "harbour master", agenda: "Keep the peace." }],
    }),
  );
  const planned = later.say("dm", "Wren Halloway folds her arms. “The harbour is closed.”\n\nPell grins. “Not to us.”");
  assert.equal(await rereadSpeakers(later.campaignId), 1);
  const wren = npcs.getNpcByName(later.campaignId, "Wren Halloway");
  assert.ok(wren, "the plan's cast is registered by an old line too");
  assert.deepEqual(messages.getCampaignMessage(planned.id).speech, [{ line: "The harbour is closed.", speaker: { kind: "npc", id: wren.id, name: "Wren Halloway" } }]);
  assert.equal(await rereadSpeakers(later.campaignId), 0, "a second read finds nothing more");
});

await test("A line stored under a person its passage never names is nobody's again, and is read like any other.", async () => {
  // The run's passage (arc run 2026-12-26, F206): a hero's own lines stored
  // under the dead mentor whose planned name began with the hero's.
  const hero = later.addHero({ name: "Ilvane Merrow", class: "wizard", level: 3 });
  const maerin = { kind: "npc", id: "gone-row", name: "Ilvane's mentor Maerin (deceased)" };
  const corl = npcs.upsertNpc({ campaignId: later.campaignId, name: "Corl", gender: "Male" });
  const seq = async () => (await import("../src/lib/db/campaigns.ts")).allocateSeq(later.campaignId);
  const ward = messages.insertCampaignMessage({
    campaignId: later.campaignId,
    seq: await seq(),
    authorType: "dm",
    content: "Ilvane's light catches the sigil rings set into the ceiling beams. “It is a ward,” she says, and her voice is very steady in the dark. “Not a haunting. Osseth bound something beneath the chapel with this ring.”",
    speech: [
      { line: "It is a ward,", speaker: maerin },
      { line: "Not a haunting. Osseth bound something beneath the chapel with this ring.", speaker: maerin },
    ],
  });
  // A line whose speaker the passage does name is left as it is stored,
  // whoever the words around it point to, and so is a line of another take.
  const shore = messages.insertCampaignMessage({
    campaignId: later.campaignId,
    seq: await seq(),
    authorType: "dm",
    content: "Ilvane cuts straight to Corl, the old ferryman. Corl looks at her. “Three. Since the bell stopped.”",
    speech: [
      { line: "Three. Since the bell stopped.", speaker: { kind: "npc", id: "second-row", name: "Ferryman Corl" } },
      { line: "A line of a take the table never read.", speaker: maerin },
    ],
  });
  assert.equal(await rereadSpeakers(later.campaignId), 1);
  assert.deepEqual(messages.getCampaignMessage(ward.id).speech, [], "the hero's lines are no longer the mentor's; a party character is given none by a re-read");
  assert.deepEqual(messages.getCampaignMessage(shore.id).speech.map((entry) => entry.speaker.name), ["Ferryman Corl", "Ilvane's mentor Maerin (deceased)"]);
  assert.equal(await rereadSpeakers(later.campaignId), 0, "a second read finds nothing more");
  assert.ok(hero.id && corl.id);
});

await test("A planned person the table already tracks under a shorter name is that person: no second row, and the planned name is theirs.", async () => {
  // The run's pair (arc run 2026-12-26, F207): the table met "Hobb", the
  // plan then named "Ferryman Hobb", the reader gave him a line by that name
  // and a second person was registered.
  const table = await openWorld({ gameSettings: { ttsEnabled: false } });
  model.pointAt(table);
  const hero = table.addHero({ name: "Pip Tansy", class: "rogue", level: 3 });
  const hobb = npcs.upsertNpc({ campaignId: table.campaignId, name: "Hobb", gender: "Male", trait: "A weathered old ferryman who has rowed this lake for forty years." });
  setStoryArc(
    table.campaignId,
    normalizeStoryArc({
      premise: "A drowned bell rings again.",
      beats: [{ text: "Cross the lake.", status: "active", act: 1 }, { text: "Go under.", act: 1 }],
      cast: [
        { name: "Ferryman Hobb", role: "the town's ferryman and reluctant ally", agenda: "Row his dead son back across." },
        { name: "Young Hobb", role: "Hobb's young son, who walked into the water", agenda: "Be found." },
      ],
    }),
  );
  const people = () => npcs.listNpcs(table.campaignId).map((npc) => npc.name).sort();
  // The reader names him as the plan does; the line is the tracked Hobb's.
  model.script([reply({ text: "Hobb looks at the lake and then back. “Three. Since the bell stopped.”" })]);
  model.claims([[{ kind: "speaker", name: "Ferryman Hobb", quote: "Three. Since the bell stopped." }]]);
  const told = await model.turn(table, "Who has gone in?", hero.id);
  assert.deepEqual(told.speech, [{ line: "Three. Since the bell stopped.", speaker: { kind: "npc", id: hobb.id, name: "Hobb" } }]);
  assert.deepEqual(people(), ["Hobb"]);
  const offered = model.readerRequests.at(-1).messages[1].content;
  assert.match(offered, /for Hobb \(also: Ferryman Hobb\)/, "one speaker, with the planned name as another name of his");
  assert.doesNotMatch(offered, /plan:\w+" for Ferryman Hobb/);
  // The narrator registering the planned name updates the one row and links it to the plan.
  const set = await table.invoke("set_npc", { name: "Ferryman Hobb", location: "the wharf" });
  assert.equal(set.result?.npc, "Hobb", set.error);
  const row = npcs.getNpcByName(table.campaignId, "Ferryman Hobb");
  assert.deepEqual([row.id, row.location, row.aliases, Boolean(row.arcCastId)], [hobb.id, "the wharf", ["Ferryman Hobb"], true]);
  assert.equal(row.agency.goals.ambition, "Row his dead son back across.", "the plan's agenda is his");
  // Somebody the record does not call that is somebody else.
  const son = await table.invoke("set_npc", { name: "Young Hobb", gender: "Male" });
  assert.equal(son.result?.npc, "Young Hobb", son.error);
  assert.deepEqual(people(), ["Hobb", "Young Hobb"]);
  model.pointAt(world);
  table.close();
});

await test("A person's prose is read from its words: structure at every table, pronouns at an English one.", () => {
  const text = "Marla looks up. She smiles. “Sit.”";
  assert.deepEqual(personLines(world.campaign(), text), [], "an Italian table follows no English pronoun");
  assert.deepEqual(personLines(world.campaign(), "«Sedetevi», dice Marla."), [
    { line: "Sedetevi", speaker: { kind: "npc", id: marla.id, name: "Marla Venn" } },
  ]);
  const venn = npcs.upsertNpc({ campaignId: english.campaignId, name: "Marla Venn", gender: "Female" });
  assert.deepEqual(personLines(english.campaign(), text), [{ line: "Sit.", speaker: { kind: "npc", id: venn.id, name: "Marla Venn" } }]);
  assert.deepEqual(personLines(english.campaign(), "No one speaks."), []);
});

await test("A paragraph that names one person keeps their lines from another the reader guessed, and a stranger's second line stays the stranger's.", async () => {
  const table = await openWorld({ gameSettings: { ttsEnabled: false } });
  const hero = table.addHero({ name: "Sarnivax", class: "fighter", level: 3 });
  const thessaly = npcs.upsertNpc({ campaignId: table.campaignId, name: "Thessaly", gender: "Female" });
  const ibbeth = npcs.upsertNpc({ campaignId: table.campaignId, name: "Ibbeth", gender: "Female" });
  const quill = npcs.upsertNpc({ campaignId: table.campaignId, name: "Mother Quill", gender: "Female" });
  model.pointAt(table);
  const told = async (text, claims) => {
    model.script([reply({ text })]);
    model.claims([claims.map(([ref, quote]) => ({ kind: "speaker", ref, quote }))]);
    return said(await model.turn(table, "I listen.", hero.id));
  };
  // The run's own passages (arc run 2026-12-28, #78).
  assert.deepEqual(
    await told(
      'Thessaly watches the tiefling not write what she knows, and her jaw sets a little. "You asked me what the lamp did when it went," she says, and she is looking at Sarnivax now, not Ibbeth. "I will tell you the rest of it."',
      [[ibbeth.id, "You asked me what the lamp did"], [ibbeth.id, "I will tell you the rest of it"]],
    ),
    ["Thessaly: You asked me what the lamp did when it went,", "Thessaly: I will tell you the rest of it."],
  );
  assert.deepEqual(
    await told('The keeper waits, hands folded on the cloth. "Well?" she says. "What does a jar like yours cost?"', [[quill.id, "What does a jar like yours cost"]]),
    [],
    "the keeper's second line is not a teacher's who is elsewhere",
  );
  // The reader's word stands where the paragraph names its person too.
  assert.deepEqual(
    await told('Thessaly looks at Ibbeth. "I will tell you," she says.', [[ibbeth.id, "I will tell you"]]),
    ["Ibbeth: I will tell you,"],
  );
  model.pointAt(world);
  table.close();
});

await test("A narrated passage spoken as one person has no lines of anyone's; an agent's keeps the reader's; a person's is read from its words.", () => {
  const text = "«Sedetevi», dice Marla.";
  const read = [{ line: "Sedetevi", speaker: { kind: "npc", id: "x", name: "Someone" } }];
  assert.deepEqual(narratedLines(world.campaign(), text, { speaker: { kind: "npc", id: marla.id, name: "Marla Venn" }, agentLines: read }), []);
  assert.deepEqual(narratedLines(world.campaign(), text, { speaker: null, agentLines: read }), read);
  assert.deepEqual(narratedLines(world.campaign(), text, { speaker: null, agentLines: null }), personLines(world.campaign(), text));
});

await test("An edit and a reroll keep the speakers of the lines they left alone; a new take's lines are read.", async () => {
  model.script([reply({ text: "Marla posa il boccale. «Domani si parte.»" })]);
  model.claims([[{ kind: "speaker", ref: marla.id, quote: "Domani si parte" }]]);
  const first = await model.turn(world, "Quando si parte?", kara.id);
  assert.deepEqual(said(first), ["Marla Venn: Domani si parte."]);

  const edited = "Marla posa il boccale. «Domani si parte.» Kara annuisce: «Bene.»";
  const kept = messages.updateMessageContent(first.id, edited, mergeLines(first.speech, personLines(world.campaign(), edited)));
  assert.deepEqual(said(kept), ["Marla Venn: Domani si parte.", "Kara: Bene."]);

  model.script([reply({ text: "Marla sorride. «All'alba, allora.»" })]);
  // The take is read for asides first, then for who speaks.
  model.claims([[], [{ kind: "speaker", ref: marla.id, quote: "All'alba" }]]);
  const rerolled = await runRenarrate({ campaignId: world.campaignId, messageId: first.id, guidance: "" });
  assert.ok("message" in rerolled, rerolled.error);
  assert.deepEqual(said(rerolled.message), ["Marla Venn: Domani si parte.", "Kara: Bene.", "Marla Venn: All'alba, allora."]);
  const rerollRead = model.readerRequests.find((request) => /Ask: speaker\n/.test(request.messages[1].content));
  assert.doesNotMatch(rerollRead.messages[0].content, /every quoted line/, "a read asking only who speaks is not told to answer for every line");
  const back = selectRenarrateVariant({ campaignId: world.campaignId, messageId: first.id, index: 0 });
  assert.ok("message" in back, back.error);
  assert.deepEqual(back.message.speech, rerolled.message.speech, "switching takes keeps every take's speakers");
});

model.close();
world.close();
english.close();
later.close();
finish();
