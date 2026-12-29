// The Plan scope of Ask (issue 1227), its pure half: who may plan, how a
// planning reply's `propose` field is read (each kind kept, each malformed
// shape dropped, never fatal), the hand edit a beat proposal stands for, and
// the arc as the planning call reads it. The route and the model call are in
// test-ask-plan-route.mjs.
import assert from "node:assert/strict";
import { applyBeatEdit, isEditError, MAX_BEAT_TEXT } from "../src/lib/dm/arc-edit-logic.ts";
import { filedScope, isAskScope, parseAskJson } from "../src/lib/dm/ask-logic.ts";
import {
  MAX_PROPOSALS,
  PLAN_SCOPE,
  beatEditOf,
  mayPlan,
  planRefusal,
  approvalRequest,
  APPROVAL_KINDS,
  beatChanged,
  renderArcForPlan,
} from "../src/lib/dm/ask-plan-logic.ts";
import { parsePlanJson, parseProposals, readStoredProposals } from "../src/lib/dm/ask-proposals-logic.ts";
import { capsForRole } from "../src/lib/dm/viewer.ts";

let passed = 0;
function test(name, fn) {
  try {
    fn();
  } catch (error) {
    error.message = `${name}\n${error.message}`;
    throw error;
  }
  passed += 1;
}

function arc(beats, acts = 2) {
  return {
    version: 3,
    premise: "A mining town is being bled dry.",
    stakes: "The town starves by winter.",
    antagonist: "Baron Oswin",
    beats: beats.map((beat) => ({ act: 1, ...beat })),
    acts,
    finale: "The baron is unmasked at the harvest fair.",
    saga: null,
    cast: [{ id: "np1", name: "Foreman Hale", role: "informant", agenda: "to get his family out", status: "active" }],
    events: [{ id: "ev1", kind: "twist", name: "The ledger burns", detail: "Someone torches the records office.", trigger: "the party asks about the ledger", actHint: 1, status: "pending" }],
    subArcs: [],
    worldArcs: [],
    actRecaps: [],
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

const SAMPLE = arc([
  { text: "The party arrives in Brackwater.", status: "done" },
  { text: "The party hears of the missing miners.", status: "active" },
  { text: "The party finds the foreman's ledger in the mine.", status: "pending" },
  { text: "The baron's men come for the ledger.", status: "pending", act: 2 },
]);

// ---- who may plan ----

test("the seat that keeps the story's secrets may plan at a table an AI narrates, and nobody else", () => {
  assert.equal(mayPlan(capsForRole("lead", "ai"), "ai"), true, "the lead who steers an AI table");
  assert.equal(mayPlan(capsForRole("dm", "steered"), "steered"), true, "the steering GM");
  // An assisted table is run by a person, with the AI's help: the ruling is
  // "a table an AI narrates" and "not at a human-run table".
  assert.equal(mayPlan(capsForRole("dm", "assisted"), "assisted"), false, "a GM who runs the game with AI help");
  assert.equal(mayPlan(capsForRole("lead", "assisted"), "assisted"), false);
  assert.equal(mayPlan(capsForRole("player", "ai"), "ai"), false, "a player");
  assert.equal(mayPlan(capsForRole("player", "steered"), "steered"), false, "a player at a steered table");
  assert.equal(mayPlan(capsForRole("lead", "steered"), "steered"), false, "the lead is a player once a person steers");
  assert.equal(mayPlan(capsForRole("dm", "human"), "human"), false, "a table a person runs has no AI GM to plan with");
  assert.equal(mayPlan(capsForRole("lead", "human"), "human"), false);
});

test("the refusal says which kind of no it is", () => {
  assert.equal(planRefusal(capsForRole("lead", "ai"), "ai"), null);
  assert.match(planRefusal(capsForRole("player", "ai"), "ai"), /keeps the story's secrets/);
  assert.match(planRefusal(capsForRole("dm", "human"), "human"), /A person runs this one/);
  // The table's kind is said first: it is true for every seat there.
  assert.match(planRefusal(capsForRole("player", "human"), "human"), /A person runs this one/);
  assert.match(planRefusal(capsForRole("dm", "assisted"), "assisted"), /A person runs this one/);
  assert.equal(planRefusal(capsForRole("dm", "steered"), "steered"), null);
});

test("an answer cannot file itself as a planning ask", () => {
  assert.equal(isAskScope(PLAN_SCOPE), false);
  assert.equal(filedScope("auto", "plan"), "story");
  assert.equal(parseAskJson('{"answer":"x","scope":"plan","citations":[]}', "auto").scope, "story");
});

// ---- reading `propose` ----

test("each kind of proposal is kept, open, with the words of the beat it names", () => {
  const proposals = parseProposals(
    [
      { kind: "reword_beat", beat: 3, text: "The party finds the  foreman's ledger at the old mill. " },
      { kind: "skip_beat", beat: 4 },
      { kind: "add_beat", act: 2, text: "The foreman asks for safe passage." },
      { kind: "fact", subject: "Baron Oswin", text: "The baron is the patron who hired the party." },
    ],
    SAMPLE,
  );
  assert.deepEqual(proposals, [
    { kind: "reword_beat", beat: 3, text: "The party finds the foreman's ledger at the old mill.", was: "The party finds the foreman's ledger in the mine.", state: "open" },
    { kind: "skip_beat", beat: 4, was: "The baron's men come for the ledger.", state: "open" },
    { kind: "add_beat", act: 2, text: "The foreman asks for safe passage.", state: "open" },
    { kind: "fact", subject: "Baron Oswin", text: "The baron is the patron who hired the party.", state: "open" },
  ]);
  assert.deepEqual(parseProposals([{ kind: "direction", text: "Open with the ambush at the bridge." }], SAMPLE), [
    { kind: "direction", text: "Open with the ambush at the bridge.", state: "open" },
  ]);
});

test("a small model's near misses are read: a number as a string, one proposal without its list, a fact without a subject", () => {
  assert.equal(parseProposals([{ kind: "skip_beat", beat: "4" }], SAMPLE)[0].beat, 4);
  assert.equal(parseProposals({ kind: "direction", text: "Open at the bridge." }, SAMPLE).length, 1);
  assert.deepEqual(parseProposals([{ kind: "fact", text: "The well is poisoned." }], SAMPLE), [
    { kind: "fact", subject: "", text: "The well is poisoned.", state: "open" },
  ]);
});

test("every malformed shape is dropped, and the rest are kept", () => {
  const good = { kind: "direction", text: "Open at the bridge." };
  const bad = [
    null,
    "reword beat 3",
    42,
    [],
    {},
    { kind: "move_beat", beat: 3, direction: "up" },
    { kind: "new_act", text: "A fourth act." },
    { kind: "set_now", beat: 3 },
    { op: "rename", beat: 3, text: "The raw edit, not a proposal." },
    { kind: "reword_beat", beat: 3 },
    { kind: "reword_beat", beat: 3, text: "   " },
    { kind: "reword_beat", beat: 0, text: "No such number." },
    { kind: "reword_beat", beat: -1, text: "No such number." },
    { kind: "reword_beat", beat: 2.5, text: "Half a beat." },
    { kind: "reword_beat", beat: "third", text: "Not a number." },
    { kind: "reword_beat", beat: 3, text: "x".repeat(MAX_BEAT_TEXT + 1) },
    { kind: "add_beat", text: "No act named." },
    { kind: "add_beat", act: 1, text: 7 },
    { kind: "skip_beat" },
    { kind: "fact", subject: "The well" },
    { kind: "fact", subject: "The well", text: "y".repeat(301) },
    { kind: "direction" },
    { kind: "direction", text: "z".repeat(601) },
  ];
  for (const entry of bad) {
    assert.deepEqual(parseProposals([entry], SAMPLE), [], `kept: ${JSON.stringify(entry)}`);
  }
  assert.deepEqual(parseProposals([...bad.slice(0, 6), good, ...bad.slice(6)], SAMPLE), [{ ...good, state: "open" }]);
  for (const notAList of [undefined, null, "", "none", 3, true]) {
    assert.deepEqual(parseProposals(notAList, SAMPLE), []);
  }
});

test("a field the model added is not carried into the proposal, and a state it claimed is ignored", () => {
  const [proposal] = parseProposals([{ kind: "skip_beat", beat: 4, state: "approved", was: "something else", op: "move" }], SAMPLE);
  assert.deepEqual(proposal, { kind: "skip_beat", beat: 4, was: "The baron's men come for the ledger.", state: "open" });
});

test("an answer carries at most four proposals, and the same one once", () => {
  const many = Array.from({ length: 9 }, (_, index) => ({ kind: "direction", text: `Direction ${index}.` }));
  assert.equal(parseProposals(many, SAMPLE).length, MAX_PROPOSALS);
  assert.equal(parseProposals([{ kind: "skip_beat", beat: 4 }, { kind: "skip_beat", beat: "4" }], SAMPLE).length, 1);
});

test("a reword or a skip of a beat the arc does not have is dropped: it has no words to be checked against later", () => {
  assert.deepEqual(parseProposals([{ kind: "skip_beat", beat: 12 }], SAMPLE), []);
  assert.deepEqual(parseProposals([{ kind: "reword_beat", beat: SAMPLE.beats.length + 1, text: "A beat added later." }], SAMPLE), []);
  assert.deepEqual(parseProposals([{ kind: "skip_beat", beat: 1 }], null), []);
  // A beat added to an act needs no beat to exist.
  assert.equal(parseProposals([{ kind: "add_beat", act: 1, text: "x" }], null).length, 1);
});

test("a beat number is digits: true, a list and a fraction are not a beat", () => {
  for (const beat of [true, [3], "3.5", 3.5, "three", 0, -1, "", null]) {
    assert.deepEqual(parseProposals([{ kind: "skip_beat", beat }], SAMPLE), [], JSON.stringify(beat));
  }
  assert.equal(parseProposals([{ kind: "skip_beat", beat: " 3 " }], SAMPLE)[0].beat, 3);
});

test("a planning reply with a missing or broken propose is a plain answer", () => {
  const plain = parsePlanJson('{"answer":"The arc is heading for the fair.","citations":[]}', SAMPLE);
  assert.equal(plain.answer, "The arc is heading for the fair.");
  assert.deepEqual(plain.proposals, []);
  for (const broken of ['"propose":"reword beat 3"', '"propose":{"beat":3}', '"propose":[{"kind":"reword_beat"}]', '"propose":null', '"propose":[[[]]]']) {
    const result = parsePlanJson(`{"answer":"Still an answer.","citations":[],${broken}}`, SAMPLE);
    assert.equal(result.answer, "Still an answer.", broken);
    assert.deepEqual(result.proposals, [], broken);
  }
  // Fenced, as a small model wraps it.
  const fenced = parsePlanJson('```json\n{"answer":"Skip it.","citations":[],"propose":[{"kind":"skip_beat","beat":3}]}\n```', SAMPLE);
  assert.equal(fenced.proposals.length, 1);
  assert.deepEqual(parsePlanJson("The fair is next.", SAMPLE).proposals, []);
  assert.equal(parsePlanJson("{no json here", SAMPLE), null);
  assert.equal(parsePlanJson('{"propose":[{"kind":"skip_beat","beat":3}]}', SAMPLE), null, "proposals with no answer are no reply");
});

// ---- a proposal as a hand edit ----

test("a beat proposal is the hand edit applyBeatEdit accepts, and nothing else is one", () => {
  const [reword, skip, add, fact] = parseProposals(
    [
      { kind: "reword_beat", beat: 3, text: "The ledger is at the mill." },
      { kind: "skip_beat", beat: 4 },
      { kind: "add_beat", act: 1, text: "The foreman asks for safe passage." },
      { kind: "fact", subject: "", text: "The well is poisoned." },
    ],
    SAMPLE,
  );
  const [direction] = parseProposals([{ kind: "direction", text: "Open at the bridge." }], SAMPLE);
  assert.deepEqual(beatEditOf(reword), { op: "rename", beat: 3, text: "The ledger is at the mill." });
  assert.deepEqual(beatEditOf(skip), { op: "skip", beat: 4 });
  assert.deepEqual(beatEditOf(add), { op: "add", act: 1, text: "The foreman asks for safe passage." });
  assert.equal(beatEditOf(fact), null);
  assert.equal(beatEditOf(direction), null);

  const reworded = applyBeatEdit(SAMPLE, beatEditOf(reword));
  assert.equal(isEditError(reworded), false);
  assert.equal(reworded.arc.beats[2].text, "The ledger is at the mill.");
  const skipped = applyBeatEdit(SAMPLE, beatEditOf(skip));
  assert.equal(skipped.arc.beats[3].status, "skipped");
  assert.equal(skipped.arc.acts, SAMPLE.acts, "skipping changes no act");
  const added = applyBeatEdit(SAMPLE, beatEditOf(add));
  assert.equal(added.arc.beats.length, 5);
  assert.equal(added.arc.beats[3].text, "The foreman asks for safe passage.", "at the end of its act");
});

test("a proposal is held to the hand edit's refusals: a settled beat, a missing act, a missing beat", () => {
  const edits = parseProposals(
    [
      { kind: "reword_beat", beat: 1, text: "The party never arrived." },
      { kind: "skip_beat", beat: 1 },
      { kind: "add_beat", act: 3, text: "An act that is not written." },
    ],
    SAMPLE,
  ).map((proposal) => applyBeatEdit(SAMPLE, beatEditOf(proposal)));
  edits.push(applyBeatEdit(SAMPLE, { op: "skip", beat: 12 }));
  assert.match(edits[0].error, /already played/);
  assert.match(edits[1].error, /already settled/);
  assert.match(edits[2].error, /act does not exist/);
  assert.match(edits[3].error, /does not exist/);
});

test("a beat has changed once its number names other words, as when a beat was added before it", () => {
  const [reword] = parseProposals([{ kind: "reword_beat", beat: 3, text: "The ledger is at the mill." }], SAMPLE);
  assert.equal(beatChanged(SAMPLE, reword.beat, reword.was), false);
  const shifted = applyBeatEdit(SAMPLE, { op: "add", act: 1, text: "A new beat." }).arc;
  const moved = arc([{ text: "An earlier beat.", status: "pending" }, ...SAMPLE.beats]);
  assert.equal(beatChanged(shifted, reword.beat, reword.was), false, "a beat added after it leaves its number alone");
  assert.equal(beatChanged(moved, reword.beat, reword.was), true, "its number now names another beat");
  assert.equal(beatChanged(null, reword.beat, reword.was), true, "the arc is gone");
  assert.equal(beatChanged(SAMPLE, 12, ""), true, "no such beat");
});

test("approving sends what the hand control sends, and a beat edit says which words it meant", () => {
  const [reword, skip, add, fact, direction] = [
    ...parseProposals([{ kind: "reword_beat", beat: 3, text: "The ledger is at the mill." }, { kind: "skip_beat", beat: 4 }], SAMPLE),
    ...parseProposals(
      [
        { kind: "add_beat", act: 1, text: "A new beat." },
        { kind: "fact", subject: "The well", text: "The well is poisoned." },
        { kind: "direction", text: "Open at the bridge." },
      ],
      SAMPLE,
    ),
  ];
  // Each request names the proposal it settles, so the route that makes the
  // change marks the card in the same step and never makes it twice.
  const approves = { askId: "ask-1", proposal: 2 };
  assert.deepEqual(approvalRequest(reword, approves), {
    route: "arc",
    method: "PATCH",
    body: { op: "rename", beat: 3, text: "The ledger is at the mill.", was: SAMPLE.beats[2].text, approves },
  });
  assert.deepEqual(approvalRequest(skip, approves), { route: "arc", method: "PATCH", body: { op: "skip", beat: 4, was: SAMPLE.beats[3].text, approves } });
  assert.deepEqual(approvalRequest(add, approves), { route: "arc", method: "PATCH", body: { op: "add", act: 1, text: "A new beat.", approves } });
  assert.deepEqual(approvalRequest(fact, approves), {
    route: "facts",
    method: "POST",
    body: { category: "world", subject: "The well", fact: "The well is poisoned.", secret: true, approves },
  });
  assert.deepEqual(approvalRequest(direction, approves), { route: "director", method: "POST", body: { oneShot: null, absoluteCommand: "Open at the bridge.", approves } });
  // Every kind has the one route it is approved through.
  for (const proposal of [reword, skip, add, fact, direction]) {
    assert.ok(APPROVAL_KINDS[approvalRequest(proposal, approves).route].includes(proposal.kind), proposal.kind);
  }
  assert.equal(Object.values(APPROVAL_KINDS).flat().length, 5);
});

// ---- stored proposals ----

test("stored proposals come back as stored, and a row that does not fit is left out", () => {
  const stored = [
    { kind: "skip_beat", beat: 4, was: "The baron's men come for the ledger.", state: "approved" },
    { kind: "direction", text: "Open at the bridge.", state: "declined" },
  ];
  assert.deepEqual(readStoredProposals(stored), stored);
  assert.deepEqual(readStoredProposals([{ kind: "skip_beat", beat: 4 }, { kind: "move", beat: 1, state: "open" }, null]), []);
  assert.deepEqual(readStoredProposals("[]"), []);
});

// ---- the arc as the planning call reads it ----

test("the plan's record numbers every beat as a proposal names it, with its act and status", () => {
  const record = renderArcForPlan(SAMPLE);
  assert.match(record, /\[beat:1\] \(act 1, done\) The party arrives in Brackwater\./);
  assert.match(record, /\[beat:2\] \(act 1, NOW\) The party hears of the missing miners\./);
  assert.match(record, /\[beat:3\] \(act 1, pending\) The party finds the foreman's ledger in the mine\./);
  assert.match(record, /\[beat:4\] \(act 2, pending\) The baron's men come for the ledger\./);
  assert.match(record, /Antagonist: Baron Oswin/);
  assert.match(record, /Acts written so far: 2/);
  assert.match(record, /Foreman Hale \(informant\): wants to get his family out/);
  assert.match(record, /The ledger burns: Someone torches the records office\./);
  // The number a proposal names is the number applyBeatEdit acts on.
  const named = Number(/\[beat:(\d+)\] \(act 1, pending\)/.exec(record)[1]);
  assert.equal(applyBeatEdit(SAMPLE, { op: "rename", beat: named, text: "Renamed." }).arc.beats[2].text, "Renamed.");
});

test("a played beat is clipped in the record, a beat still ahead never is", () => {
  const long = "A very long beat that goes on. ".repeat(7).trim();
  const record = renderArcForPlan(arc([{ text: long, status: "done" }, { text: long, status: "pending" }]));
  const [done, pending] = record.split("\n").filter((line) => line.startsWith("[beat:"));
  assert.ok(done.length < long.length, "the played beat was not clipped");
  assert.ok(pending.endsWith(long), "the pending beat lost words a proposal would reword");
});

console.log(`test-ask-plan: ${passed} checks passed`);
