// A split party coming back together, read from the players' own words
// (src/lib/dm/party-rejoin-logic.ts): whose waiting words name the place the
// scene is at, what the reader is asked and what its answer is held to, and
// which move the server makes for it. The lines are those of a full campaign
// on a local model (arc run 2026-12-26), where a hero the record had
// elsewhere said three times that she stood with the others and stayed apart
// for five rounds.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { comingTo, parseRejoin, rejoinPlan, rejoinReading, REJOIN_PROMPT_START, waitingElsewhere } = await import("../src/lib/dm/party-rejoin-logic.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

const grusha = { id: "g", name: "Grusha Ashtusk" };
const tobin = { id: "t", name: "Tobin Brackenhelm" };
const ilvane = { id: "i", name: "Ilvane Merrow" };
const pip = { id: "p", name: "Pip Tansy" };
// The scene is with three in the Bell Chamber; the record has Grusha elsewhere.
const away = [{ place: "Through the door", ids: ["g"], heard: 10, left: 100 }];
const groups = [
  { place: "Bell Chamber", members: [tobin, ilvane, pip] },
  { place: "Through the door", members: [grusha] },
];
const line = (seq, sheet, content, authorType = "player") => ({ seq, authorType, characterId: sheet?.id ?? null, content });

const BESIDE = "Grusha is standing in the Bell Chamber right beside Tobin, Ilvane, Pip and Vesh. She walks to the edge of the water with them.";
const STEPS = `Grusha steps through the door into the bell chamber itself with the others at her back. "Orsk!"`;
const AFTER = "Tobin, Ilvane, Pip and Vesh go in after Grusha, all together, into the bell chamber.";
const JOINS = "Grusha walks through to the Bell Chamber with Vesh, carrying the shirt, and joins Tobin, Ilvane and Pip there. They are all in one place again.";
const CROUCH = `Grusha crouches at the edge and speaks to the water, not loud. "You have my brother. Orsk Ashtusk. Send him up and we will talk about your door."`;

test("the lines of those elsewhere that wait on an answer are theirs since the scene left them", () => {
  const history = [line(9, grusha, "Grusha waits."), line(11, grusha, BESIDE), line(12, tobin, "Tobin reads the rim."), line(13, grusha, "(ooc) is this right?"), line(14, grusha, `"Orsk!"`)];
  assert.deepEqual(waitingElsewhere(away, history).map((entry) => entry.seq), [11], "not what the scene had heard, not table talk, not a shout, not another's");
});

test("whose waiting words name the place the scene is at has come there", () => {
  assert.deepEqual(comingTo(away, [line(11, grusha, BESIDE)], "Bell Chamber"), ["g"]);
  assert.deepEqual(comingTo(away, [line(11, grusha, STEPS)], "Bell Chamber"), ["g"], "however it is cased");
  assert.deepEqual(comingTo(away, [line(11, grusha, JOINS)], "Bell Chamber"), ["g"]);
  // Not what leaves her where she is.
  assert.deepEqual(comingTo(away, [line(11, grusha, CROUCH)], "Bell Chamber"), []);
  assert.deepEqual(comingTo(away, [line(11, grusha, `Grusha shouts down the stair. "Are you all in the Bell Chamber?"`)], "Bell Chamber"), [], "a place only said aloud");
  assert.deepEqual(comingTo(away, [line(11, grusha, "Is the Bell Chamber far?")], "Bell Chamber"), [], "nor asked about");
  assert.deepEqual(comingTo(away, [line(9, grusha, BESIDE)], "Bell Chamber"), [], "nor words the scene had already answered");
  assert.deepEqual(comingTo(away, [line(11, tobin, "Tobin looks round the Bell Chamber.")], "Bell Chamber"), [], "nor the words of someone already there");
  assert.deepEqual(comingTo(away, [line(11, grusha, BESIDE)], ""), []);
  // A group that already waits at that place is the move's own to take in.
  assert.deepEqual(comingTo([{ place: "Bell Chamber", ids: ["g"], heard: 10, left: 100 }], [line(11, grusha, BESIDE)], "Bell Chamber"), []);
});

test("the reader is asked who is with whom, in few words", () => {
  const [system, user] = rejoinReading({ groups, words: [`[Grusha Ashtusk] ${CROUCH}`] });
  assert.ok(system.content.startsWith(REJOIN_PROMPT_START));
  assert.match(system.content, /When the words do not say, nobody has\./);
  assert.equal(user.content, `Group 1, at Bell Chamber: Tobin Brackenhelm, Ilvane Merrow, Pip Tansy\nGroup 2, at Through the door: Grusha Ashtusk\nThe players' words:\n[Grusha Ashtusk] ${CROUCH}`);
  assert.ok(system.content.length / 4 < 260, `${Math.ceil(system.content.length / 4)} tokens of ask: a small read`);
});

const reply = (who) => JSON.stringify({ who });

test("the answer is held to listed heroes of different groups and to words the players wrote", () => {
  const words = [STEPS, AFTER].join("\n");
  assert.deepEqual(parseRejoin(reply([{ name: "Grusha Ashtusk", with: "Tobin Brackenhelm", quote: "steps through the door into the bell chamber itself with the others at her back" }]), groups, words), [{ id: "g", withId: "t" }]);
  assert.deepEqual(parseRejoin("```json\n" + reply([{ name: "grusha ashtusk", with: "the others", quote: "with the others at her back" }]) + "\n```", groups, words), [{ id: "g", withId: "t" }], "with two groups, whoever is not of one's own is of the other");
  assert.deepEqual(parseRejoin(reply([{ name: "Grusha Ashtusk", with: "Tobin Brackenhelm", quote: "Grusha walks over to the others" }]), groups, words), [], "words nobody wrote");
  assert.deepEqual(parseRejoin(reply([{ name: "Tobin Brackenhelm", with: "Pip Tansy", quote: "go in after Grusha, all together" }]), groups, words), [], "two of one group were never apart");
  assert.deepEqual(parseRejoin(reply([{ name: "Vesh", with: "Tobin Brackenhelm", quote: "go in after Grusha, all together" }]), groups, words), [], "nobody of the party");
  assert.deepEqual(parseRejoin(reply([{ name: "Grusha Ashtusk", with: "Tobin Brackenhelm", quote: "Orsk!" }]), groups, words), [], "a line only said aloud");
  assert.deepEqual(parseRejoin("not json", groups, words), []);
  assert.deepEqual(parseRejoin(reply([]), groups, words), []);
  const asked = "Shall I go and join Tobin in the Bell Chamber?";
  assert.deepEqual(parseRejoin(reply([{ name: "Grusha Ashtusk", with: "Tobin Brackenhelm", quote: asked }]), groups, asked), [], "a question has joined nobody");
  // With three groups a `with` that names nobody is no answer.
  const three = [...groups, { place: "The Stair", members: [{ id: "x", name: "Xan" }] }];
  assert.deepEqual(parseRejoin(reply([{ name: "Grusha Ashtusk", with: "the others", quote: "with the others at her back" }]), three, words), []);
});

test("one line that speaks for several of a group is held for each it names", () => {
  const found = parseRejoin(reply([{ name: "Tobin Brackenhelm", with: "Grusha Ashtusk", quote: AFTER }]), groups, AFTER);
  assert.deepEqual(found, [
    { id: "t", withId: "g" },
    { id: "i", withId: "g" },
    { id: "p", withId: "g" },
  ]);
  // A first name two heroes share names neither.
  const twins = [{ place: "A", members: [tobin, { id: "t2", name: "Tobin Vale" }] }, { place: "B", members: [grusha] }];
  assert.deepEqual(parseRejoin(reply([{ name: "Tobin Brackenhelm", with: "Grusha Ashtusk", quote: "Tobin goes in after Grusha" }]), twins, "Tobin goes in after Grusha"), [{ id: "t", withId: "g" }]);
});

test("those elsewhere who are with the scene's own come into it; a scene that goes to the others goes whole", () => {
  const here = ["t", "i", "p"];
  assert.deepEqual(rejoinPlan({ here, away, named: ["g"], read: [] }), { join: ["g"], goTo: null }, "by the place alone, with no reader");
  assert.deepEqual(rejoinPlan({ here, away, named: [], read: [{ id: "g", withId: "t" }] }), { join: ["g"], goTo: null });
  assert.deepEqual(rejoinPlan({ here, away, named: [], read: [] }), { join: [], goTo: null });
  // Everyone in the scene is with the one elsewhere: the scene goes to her.
  const all = here.map((id) => ({ id, withId: "g" }));
  assert.deepEqual(rejoinPlan({ here, away, named: [], read: all }), { join: [], goTo: "Through the door" });
  assert.deepEqual(rejoinPlan({ here, away, named: [], read: all.slice(0, 2) }), { join: [], goTo: null }, "not while one of them has not said so");
  // Both at once: she comes to them, and nobody walks the other way.
  assert.deepEqual(rejoinPlan({ here, away, named: ["g"], read: all }), { join: ["g"], goTo: null });
  // Someone named who is in the scene already changes nothing.
  assert.deepEqual(rejoinPlan({ here, away, named: ["t"], read: [] }), { join: [], goTo: null });
});

console.log(`party-rejoin: ${passed} tests passed`);
