// The GM speaking for a player's hero (src/lib/dm/narration-guard.ts
// heroVoices, retold-logic.ts). The prompt forbids it; nothing held the
// narrator to it, and in a four-hero campaign heroes were given lines nobody
// typed turn after turn (2026-12-26). With the outcome check on:
//   - a quoted line the reader gives to a player's hero, tied to them by the
//     words around it, that their player wrote nothing like, sends the
//     narration back once to be told with the finding kept and the voice gone;
//   - what the player declared, set in quotation marks, is theirs and stands;
//   - a player's own line quoted back word for word is cut when the turn is
//     stored, with no model call.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-hero-voice");
const world = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: true } });
const tobin = world.addHero({ name: "Tobin", class: "cleric", level: 2 });
const model = await fakeModel();
model.pointAt(world);

const corrections = () => model.requests.map((request) => String(request.messages.at(-1)?.content ?? "")).filter((text) => text.startsWith("[System]"));
const says = (quote) => ({ kind: "speaker", ref: tobin.id, quote, how: "plain" });

await test("Words given to a hero whose player wrote nothing like them: the narration is told again, with what the hero found kept and nothing in their mouth.", async () => {
  const line = "I have read this before, in the temple's own books";
  const told = `Tobin steps up to the bronze, and the carved band gives itself up line by line under his thick finger. "${line}," Tobin says quietly. The door stays shut, and the sigil-work around it does not so much as flicker.`;
  const again = "Tobin steps up to the bronze, and the carved band gives itself up line by line under his thick finger: the order of the calls is the order of the binding, as the temple's own books have it. The door stays shut, and the sigil-work around it does not so much as flicker.";
  model.script([reply({ text: told }), reply({ text: again })]);
  const read = { for: "temple's own books,", claims: [says(line)] };
  model.claims([read, read, read]);
  const dm = await model.turn(world, "I study the carved band on the door.", tobin.id, tobin.userId);
  const [sent] = corrections();
  assert.ok(sent, "the narration was not sent back");
  assert.match(sent, /Tobin is a player's character, and their player wrote nothing like "I have read this before, in the temple's own books"/);
  assert.match(sent, /Keep everything the scene shows \(what Tobin finds, reads or learns\), told as narration, with no words in their mouth/);
  assert.equal(model.served(), 2);
  assert.ok(dm?.content.includes("the order of the calls is the order of the binding"), `the table read: ${dm?.content}`);
  assert.ok(!dm?.content.includes("Tobin says quietly"), `the table read: ${dm?.content}`);
});

await test("What the player declared, set in quotation marks, is the hero's own: nothing is sent back.", async () => {
  const line = "We are here on the Alderman's business, and we mean to see the ledger";
  const told = `The clerk looks up from his ink. "${line}," Tobin says, and the man's pen stops over the page. Somewhere behind the counter a drawer slides shut.`;
  model.script([reply({ text: told }), reply({ text: "This reply must never be asked for." })]);
  const read = { for: "Alderman's business,", claims: [says(line)] };
  model.claims([read, read, read]);
  const dm = await model.turn(world, "I tell the clerk we are here on the Alderman's business and that we mean to see the ledger.", tobin.id, tobin.userId);
  assert.deepEqual(corrections(), []);
  assert.equal(model.served(), 1);
  assert.ok(dm?.content.includes(line), `the table read: ${dm?.content}`);
});

await test("A player's own line quoted back word for word is cut as the turn is stored, with no model call, and the story around it stays.", async () => {
  const line = "Osseth was no fool. What words did the man actually use?";
  const told = `Tobin catches it too. He stops her mid-sentence, eyes shut. "${line}" The scripture in the journal is another hand's, and the true liturgy of the binding is not in these pages at all.`;
  model.script([reply({ text: told }), reply({ text: "This reply must never be asked for." })]);
  model.claims([]);
  const dm = await model.turn(world, `Tobin stops her mid-sentence, eyes shut. "${line}"`, tobin.id, tobin.userId);
  assert.equal(model.served(), 1);
  assert.ok(!dm?.content.includes("Osseth was no fool"), `the table read: ${dm?.content}`);
  assert.ok(dm?.content.includes("eyes shut. The scripture in the journal"), `the table read: ${dm?.content}`);
});

model.close();
world.close();
await finish();
