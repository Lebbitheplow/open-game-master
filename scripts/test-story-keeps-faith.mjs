// The story keeps to the dice and to what the players wrote
// (src/lib/dm/story-faith-logic.ts, story-round-logic.ts, turn.ts). Every
// sentence quoted here is from one campaign played through three acts (epic run
// 2027-01-01): what it told of a missed search, what it had a hero say or do
// that nobody posted, what it passed over, beside the lines that did it right.
//   - what the reader files is held to the dice, the posts and the passage: an
//     eager reader sends nothing back that was told well;
//   - everything a reply got wrong goes back in one message, once a turn, and
//     a made-up line that can be cut is cut with no second telling;
//   - the reading stays one call for a reply, and its answer short.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-story-keeps-faith");
const { faithClaim, faithFaults, faithKindsFor, questionsOf, FAITH_LINES } = await import("../src/lib/dm/story-faith-logic.ts");
const { mergedAside, oneCorrection } = await import("../src/lib/dm/story-round-logic.ts");
const { checkClaims, readerSystem, renderReaderInput, shortRefs } = await import("../src/lib/dm/claims-logic.ts");
const { openInNote, passedOverNote, stillOwed, WAITS_AT_MOST } = await import("../src/lib/dm/left-out-logic.ts");
const { madeUpLines, pcLineCuts } = await import("../src/lib/dm/pc-speech-logic.ts");
const { unrecordedItems } = await import("../src/lib/dm/item-claims-logic.ts");
const { asksForDice, checksAskedUnrolled } = await import("../src/lib/dm/asked-check-logic.ts");

const HEROES = new Map([["hedda", "Hedda Karrow"], ["fen", "Fen Oakapple"], ["vesper", "Vesper Ilmarin"], ["jory", "Jory Quill"]]);
const post = (hero, text) => ({ characterId: hero, name: HEROES.get(hero), text });
const context = (over = {}) => ({ checks: [], questions: [], ...over });
const faults = (claims, tools = true) => faithFaults(claims, [], tools);
const check = (family, over = {}) => ({ ref: "c1", characterId: "vesper", name: "Vesper Ilmarin", label: "Investigation", family, passed: false, reason: "the desk", earlier: false, through: false, answered: false, ...over });
const toldAs = (told, text, judged, quote = text) => faithClaim({ kind: "check", check: "c1", told, quote }, text, true, context({ checks: [judged] }));

// ---- a check told other than it fell (#5, #28, #40) ----

const NOTHING_THERE = [
  "She finds nothing worth pulling. The charts are old, the pins are in their own holes.",
  "No sailing list, no Brand, no grain boat. Just dues and dues and dues, and nothing that names the sealed room's business.",
  "Nothing in the book names the chart, the eastern lanes, or the Second Chance.",
  "The entries read like an honest ledger, the columns add up, the ink looks like ink.",
  "There is nothing there with her ship's name on it.",
  "He finds nothing. Not fresh rope fibre, not a wet print, not a scrap of anything made since the gulls went quiet.",
  "It is one unbroken face of rock from the stair to the water, no worked edge, no door, no hollow.",
  "There is no sea-rope fibre in the current, no print in the crust, no sign that a sister has been through here.",
];
const CANNOT_TELL = [
  "He finds no water door along the wall. That is not the same as the wall being clear, and he says so from the water.",
  "She sees no wire and no thread. A miss here is not a clear room, and she knows it.",
  "No boots, no voices. That is not the same as the room beyond being empty, and she makes no claim either way.",
  "Fen circles the lean-to in the black water and finds nothing he can name.",
  "There are shapes behind the shutter, but she can't say for certain who or what is inside.",
  "She cannot tell from here which of the working crew carries the weight of his attention.",
  "Nothing in it tells her anything she can trust: his answers are too even, too ready.",
  "Vesper reads nothing off him, no flicker of recognition, no tightening, nothing she can hold onto.",
];

await test("A missed search told as an empty room or an honest book goes back; one that says they cannot tell never does, whatever the reader files.", () => {
  for (const text of NOTHING_THERE) {
    const claim = toldAs("absent", text, check("search"));
    assert.ok(claim, text);
    assert.match(faults([claim])[0], /Vesper Ilmarin's Investigation missed, and it is told as nothing being there .*say what Vesper Ilmarin went through and that they cannot tell\./s);
  }
  for (const text of CANNOT_TELL) {
    assert.equal(toldAs("absent", text, check("search")), null, text);
    assert.equal(toldAs("absent", text, check("search"), text.split(". ")[0]), null, `its first sentence alone: ${text}`);
  }
  // A search that passed and found the place empty has found it empty.
  assert.equal(toldAs("absent", NOTHING_THERE[0], check("search", { passed: true })), null);
  // And what somebody says is theirs to be wrong about.
  const said = '"There is nothing down there," Bren says.';
  assert.equal(toldAs("absent", said, check("search"), "There is nothing down there"), null);
});

await test("A miss told with the find itself goes back, unless the miss lets them through at a price or another check gave it.", () => {
  const found = "She reads it by torchlight as far as it will give: a course marked in a careful hand, a quay address circled twice, and a seal pressed into the corner.";
  assert.match(faults([toldAs("found", found, check("search"))])[0], /told with what a success would have given .*take that out/s);
  assert.ok(toldAs("found", "Somebody cut this channel, and cut it twice.", check("lore", { earlier: true })), "asked again with nothing new rolled");
  assert.equal(toldAs("found", found, check("search", { through: true })), null, "#5: a check that guards the story gets the find, at a price");
  assert.equal(toldAs("found", found, check("search", { answered: true })), null);
  assert.equal(toldAs("found", found, check("search", { passed: true })), null);
});

await test("A great success told with no fact goes back for the fact; a failed deed told as having worked goes back to fail and cost something now.", () => {
  const unsaid = toldAs("unsaid", "Fen reads the tide marks on the inner walls and comes away with a number the party can use.", check("lore", { passed: true }));
  assert.match(faults([unsaid])[0], /succeeded, and what it gave is not told .*say the name, the number, the place or the cause itself/s);
  assert.equal(toldAs("unsaid", "She comes away with nothing.", check("lore")), null, "a miss has nothing to say");
  const slip = "Vesper's fingers close on the purse, and the man goes out into the rain without a word.";
  const works = toldAs("works", slip, check("deed", { label: "Sleight of Hand" }));
  assert.match(faults([works])[0], /told as having worked .*tell it failing, and what that costs them now, applied with its tool\./s);
  assert.match(faults([works], false)[0], /what that costs them now\.$/);
  assert.equal(toldAs("works", slip, check("deed", { through: true })), null);
  assert.equal(toldAs("works", slip, check("deed", { passed: true })), null);
});

await test("The good answers of the list are no fault: unsure, failing, told, and silent with no quote.", () => {
  for (const told of ["unsure", "fails", "told"]) {
    assert.equal(toldAs(told, NOTHING_THERE[0], check("search")), null);
  }
  assert.equal(faithClaim({ kind: "check", check: "c1", told: "silent" }, "The rain goes on.", true, context({ checks: [check("search")] })), null);
  assert.equal(faithClaim({ kind: "check", check: "c9", told: "absent", quote: "no door" }, "There is no door.", true, context({ checks: [check("search")] })), null, "a check nobody listed");
});

// ---- what a hero never said (#11) ----

const line = (hero, text) => ({ line: text, speaker: { kind: "pc", id: hero, name: HEROES.get(hero) } });
const goesBack = (text, ...lines) => madeUpLines(text, lines, () => false).map((entry) => entry.line);
const SABLE = '"Sable Cray\'s business, then," Jory says, walking abreast of Vesper as the lane tightens, "and a tide-family\'s debt behind it. I can carry a letter and hold a door."';

await test("A line no player wrote that no cut takes out cleanly goes back, where the prose has its hero in it; one that can be cut, and somebody else's, do not.", () => {
  const tally = "That tally on the gauge isn't the tide. It's the days since the last delivery.";
  const watchman = `Sleep takes the watchman, and Fen takes the small brass whistle from his belt. "He was counting hours," Fen says, breathing hard. "${tally}" He comes down to where the door hangs.`;
  assert.deepEqual(goesBack(watchman, line("fen", tally)), [tally]);
  const tide = "Three lines of them, higher than your shoulder.";
  assert.deepEqual(goesBack(`Fen's voice comes out of the dark ahead of the torchlight. "Old tide marks," he says. "${tide}" He pays out more line.`, line("fen", tide)), [tide]);
  assert.deepEqual(goesBack('"We take the job," Fen says.', line("fen", "We take the job,")), [], "cut at the turn's end, with no second telling");
  // The reader gave Hedda the answer of the man she was asking.
  const caught = "to tell them you had a prisoner down there.";
  assert.deepEqual(goesBack(`Hedda's man on the stool sits frozen. "I was running to the custom-house," he says, "${caught}"`, line("hedda", caught)), []);
  const order = "By order of the Harbourmaster: all strangers landing this night must report to the quay guard.";
  assert.deepEqual(goesBack(`Vesper reads aloud, in a voice that carries: "${order}" She stops there.`, line("vesper", order)), [], "a paper's words, read out");
  assert.deepEqual(goesBack(`The clerk looks up. "${tide}"`, line("fen", tide)), [], "nothing in the prose makes it his");
  assert.match(faithFaults([], [{ name: "Fen Oakapple", lines: [tally] }], true)[0], /^Fen Oakapple says what their player never wrote \("That tally .*"\): leave those words out, and give Fen Oakapple none in their place\.$/);
});

// ---- what a telling passes over (#7) ----

const asks = (hero, text, over = {}) => questionsOf([post(hero, text)], over.open ?? [], HEROES, over.language ?? "english").map((entry) => entry.text);

await test("Each question of a post is listed for itself; words that lead into one stay with it, and what asks nobody in the scene is none.", () => {
  const three = "I bind his hand and knee with a strip off one of my costumes. \"What's your name, what did Teague tell you was behind that door, and who's Brand?\"";
  assert.deepEqual(asks("jory", three), ["What's your name?", "what did Teague tell you was behind that door?", "who's Brand?"]);
  assert.deepEqual(asks("vesper", "\"And when the markers go under, do we stand at that low-water gap with your bundle?\""), ["And when the markers go under, do we stand at that low-water gap with your bundle?"]);
  assert.deepEqual(asks("vesper", "\"Muriella, sweetheart, how long does this door stay polite?\""), ["how long does this door stay polite?"]);
  assert.deepEqual(asks("jory", "\"When do the grey lads come next?\""), ["When do the grey lads come next?"]);
  assert.deepEqual(asks("fen", 'I ask the helmsman, "Is there anywhere to put a boat in besides the quay? And do you know a Corporal Brand?"'), ["Is there anywhere to put a boat in besides the quay?", "And do you know a Corporal Brand?"]);
  assert.deepEqual(asks("hedda", '"Fen, what do you see?"'), [], "one hero's question to another is their player's");
  assert.deepEqual(asks("jory", "\"Harbourmaster's seal, eh?\" I hum."), []);
  assert.deepEqual(asks("jory", "\"I'm humming, which means I'm listening. Which door did they use, and where were the crates going?\""), ["Which door did they use?", "where were the crates going?"]);
  assert.deepEqual(asks("fen", "Can I make a Perception check?"), [], "an ask for dice is the dice's to answer");
  assert.deepEqual(asks("jory", "Ich frage ihn: „Wer ist Brand, und was ist hinter der Tür?“", { language: "german" }), ["Wer ist Brand, und was ist hinter der Tür?"]);
  const again = questionsOf([post("jory", three)], [post("jory", "What's your name? who's Brand?"), post("fen", "how deep is it?")], HEROES, "english");
  assert.deepEqual(again.map((entry) => entry.ref), ["q1", "q2", "q3", "q4"], "one asked again is listed once");
  assert.equal(again[3].name, "Fen Oakapple");
});

await test("Only the reader's own word that nobody takes a question up leaves it unanswered.", () => {
  const questions = questionsOf([post("jory", "\"What's your name, and who's Brand?\"")], [], HEROES, "english");
  const answered = (answer, ref = "q2") => faithClaim({ kind: "question", question: ref, answer }, "", false, context({ questions }));
  assert.deepEqual(answered("none"), { kind: "unanswered", character: "jory", name: "Jory Quill", quote: "who's Brand?" });
  assert.equal(answered("\"You'll want to know what's in there.\""), null);
  assert.equal(answered("none", "q9"), null);
  assert.deepEqual(faithKindsFor(context({ questions })), ["question"]);
  assert.deepEqual(faithKindsFor(context({ questions, whole: false })), [], "a reply with results still to tell is not asked what it left out");
});

await test("A question nobody answered stays open in the GM's note, counts its exchanges, and is let go when the table would.", () => {
  const first = stillOwed([], [{ name: "Jory Quill", quote: "who's \"Brand\"?" }], []);
  const note = passedOverNote(first, 300);
  assert.match(note, /^Last turn's narration passed over Jory Quill \("who's 'Brand'\?"\)\. Give it its outcome or its answer this turn/);
  const open = openInNote(note);
  assert.deepEqual(open.map((line) => [line.name, line.content, line.exchanges]), [["Jory Quill", "who's 'Brand'?", 1]]);
  const again = passedOverNote(stillOwed([], [{ name: "Jory Quill", quote: "who's 'Brand'?" }], open), 300);
  assert.match(again, /asked 2 exchanges ago/);
  assert.deepEqual(stillOwed([], [], open), [], "answered: the note goes");
  assert.equal(stillOwed([], null, open)[0].exchanges, 2, "a fight or a reading that failed keeps it open");
  const late = passedOverNote([{ ...open[0], exchanges: WAITS_AT_MOST }], 300);
  assert.deepEqual(openInNote(late), []);
  assert.deepEqual(openInNote(passedOverNote([{ name: "Fen Oakapple", content: "I check the gauge over", spoken: false }], 300)), [], "a deed is told or it is not; only a question waits");
});

// ---- a check asked for by name (#6) ----

await test("Each check a player names is owed, by its own skill or a near one: two named are two, either is either, and what waits on the first is not owed yet.", () => {
  const owed = (line, rolled) => checksAskedUnrolled([{ characterId: "fen", name: "Fen", lines: [line] }], [], rolled.map((skill) => ({ characterId: "fen", skill })))[0]?.skills ?? null;
  const roof = "I climb out quiet and try to get up onto the custom-house roof with my rope. (Stealth and Athletics.)";
  assert.deepEqual(owed(roof, ["athletics"]), ["stealth"]);
  assert.deepEqual(owed(roof, ["stealth"]), ["athletics"]);
  assert.equal(owed(roof, ["stealth", "acrobatics"]), null, "the GM's pick of the climb");
  assert.deepEqual(owed("I look round the loft before I cross it. (Perception.)", ["stealth"]), ["perception"], "a roll for something else answers nothing");
  const row = "I bring Mildred round quiet and close under the walls (Stealth, or Survival for the water).";
  assert.equal(owed(row, ["survival"]), null);
  assert.deepEqual(owed(row, []), ["stealth", "survival"]);
  assert.equal(owed("I put my ear to that door, and if it's quiet I work the lock (Perception, then Sleight of Hand).", ["perception"]), null);
  assert.equal(owed("I listen, and I go for any sealed letter in there. (Perception, and Investigation if I get that far.)", ["perception"]), null);
  assert.equal(asksForDice("Intimidation, and if he runs I let him get as far as the door."), true);
  assert.equal(owed("Can I roll for it?", ["stealth"]), null, "an ask that names none is answered by any roll");
});

// ---- the reading and the one message ----

const ID = { vesper: "3f2b9c1e-7a4d-4e1b-9c2a-5d6e7f8a9b0c", mate: "2105aa7e-1111-4222-8333-444455556666" };

await test("The reader copies short refs and a line's first words; the server puts both back.", () => {
  const refs = shortRefs([ID.vesper], [ID.vesper, ID.mate]);
  assert.equal(refs.of(ID.vesper), "h1");
  assert.equal(refs.of(ID.mate), "v1");
  const text = '"Watch? There\'s no watch on a ship nobody\'s seen all tide," the mate says. "You\'re late."';
  const claims = checkClaims(refs.expand([{ kind: "speaker", ref: "v1", quote: "Watch? There's no watch on" }]), {
    kinds: ["speaker"], text, attackRefs: new Set(), creatureRefs: new Set(), party: new Map([[ID.vesper, "Vesper Ilmarin"]]), skills: new Set(), spent: new Map(),
    speakers: new Map([[ID.mate, { kind: "npc", id: ID.mate, name: "The mate" }]]),
  });
  assert.equal(claims[0]?.kind, "speaker");
  assert.equal(claims[0]?.line, "Watch? There's no watch on a ship nobody's seen all tide,", "the whole line, from its first words");
});

await test("What the reader is asked beyond its usual kinds is asked only where there is a check or a post to hold the story to.", () => {
  assert.deepEqual(faithKindsFor(undefined), []);
  assert.deepEqual(faithKindsFor(context()), []);
  const plain = readerSystem(["stealth"], true, true, null, true, true, true);
  for (const line of Object.values(FAITH_LINES)) {
    assert.ok(!plain.includes(line));
  }
  const input = renderReaderInput(["check", "question"], { creatures: [], party: [{ ref: "h1", name: "Vesper Ilmarin" }], speakers: [], spent: [], checks: [check("search")], questions: [{ ...post("jory", "who's Brand?"), ref: "q1" }], before: "The stair was dark." }, "The office is dark.");
  assert.match(input, /Check refs: "c1" Vesper Ilmarin's Investigation, missed: "the desk"/);
  assert.match(input, /Question refs: "q1" Jory Quill: "who's Brand\?"/);
  assert.match(input, /Told just before, read only for what it answers:\n<<<\nThe stair was dark\.\n>>>/);
});

await test("One fault goes back in its own words; several go back numbered in one message, and the draft is kept as the strictest of them keeps it.", () => {
  const one = { prompt: "[System] Your narration settles a sneak.", aside: { quotes: ["a"], deed: true } };
  const two = { prompt: "[System] Your narration lets an hour pass.", aside: { quotes: ["b"], rests: true, mends: ["pass_time"] } };
  assert.equal(oneCorrection([one.prompt]), one.prompt);
  assert.equal(oneCorrection([one.prompt, two.prompt]), "[System] 2 things in your narration cannot stand as told. Put all of them right in one go: make the calls they need first, then tell the moment again once, whole, with everything else as it was.\n1. Your narration settles a sneak.\n2. Your narration lets an hour pass.");
  assert.equal(mergedAside([two]), two.aside);
  assert.deepEqual(mergedAside([one, two]), { quotes: ["a", "b"], ruledFor: [], rests: true, deed: true }, "no one tool makes both true");
});

await test("A line given to a hero whose player posted nothing goes whole, staging and all; with a post it stays as it did.", () => {
  const names = ["Jory Quill", "Jory"];
  assert.equal(pcLineCuts(SABLE, "Sable Cray's business, then,", names), null);
  const cut = pcLineCuts(SABLE, "Sable Cray's business, then,", names, undefined, { silent: true });
  assert.deepEqual([cut?.from, cut?.to], [0, SABLE.length]);
});

// ---- what is handed over (#38) ----

await test("One grant answers for the thing it names, not for the other thing the story hands over beside it.", () => {
  const text = "Fen takes the small brass whistle from his belt and the chalk tally-stub from his pocket before he turns back.";
  const gains = (item) => ({ kind: "item", character: "fen", name: "Fen Oakapple", change: "gains", item, quote: text });
  const grant = (name) => ({ name: "grant_item", args: { characterId: "fen", item: name }, result: { ok: true } });
  const open = (claims, calls, told = text) => unrecordedItems(claims, calls, undefined, { text: told, language: "english" }).map((claim) => claim.item);
  const both = [gains("small brass whistle"), gains("chalk tally-stub")];
  assert.deepEqual(open(both, [grant("Brass whistle")]), ["chalk tally-stub"]);
  assert.deepEqual(open(both, [grant("Brass whistle"), grant("Chalk tally-stub")]), []);
  // The narrator's own name for a thing the story calls something else still answers it.
  assert.deepEqual(open([gains("soot-stained ledger")], [grant("Charred Accounts")], "Fen tucks the soot-stained ledger inside his coat."), []);
});

// ---- whole turns ----

const world = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: true, dmMode: "ai" } });
const { insertCampaignMessage, listRecentMessages } = await import("../src/lib/db/messages.ts");
const { allocateSeq } = await import("../src/lib/db/campaigns.ts");
const { listActiveFacts } = await import("../src/lib/db/facts.ts");
const { startDmTurn } = await import("../src/lib/dm/turn.ts");
const vesper = world.addHero({ name: "Vesper Ilmarin", class: "rogue", level: 3, abilities: { int: 10, dex: 14 } });
const jory = world.addHero({ name: "Jory Quill", class: "bard", level: 3 });
const model = await fakeModel();
model.pointAt(world);
const say = (sheet, content) => insertCampaignMessage({ campaignId: world.campaignId, seq: allocateSeq(world.campaignId), authorType: "player", userId: sheet.userId, characterId: sheet.id, content });
const lastSent = (index) => String(model.requests[index]?.messages.at(-1)?.content ?? "");
const told = () => listRecentMessages(world.campaignId, 10).findLast((entry) => entry.authorType === "dm")?.content ?? "";
const search = (reason) => call("request_roll", { kind: "skill_check", skill: "investigation", characterId: vesper.id, difficulty: "hard", reason });

await test("Three faults of one reply go back in one message, once: the turn takes one more telling, not three.", async () => {
  const first = "Vesper goes through the desk and there is nothing there with her ship's name on it. Jory slips past the sleeping clerk unseen and lifts the brass bell.";
  const second = "Vesper turns over dues and receipts for as long as she dares, and cannot tell whether the ship is in them. Jory's fingers close on the bell, and the clerk sighs: \"Brand? He pays by the week.\"";
  const before = model.readerRequests?.length ?? 0;
  model.script([
    reply({ calls: [search("the desk")] }),
    reply({ text: first }),
    reply({ calls: [call("request_roll", { kind: "skill_check", skill: "stealth", characterId: jory.id, difficulty: "easy", reason: "past the clerk" })] }),
    reply({ text: second }),
  ]);
  model.claims([
    [
      { kind: "check", check: "c1", told: "absent", quote: "there is nothing there with her ship's name on it" },
      { kind: "settled", actor: jory.id, skill: "stealth", quote: "Jory slips past the sleeping clerk unseen" },
      { kind: "question", question: "q1", answer: "none" },
    ],
    [],
  ]);
  say(vesper, "I go through the desk for my ship's name.");
  say(jory, 'I lift that bell off the hook. "Clerk, who is Brand to you?"');
  world.dice(2, 15);
  await startDmTurn(world.campaignId);
  world.clearDice();
  const sent = lastSent(2);
  assert.match(sent, /^\[System\] 3 things in your narration cannot stand as told\./, sent);
  assert.match(sent, /Jory Quill's attempt with no check/);
  assert.match(sent, /Vesper Ilmarin's Investigation missed, and it is told as nothing being there/);
  assert.match(sent, /passes over what Jory Quill did or said this turn:\nJory Quill: who is Brand to you\?/);
  assert.equal(model.served(), 4);
  assert.ok(told().includes("cannot tell whether the ship is in them"), told());
  assert.ok(!told().includes("nothing there with her ship's name"), told());
  assert.ok((model.readerRequests?.length ?? 0) - before <= 4, "a reading for each reply and the look at what changed hands, as before");
});

await test("The round is spent once: a line no player wrote goes back once, and what a second telling still makes up is cut from the story, with no third.", async () => {
  const sold = "I sold the lute this morning, and I would sell it twice.";
  const first = `Vesper sets the plate by the lamp while Jory turns from the window with rain on his sleeves. "${sold}" The soundings stand out in the grease.`;
  const second = 'Vesper sets the plate by the lamp and the soundings stand out in the grease. "Sell the harp instead," Jory says. The tide turns against the piles below the window, and a lantern goes by on the wall.';
  model.script([reply({ text: first }), reply({ text: second })]);
  model.claims([[{ kind: "speaker", ref: jory.id, quote: "I sold the lute this morning" }], [{ kind: "speaker", ref: jory.id, quote: "Sell the harp instead" }]]);
  say(vesper, "I set the plate by the lamp and look at the soundings.");
  say(jory, "I nod at Vesper and keep an eye on the window.");
  await startDmTurn(world.campaignId);
  assert.match(lastSent(1), /^\[System\] Your narration does not keep to the dice or to what the players wrote: Jory Quill says what their player never wrote \("I sold the lute this morning, and I would sell it twice\."\)/);
  assert.equal(model.served(), 2);
  assert.ok(!told().includes("sold the lute") && !told().includes("Sell the harp"), told());
  assert.ok(told().includes("soundings stand out") && told().includes("lantern goes by"), told());
});

await test("A question the turn could not be asked for waits in the GM's note, and the next telling is read for it.", async () => {
  const quiet = (text) => reply({ text });
  model.script([quiet("Jory leans on the rail while Vesper sorts the passes by their dates."), quiet("Vesper squares the last of the passes, and Jory's rail creaks under him.")]);
  const open = { kind: "question", question: "q1", answer: "none" };
  model.claims([[open], [open]]);
  say(vesper, "I sort the passes by date.");
  say(jory, 'I lean on the rail. "Helmsman, how deep is it under the keel?"');
  await startDmTurn(world.campaignId);
  const note = () => listActiveFacts(world.campaignId).find((fact) => /passed over last turn/i.test(fact.subject))?.fact ?? "";
  assert.match(lastSent(1), /passes over what Jory Quill (?:did or )?said this turn/);
  assert.match(note(), /Jory Quill \("how deep is it under the keel\?"\)/);
  model.script([quiet("\"Four fathoms and mud,\" the helmsman calls to Jory. Vesper ties the passes with tape.")]);
  model.claims([[]]);
  say(vesper, "I tie the passes up.");
  say(jory, "I wait.");
  await startDmTurn(world.campaignId);
  const asked = model.readerRequests.findLast((request) => /Question refs: "q1" Jory Quill: "how deep is it under the keel\?"/.test(String(request.messages.at(-1)?.content)));
  assert.ok(asked, "the next reading was not shown the open question");
  assert.equal(note(), "", "answered: nothing waits");
});

await test("A lie somebody believes goes to the dice; the check that passed answers for the same lie the turn after.", async () => {
  const lie = { kind: "settled", actor: vesper.id, skill: "deception", quote: "the mate takes her for his captain" };
  const roll = call("request_roll", { kind: "skill_check", skill: "deception", characterId: vesper.id, difficulty: "moderate", reason: "passing for the captain" });
  model.script([reply({ text: "Vesper squares her shoulders in the coat, and the mate takes her for his captain. Jory trails after with the ledger." }), reply({ calls: [roll] }), reply({ text: "The mate straightens up in front of Vesper and waves Jory and the ledger by." })]);
  model.claims([[lie], []]);
  say(vesper, '"Mate. I am your captain. Report."');
  say(jory, "I trail after her with the ledger.");
  world.dice(18);
  await startDmTurn(world.campaignId);
  world.clearDice();
  assert.match(lastSent(1), /^\[System\] Your narration settles Vesper Ilmarin's deceit with no check this turn/);
  assert.match(lastSent(1), /approach "deceive".*rolled once.*nobody had a reason to doubt it/s);
  assert.equal(model.served(), 3);
  model.script([reply({ text: "On the deck the mate takes her for his captain still, and Vesper takes the log he holds out. Jory holds the ledger under his coat." })]);
  model.claims([[{ ...lie, quote: "the mate takes her for his captain still" }]]);
  say(vesper, "Still as the captain, I ask the mate for the log.");
  say(jory, "I keep the ledger under my coat.");
  await startDmTurn(world.campaignId);
  assert.equal(model.served(), 1, "what passed at the gangway was asked again on the deck");
});

model.close();
world.close();
finish();
