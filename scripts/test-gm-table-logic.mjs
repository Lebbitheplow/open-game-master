// The GM's table tools, pure parts: the table timer's rules (a turn timer
// that starts over as the turn passes and waits out the enemies' turns, a
// countdown for a scene, hold, thirty seconds more, a table break), the fight
// tracker's rows and the console calls its quick buttons send, the release of
// a readied action, and the TV view's projection of a GM's encounter down to
// the table's view. Pure: no database, no server.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const timers = await import("../src/lib/dm/table-timer-logic.ts");
const { readTimer, editTimer, timerFrom, timerShown, timerFace, formatTimer, timerTurnOf, DONE_SHOWN_MS } = timers;
const tracker = await import("../src/lib/dm/gm-tracker-logic.ts");
const { trackerRows, damageCall, healCall, conditionCall, readyForm, releaseForm, hpTone } = tracker;
const { tableEncounter, tableFx, tableTokens } = await import("../src/lib/battlemap/tv-projection.ts");

let failed = 0;
function test(name, run) {
  try {
    run();
    console.log(`ok - ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`not ok - ${name}`);
    console.log(error);
  }
}

const T0 = 1_000_000;
const fight = (since, enemies = false) => ({ fightId: "f1", since, enemies });
const start = (kind, seconds, turn, now = T0, label) => {
  const outcome = editTimer(null, { op: "start", kind, seconds, ...(label ? { label } : {}) }, { now, id: "t1", turn });
  assert.ok(!("error" in outcome), JSON.stringify(outcome));
  return outcome.timer;
};
const edit = (timer, op, now, turn) => {
  const outcome = editTimer(timer, { op }, { now, id: "unused", turn });
  assert.ok(!("error" in outcome), JSON.stringify(outcome));
  return outcome.timer;
};

// ---- the timer ----

test("a turn timer counts down from its start, and starts over in full when the turn passes", () => {
  const timer = start("turn", 60, fight(T0 - 5_000));
  const mid = readTimer(timer, T0 + 20_000, fight(T0 - 5_000));
  assert.equal(mid.state, "running");
  assert.equal(mid.remainingMs, 40_000, "started mid-turn, it gives the whole minute from its own start");
  const next = readTimer(timer, T0 + 70_000, fight(T0 + 65_000));
  assert.equal(next.remainingMs, 55_000, "the next turn counts from its own start");
  const out = readTimer(timer, T0 + 130_000, fight(T0 + 65_000));
  assert.equal(out.state, "done");
  assert.equal(out.remainingMs, 0);
});

test("a turn timer waits while the enemies act, and is gone outside its own fight", () => {
  const timer = start("turn", 30, fight(T0));
  const held = readTimer(timer, T0 + 25_000, fight(T0 + 10_000, true));
  assert.equal(held.state, "held");
  assert.equal(held.remainingMs, 30_000);
  assert.equal(readTimer(timer, T0 + 1_000, null), null, "no fight: nothing to show");
  assert.equal(readTimer(timer, T0 + 1_000, { fightId: "f2", since: T0, enemies: false }), null, "the next fight starts without it");
});

test("a turn timer cannot start outside a fight; a countdown can, and keeps its words", () => {
  const refused = editTimer(null, { op: "start", kind: "turn", seconds: 60 }, { now: T0, id: "x", turn: null });
  assert.ok("error" in refused);
  const countdown = start("countdown", 300, null, T0, "  The ritual completes  ");
  assert.equal(countdown.label, "The ritual completes");
  const reading = readTimer(countdown, T0 + 60_000, null);
  assert.equal(reading.remainingMs, 240_000);
  assert.equal(reading.label, "The ritual completes");
  const tooShort = editTimer(null, { op: "start", kind: "countdown", seconds: 3 }, { now: T0, id: "x", turn: null });
  assert.ok("error" in tooShort);
});

test("hold freezes it, letting it run picks up where it stood, and a turn passed while held starts in full", () => {
  let timer = start("countdown", 120, null);
  timer = edit(timer, "pause", T0 + 30_000, null);
  assert.equal(readTimer(timer, T0 + 90_000, null).remainingMs, 90_000, "held: the clock does not move");
  assert.equal(readTimer(timer, T0 + 90_000, null).state, "paused");
  timer = edit(timer, "resume", T0 + 90_000, null);
  assert.equal(readTimer(timer, T0 + 100_000, null).remainingMs, 80_000);

  let turn = start("turn", 60, fight(T0));
  turn = edit(turn, "pause", T0 + 10_000, fight(T0));
  turn = edit(turn, "resume", T0 + 50_000, fight(T0 + 40_000));
  assert.equal(readTimer(turn, T0 + 50_000, fight(T0 + 40_000)).remainingMs, 60_000);
});

test("thirty seconds more belongs to the turn it was given in", () => {
  let timer = start("turn", 60, fight(T0));
  timer = edit(timer, "add", T0 + 10_000, fight(T0));
  timer = edit(timer, "add", T0 + 11_000, fight(T0));
  assert.equal(readTimer(timer, T0 + 20_000, fight(T0)).remainingMs, 100_000);
  assert.equal(readTimer(timer, T0 + 130_000, fight(T0 + 120_000)).remainingMs, 50_000, "the next turn has its own minute");
});

test("start over, put away, and a table break's hold that the GM's own hold outranks", () => {
  let timer = start("countdown", 60, null);
  timer = edit(timer, "restart", T0 + 50_000, null);
  assert.equal(readTimer(timer, T0 + 50_000, null).remainingMs, 60_000);
  assert.equal(edit(timer, "stop", T0, null), null);
  const broken = { ...timer, pausedAt: T0 + 55_000, heldByBreak: true };
  const back = timerFrom({ timer: broken });
  assert.equal(back.heldByBreak, true, "the break's mark survives the event log");
  const mine = edit(back, "pause", T0 + 56_000, null);
  assert.equal(mine.heldByBreak, undefined, "the GM held it: the break's Resume leaves it held");
  const resumed = edit(back, "resume", T0 + 70_000, null);
  assert.equal(resumed.heldByBreak, undefined);
  assert.equal(readTimer(resumed, T0 + 70_000, null).remainingMs, 55_000);
});

test("a stored timer reads back defensively, and a finished countdown steps aside", () => {
  assert.equal(timerFrom(null), null);
  assert.equal(timerFrom({ timer: null }), null);
  assert.equal(timerFrom({ timer: { id: "x", kind: "egg", seconds: 5, from: 1 } }), null);
  const timer = start("countdown", 60, null);
  const done = readTimer(timer, T0 + 61_000, null);
  assert.equal(done.state, "done");
  assert.ok(timerShown(done));
  assert.ok(!timerShown(readTimer(timer, T0 + 60_000 + DONE_SHOWN_MS + 1_000, null)));
  const turnDone = readTimer(start("turn", 30, fight(T0)), T0 + 10 * DONE_SHOWN_MS, fight(T0));
  assert.ok(timerShown(turnDone), "a turn that ran out waits for the GM to end it");
  assert.equal(formatTimer(65_000), "1:05");
  assert.equal(formatTimer(9_100), "0:10");
});

test("the TV's clock follows the setting, and the fight is read off the public encounter", () => {
  assert.equal(timerFace("high_fantasy"), "hourglass");
  assert.equal(timerFace("horror"), "candle");
  assert.equal(timerFace("cyberpunk"), "ring");
  assert.equal(timerFace(null), "hourglass");
  assert.equal(timerTurnOf(null), null);
  assert.equal(timerTurnOf({ id: "f", orderReady: false }), null, "the order is still being rolled");
  assert.deepEqual(timerTurnOf({ id: "f", orderReady: true, turnSince: 5, enemyTurns: true }), { fightId: "f", since: 5, enemies: true });
});

// ---- the tracker ----

const sheet = (over = {}) => ({
  id: "pc1",
  currentHp: 12,
  maxHp: 20,
  tempHp: 3,
  ac: 16,
  conditions: [],
  conditionMeta: {},
  deathSaves: null,
  concentratingOn: null,
  ...over,
});
const encounter = {
  order: [
    { kind: "pc", id: "pc1", name: "Odo", hidden: false, initiative: 15 },
    { kind: "enemy", id: "e1", name: "Goblin 1", hidden: true, initiative: 12 },
    { kind: "npc", id: "n1", name: "Captain Vell", hidden: false, initiative: 8 },
  ],
  enemies: [
    { id: "e1", status: "alive", conditions: ["prone"], conditionRounds: { prone: 2 }, conditionNotes: { prone: "until Odo's turn" }, currentHp: 4, maxHp: 7, ac: 15 },
  ],
};

test("a row for everyone in the order, with what the GM needs of each", () => {
  const rows = trackerRows(encounter, [sheet({ conditions: ["poisoned", "readied"], conditionMeta: { poisoned: { rounds: 3 }, readied: { holds: "attack", source: "when the door opens" } }, concentratingOn: "Bless" })]);
  assert.equal(rows.length, 3);
  const [pc, goblin, slot] = rows;
  assert.deepEqual(pc.hp, { current: 12, max: 20, temp: 3 });
  assert.equal(pc.ac, 16);
  assert.deepEqual(pc.conditions, [{ name: "poisoned", rounds: 3 }], "readied is its own badge, not a chip");
  assert.equal(pc.readied.holds, "attack");
  assert.equal(pc.readied.trigger, "when the door opens");
  assert.equal(pc.concentration, "Bless");
  assert.deepEqual(goblin.hp, { current: 4, max: 7, temp: 0 });
  assert.deepEqual(goblin.conditions, [{ name: "prone", rounds: 2, note: "until Odo's turn" }]);
  assert.equal(goblin.enemyId, "e1");
  assert.equal(slot.hp, null, "a slot of the GM's own has no stat block");
});

test("a creature whose nerve broke is marked while it stands, and only when the server says so", () => {
  const withNerve = (over) => trackerRows({ ...encounter, enemies: [{ ...encounter.enemies[0], ...over }] }, [sheet()])[1];
  assert.equal(withNerve({ broken: true }).broken, true);
  assert.equal(withNerve({}).broken, undefined);
  assert.equal(withNerve({ broken: true, status: "dead" }).broken, undefined, "the fallen have no nerve to steady");
  assert.equal(trackerRows(encounter, [sheet()])[0].broken, undefined);
});

test("death saves show while a character is at 0, and not once they are dead", () => {
  const dying = trackerRows(encounter, [sheet({ currentHp: 0, deathSaves: { successes: 1, failures: 2, stable: false, dead: false } })])[0];
  assert.deepEqual(dying.dying, { successes: 1, failures: 2, stable: false });
  assert.equal(hpTone(dying.hp), "down");
  const dead = trackerRows(encounter, [sheet({ currentHp: 0, deathSaves: { successes: 0, failures: 3, stable: false, dead: true } })])[0];
  assert.equal(dead.dying, null);
  assert.equal(dead.out, true);
  assert.equal(hpTone({ current: 10, max: 20 }), "bloodied");
  assert.equal(hpTone({ current: 19, max: 20 }), "hurt");
});

test("each quick button is the console's own ruling, filled in", () => {
  const [pc, goblin, slot] = trackerRows(encounter, [sheet()]);
  assert.deepEqual(damageCall(pc, 7, "fire").args, { characterId: "pc1", amount: 7, type: "fire", reason: "From the GM's tracker." });
  assert.equal(damageCall(goblin, 3).name, "apply_damage");
  assert.equal(damageCall(goblin, 3).args.enemyId, "e1");
  assert.equal(damageCall(goblin, 0), null);
  assert.equal(damageCall(slot, 4), null, "nobody to hurt");
  assert.deepEqual(healCall(pc, 5, true), { call: { name: "heal", args: { characterId: "pc1", amount: 5, temp: true, reason: "From the GM's tracker." } } });
  assert.deepEqual(healCall(goblin, 10), { fix: { enemyId: "e1", currentHp: 7 } }, "a monster heals to its maximum and no further");
  assert.equal(healCall(goblin, 3, true), null, "the GM's correction sets hit points, not temporary ones");
  assert.equal(conditionCall(goblin, "frightened", true, 2).name, "set_condition");
  assert.equal(conditionCall(goblin, "frightened", true, 2).args.rounds, 2);
  assert.equal(conditionCall(pc, "poisoned", false).name, "clear_condition");
});

test("Ready is the console's take_action, and the release is the action that was readied and no other", () => {
  const withHeld = (meta) => trackerRows(encounter, [sheet({ conditions: ["readied"], conditionMeta: { readied: meta } })])[0];
  const [pc, goblin] = trackerRows(encounter, [sheet()]);
  assert.deepEqual(readyForm(pc), { name: "take_action", args: { characterId: "pc1", action: "ready" } });
  assert.equal(readyForm(goblin), null);
  assert.equal(releaseForm(pc), null, "nothing readied, nothing to release");
  assert.deepEqual(releaseForm(withHeld({ holds: "attack", source: "x" })), { name: "pc_attack", args: { characterId: "pc1" } });
  assert.deepEqual(releaseForm(withHeld({ spell: "Fire Bolt", source: "x" })), { name: "cast_at_enemy", args: { characterId: "pc1", spell: "Fire Bolt" } });
  assert.deepEqual(releaseForm(withHeld({ holds: "move", source: "x" })), { board: true });
  assert.deepEqual(releaseForm(withHeld({ holds: "shove", source: "x" })), { name: "take_action", args: { characterId: "pc1", action: "shove" } });
  assert.deepEqual(releaseForm(withHeld({ holds: "stabilize", source: "x" })), { name: "stabilize", args: { healerId: "pc1" } });
});

// ---- the TV's projection ----

test("the TV shows the table's view of a GM's encounter: no hidden creature, no numbers, the pointer kept", () => {
  const gm = {
    id: "f1",
    status: "active",
    round: 2,
    turnIndex: 2,
    orderReady: true,
    staged: [{ name: "x", initiative: 3 }],
    enemiesDue: [{ id: "e1", name: "Goblin 1", acted: false }],
    order: [
      { kind: "pc", id: "pc1", name: "Odo", hidden: false, initiative: 15 },
      { kind: "enemy", id: "e1", name: "Goblin 1", hidden: true, initiative: 12 },
      { kind: "enemy", id: "e2", name: "Goblin 2", hidden: false, initiative: 10 },
    ],
    enemies: [
      { id: "e1", hidden: true, currentHp: 4, maxHp: 7, ac: 15 },
      { id: "e2", hidden: false, currentHp: 7, maxHp: 7, ac: 15, initiative: 10, legendary: { actions: 1 }, actions: {} },
    ],
  };
  const tv = tableEncounter(gm);
  assert.deepEqual(tv.order.map((entry) => entry.id), ["pc1", "e2"]);
  assert.equal(tv.turnIndex, 1, "still on Goblin 2");
  assert.equal(tv.order[0].initiative, undefined);
  assert.deepEqual(tv.enemies.map((enemy) => enemy.id), ["e2"]);
  for (const field of ["currentHp", "maxHp", "ac", "initiative", "legendary", "actions"]) {
    assert.equal(tv.enemies[0][field], undefined, field);
  }
  assert.equal(tv.staged, undefined);
  assert.equal(tv.enemiesDue, undefined);
  assert.equal(tableEncounter(null), null);
  assert.deepEqual(tableTokens([{ id: "a", hidden: true }, { id: "b", hidden: false }]).map((token) => token.id), ["b"]);
});

test("the TV leaves out of an area effect whoever the GM hides, and keeps its lists in step", () => {
  const area = {
    id: "fx1", kind: "template", numbers: "dm", at: 1, spell: "Lightning Bolt",
    from: { x: 1, y: 1 }, fromTokenId: "witch",
    to: [{ x: 2, y: 1 }, { x: 3, y: 1 }, { x: 4, y: 1 }], toTokenId: ["ann", "lurker", "bo"],
    outcomes: ["fail", "save", "half"], amounts: [9, 0, 4], landings: [true, false, true],
  };
  const [lurker] = tableFx([{ ...area, tableHides: ["lurker"] }]);
  assert.deepEqual([lurker.toTokenId, lurker.outcomes, lurker.amounts, lurker.landings], [["ann", "bo"], ["fail", "half"], [9, 4], [true, true]]);
  assert.deepEqual(lurker.to, [{ x: 2, y: 1 }, { x: 4, y: 1 }]);
  assert.equal(lurker.spell, "Lightning Bolt", "a caster in sight keeps its spell");
  assert.ok(!JSON.stringify(lurker).includes("lurker"));
  const [witch] = tableFx([{ ...area, tableHides: ["witch"] }]);
  assert.deepEqual([witch.from, witch.fromTokenId, witch.spell], [undefined, undefined, undefined]);
  assert.equal(witch.to.length, 3);
  assert.equal(tableFx([area])[0], area, "nothing hidden: the event itself");
});

// Issue 1544: the roster counted everyone alive as standing, and a creature
// knocked out is alive at 0 hit points, so two senseless raiders read
// "2 of 2 standing".
test("a mob's standing count leaves out the knocked out as well as the dead and fled", () => {
  const { enemyStanding } = tracker;
  const count = (members) => members.filter(enemyStanding).length;
  const up = { status: "alive" };
  const out = { status: "alive", knockedOut: true };
  assert.equal(count([out, out]), 0, "two knocked out: none standing");
  assert.equal(count([up, out]), 1, "one up, one knocked out");
  assert.equal(count([up, { status: "dead" }, { status: "fled" }, out]), 1);
  assert.equal(count([up, up]), 2);
});

if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
