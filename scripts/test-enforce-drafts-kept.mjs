// A correction round no longer loses what the turn had told (arc run
// 2026-12-26, #8), through whole GM turns against the scripted model. The
// rule itself is held by scripts/test-draft-keep.mjs; here the turn loop sets
// the drafts aside and puts them back.
//   - turn 51bb8b: the item guard sends a reply back for a page handed over,
//     the grant is made, and the last reply goes on from the hidden draft:
//     the table reads the draft and then the reply;
//   - turn 00940b: the telling of a lock picked on a real roll stood beside
//     the reaction roll that came next, and reaches the table;
//   - cap 0055: an arrival nobody made is taken back, the reply goes on, and
//     what the draft told before the arrival is kept;
//   - a reply that tells the draft again is the only telling;
//   - issue 531 holds: what is written beside the roll that decides it never
//     reaches the table.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-drafts-kept");
const world = await openWorld({ gameSettings: { tableLanguage: "english", ttsEnabled: false, narrationGuard: true, dmMode: "ai" } });
const [grusha, tobin, ilvane, pip] = ["Grusha Ashtusk", "Tobin Brackenhelm", "Ilvane Merrow", "Pip Tansy"].map((name) => world.addHero({ name, class: "fighter", level: 3, maxHp: 30 }));
const model = await fakeModel();
model.pointAt(world);
assert.ok((await world.invoke("move_party", { name: "Bell Chamber", visionClear: true, layoutDescription: "A drowned bell hangs over black water." })).ok);

const once = (text, piece) => text.split(piece).length - 1;

const WAY_DOWN = [
  'Grusha\'s question lands on the room like a stone dropped into still water. Pip counts on his fingers and gives them the shape of it: the bell is a leash, the relic a tag on it. He turns to Vesh. "Where does the light go under there?"',
  'Vesh does not answer at once. "Not under the water," she says slowly. "Through it. The leash runs down through the bell, and the anchor is at the bottom of the stair that goes down from here."',
  "Tobin reads the last band of the inscription aloud, and the reading stumbles at the end. What he cannot say is what the rite does when spoken whole.",
  "Ilvane writes the finished rite out whole in a clean page of her spellbook, and one copy for Tobin.",
].join("\n\n");
const PAGE = "Ilvane tears the clean page from her book and hands it across to Tobin, who tucks it into his alms box.\n\nThe stair that goes down from this chamber, the one Vesh has just named, is the way they all stand looking at.";

await test("Turn 51bb8b: sent back for a page handed over with no grant, the grant made and the reply going on: the table reads the draft, then the reply, and no second telling is asked for.", async () => {
  const gains = { kind: "item", who: tobin.id, change: "gains", item: "a copy of the rite", quote: "and one copy for Tobin" };
  model.script([reply({ text: WAY_DOWN }), reply({ text: PAGE, calls: [call("grant_item", { characterId: tobin.id, items: [{ item: "A copy of the rite", tags: [] }] })] })]);
  model.claims([]);
  model.items([[gains], [gains], [gains], []]);
  const dm = await model.turn(world, "Ilvane writes the rite out, with a copy for Tobin.", ilvane.id, ilvane.userId);
  const told = dm?.content ?? "";
  assert.ok(told.includes("the anchor is at the bottom of the stair"), `Vesh naming the way down never reached the table: ${told}`);
  assert.ok(told.includes("the reading stumbles"), "Tobin's failed reading never reached the table");
  assert.ok(told.includes("one copy for Tobin"), "the page handed over never reached the table");
  assert.ok(told.indexOf("Grusha's question lands") < told.indexOf("Ilvane tears the clean page"), "the draft does not stand before the reply that followed it");
  assert.equal(once(told, "The stair that goes down from this chamber"), 1, "what the reply went on to was lost");
  assert.equal(model.served(), 2);
  assert.equal(once(told, "Grusha's question lands"), 1);
  assert.ok(world.sheet(tobin.id).equipment.some((line) => /copy of the rite/i.test(line.name)), "the page was not granted");
});

await test("A draft told again beside the call that books it is not read: the first telling stands, once.", async () => {
  const gains = { kind: "item", who: pip.id, change: "gains", item: "a brass tag", quote: "Pip pockets the brass tag" };
  const first = "The drowned sailor's coat gives up a folded knife and three glass buttons. Pip pockets the brass tag of the Marrow's Lark, proof these men were crew.";
  const again = "The drowned sailor's coat gives up a folded knife and three glass buttons, and the brass tag of the Marrow's Lark goes into Pip's pocket: proof these men were crew.";
  model.script([reply({ text: first }), reply({ text: again, calls: [call("grant_item", { characterId: pip.id, items: [{ item: "Brass tag of the Marrow's Lark", tags: [] }] })] })]);
  model.claims([]);
  model.items([[gains], [gains], [gains], []]);
  const dm = await model.turn(world, "Pip goes through the sailors' oilskins.", pip.id, pip.userId);
  assert.equal(dm?.content.trim(), first);
  assert.ok(world.sheet(pip.id).equipment.some((line) => /brass tag/i.test(line.name)), "the tag was not granted");
});

await test("Turn 00940b: the telling of a roll already made, written beside the check that came next, reaches the table; the lead-in to that check and the set-up of the first roll do not.", async () => {
  const setUp = "Pip drops to one knee with the thieves' tools out and works the lock, slow and quiet.";
  const lockGives = [
    "The lock gives, the bolt slides back with a soft click, and the door swings inward on oiled hinges into warm, dry air.",
    "The chamber beyond has stayed dry: a bedroll, a lamp still burning on a shelf, a desk piled with dried-out pages, and a young scholar standing her ground with a candle raised.",
    "Since this is their first meeting, the dice decide:",
  ].join("\n\n");
  const greeting = 'The scholar takes in the torchlight and her shoulders come down a fraction. "My name is Vesh," she says. "I was Maerin\'s apprentice."';
  model.script([
    reply({ text: setUp, calls: [call("request_roll", { kind: "skill_check", skill: "sleight_of_hand", characterId: pip.id, dc: 10, by: "none", reason: "Pip picks the used door's lock quietly" })] }),
    reply({ text: lockGives, calls: [call("npc_reaction", { name: "Vesh", gender: "Female", trait: "a scholar trapped below the lake", modifier: 1 })] }),
    reply({ text: greeting }),
  ]);
  model.claims([]);
  model.items([]);
  world.dice(15);
  const dm = await model.turn(world, "Pip tries the lock with his thieves' tools.", pip.id, pip.userId);
  world.clearDice();
  const told = dm?.content ?? "";
  assert.ok(told.includes("The lock gives"), `the picked lock never reached the table: ${told}`);
  assert.ok(told.includes("a desk piled with dried-out pages"), "the room beyond the door never reached the table");
  assert.ok(told.indexOf("The lock gives") < told.indexOf("My name is Vesh"));
  assert.ok(!told.includes("the dice decide"), "the lead-in to the reaction roll reached the table");
  assert.ok(!told.includes("drops to one knee"), "the set-up written beside the roll that decides it reached the table (issue 531)");
});

await test("Cap 0055: an arrival nobody made is taken back and the reply goes on from it: what the draft told before the arrival is kept, the arrival is not.", async () => {
  const quote = "the boat grinds ashore on the drowned chapel's roof";
  const first = [
    'Neris answers at last, and her voice is very small: "He said he heard it. He said it was beautiful." She touches the basket at her side without looking down.',
    `Corl takes the oars without a word, and after a long silent crossing ${quote}.`,
  ].join("\n\n");
  const goesOn = "Twenty strokes out the sound rises again, up through the hull from the lake's own belly, and Corl's oars pause mid-stroke.";
  model.script([reply({ text: first }), reply({ text: goesOn })]);
  model.claims([{ for: "Neris answers", claims: [{ kind: "arrived", place: "the drowned chapel", quote }] }]);
  model.items([]);
  const dm = await model.turn(world, "We ask Neris what Aldous said, then row out.", grusha.id, grusha.userId);
  const told = dm?.content ?? "";
  assert.ok(told.includes("He said it was beautiful"), `Neris's answer was lost with the arrival: ${told}`);
  assert.ok(!told.includes("grinds ashore"), "the arrival nobody made reached the table");
  assert.ok(told.endsWith(goesOn));
});

model.close();
world.close();
finish();
