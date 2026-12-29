// The GM speaking for a player's hero (src/lib/dm/pc-speech-logic.ts), and a
// player's own line quoted back (retold-logic.ts).
//
// A line the narration gives a player's character that their player never
// wrote was already cut where the prose's own tag makes it theirs, but it was
// held to what the whole table wrote: with four players posting in a beat
// nearly every invented line shared a word with somebody's post, and in a
// four-hero campaign heroes were given lines nobody typed turn after turn
// (2026-12-26). It is now held to its own hero's player:
//   - a line that shares words only with another player's post is cut;
//   - what the hero's own player declared, set in quotation marks, stands;
//   - a player's own line quoted back word for word is cut as the turn is
//     stored, with no model call.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-hero-voice");
const world = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: true } });
const { unsaidPlayerLines } = await import("../src/lib/dm/pc-speech-logic.ts");
const { stopWordsFor } = await import("../src/lib/language/language.ts");
const tobin = world.addHero({ name: "Tobin", class: "cleric", level: 2 });
const ilvane = world.addHero({ name: "Ilvane", class: "wizard", level: 2 });
const model = await fakeModel();
model.pointAt(world);

const says = (quote) => ({ kind: "speaker", ref: tobin.id, quote, how: "plain" });

await test("A line held to the whole table passes on one shared word; held to its own hero's player it does not.", () => {
  const spoken = [{ line: "I have read this before, in the temple's own books.", speaker: { kind: "pc", id: tobin.id, name: "Tobin" } }];
  const players = new Set([tobin.id, ilvane.id]);
  const stops = stopWordsFor("english");
  const posts = { [tobin.id]: ["Tobin studies the carved band on the door."], [ilvane.id]: ["Ilvane opens her books and looks for the temple's seal."] };
  assert.deepEqual(unsaidPlayerLines(spoken, players, Object.values(posts).flat(), stops), [], "the table's words: Ilvane's books and temple make it Tobin's");
  assert.deepEqual(unsaidPlayerLines(spoken, players, Object.values(posts).flat(), stops, (id) => posts[id] ?? []), spoken);
  const own = [{ line: "The band is carved in the temple's hand.", speaker: { kind: "pc", id: tobin.id, name: "Tobin" } }];
  assert.deepEqual(unsaidPlayerLines(own, players, [], stops, (id) => posts[id] ?? []), [], "what his own player wrote, put into speech");
  // A question answered in the hero's own mouth shares a word or two with it
  // (full arc run 2026-12-28, #62).
  const [hero] = players;
  const asked = { [hero]: ["I crouch by the hull where the glass has scorched it and run my fingers along the waterline. I want to know whether this glass is the same kind that took my spring at Halloway."] };
  const speaks = (line) => [{ ...spoken[0], line, speaker: { ...spoken[0].speaker, id: hero } }];
  const answer = speaks("This isn't spring-glass. This is the Waste's own glass, and it was made hot. Something burned the sea off her.");
  assert.deepEqual(unsaidPlayerLines(answer, players, asked[hero], stops, (id) => asked[id] ?? []), answer);
  const said = speaks("The same glass that took my spring at Halloway? I want to know.");
  assert.deepEqual(unsaidPlayerLines(said, players, asked[hero], stops, (id) => asked[id] ?? []), []);
});

await test("At the table: a line another player's post shares a word with is cut from the hero's mouth, tag and all, and the scene around it stays.", async () => {
  const line = "I have read this before, in the temple's own books";
  model.script([reply({ text: "Ilvane sets her books down on the dry flagstones and opens the oldest of them." })]);
  model.claims([]);
  await model.turn(world, "Ilvane opens her books and looks for the temple's seal.", ilvane.id, ilvane.userId);
  const told = `Tobin steps up to the bronze, and the carved band gives itself up line by line under his thick finger. "${line}," Tobin says. The door stays shut, and the sigil-work around it does not so much as flicker.`;
  model.script([reply({ text: told }), reply({ text: "This reply must never be asked for." })]);
  const read = { for: "temple's own books,", claims: [says(line)] };
  model.claims([read, read, read]);
  const dm = await model.turn(world, "Tobin studies the carved band on the door.", tobin.id, tobin.userId);
  assert.equal(model.served(), 1, "no model call is spent on it");
  assert.ok(!dm?.content.includes("I have read this before"), `the table read: ${dm?.content}`);
  assert.ok(dm?.content.includes("under his thick finger.") && dm.content.includes("The door stays shut"), `the table read: ${dm?.content}`);
});

await test("What the hero's own player declared, set in quotation marks, stands.", async () => {
  const line = "We are here on the Alderman's business, and we mean to see the ledger";
  const told = `The clerk looks up from his ink. "${line}," Tobin says, and the man's pen stops over the page. Somewhere behind the counter a drawer slides shut.`;
  model.script([reply({ text: told }), reply({ text: "This reply must never be asked for." })]);
  const read = { for: "Alderman's business,", claims: [says(line)] };
  model.claims([read, read, read]);
  const dm = await model.turn(world, "I tell the clerk we are here on the Alderman's business and that we mean to see the ledger.", tobin.id, tobin.userId);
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

// Issue 1686: the invented threat stood because its second half and the
// post both held "away", and its halves were cut apart.
await test("A line its tag splits in two is cut whole, and a small word the post shares by chance does not keep it.", async () => {
  const told = `Tobin's arm closes round the courier from behind. "Talk," Tobin says quietly, "and you walk away. Scream, and you don't." The courier's satchel slides off his shoulder into the mud.`;
  model.script([reply({ text: told }), reply({ text: "This reply must never be asked for." })]);
  const read = { for: "Scream, and you don't", claims: [says("Talk,"), says("and you walk away. Scream, and you don't.")] };
  model.claims([read, read, read]);
  const dm = await model.turn(world, "Tobin ambushes the courier once he is away from the group, meaning to kill him.", tobin.id, tobin.userId);
  assert.ok(!/Talk,|walk away|Scream|says quietly/.test(dm?.content ?? ""), `the table read: ${dm?.content}`);
  assert.ok(dm?.content.includes("from behind. The courier's satchel"), `the table read: ${dm?.content}`);
});

model.close();
world.close();
await finish();
