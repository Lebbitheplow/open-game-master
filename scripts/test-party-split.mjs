// The party split up, kept as a state (issue 951): who is where after each
// move_party, which lines a turn at the scene reads and which wait, when the
// scene cuts to the others, what a call may reach, and what is said.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { partingSpoken } = await import("../src/lib/dm/parting-words.ts");
const { partingAsk } = await import("../src/lib/dm/parting-ask-logic.ts");
const {
  awayIdsOf,
  cutDue,
  inScene,
  moveGroups,
  moveNote,
  normalizeAway,
  parseParting,
  EVERYONE,
  namesEveryone,
  partingBlock,
  partingReading,
  PARTING_PROMPT_START,
  normalizeCut,
  placeAway,
  restCredit,
  sceneLines,
  correctionLine,
  readTableLine,
  regroup,
  sceneRefusal,
  settleAway,
  splitStateBlock,
  tableLine,
  unanswered,
} = await import("../src/lib/dm/party-split-logic.ts");
const { emptyParty, normalizeParty } = await import("../src/lib/dm/party-logic.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

const roster = [
  { id: "k", name: "Kael" },
  { id: "m", name: "Mira" },
  { id: "b", name: "Bram" },
  { id: "t", name: "Tovin" },
];
const members = roster.map((sheet) => sheet.id);
const move = (input) => moveGroups({ away: [], members, from: "The Docks", to: "The Old Mill", named: null, heard: 10, now: 600, ...input });
const docks = { place: "The Docks", ids: ["b", "t"], heard: 10, left: 600 };

test("a party together has nobody away, and a stored party keeps its groups", () => {
  assert.deepEqual(emptyParty().away, []);
  assert.equal(emptyParty().cut, null);
  assert.deepEqual(normalizeParty({}).away, []);
  const stored = normalizeParty({ away: [docks], cut: { at: 12, from: { b: 10 }, behind: 480, clock: 1080 } });
  assert.deepEqual(stored.away, [docks]);
  assert.deepEqual(stored.cut, { at: 12, from: { b: 10 }, behind: 480, clock: 1080 });
});

test("what is unreadable reads as nobody away, and nobody is in two places", () => {
  assert.deepEqual(normalizeAway("nonsense"), []);
  assert.deepEqual(normalizeAway([{ place: "A" }, null, { place: "B", ids: [] }]), []);
  assert.deepEqual(normalizeAway([{ place: "A", ids: ["k", "k"] }, { place: "B", ids: ["k", "m"] }]), [
    { place: "A", ids: ["k"], heard: 0, left: 0 },
    { place: "B", ids: ["m"], heard: 0, left: 0 },
  ]);
  assert.equal(normalizeCut(null), null);
  assert.equal(normalizeCut({ from: { b: 3 } }), null, "a cut with no note is none");
});

test("naming some of a party that is together splits it: the rest stay where the scene was", () => {
  const out = move({ named: ["k", "m"] });
  assert.deepEqual(out.away, [docks]);
  assert.deepEqual(out.went, ["k", "m"]);
  assert.deepEqual(out.stayed, ["b", "t"]);
  assert.deepEqual(out.arrived, {});
  assert.equal(out.followed, true);
  assert.deepEqual(out.emptied, [], "someone is still at the docks, so whoever travels with the party stays");
  assert.equal(out.wasSplit, false);
  assert.equal(out.split, true);
});

test("naming everyone, or nobody while together, is the whole party moving", () => {
  for (const named of [null, [], members]) {
    const out = move({ named });
    assert.deepEqual(out.away, []);
    assert.equal(out.split, false);
    assert.deepEqual(out.emptied, ["The Docks"]);
  }
});

test("while split, a move with no names moves those in the scene and leaves the others where they are", () => {
  const out = move({ away: [docks], from: "The Old Mill", to: "The Mill Cellar" });
  assert.deepEqual(out.went, ["k", "m"]);
  assert.deepEqual(out.stayed, []);
  assert.deepEqual(out.away, [docks]);
  assert.deepEqual(out.emptied, ["The Old Mill"]);
  assert.equal(out.split, true);
});

test("going where the others wait joins them: the split is over", () => {
  const out = move({ away: [docks], from: "The Old Mill", to: "the docks" });
  assert.deepEqual(out.away, []);
  assert.deepEqual(out.arrived, { b: 10, t: 10 });
  assert.equal(out.followed, true);
  assert.equal(out.behind, 0, "those the scene was with are still in it");
  assert.equal(out.wasSplit, true);
  assert.equal(out.split, false);
});

test("naming those elsewhere, at their own place, cuts the scene to them: nobody walked", () => {
  const out = move({ away: [docks], from: "The Old Mill", to: "The Docks", named: ["b", "t"], heard: 20, now: 1080 });
  assert.deepEqual(out.away, [{ place: "The Old Mill", ids: ["k", "m"], heard: 20, left: 1080 }]);
  assert.deepEqual(out.arrived, { b: 10, t: 10 });
  assert.equal(out.followed, false);
  assert.equal(out.behind, 480, "the scene was away from them for eight hours");
  assert.deepEqual(out.emptied, [], "a cut takes nobody along");
  assert.equal(out.origin, null);
});

test("whoever walks on leaves the rest owed what they said since the GM last spoke; a cut leaves the group it was answering", () => {
  const split = move({ named: ["k", "m"], heard: 10, heardHere: 14 });
  assert.equal(split.away[0].heard, 10, "a move the stayers made in this beat still waits");
  const cut = move({ away: [docks], from: "The Old Mill", to: "The Docks", named: ["b", "t"], heard: 20, heardHere: 24 });
  assert.equal(cut.away[0].heard, 24, "the reply being written read every line of theirs");
});

test("naming those elsewhere with the scene's own place brings them here", () => {
  const out = move({ away: [docks], from: "The Old Mill", to: "The Old Mill", named: ["b", "t"] });
  assert.deepEqual(out.away, []);
  assert.deepEqual(out.stayed, []);
  assert.deepEqual(out.arrived, { b: 10, t: 10 });
  assert.equal(out.followed, true);
  assert.deepEqual(out.emptied, ["The Docks"]);
});

test("a move that only afterwards says who came leaves the rest where the scene had just come from", () => {
  // The whole party was moved to the mill; the next call names Kael alone, at the mill.
  const out = move({ from: "The Old Mill", to: "The Old Mill", named: ["k"], back: "The Docks" });
  assert.deepEqual(out.away, [{ place: "The Docks", ids: ["m", "b", "t"], heard: 10, left: 600 }]);
  assert.deepEqual(out.stayed, ["m", "b", "t"]);
  assert.equal(out.stayedAt, "The Docks");
  assert.equal(out.followed, true);
  assert.equal(tableLine(out, "The Old Mill", out.stayedAt, ["k"], roster), "The party splits up: Kael goes to The Old Mill, and Mira, Bram and Tovin stay at The Docks.");
  // Not once the walk is old news, nor when everyone here is named.
  assert.equal(move({ from: "The Old Mill", to: "The Old Mill", named: ["k"] }).split, false);
  assert.equal(move({ from: "The Old Mill", to: "The Old Mill", named: members, back: "The Docks" }).split, false);
  // Nor when the call names someone elsewhere: that brings them here.
  const brought = move({ away: [docks], from: "The Old Mill", to: "The Old Mill", named: ["k", "b"], back: "The Crossroads" });
  assert.deepEqual(brought.away.map((group) => [group.place, group.ids]), [["The Docks", ["t"]]]);
  assert.deepEqual(brought.stayed, []);
});

test("a group elsewhere going somewhere new set out from where it was", () => {
  const out = move({ away: [docks], from: "The Old Mill", to: "The Lighthouse", named: ["b", "t"] });
  assert.equal(out.followed, false);
  assert.equal(out.origin, "The Docks");
  assert.deepEqual(out.emptied, ["The Docks"]);
  assert.deepEqual(out.away.map((group) => [group.place, group.ids]), [["The Old Mill", ["k", "m"]]]);
});

test("one of two away may be named alone, and a third place makes a third group", () => {
  const out = move({ away: [docks], from: "The Old Mill", to: "The Lighthouse", named: ["k", "b"] });
  assert.deepEqual(out.away.map((group) => [group.place, group.ids]), [["The Docks", ["t"]], ["The Old Mill", ["m"]]]);
  assert.deepEqual(out.arrived, { b: 10 });
  assert.equal(out.followed, true);
  assert.equal(out.origin, null);
});

test("stragglers left at a place someone already waits at join that group", () => {
  const out = move({ away: [{ place: "The Old Mill", ids: ["t"], heard: 4, left: 100 }], from: "The Old Mill", to: "The Docks", named: ["k"] });
  assert.deepEqual(out.away, [{ place: "The Old Mill", ids: ["t", "m", "b"], heard: 4, left: 100 }]);
});

test("someone dead, benched or gone holds no place, and a split nobody is left in is over", () => {
  assert.deepEqual(settleAway([docks], ["k", "m", "t"]), [{ ...docks, ids: ["t"] }]);
  assert.deepEqual(settleAway([docks], ["k", "m"]), []);
  const out = move({ away: [docks], members: ["k", "m"], from: "The Old Mill", to: "The Mill Cellar" });
  assert.equal(out.wasSplit, false);
  assert.equal(out.split, false);
});

test("what a spell made is where its maker is", () => {
  const sheets = [...roster, { id: "f", name: "Familiar", summon: { casterId: "b" } }];
  assert.deepEqual([...awayIdsOf([docks], sheets)].sort(), ["b", "f", "t"]);
  assert.deepEqual(inScene([docks], sheets).map((sheet) => sheet.id), ["k", "m"]);
  assert.equal(inScene([], sheets), sheets, "the same list while the party is together");
  assert.equal(placeAway([docks], "f", sheets), "The Docks");
  assert.equal(placeAway([docks], "k", sheets), null);
});

const line = (seq, authorType, characterId, content = "x") => ({ seq, authorType, characterId, content });

test("a move by someone elsewhere, made since the scene left them, is not this turn's to read", () => {
  const history = [line(9, "player", "b", "before the split"), line(10, "dm", null), line(11, "player", "k", "I search the mill."), line(12, "player", "b", "I pick the lock.")];
  const read = sceneLines(history, [docks], null);
  assert.deepEqual(read.lines.map((entry) => entry.seq), [9, 10, 11]);
  assert.deepEqual(read.held.map((entry) => entry.seq), [12]);
  assert.deepEqual(unanswered(read.lines).map((entry) => entry.seq), [11]);
});

test("table talk is answered wherever the scene is", () => {
  const history = [line(10, "dm", null), line(11, "player", "b", "(ooc) how long is a short rest?")];
  assert.deepEqual(sceneLines(history, [docks], null).held, []);
});

test("after a cut, the moves that waited are read after its note, as the newest lines", () => {
  const mill = { place: "The Old Mill", ids: ["k", "m"], heard: 13, left: 600 };
  const cut = { at: 14, from: { b: 10, t: 10 }, behind: 0, clock: 600 };
  const history = [line(10, "dm", null), line(11, "player", "k"), line(12, "player", "b", "I pick the lock."), line(13, "dm", null), line(14, "system", null, "Meanwhile, at The Docks: Bram and Tovin.")];
  const read = sceneLines(history, [mill], cut);
  assert.deepEqual(read.lines.map((entry) => entry.seq), [10, 11, 13, 14, 12]);
  assert.deepEqual(unanswered(read.lines).map((entry) => entry.seq), [12]);
  // Once the reply has come, the transcript reads in the order it was written.
  const answered = [...history, line(15, "dm", null)];
  assert.deepEqual(sceneLines(answered, [mill], cut).lines.map((entry) => entry.seq), [10, 11, 12, 13, 14, 15]);
});

test("a line that came in after the cut stays after the moves that waited", () => {
  const cut = { at: 14, from: { b: 10 }, behind: 0, clock: 600 };
  const history = [line(12, "player", "b"), line(13, "dm", null), line(14, "system", null), line(15, "player", "t")];
  assert.deepEqual(sceneLines(history, [], cut).lines.map((entry) => entry.seq), [13, 14, 12, 15]);
});

test("the scene cuts to the group whose move has waited longest, once those it is with have nothing waiting", () => {
  const table = { fight: false, present: 2 };
  const waiting = [line(10, "dm", null), line(12, "player", "b")];
  assert.equal(cutDue(waiting, [docks], null, table), docks);
  assert.equal(cutDue([line(10, "dm", null)], [docks], null, table), null, "nobody elsewhere has moved");
  assert.equal(cutDue(waiting, [], null, table), null);
  // Those in the scene moved too, since the same reply: they are answered first.
  const both = [line(10, "dm", null), line(11, "player", "k"), line(12, "player", "b")];
  assert.equal(cutDue(both, [docks], null, table), null);
  // Their move has already sat through a reply: it does not wait for another.
  const starved = [line(10, "dm", null), line(12, "player", "b"), line(13, "dm", null), line(14, "player", "k")];
  assert.equal(cutDue(starved, [docks], null, table), docks);
});

test("a fight keeps the scene where it is, and a scene nobody is left in goes to whoever is", () => {
  const waiting = [line(10, "dm", null), line(12, "player", "b")];
  assert.equal(cutDue(waiting, [docks], null, { fight: true, present: 2 }), null);
  assert.equal(cutDue([line(10, "dm", null)], [docks], null, { fight: false, present: 0 }), docks);
});

test("the table reads the split, the cut and the reunion as lines of their own", () => {
  const split = move({ named: ["k", "m"] });
  assert.equal(tableLine(split, "The Old Mill", "The Docks", ["k", "m"], roster), "The party splits up: Kael and Mira go to The Old Mill, and Bram and Tovin stay at The Docks.");
  const scout = move({ named: ["k"] });
  assert.equal(tableLine(scout, "The Old Mill", "The Docks", ["k"], roster), "The party splits up: Kael goes to The Old Mill, and Mira, Bram and Tovin stay at The Docks.");
  const cut = move({ away: [docks], from: "The Old Mill", to: "The Docks", named: ["b", "t"] });
  assert.equal(tableLine(cut, "The Docks", "The Old Mill", ["b", "t"], roster), "Meanwhile, at The Docks: Bram and Tovin.");
  const joined = move({ away: [docks], from: "The Old Mill", to: "The Docks" });
  assert.equal(tableLine(joined, "The Docks", "The Old Mill", members, roster), "The party is together again at The Docks.");
  const some = move({ away: [{ ...docks, ids: ["b"] }, { place: "The Lighthouse", ids: ["t"], heard: 2, left: 5 }], from: "The Old Mill", to: "The Docks" });
  assert.equal(tableLine(some, "The Docks", "The Old Mill", ["k", "m", "b"], roster), "Bram joins the others at The Docks.");
  // A room-to-room move of those in the scene says nothing.
  assert.equal(tableLine(move({ away: [docks], from: "The Old Mill", to: "The Mill Cellar" }), "The Mill Cellar", "The Old Mill", ["k", "m"], roster), "");
  assert.equal(tableLine(move({}), "The Old Mill", "The Docks", members, roster), "");
});

// The exports read the record of a split back from these lines, long after the
// events behind them are pruned, so the reader has to know every line the
// writer can write.
test("a record put right keeps what each of them is still owed an answer to", () => {
  const away = [{ place: "The Docks", ids: ["a", "b"], heard: 5, left: 10 }, { place: "The Mill", ids: ["c"], heard: 9, left: 40 }];
  const base = { away, members: ["a", "b", "c", "d"], heard: 12, now: 60 };
  // One leaves a group for another: the earlier of what was heard, and more
  // for whoever had heard more.
  assert.deepEqual(regroup({ ...base, who: ["a"], to: "the mill" }), { away: [{ place: "The Docks", ids: ["b"], heard: 5, left: 10 }, { place: "The Mill", ids: ["c", "a"], heard: 5, left: 40, told: { c: 9 } }], emptied: [] });
  // A whole group, to a place nobody was at.
  assert.deepEqual(regroup({ ...base, who: ["a", "b"], to: "The Tower" }), { away: [away[1], { place: "The Tower", ids: ["a", "b"], heard: 5, left: 10 }], emptied: ["The Docks"] });
  // Out of the scene, which has answered everything so far.
  assert.deepEqual(regroup({ ...base, who: ["d"], to: "The Tower" }).away.at(-1), { place: "The Tower", ids: ["d"], heard: 12, left: 60 });
  // Where they already are, or a stranger: nothing changes.
  assert.deepEqual(regroup({ ...base, who: ["c", "x"], to: "The Mill" }), { away, emptied: [] });
});

test("every line the table reads about a split reads back as who is where", () => {
  const names = [
    { id: "k", name: "Kael" },
    { id: "m", name: "Mira" },
    { id: "v", name: "Mira Vale" },
    { id: "s", name: "Salt and Pepper" },
  ];
  const all = names.map((sheet) => sheet.id);
  const at = "The Docks, and Beyond: East";
  const go = (input, here) => {
    const out = moveGroups({ away: [], members: all, from: at, to: "The Old Mill", named: null, heard: 1, now: 5, ...input });
    return readTableLine(tableLine(out, input.to ?? "The Old Mill", input.from ?? at, here, names), names);
  };
  assert.deepEqual(go({ named: ["v", "s"] }, ["v", "s"]), { kind: "split", went: ["v", "s"], to: "The Old Mill", stayed: ["k", "m"], from: at });
  assert.deepEqual(go({ named: ["m"], to: at, from: "" }, ["m"]), { kind: "split", went: ["m"], to: at, stayed: ["k", "v", "s"], from: "" }, "a place nobody named");
  const mill = { place: at, ids: ["m", "v"], heard: 1, left: 1 };
  assert.deepEqual(go({ away: [mill], from: "The Old Mill", to: at, named: ["m", "v"] }, ["m", "v"]), { kind: "scene", here: ["m", "v"], to: at });
  assert.deepEqual(go({ away: [mill], from: "The Old Mill", to: at }, all), { kind: "together", to: at });
  const three = [{ ...mill, ids: ["v"] }, { place: "The Lighthouse", ids: ["s"], heard: 1, left: 1 }];
  assert.deepEqual(go({ away: three, from: "The Old Mill", to: at }, ["k", "m", "v"]), { kind: "joined", arrived: ["v"], to: at });
  assert.deepEqual(readTableLine(correctionLine(["Mira Vale", "Salt and Pepper"], "The Old Mill", at), names), { kind: "corrected", who: ["v", "s"], to: "The Old Mill" });
  assert.deepEqual(readTableLine(correctionLine(["Kael"], "The Old Mill", ""), names), { kind: "corrected", who: ["k"], to: "The Old Mill" });
  assert.equal(readTableLine(correctionLine(null, "The Old Mill", at), names), null, "the whole party together is no group");
  assert.equal(readTableLine("Kael leads the march.", names), null);
  assert.equal(readTableLine("The party splits up: Kael goes to The Mill, and Nobody Known stays at The Docks.", names), null, "half a split is none");
});

test("the storyteller is told who went, who is elsewhere and that the scene cuts by itself", () => {
  const split = moveNote(move({ named: ["k", "m"] }), "The Old Mill", ["k", "m"], roster);
  assert.match(split, /^The party has split up: Kael and Mira went to The Old Mill, and Bram and Tovin stayed behind\. The scene follows those who went\./);
  assert.match(split, /Elsewhere now: Bram and Tovin at The Docks\. Narrate only this scene; the scene cuts to the others by itself when they act, and going where they are joins them\./);
  const cut = moveNote(move({ away: [docks], from: "The Old Mill", to: "The Docks", named: ["b", "t"] }), "The Docks", ["b", "t"], roster, ["[Bram] I pick the lock."]);
  assert.match(cut, /^The scene has cut to The Docks, with Bram and Tovin\. Elsewhere now: Kael and Mira at The Old Mill\./);
  assert.match(cut, /Waiting on an answer here: \[Bram\] I pick the lock\.$/);
  assert.equal(moveNote(move({ away: [docks], from: "The Old Mill", to: "The Docks" }), "The Docks", members, roster), "The party is back together at The Docks: everyone is in this scene again.");
  assert.equal(moveNote(move({}), "The Old Mill", members, roster), "");
});

// Arc run 2026-12-26, turn 6b083b: one hero walked back to the other three,
// and the reply told his arrival and nothing else. Their door check, search
// and watch were in no prompt (held while the scene was his) and in no
// result (the note of a move that ends the split left them out).
test("a move that ends the split still hands over what the others waited to have answered", () => {
  const back = move({ away: [docks], from: "The Old Mill", to: "The Docks" });
  assert.equal(
    moveNote(back, "The Docks", members, roster, ["[Bram] I check the door for tricks.", "[Tovin] I search the desk."]),
    "The party is back together at The Docks: everyone is in this scene again. Waiting on an answer here: [Bram] I check the door for tricks. [Tovin] I search the desk.",
  );
});

test("one call puts a split party together, and every telling of a split names it", () => {
  assert.equal(EVERYONE, "everyone");
  assert.equal(namesEveryone("move_party", "characterIds", "Everyone"), true);
  assert.equal(namesEveryone("send_whisper", "characterIds", "everyone"), false, "only where the party moves");
  const call = `One call ends the split, also when it was a mistake: move_party with name "The Old Mill" and characterIds ["everyone"].`;
  assert.ok(splitStateBlock({ here: ["k", "m"], place: "The Old Mill", away: [docks], roster }).includes(call));
  // A move on while split says it too; the move that has just parted them does not.
  const onward = moveNote(move({ away: [docks], from: "The Old Mill", to: "The Weir" }), "The Weir", ["k", "m"], roster);
  assert.ok(onward.includes(`move_party with name "The Weir" and characterIds ["everyone"]`), onward);
  assert.doesNotMatch(moveNote(move({ named: ["k", "m"] }), "The Old Mill", ["k", "m"], roster), /One call ends the split/);
  assert.match(sceneRefusal("heal", { characterId: "b" }, [{ id: "b", name: "Bram", place: "The Docks" }], "The Old Mill"), /if the whole party is here together, move_party with name "The Old Mill" and characterIds \["everyone"\]/);
});

// Arc run 2026-12-26, seq 1855: the lone hero wrote that she "steps through
// the door into the bell chamber itself with the others at her back" while
// the others moved to the Bell Chamber, and the record kept her elsewhere.
test("whoever is elsewhere and comes along by their own words arrives with the move", () => {
  const lone = [{ place: "Through the door", ids: ["k"], heard: 3, left: 100 }];
  const moved = moveGroups({ away: lone, members, from: "Chapel Antechamber", to: "Bell Chamber", named: null, heard: 5, now: 110, coming: ["k"] });
  assert.deepEqual(moved.away, []);
  assert.deepEqual(moved.arrived, { k: 3 });
  assert.equal(moved.split, false);
  assert.equal(tableLine(moved, "Bell Chamber", "Chapel Antechamber", members, roster), "The party is together again at Bell Chamber.");
  // Without their word for it they stay where the record has them.
  assert.deepEqual(moveGroups({ away: lone, members, from: "Chapel Antechamber", to: "Bell Chamber", named: null, heard: 5, now: 110 }).away, lone);
});

test("GAME STATE says who the scene is with only while the party is split", () => {
  assert.equal(splitStateBlock({ here: members, place: "The Docks", away: [], roster }), "");
  const block = splitStateBlock({ here: ["k", "m"], place: "The Old Mill", away: [docks], roster });
  assert.match(block, /^The party is split up\. In this scene, at The Old Mill: Kael and Mira\. Elsewhere: Bram and Tovin at The Docks\./);
  assert.match(block, /Never narrate what the others do: the scene cuts to them by itself when they act\./);
  assert.doesNotMatch(block, /was away from/);
  // What it costs every turn of a split party, and none of a party together:
  // about a hundred and thirty tokens at the prompt's four characters a token
  // (context-budget.ts), thirty of them the call that ends the split.
  assert.ok(block.length / 4 < 135, `${Math.ceil(block.length / 4)} tokens`);
  const back = splitStateBlock({ here: ["b", "t"], place: "The Docks", away: [{ place: "The Old Mill", ids: ["k", "m"], heard: 1, left: 1 }], roster, behind: 480 });
  assert.match(back, /The scene was away from Bram and Tovin for 8 hours: say briefly how they spent it\. A rest they took in that time passes no more of it\.$/);
  assert.doesNotMatch(splitStateBlock({ here: ["b"], place: "X", away: [docks], roster, behind: 20 }), /was away from/);
});

const elsewhere = [
  { id: "b", name: "Bram", place: "The Docks" },
  { id: "t", name: "Tovin", place: "The Docks" },
];

test("a call that names someone who is not in the scene is refused with the way through", () => {
  const refused = sceneRefusal("request_roll", { characterId: "b", kind: "skill_check" }, elsewhere, "The Old Mill");
  assert.match(refused, /^Bram is not in this scene: the party is split up, and they are at The Docks\. A call reaches only who is in the scene\./);
  assert.match(refused, /cut the scene first with move_party \(name "The Docks", characterIds b\); if they have come here, move_party with name "The Old Mill" and the same characterIds; if the whole party is here together, move_party with name "The Old Mill" and characterIds \["everyone"\]\. Nothing was rolled or spent\.$/);
  // By name, in a list, and in the entries of a list.
  assert.match(sceneRefusal("heal", { casterId: "k", characterId: "Tovin" }, elsewhere, "The Old Mill"), /^Tovin is not in this scene/);
  assert.match(sceneRefusal("cast_buff", { characterId: "k", targetCharacterIds: ["m", "b", "t"] }, elsewhere, "The Old Mill"), /^Bram and Tovin are not in this scene/);
  assert.match(sceneRefusal("heal", { casterId: "k", targets: [{ characterId: "m" }, { characterId: "t" }] }, elsewhere, "The Old Mill"), /^Tovin is not in this scene/);
});

test("a call for those in the scene passes, and so does the bookkeeping that reaches nowhere", () => {
  assert.equal(sceneRefusal("request_roll", { characterId: "k" }, elsewhere, "The Old Mill"), null);
  assert.equal(sceneRefusal("pass_time", { hours: 2 }, elsewhere, "The Old Mill"), null);
  assert.equal(sceneRefusal("request_roll", { characterId: "b" }, [], "The Old Mill"), null, "nobody is elsewhere");
  for (const name of ["move_party", "party_award", "award_xp", "send_whisper", "request_player_input", "update_sheet"]) {
    assert.equal(sceneRefusal(name, { characterId: "b", characterIds: ["b", "t"] }, elsewhere, "The Old Mill"), null, name);
  }
});

test("a rest fits in the time the scene was away until the clock has moved past it", () => {
  const cut = { at: 14, from: {}, behind: 480, clock: 1080 };
  assert.equal(restCredit(cut, 1080), 480);
  assert.equal(restCredit(cut, 1200), 360);
  assert.equal(restCredit(cut, 2000), 0);
  assert.equal(restCredit(null, 1080), 0);
});

const party = roster;
// A post, with the hero whose player wrote it.
const post = (id, text) => ({ id, text });
const said = "Bram stays on the quay to keep watch. I leave him there and slip off alone to the chandler's warehouse.";

test("the players' words are asked whether the party parts, in few words", () => {
  const [system, user] = partingReading({ party: ["Avery", "Bram"], place: "The Quay", words: [`[Avery] ${said}`] });
  assert.ok(system.content.startsWith(PARTING_PROMPT_START));
  assert.match(system.content, /When in doubt, nobody parts\./);
  assert.equal(user.content, `The party: Avery, Bram\nThey are at: The Quay\nThe players' words:\n[Avery] ${said}`);
  // The ask itself never changes, so a local server reads it once and keeps it.
  assert.ok(system.content.length / 4 < 420, `${Math.ceil(system.content.length / 4)} tokens of ask: a small read`);
  assert.ok(user.content.length / 4 < 60, "and only the party, the place and the words are new each turn");
});

// One character as the reply places them.
const goes = (name, quote, to = "", more = {}) => ({ name, way: 1, to, near: false, quote, ...more });
const stays = (name, quote) => ({ name, way: 0, to: "", near: false, quote });
const reading = (who, done = true) => JSON.stringify({ who, done });
const kael = goes("Kael", "slip off alone to the chandler's warehouse", "the chandler's warehouse.");
const bram = stays("Bram", "Bram stays on the quay");

test("who does not go is held to the party and to words the players wrote, and the place to one they are not at", () => {
  assert.deepEqual(parseParting(reading([kael, bram]), party, [post("k", said)], "The Quay"), { ids: ["b"], to: "The chandler's warehouse" });
  assert.deepEqual(parseParting(`Here: ${reading([goes("kael", "slip off alone", "The Chandler's Warehouse"), stays("bram", "I leave him there")])}`, party, [post("k", said)], "The Quay"), { ids: ["b"], to: "The Chandler's Warehouse" });
  assert.equal(parseParting(reading([], false), party, [post("k", said)], "The Quay"), null);
  assert.equal(parseParting(reading([kael, stays("Bram", "Bram waits outside")]), party, [post("k", said)], "The Quay"), null, "words nobody wrote");
  assert.equal(parseParting(reading([kael, stays("The innkeeper", "Bram stays on the quay")]), party, [post("k", said)], "The Quay"), null, "nobody of the party");
  assert.equal(parseParting("not json", party, [post("k", said)], "The Quay"), null);
  assert.equal(parseParting(reading(party.map((sheet) => stays(sheet.name, "Bram stays on the quay"))), party, [post("k", said)], "The Quay"), null, "somebody has to go");
  assert.equal(parseParting(reading([bram]), party, [post("k", said)], "The Quay"), null, "and the words have to say who");
  assert.equal(parseParting(reading(party.map((sheet) => goes(sheet.name, "slip off alone"))), party, [post("k", said)], "The Quay"), null, "somebody has to be left out of it");
  assert.equal(parseParting(reading([{ ...kael, to: "the quay" }, bram]), party, [post("k", said)], "The Quay"), null, "the place they are leaving is no destination, and one who goes nowhere has not left");
  assert.equal(parseParting(reading([goes("Kael", "slip off alone"), bram]), party, [post("k", said)], "The Quay"), null, "nor has one the reading sends to no place at all");
  assert.deepEqual(parseParting(reading([{ ...kael, way: "1" }, { ...bram, way: "0" }]), party, [post("k", said)], "The Quay"), { ids: ["b"], to: "The chandler's warehouse" }, "a way written as text is still the way");
  assert.equal(parseParting(reading([{ ...kael, way: "first" }, bram]), party, [post("k", said)], "The Quay"), null, "and one that is no number places nobody");
});

// The live table of 2026-12-12: "I go to the office and go through the desk"
// was read as the rogue leaving the two who stood in that office.
test("a place within call of those who stay parts nobody: the read says so in a field of its own", () => {
  const [system] = partingReading({ party: ["Avery", "Bram"], place: "The Quay", words: [`[Avery] ${said}`] });
  assert.match(system.content, /"near":true or false/);
  assert.equal(parseParting(reading([{ ...kael, to: "the office", near: true }, bram]), party, [post("k", said)], "The Quay"), null);
  assert.deepEqual(parseParting(reading([{ ...kael, near: false }, bram]), party, [post("k", said)], "The Quay"), { ids: ["b"], to: "The chandler's warehouse" });
  assert.deepEqual(parseParting(reading([{ ...kael, near: "no" }, bram]), party, [post("k", said)], "The Quay"), { ids: ["b"], to: "The chandler's warehouse" }, "only a plain true keeps the party together");
  // One within call and one gone: only the one gone has left.
  const words = "I look into the kitchen. Tovin rides back to the village.";
  assert.deepEqual(parseParting(reading([goes("Kael", "I look into the kitchen", "the kitchen", { near: true }), goes("Tovin", "Tovin rides back to the village", "the village", { way: 2 })]), party, [post("k", words)], "The Inn"), { ids: ["k"], to: "The village" });
});

// The same table: "I scout ahead. Bram, wait here with Tovin." kept only Bram
// back, since the old reply had one list of stayers with one quote each and
// Tovin's place is said in a line about Bram.
test("one told to wait with another keeps both back, though only one line says so", () => {
  const words = "I scout ahead to the mill. Bram, wait here with Tovin.";
  const scout = goes("Kael", "I scout ahead to the mill", "the mill");
  assert.deepEqual(parseParting(reading([scout, stays("Bram", "Bram, wait here with Tovin"), stays("Tovin", "Bram, wait here with Tovin")]), party, [post("k", words)], "The Quay"), { ids: ["b", "t"], to: "The mill" });
  // A small reader turns the line round for the second one, into words nobody
  // wrote: the line that is there names them, going the same way.
  assert.deepEqual(parseParting(reading([scout, stays("Bram", "wait here with Tovin"), stays("Tovin", "Tovin, wait here with Bram")]), party, [post("k", words)], "The Quay"), { ids: ["b", "t"], to: "The mill" });
  assert.deepEqual(parseParting(reading([scout, stays("Bram", "wait here with Tovin"), goes("Tovin", "Tovin goes too", "", { way: 2 })]), party, [post("k", words)], "The Quay"), { ids: ["b"], to: "The mill" }, "but not one the reply sends another way");
  assert.equal(parseParting(reading([scout, stays("Tovin", "Tovin waits")]), party, [post("k", words)], "The Quay"), null, "nor one no line of the players' names at all");
});

// And two players each off on an errand of their own were read as nobody
// parting: nobody "stays".
test("two who each go their own way part, and the story follows the larger group, or of two alike the first to go", () => {
  const words = "I head to the temple to ask about the curse. Then I will go down to the docks and find the smuggler. Tovin comes with me.";
  const temple = goes("Kael", "I head to the temple", "the temple");
  const docks = goes("Bram", "go down to the docks", "the docks", { way: 2 });
  assert.deepEqual(parseParting(reading([temple, docks]), party, [post("k", words)], "The Inn"), { ids: ["b"], to: "The temple" });
  assert.deepEqual(parseParting(reading([temple, docks, goes("Tovin", "Tovin comes with me", "the docks", { way: 2 })]), party, [post("k", words)], "The Inn"), { ids: ["k"], to: "The docks" });
});

// And a plan, a suggestion and an order nobody took up were read as done.
test("a parting only asked about, planned or suggested parts nobody", () => {
  const [system] = partingReading({ party: ["Avery", "Bram"], place: "The Quay", words: [`[Avery] ${said}`] });
  assert.match(system.content, /"done":true or false/);
  assert.equal(parseParting(reading([kael, bram], false), party, [post("k", said)], "The Quay"), null);
  assert.deepEqual(parseParting(JSON.stringify({ who: [kael, bram] }), party, [post("k", said)], "The Quay"), { ids: ["b"], to: "The chandler's warehouse" }, "only a plain false holds them: a reply without the field still named who goes");
  const asked = "Should I slip off alone to the warehouse? Bram stays on the quay.";
  assert.equal(parseParting(reading([goes("Kael", "Should I slip off alone to the warehouse?", "the warehouse"), bram]), party, [post("k", asked)], "The Quay"), null, "words that end as a question place nobody");
});

// The four partings the reader made in a full campaign (arc run 2026-12-26,
// a 35B local reader), all wrong, as it wrote them. Each is the reader's own
// reply and the players' own lines.
const heroes = [
  { id: "g", name: "Grusha Ashtusk" },
  { id: "t", name: "Tobin Brackenhelm" },
  { id: "i", name: "Ilvane Merrow" },
  { id: "p", name: "Pip Tansy" },
];
// One post each, in the order of the party.
const byOrder = (lines, ids = heroes.map((hero) => hero.id)) => lines.map((text, index) => post(ids[index], text));
const placed = (name, way, to, near, quote) => ({ name, way, to, near, quote });

test("one who plants herself in front of a door has not gone through it: a destination nobody wrote is none", () => {
  const lines = [
    `Grusha plants herself in front of the door, axe raised, between it and everyone else. "Orsk. I'm coming."`,
    "Tobin casts Guidance on Ilvane and keeps his palm on the worn sigil so she can follow the order of the calls under his hand.",
    "Ilvane reads Osseth's words from the margins aloud, in the order carved on the door, using the name Osseth used in the third call, and speaks the ward open.",
    "Pip nocks an arrow and stands off to one side, out of the line of whatever comes out.",
  ];
  const reply = reading([
    placed("Grusha Ashtusk", 1, "through the door", false, lines[0]),
    placed("Tobin Brackenhelm", 0, "", true, lines[1]),
    placed("Ilvane Merrow", 0, "", true, lines[2]),
    placed("Pip Tansy", 0, "", true, lines[3]),
  ]);
  // In any language: nobody wrote "through".
  assert.equal(parseParting(reply, heroes, byOrder(lines), "Chapel Antechamber"), null);
  assert.equal(parseParting(reply, heroes, byOrder(lines), "Chapel Antechamber", { english: true }), null);
  // And had she written it, a door is a way through and no place, and
  // planting oneself is no setting off.
  const through = `Grusha plants herself in front of the door and looks through the door. "Orsk. I'm coming."`;
  assert.equal(parseParting(reading([placed("Grusha Ashtusk", 1, "through the door", false, through), placed("Pip Tansy", 0, "", true, lines[3])]), heroes, [post("g", through), post("p", lines[3])], "Chapel Antechamber", { english: true }), null);
});

test("a line said to everyone is no leaving: 'Let's go home' sends nobody home alone", () => {
  const lines = [
    `Grusha lowers her axe for the first time that day, wades over to the altar, and lays Orsk's shirt on Osseth's mark beside the tag. "Keep this one too," she tells the stone. Then she sits down where she is.`,
    `Tobin goes to Grusha first and casts Cure Wounds on her, then prays over the altar. "Osseth. Your watch is kept. Rest, brother."`,
    `Ilvane closes Maerin's journal and gives it to Vesh. "She was my teacher and she was wrong, and I loved her. Both are true. What will you do now, Vesh?"`,
    `Pip counts heads twice, out loud, gets five both times, and whistles across the water for Corl. "Boat's here. Let's go home and tell them it's done."`,
  ];
  const reply = reading([
    placed("Grusha Ashtusk", 0, "", true, "Then she sits down where she is."),
    placed("Tobin Brackenhelm", 0, "", true, "Tobin goes to Grusha first and casts Cure Wounds on her, then prays over the altar."),
    placed("Ilvane Merrow", 0, "", true, "Ilvane closes Maerin's journal and gives it to Vesh."),
    placed("Pip Tansy", 1, "home", false, "Boat's here. Let's go home and tell them it's done."),
  ]);
  // In any language: the quote is only words Pip says aloud.
  assert.equal(parseParting(reply, heroes, byOrder(lines), "The Dry Nave"), null);
  assert.equal(parseParting(reply, heroes, byOrder(lines), "The Dry Nave", { english: true }), null);
  // The same words as an act of his own would still be the group's ("let's"),
  // and "home" no place a scene is cut to.
  const acted = "Pip gets into the boat. Let's go home, he says, and rows home.";
  assert.equal(parseParting(reading([placed("Pip Tansy", 1, "home", false, acted), placed("Grusha Ashtusk", 0, "", true, "Then she sits down where she is.")]), heroes, [post("g", lines[0]), post("p", acted)], "The Dry Nave", { english: true }), null);
});

test("'Take us' and one who takes the lead move the whole party", () => {
  const lines = [
    "Ilvane opens the swollen second journal and reads the margin notes with Vesh, looking for the words of Osseth's rite. (Arcana, Vesh helping)",
    `"Six platinum. Somebody down here was saving up to leave." I count it properly this time and keep an eye on the stairs.`,
    `"And did they? Leave?" I say a word for whoever hid it, and then: "Vesh. The chapel door. Take us."`,
    "Grusha takes the lead with Vesh at her shoulder, out of the scriptorium and on toward the antechamber of the chapel.",
  ];
  const reply = reading([
    placed("Grusha Ashtusk", 1, "toward the antechamber of the chapel", false, lines[3]),
    placed("Tobin Brackenhelm", 0, "", true, lines[2]),
    placed("Ilvane Merrow", 0, "", true, "Ilvane opens the swollen second journal and reads the margin notes with Vesh, looking for the words of Osseth's rite."),
    placed("Pip Tansy", 0, "", true, lines[1]),
  ]);
  assert.equal(parseParting(reply, heroes, byOrder(lines), "Flooded Scriptorium", { english: true }), null);
  // Without the two lines that make it everyone's move, the same shape is a
  // parting: she plainly goes somewhere the others do not.
  const alone = "Grusha goes on alone, out of the scriptorium and on toward the antechamber of the chapel.";
  assert.deepEqual(
    parseParting(reading([placed("Grusha Ashtusk", 1, "toward the antechamber of the chapel", false, alone), placed("Pip Tansy", 0, "", true, lines[1])]), heroes, [post("g", alone), post("p", lines[1])], "Flooded Scriptorium", { english: true }),
    { ids: ["p"], to: "Toward the antechamber of the chapel" },
  );
});

test("one who holds a door and calls for the others to wait for them is coming along", () => {
  const lines = [
    "Grusha goes first, rope round her waist, down into the black water and through the cut before the thing comes back.",
    `"It looked round. It knows somebody's here. Go, go, go." I push Vesh in after her and follow, watching the hall over my shoulder.`,
    `"The journal first. It has left the scriptorium side. Vesh, which shelf was hers?" I go with Vesh along the wall to the scriptorium door while the walker's back is turned.`,
    "Tobin plants himself at the scriptorium door with his shield up, to hold it if the walker turns, and hisses for Grusha to wait for them.",
  ];
  const reply = reading([
    placed("Grusha Ashtusk", 1, "down into the black water through the cut", false, lines[0]),
    placed("Pip Tansy", 1, "into the black water after Grusha", false, "I push Vesh in after her and follow, watching the hall over my shoulder."),
    placed("Ilvane Merrow", 0, "", true, "I go with Vesh along the wall to the scriptorium door while the walker's back is turned."),
    placed("Tobin Brackenhelm", 0, "", true, lines[3]),
  ]);
  assert.equal(parseParting(reply, heroes, byOrder(lines), "Scriptorium Stairs", { english: true }), null);
});

test("the real partings still part: an act, a place the players named, and nobody speaking for the group", () => {
  const english = { english: true };
  assert.deepEqual(parseParting(reading([kael, bram]), party, [post("k", said)], "The Quay", english), { ids: ["b"], to: "The chandler's warehouse" });
  const scouting = "I scout ahead to the mill. Bram, wait here with Tovin.";
  assert.deepEqual(parseParting(reading([goes("Kael", "I scout ahead to the mill", "the mill"), stays("Bram", "Bram, wait here with Tovin"), stays("Tovin", "Bram, wait here with Tovin")]), party, [post("k", scouting)], "The Quay", english), { ids: ["b", "t"], to: "The mill" });
  const errands = [post("k", "I head to the temple to ask about the curse. Then I will go down to the docks and find the smuggler. Tovin comes with me.")];
  assert.deepEqual(parseParting(reading([goes("Kael", "I head to the temple", "the temple"), goes("Bram", "go down to the docks", "the docks", { way: 2 }), goes("Tovin", "Tovin comes with me", "the docks", { way: 2 })]), party, errands, "The Inn", english), { ids: ["k"], to: "The docks" });
  // One who only stands somewhere new, with no word of going, has not left.
  const stance = "Kael stands in the doorway of the mill. Bram stays on the quay.";
  assert.equal(parseParting(reading([goes("Kael", "Kael stands in the doorway of the mill", "the mill"), bram]), party, [post("k", stance)], "The Quay", english), null);
  // "A few steps ahead" and "outside" are no place.
  const steps = "Kael goes a few steps ahead. Bram stays on the quay.";
  assert.equal(parseParting(reading([goes("Kael", "Kael goes a few steps ahead", "a few steps ahead"), bram]), party, [post("k", steps)], "The Quay", english), null);
  const outside = "Kael goes outside. Bram stays on the quay.";
  assert.equal(parseParting(reading([goes("Kael", "Kael goes outside", "outside"), bram]), party, [post("k", outside)], "The Quay", english), null);
  // Of two ways, one that fails the checks is dropped and the other stands.
  const mixed = [post("k", `Kael walks to the temple. Bram says "Let me see the docks" and stays on the quay.`)];
  assert.deepEqual(parseParting(reading([goes("Kael", "Kael walks to the temple", "the temple"), goes("Bram", "Let me see the docks", "the docks", { way: 2 }), stays("Tovin", "stays on the quay")]), party, mixed, "The Quay", english), { ids: ["t"], to: "The temple" });
});

test("a 'we' that names who goes leaves the one who says they stay", () => {
  const english = { english: true };
  const buys = "I buy seats on the mail coach to Millbrook for me and Tovin, and we climb aboard and set off.";
  const keeps = "I'm staying here at the Salted Keel to keep an eye on Corvin. Safe travels, you two.";
  const coach = (own, quote = own) => parseParting(reading([goes("Kael", buys, "Millbrook"), goes("Tovin", buys, "Millbrook"), stays("Bram", quote)]), party, [post("k", buys), post("b", own)], "The Salted Keel", english);
  assert.deepEqual(coach(keeps), { ids: ["b"], to: "Millbrook" });
  assert.deepEqual(coach("I stay here with Corvin."), { ids: ["b"], to: "Millbrook" });
  // How they travel is no part of the place, in any language.
  const ride = (to, own, english) => parseParting(reading([goes("Kael", own, to), stays("Bram", "Bram stays on the quay")]), party, [post("k", `${own}. Bram stays on the quay`)], "The Quay", { english })?.to ?? null;
  assert.equal(ride("Millbrook by mail coach", "I take the mail coach to Millbrook", true), "Millbrook");
  assert.equal(ride("the mill by wagon", "I ride the wagon to the mill", true), "The mill");
  assert.equal(ride("the mill by the river", "I ride to the mill by the river", true), "The mill by the river");
  assert.equal(ride("Millbrook mit der Postkutsche", "Ich nehme die Kutsche nach Millbrook", false), "Millbrook");
  assert.equal(ride("the old chapel", "I ride to the mill", true), null);
  // Nobody says they stay: "we" is everyone.
  assert.equal(coach("I wave to Corvin and check my pack."), null);
  // In front, with the group, or only said aloud: that is coming along.
  assert.equal(coach("I stay in front with my shield up."), null);
  assert.equal(coach("I'm staying with the others, close to the door."), null);
  assert.equal(coach("I stay by the door until all are in, then we go.", "I stay by the door until all are in"), null);
  assert.equal(coach('"Corvin says he is staying here," I tell them.'), null);
});

// The two partings of the epic run of 2027-01-01, both wrong, as the reader
// wrote them and as the players did.
const run = ["Hedda Karrow", "Fen Oakapple", "Vesper Ilmarin", "Jory Quill"].map((name) => ({ id: name[0].toLowerCase(), name }));
const handing = `"Keep your ears open, Sela, it's free out here." Muriella, here are Lobb's pages: you read the notation to the water like you said, I hold them dry, and nobody sings a note.`;
const toTheGap = [
  post("f", `To the gap, now. I go first along the cut line, wading or swimming, looking for the three markers and calling "Dorrit, it's Fen!"`),
  post("h", "Move. I get Muriella to the low-water gap, by boat or on my arm, with my rope tied from me to Fen so the water doesn't keep him. Four of us and her, and I'm leaving with no fewer."),
  post("j", handing),
];
const downTheRun = [
  post("f", `"Not fetched, then. Visited." I stay roped and lead off east along the spring run, following the fresh water to where Dorrit is.`),
  post("h", `I count heads, then follow Fen east with the rope in my fist and my sword ready. "We go to her and we ask."`),
  post("j", `"She heard me. Muriella, Wendel, walk with us. If a song won't fetch her, she can have the second-worst thing, which is me in person."`),
  post("v", "I light the way behind Fen and keep one eye back for Sela's crew."),
];

test("a hero who hands over pages, or only says 'walk with us', has not stayed behind", () => {
  const gap = reading([
    placed("Fen Oakapple", 1, "the gap, along the cut line", false, "To the gap, now. I go first along the cut line, wading or swimming, looking for the three markers"),
    placed("Hedda Karrow", 1, "the low-water gap with Muriella", false, "I get Muriella to the low-water gap, by boat or on my arm"),
    placed("Jory Quill", 0, "", true, "Muriella, here are Lobb's pages: you read the notation to the water like you said, I hold them dry, and nobody sings a note."),
  ]);
  assert.equal(parseParting(gap, run, toTheGap, "Threepenny's Eastern Shelf", { english: true }), null);
  const east = reading([
    placed("Fen Oakapple", 1, "east along the spring run", false, "I stay roped and lead off east along the spring run, following the fresh water to where Dorrit is"),
    placed("Hedda Karrow", 1, "east with Fen", false, "I count heads, then follow Fen east with the rope in my fist and my sword ready."),
    placed("Jory Quill", 0, "", true, "She heard me. Muriella, Wendel, walk with us."),
  ]);
  // In any language: nothing he wrote is an act of staying.
  assert.equal(parseParting(east, run, downTheRun, "The Low-Water Gap"), null);
  assert.equal(parseParting(east, run, downTheRun, "The Low-Water Gap", { english: true }), null);
  // Had his post said so, he would have stayed, and only he.
  const stays = downTheRun.map((line) => (line.id === "j" ? post("j", "I stay by the bowl with Muriella and hum.") : line));
  const kept = reading([...JSON.parse(east).who.slice(0, 2), placed("Jory Quill", 0, "", true, "I stay by the bowl with Muriella and hum.")]);
  assert.deepEqual(parseParting(kept, run, stays, "The Low-Water Gap", { english: true })?.ids, ["j"]);
});

// A parting the reader finds stands in any words: no list of ours has to know
// them. Main parted each of these, and so does this.
test("a parting said in words no list knows still parts", () => {
  const english = { english: true };
  const goesTo = goes("Kael", "I walk to the custom-house", "the custom-house");
  const ids = (who, lines) => parseParting(reading([goesTo, ...who]), party, lines, "The Quay", english)?.ids ?? null;
  const walks = "I walk to the custom-house.";
  for (const words of ["Bram minds the boat.", "The boat is Bram's to look after.", "Bram has a net to mend."]) {
    assert.deepEqual(ids([stays("Bram", words)], [post("k", `${walks} ${words}`)]), ["b"], words);
  }
  for (const words of ["I mend the net.", "I keep the kettle on and my eye on the tide.", "You go. I mind the boat.", "Kael, you go, I mind the boat.", "Meanwhile, I keep you covered from the mast.", "I look after her and the boat.", "I follow with my eyes until he turns the corner."]) {
    assert.deepEqual(ids([stays("Bram", words)], [post("k", walks), post("b", words)]), ["b"], words);
  }
  // Two who go one way, and one busy in words of his own.
  assert.deepEqual(ids([goes("Tovin", "I go with Kael", "the custom-house"), stays("Bram", "I tar the seams.")], [post("k", walks), post("t", "I go with Kael."), post("b", "I tar the seams.")]), ["b"]);
});

// The same run, one room on: three went ahead, and the fourth said he would
// catch up. The reader had them at the spring, and him leaving them.
test("one who goes after the others by name has left nobody", () => {
  const english = { english: true };
  const run = (acts, fen) => parseParting(reading([stays("Kael", fen), stays("Bram", "I move up beside Kael"), goes("Tovin", acts, "east up the spring run")]), party, [post("k", fen), post("b", "I move up beside Kael."), post("t", `${acts}.`)], "The Spring", english)?.ids ?? null;
  assert.equal(run("I take my candle east up the spring run and catch up with Kael", "I go on ahead slowly"), null);
  assert.deepEqual(run("I go east up the spring run with Kael's torch", "I look at the water"), ["k", "b"]);
  assert.deepEqual(run("I go after Kael, east up the spring run", "I wait here"), ["k", "b"], "his own post stays");
});

test("when the reader is asked: never where nobody sets off, first where the storyteller must know, and else where its answer first matters", () => {
  const places = ["The Custom-house", "The Salted Keel"];
  const ask = (...lines) => partingAsk(lines, run, places);
  assert.equal(ask(post("h", "I open the black book."), post("f", "I watch the door.")), "never");
  assert.equal(ask(post("h", "We all walk up to the old mill.")), "never");
  assert.equal(ask(post("h", `"Go to the Custom-house!" I keep my hand on the rope.`)), "never", "only said");
  assert.equal(ask(post("h", "I slip off alone to the chandlery.")), "first");
  assert.equal(ask(post("h", "I walk to the custom-house."), post("f", "I mind the boat.")), "first", "a place on record, set off for");
  assert.equal(ask(post("h", "I walk down to the chandlery."), post("f", "I mind the boat.")), "move", "words no list knows, and a place the story has not got");
  assert.equal(ask(post("h", "I walk down the steps. The Custom-house is where the ledgers are.")), "end");
  assert.equal(ask(...toTheGap), "move");
});

test("the words that have the reader asked first speak of staying, going alone or a second place", () => {
  const spoken = (...lines) => partingSpoken(lines, run);
  // Rounds of that run nobody needed to wait for.
  assert.equal(spoken(...toTheGap), false);
  assert.equal(spoken(...downTheRun), false);
  assert.equal(spoken(post("h", "He doesn't go alone. I tie the rope off to the boat, light nothing, and follow him down the stair.")), false);
  assert.equal(spoken(post("f", "I crouch at the sill and study the water, and I leave that poor mackerel alone. Then I go to the door.")), false);
  assert.equal(spoken(post("j", "I'm not staying at the gap: I take my candle east up the spring run and catch up with Fen.")), false);
  assert.equal(spoken(post("f", "I keep going to the bottom of the stair."), post("v", "I hold my ring light forward and watch for anyone waiting at the bottom.")), false);
  assert.equal(spoken(post("h", `"Stay here, all of you." I walk to the gate.`)), false, "said aloud, and nobody's wish to stay");
  assert.equal(spoken(post("h", "I stay close behind Fen."), post("f", "I go down the stair.")), false);
  // And the ones that do speak of it.
  assert.equal(spoken(post("h", "I stay with Auntie, crossbow loaded and low."), post("f", "I slip over the side and swim in under the surface.")), true);
  assert.equal(spoken(post("h", "We go back west to the stair."), post("v", "I light Fen's way back and stay by the bowl with him.")), true);
  assert.equal(spoken(post("h", "We row Auntie to the hard standing."), post("j", "I hang back by the bells, humming.")), true);
  assert.equal(spoken(post("f", "I slip off alone to the chandlery.")), true);
  assert.equal(spoken(post("h", "I scout ahead to the mill. Fen, wait here with Jory.")), true);
  assert.equal(spoken(post("h", "Jory stays on the quay. I walk to the custom-house.")), true);
  assert.equal(spoken(post("v", "I head to the temple to ask about the curse."), post("j", "I go down to the docks and find the smuggler.")), true);
  assert.equal(spoken(post("v", "I head to the temple."), post("j", "I walk to the temple too.")), false, "one place for both");
});

test("a hero whose own post comes along is not left behind by another's words", () => {
  const lines = [post("f", "I scout ahead to the mill. Hedda, wait here with Jory."), post("h", "I follow him to the mill, whatever he says.")];
  const reply = reading([placed("Fen Oakapple", 1, "the mill", false, "I scout ahead to the mill"), placed("Hedda Karrow", 0, "", true, "Hedda, wait here with Jory"), placed("Jory Quill", 0, "", true, "Hedda, wait here with Jory")]);
  assert.deepEqual(parseParting(reply, run, lines, "The Quay", { english: true }), { ids: ["j"], to: "The mill" });
});

test("the storyteller is told who is not going, and the call that says so", () => {
  const block = partingBlock({ ids: ["b"], to: "", at: 0 }, [party[0], party[2]]);
  assert.equal(
    block,
    `By the players' own words the party parts ways this turn: Bram does not go with Kael. When that one goes anywhere, your first call is move_party with the place and characterIds ["k"]: the server keeps Bram where they are. Unless its answer says nobody has parted, narrate only those who go; the scene comes back to the others when they act.`,
  );
  assert.equal(partingBlock({ ids: ["b"], to: "", at: 0 }, [party[0]]), "", "the one it names is not here");
  assert.deepEqual(normalizeParty({ parting: { ids: ["b"], to: "The Warehouse", at: 12 } }).parting, { ids: ["b"], to: "The Warehouse", at: 12 });
  assert.equal(normalizeParty({ parting: { ids: [] } }).parting, null);
});

console.log(`party-split: ${passed} tests passed`);
