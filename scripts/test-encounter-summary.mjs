// After the fight (docs/vtt-parity-implementation-plan.md 4.2): damage
// dealt and taken per fighter, healing, kills, the crits, rounds and time.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { computeEncounterSummary, describeEncounterSummary, fightGameTime, fightGameTimeWords, fightTableTime, tableSeconds } = await import("../src/lib/dm/encounter-summary.ts");
const { translate } = await import("../src/lib/messages-logic.ts");
// The words are the dictionary's; the tests read them in English, the source.
const t = (key, vars) => translate("en", key, vars);
const { createElement } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { FightSummaryCard } = await import("../src/app/campaigns/[campaignId]/FightSummaryCard.tsx");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

const summary = computeEncounterSummary({
  outcome: "victory",
  rounds: 4,
  startedAt: "2026-09-13T10:00:00.000Z",
  endedAt: "2026-09-13T10:12:30.000Z",
  enemies: [{ status: "dead" }, { status: "dead" }, { status: "fled" }],
  sheets: [
    { id: "a", name: "Vex" },
    { id: "b", name: "Orla" },
  ],
  rolls: [
    { characterId: "a", kind: "damage", total: 12, applied: true, targetEnemyId: "e1", crit: null },
    { characterId: "a", kind: "damage", total: 9, applied: false, crit: null },
    { characterId: "a", kind: "attack", total: 25, crit: "nat20" },
    { characterId: "b", kind: "damage", total: 6, applied: true, targetEnemyId: "e2", crit: null },
    { characterId: "b", kind: "attack", total: 3, crit: "nat1" },
    { characterId: null, kind: "damage", total: 40, applied: true, targetEnemyId: "e1", crit: null },
    // A fall that hurt Orla, on a row from when a roll used up inside the
    // engine's own call was stamped with no target named (rolls.ts
    // `applied`): no blow of hers.
    { characterId: "b", kind: "damage", total: 9, applied: true, targetEnemyId: null, crit: null },
  ],
  audits: [
    { characterId: "a", kind: "apply_damage", delta: { amount: 7 } },
    { characterId: "b", kind: "heal", delta: { amount: 5 } },
    { characterId: "b", kind: "apply_damage", delta: { amount: 3 } },
    { characterId: "zzz", kind: "apply_damage", delta: { amount: 99 } },
  ],
});

test("dealt counts only damage that landed, taken and healed come from the sheets", () => {
  const vex = summary.fighters.find((line) => line.name === "Vex");
  const orla = summary.fighters.find((line) => line.name === "Orla");
  assert.deepEqual([vex.dealt, vex.taken, vex.healed, vex.nat20s, vex.nat1s], [12, 7, 0, 1, 0]);
  assert.deepEqual([orla.dealt, orla.taken, orla.healed, orla.nat20s, orla.nat1s], [6, 3, 5, 0, 1]);
  assert.deepEqual(summary.totals, { dealt: 18, taken: 10, healed: 5, nat20s: 1, nat1s: 1 });
});

test("kills, fled, rounds and seconds are counted, and the line reads", () => {
  assert.equal(summary.kills, 2);
  assert.equal(summary.fled, 1);
  assert.equal(summary.rounds, 4);
  assert.equal(summary.seconds, 750);
  const line = describeEncounterSummary(t, summary);
  assert.match(line, /victory after 4 rounds/);
  assert.match(line, /18 damage dealt, 10 taken, 5 healed/);
  assert.match(line, /2 slain/);
  assert.match(line, /Vex struck hardest/);
});

// Issue 668: the card read "4 rounds, 21 minutes", the real time between
// the fight's start and end. Four rounds are 24 seconds of game time.
test("a fight's length is its game time, six seconds a round", () => {
  assert.equal(fightGameTime(1), "6 s");
  assert.equal(fightGameTime(4), "24 s");
  assert.equal(fightGameTime(10), "1 min");
  assert.equal(fightGameTime(12), "1 min 12 s");
  assert.equal(fightGameTime(0), "6 s", "a fight lasts at least a round");
  assert.equal(fightGameTimeWords(t, 4), "24 seconds");
  assert.equal(fightGameTimeWords(t, 10), "1 minute");
  assert.equal(fightGameTimeWords(t, 21), "2 minutes 6 seconds");
  assert.match(describeEncounterSummary(t, summary), /victory after 4 rounds \(24 seconds\)/);
});

test("the real time reads as time at the table", () => {
  assert.equal(fightTableTime(t, 750), "13 minutes at the table");
  assert.equal(fightTableTime(t, 20), "1 minute at the table");
  assert.equal(fightTableTime(t, 0), "");
});

// Issue 1222: a fight begun one evening, left open when the app closed and
// when the session ended, and won nine days later read "14098 minutes at the
// table". The quiet stretches between sessions count only as long as a
// table's wait can run.
test("time at the table counts the fight's play, not the days it sat open between sessions", () => {
  const moments = [
    "2026-11-25T02:52:00.000Z",
    "2026-11-25T02:55:00.000Z",
    // The app closed; the next session's first line, three days later.
    "2026-11-28T01:31:15.000Z",
    // The session ended there; the next starts a week on.
    "2026-12-04T21:30:00.000Z",
    "2026-12-04T21:41:35.000Z",
    "2026-12-04T21:43:56.000Z",
  ];
  const span = { startedAt: "2026-11-25T02:50:50.000Z", endedAt: "2026-12-04T21:50:00.000Z" };
  const seconds = tableSeconds(span.startedAt, span.endedAt, moments);
  // 70 s + 3 min, then two quiet stretches held to 15 min each, then 11 min
  // 35 s, 2 min 21 s and the closing 6 min 4 s.
  assert.equal(seconds, 70 + 180 + 900 + 900 + 695 + 141 + 364);
  assert.equal(fightTableTime(t, seconds), "54 minutes at the table");
  const card = computeEncounterSummary({ outcome: "victory", rounds: 3, ...span, moments, enemies: [], sheets: [], rolls: [], audits: [] });
  assert.equal(card.seconds, seconds);
  // A fight played straight through counts every minute of it.
  assert.equal(tableSeconds("2026-09-13T10:00:00.000Z", "2026-09-13T10:12:30.000Z", ["2026-09-13T10:06:00.000Z"]), 750);
  // Moments outside the fight's span, out of order or unreadable change nothing.
  assert.equal(tableSeconds("2026-09-13T10:00:00.000Z", "2026-09-13T10:12:30.000Z", ["2026-09-13T11:00:00.000Z", "nonsense", "2026-09-13T10:06:00.000Z", "2026-09-13T09:00:00.000Z"]), 750);
  assert.equal(tableSeconds("2026-09-13T10:00:00.000Z", "2026-09-13T09:00:00.000Z"), 0);
});

test("the fight card shows game time on its tile and the real minutes as time at the table", () => {
  const html = renderToStaticMarkup(createElement(FightSummaryCard, { summary, onDismiss: () => {} }));
  assert.match(html, />24 s</);
  assert.match(html, />game time</);
  assert.doesNotMatch(html, />minutes</, "no tile calls the real minutes the fight's length");
  assert.match(html, /13 minutes at the table/);
  assert.match(html, /aria-label="Dismiss the fight summary"/);
  assert.match(html, /pk-tap/, "the Dismiss button is the kit's finger-sized one");
});

console.log(`test-encounter-summary: ${passed} passed`);
