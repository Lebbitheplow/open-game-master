// Who speaks in a passage while it still streams (src/lib/dm/draft-speech.ts,
// issue 1612): the table used to read it all as plain prose and see every
// speaker's card laid out at once when the finished passage landed. Each line's
// speaker now goes out with the words that settle it, and the finished passage
// keeps the speakers it streamed with. Runs whole turns against a scripted fake
// model on a real database.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-draft-speech");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const { settledDraft } = await import("../src/lib/dm/draft-speech-logic.ts");
const { draftSpeech } = await import("../src/lib/dm/draft-speech.ts");
const { subscribe } = await import("../src/lib/events.ts");
const npcs = await import("../src/lib/db/npcs.ts");
const sheets = await import("../src/lib/db/sheets.ts");
const { createCompanionUser } = await import("../src/lib/db/users.ts");

const kara = world.addHero({ name: "Kara", class: "fighter", level: 3 });
// The AI companion of the reporter's table: she speaks for herself.
const quarion = sheets.createSheet(world.campaignId, createCompanionUser("Quarion").id, 3, { ...world.sheet(kara.id), name: "Quarion", gender: "Female" });
sheets.markSheetAsCompanion(quarion.id, "party", "wry");
npcs.upsertNpc({ campaignId: world.campaignId, name: "Marla", gender: "Female" });

const said = (lines) => lines.map((entry) => `${entry.speaker.name}: ${entry.line}`);

await test("A line is settled by the words after it, never by the end of what has streamed so far.", () => {
  const line = 'Marla waits. "Not tonight."';
  assert.equal(settledDraft("The rain falls."), "", "nobody has spoken");
  assert.equal(settledDraft(line), "Marla waits. ", "the next words may name somebody else");
  assert.equal(settledDraft(`${line} Dr.`), "Marla waits. ", "a full stop at the end may be an abbreviation's");
  assert.equal(settledDraft(`${line} Pike shrugs. T`), `${line} Pike shrugs. T`);
  assert.equal(settledDraft(`${line}\n`), `${line}\n`, "the paragraph is over");
  assert.equal(settledDraft(`${line} "And y`), `${line} `, "the next line has begun");
});

await test("Each line's speaker goes out once, with the words that settle it, whatever the pieces.", () => {
  const passage = '"Then neither door need go unwatched," says Quarion, and she draws two arrows. "We go in by the cistern."\n\nMarla frowns. "Not tonight." The rain falls. "Who is there?"';
  for (const size of [1, 7, 40, passage.length]) {
    const draft = draftSpeech(world.campaign());
    const sent = [];
    let written = "";
    for (let at = 0; at < passage.length; at += size) {
      written += passage.slice(at, at + size);
      for (const entry of draft.push(passage.slice(at, at + size))) {
        assert.ok(written.includes(entry.line), "never before its words");
        sent.push(entry);
      }
    }
    sent.push(...draft.end());
    assert.deepEqual(said(sent), ["Quarion: Then neither door need go unwatched,", "Marla: Not tonight."], `in pieces of ${size}`);
  }
});

const model = await fakeModel();
model.pointAt(world);

async function streamed(line, text, claims, before = []) {
  const sent = [];
  const stop = subscribe(world.campaignId, (chunk) => {
    if (/^event: dm_delta$/m.test(chunk)) {
      sent.push(JSON.parse(/^data: (.+)$/m.exec(chunk)[1]));
    }
  });
  model.script([...before, reply({ text })]);
  model.claims([claims]);
  try {
    const message = await model.turn(world, line, kara.id);
    return { message, text: sent.map((event) => event.text).join(""), lines: sent.flatMap((event) => event.lines ?? []), sent };
  } finally {
    stop();
  }
}

await test("The passage lands with the speakers it streamed with, though the reader named none of them.", async () => {
  const story = 'Marla looks up from the ledger. "You came back," she says.\n\n"Then we leave tonight," says Quarion.';
  const { message, text, lines } = await streamed("I open the door.", story, []);
  assert.equal(text, story);
  assert.deepEqual(said(lines).sort(), ["Marla: You came back,", "Quarion: Then we leave tonight,"]);
  assert.deepEqual(said(message.speech).sort(), said(lines).sort(), "nothing is laid out anew");
});

await test("A line put in a player's character's mouth is never drawn as theirs while it streams.", async () => {
  const { lines } = await streamed("I wait.", 'The fire pops. "We ride at dawn," says Kara. What do you do?', []);
  assert.deepEqual(lines, []);
});

await test("The turn's dice go with the first words that tell them, as their cards stand in the finished passage.", async () => {
  const roll = reply({ text: "", calls: [call("request_roll", { characterId: kara.id, kind: "skill_check", skill: "athletics", dc: 12, reason: "the wall" })] });
  const { message, sent } = await streamed("I climb the wall.", "You haul yourself over the top. What now?", [], [roll]);
  const told = sent.filter((event) => event.rolls);
  assert.equal(told.length, 1, "once, with the first words");
  assert.ok(told[0].text, "never ahead of them");
  assert.deepEqual([...message.content.matchAll(/\[roll:([^\]]+)\]/g)].map((match) => match[1]), told[0].rolls);
});

model.close();
world.close();
finish();
