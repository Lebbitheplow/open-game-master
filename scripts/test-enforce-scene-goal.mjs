// A goal that takes several successes has a count the table can see, set
// once and ticked by the server (arc run 2026-12-26, #32).
//
// A binding rite was spoken through a fight, one Arcana check a round: "the
// rite is faltering", and neither the table nor the GM knew how many lines
// were left. The scene tracker counted successes already, but was refused
// inside a fight, only scene_check moved it, and the table read a line when
// it began and when it ended.
//   - a goal runs inside a fight: start_scene there makes one with no
//     failure limit, and so does a count written in a roll's reason;
//   - a request_roll that is a try at the goal moves it, and each move
//     posts "The rite: 2 of 3." to the table;
//   - the goal ends with its fight;
//   - out of a fight, every scene_check posts the count as well.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-scene-goal");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { getSceneTracker, setSceneTracker } = await import("../src/lib/db/scene-tracker.ts");
const { liveSceneTracker } = await import("../src/lib/dm/scene-goal.ts");
const logic = await import("../src/lib/dm/scene-tracker-logic.ts");
const { checkTracker, countCheck, goalFromReason, goalMatches, progressLine, trackerPromptBlock } = logic;

const ilvane = world.addHero({ name: "Ilvane Merrow", class: "wizard", level: 3, abilities: { int: 16 } });
const tobin = world.addHero({ name: "Tobin Brackenhelm", class: "cleric", level: 3, abilities: { wis: 16 } });

const model = await fakeModel();
model.pointAt(world);

const systemLines = (count = 14) => listRecentMessages(world.campaignId, count).filter((message) => message.authorType === "system").map((message) => message.content);
const rollResult = (index = 1) => model.results(model.requests[index]).at(-1)?.result ?? {};
let told = 0;
async function rolled(line, sheet, args, face) {
  model.script([reply({ calls: [call("request_roll", { kind: "skill_check", characterId: sheet.id, ...args })] }), reply({ text: `The nave shakes, beat ${(told += 1)}.` })]);
  model.claims([]);
  world.dice([face]);
  await model.turn(world, line, sheet.id, sheet.userId);
  world.clearDice();
  return rollResult();
}

// ---- the count (pure) ----

const goal = (more = {}) => ({ id: "g1", campaignId: "c1", createdAt: "2026-12-26T10:00:00.000Z", ...checkTracker({ kind: "ritual", title: "The rite", successesNeeded: 3, encounterId: "e1" }).tracker, ...more });
const entry = (success) => ({ characterId: "h1", characterName: "Ilvane", approach: "", skill: "arcana", dc: 20, total: success ? 22 : 9, success });

await test("A goal in a fight needs its successes and has no failure limit unless one is given; the count reads as the table is told it.", () => {
  const fresh = goal();
  assert.deepEqual([fresh.successesNeeded, fresh.failuresAllowed, fresh.encounterId], [3, 0, "e1"]);
  assert.equal(progressLine(fresh), "The rite: 0 of 3.");
  const missed = countCheck(countCheck(countCheck(fresh, entry(false)).tracker, entry(false)).tracker, entry(false));
  assert.equal(missed.tracker.status, "running", "a goal with no failure limit was lost by its misses");
  const one = countCheck(fresh, entry(true)).tracker;
  assert.equal(progressLine(one), "The rite: 1 of 3.");
  const done = countCheck(countCheck(one, entry(true)).tracker, entry(true));
  assert.deepEqual([done.resolved, done.outcome], [true, "won"]);
  assert.equal(progressLine({ ...done.tracker, onSuccess: "the Tidefather is bound." }), "The rite: 3 of 3. Done: the Tidefather is bound.");
  // With a limit given it is counted and told.
  const limited = goal({ failuresAllowed: 2 });
  assert.equal(progressLine(countCheck(limited, entry(false)).tracker), "The rite: 0 of 3, 1 of 2 failures.");
  assert.equal(countCheck(countCheck(limited, entry(false)).tracker, entry(false)).outcome, "lost");
  // An ordinary scene keeps its own defaults.
  const scene = checkTracker({ kind: "chase", title: "Down the wharf" }).tracker;
  assert.deepEqual([scene.successesNeeded, scene.failuresAllowed, scene.encounterId], [4, 3, undefined]);
  assert.match(trackerPromptBlock(fresh), /^A goal in this fight: "The rite", 0 of 3\. The server counts each successful check at it and tells the table the count/);
});

await test("A goal and its count are read from a roll's reason, and a reason with no count opens nothing.", () => {
  assert.deepEqual(goalFromReason("The rite: 1 of 3, Ilvane speaks the first line at the altar"), { title: "The rite", step: 1, of: 3 });
  assert.deepEqual(goalFromReason("Binding the Tidefather, line 2 of 3"), { title: "Binding the Tidefather", step: 2, of: 3 });
  assert.deepEqual(goalFromReason("The long climb (1 of 4)"), { title: "The long climb", step: 1, of: 4 });
  for (const reason of [
    "Ilvane speaks the binding rite's last line through the tide-relic at Osseth's altar mark",
    "Pip counts heads twice and gets five both times",
    "One of them must hold the door",
    "The rite: 4 of 3",
    "The rite: 1 of 1",
    "3 of 5",
  ]) {
    assert.equal(goalFromReason(reason), null, reason);
  }
  assert.equal(goalMatches(["rite"], ["ilvan", "speak", "rite", "altar"]), true);
  assert.equal(goalMatches(["bind", "tidefath"], ["speak", "rite", "altar"]), false);
  assert.equal(goalMatches([], ["rite"]), false);
});

// ---- at the table ----

await test("F187: in a fight, a count written in the roll's reason opens the goal, each success at it is counted, the table reads every step, and the GM is told when it is reached.", async () => {
  const fight = await world.beginFight([{ monster: "goblin", count: 1 }]);
  const first = await rolled("Ilvane speaks the first line of the rite. (Arcana)", ilvane, { skill: "arcana", difficulty: "moderate", reason: "The rite: 1 of 3, Ilvane speaks the first line of the binding at the altar" }, 18);
  assert.equal(first.success, true);
  assert.equal(first.goal, "The rite: 1 of 3.");
  assert.ok(systemLines().includes("The rite: 1 of 3."), systemLines().join(" | "));
  const tracker = getSceneTracker(world.campaignId);
  assert.deepEqual([tracker.title, tracker.successes, tracker.successesNeeded, tracker.failuresAllowed, tracker.encounterId], ["The rite", 1, 3, 0, fight.id]);
  // A miss at it changes no count, and is no failure of the goal.
  const miss = await rolled("Ilvane speaks the second line. (Arcana)", ilvane, { skill: "arcana", difficulty: "moderate", reason: "Ilvane speaks the second line of the binding rite at the altar" }, 2);
  assert.equal(miss.success, false);
  assert.equal(miss.goal, "The rite: 1 of 3.");
  // A check about something else is no try at it.
  const other = await rolled("Tobin listens for the tide. (Perception)", tobin, { skill: "perception", difficulty: "moderate", by: "hearing", reason: "Tobin listens for the water rising behind the nave door" }, 18);
  assert.equal(other.goal, undefined);
  const second = await rolled("Ilvane speaks the second line again. (Arcana)", ilvane, { skill: "arcana", difficulty: "moderate", reason: "Ilvane speaks the second line of the binding rite at the altar" }, 18);
  assert.equal(second.goal, "The rite: 2 of 3.");
  assert.equal(second.goalEnded, undefined);
  // Another hero may carry it, with the skill their approach calls for.
  const third = await rolled("Tobin takes up the last line as a prayer. (Religion)", tobin, { skill: "religion", difficulty: "moderate", reason: "Tobin speaks the last line of the binding rite at the altar as a prayer" }, 18);
  assert.equal(third.goal, "The rite: 3 of 3. Done.");
  assert.match(third.goalEnded, /^The goal is reached\./);
  assert.equal(getSceneTracker(world.campaignId).status, "won");
  // The table reads each step once: the miss moved nothing it sees.
  assert.deepEqual(systemLines(20).filter((line) => line.startsWith("The rite:")), ["The rite: 1 of 3.", "The rite: 2 of 3.", "The rite: 3 of 3. Done."]);
});

await test("start_scene inside a fight makes a goal where it used to be refused, request_roll moves it, and it ends with the fight.", async () => {
  const started = await world.invoke("start_scene", { kind: "ritual", title: "Sealing the breach", successesNeeded: 2, onSuccess: "the water stops rising" });
  assert.equal(started.ok, true, JSON.stringify(started));
  assert.equal(started.result.needs, "2 successes");
  // A chase is still another answer to the question a fight asks (issue 1401).
  const chase = await world.invoke("start_scene", { kind: "chase", title: "Over the wall" });
  assert.equal(chase.ok, false);
  assert.match(chase.error, /does not run beside a fight's initiative.*kind ritual: a goal the server counts/);
  assert.ok(systemLines().includes('A goal in this fight, "Sealing the breach": 0 of 2.'), systemLines().join(" | "));
  const step = await rolled("Ilvane presses the stones back into the breach. (Arcana)", ilvane, { skill: "arcana", difficulty: "moderate", reason: "Ilvane works at sealing the breach in the nave wall" }, 18);
  assert.equal(step.goal, "Sealing the breach: 1 of 2.");
  await world.invoke("end_encounter", { outcome: "victory" });
  assert.equal(liveSceneTracker(world.campaignId).status, "abandoned", "the goal outlived its fight");
});

await test("A repeated try in a fight with no goal running is told how to have the server count one, once it is a repeat.", async () => {
  await world.beginFight([{ monster: "goblin", count: 1 }]);
  const once = await rolled("Ilvane starts to unpick the ward. (Arcana)", ilvane, { skill: "arcana", difficulty: "hard", reason: "Ilvane unpicks the ward-knot on the cistern grate" }, 2);
  assert.equal(once.goalHint, undefined);
  const twice = await rolled("Ilvane keeps at the ward. (Arcana)", ilvane, { skill: "arcana", difficulty: "hard", reason: "Ilvane unpicks the ward-knot on the cistern grate, second try" }, 3);
  assert.match(twice.goalHint, /open reason with the goal and its count \("The rite: 1 of 3"\)/);
  await world.invoke("end_encounter", { outcome: "victory" });
});

await test("Out of a fight a scene keeps its failure limit, and every scene_check posts the count.", async () => {
  setSceneTracker(world.campaignId, null);
  const started = await world.invoke("start_scene", { kind: "exploration", title: "The long climb", successesNeeded: 2, failuresAllowed: 2 });
  assert.equal(started.result.needs, "2 successes before 2 failures");
  world.dice([18]);
  const checked = await world.invoke("scene_check", { characterId: tobin.id, skill: "athletics", difficulty: "easy", approach: "hand over hand" });
  world.clearDice();
  assert.equal(checked.result.success, true);
  assert.ok(systemLines().includes("The long climb: 1 of 2."), systemLines().join(" | "));
  world.dice([1]);
  await world.invoke("scene_check", { characterId: ilvane.id, skill: "athletics", difficulty: "hard", approach: "the wet stretch" });
  world.clearDice();
  assert.ok(systemLines().includes("The long climb: 1 of 2, 1 of 2 failures."), systemLines().join(" | "));
});

model.close();
await finish();
