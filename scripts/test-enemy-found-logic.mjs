// Which heroes an enemy's side has found, the rules (issue 1501, step 2;
// src/lib/dm/enemy-found-logic.ts): who is found, when a clear view ends a
// hiding, and the words of the refusal. Pure: no database, no dice.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const found = await import("../src/lib/dm/enemy-found-logic.ts");
const { likelyIntent } = await import("../src/lib/dm/intent.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

test("a hero is not found only while they hold the hidden condition", () => {
  assert.deepEqual(found.findingOf({ conditions: [], seenClearlyBy: null }), { state: "found" });
  assert.deepEqual(found.findingOf({ conditions: ["hidden"], seenClearlyBy: null }), { state: "unfound" });
  assert.deepEqual(found.findingOf({ conditions: ["Hidden"], seenClearlyBy: null }), { state: "unfound" }, "as a call or a sheet may write it");
  // Unseen is not hidden: their place is known, and the attack is rolled.
  for (const unseen of ["invisible", "blinded", "prone"]) {
    assert.deepEqual(found.findingOf({ conditions: [unseen], seenClearlyBy: null }), { state: "found" }, unseen);
  }
});

test("a clear view from the side ends the hiding, and names who has it", () => {
  assert.deepEqual(found.findingOf({ conditions: ["hidden"], seenClearlyBy: "Goblin 2" }), { state: "sighted", by: "Goblin 2" });
  // A clear view of someone who is not hidden finds nothing new.
  assert.deepEqual(found.findingOf({ conditions: [], seenClearlyBy: "Goblin 2" }), { state: "found" });
  assert.equal(found.sightedNote("Vex", "Goblin 2"), "Goblin 2 has a clear view of Vex: Vex is no longer hidden.");
  // The table's line names no watcher: it may be one the players have not seen.
  assert.equal(found.sightedLine("Vex"), "Vex is in plain view and no longer hidden.");
});

test("one who hides in plain sight is not found by being in view", () => {
  assert.deepEqual(found.findingOf({ conditions: ["hidden"], seenClearlyBy: "Goblin 2", plainSight: true }), { state: "unfound" });
});

test("the refusal is a retry that names the side, who to aim at instead, and how the hiding ends", () => {
  const out = found.unfoundRefusal({ attacker: "Goblin 2", target: "Vex", found: [{ id: "c1", name: "Kara" }, { id: "c2", name: "Orin" }], board: true });
  assert.equal(out.retry, true, "the call is aimed again, not narrated");
  assert.equal(out.refused, undefined);
  assert.equal(out.stop, "target", "a turn the server plays goes on to its next target");
  assert.equal(
    out.error,
    "Goblin 2's side has not found Vex: Vex is hidden, until one of them has a clear view of Vex or finds Vex by searching, or Vex attacks. Goblin 2 aims at one they have found (Kara (c1), Orin (c2)), moves for a clear view or looks for Vex (take_action search). Nothing was spent.",
  );
});

test("with nobody else found, and with no board, the refusal says only what can be done", () => {
  const alone = found.unfoundRefusal({ attacker: "Goblin 2", target: "Vex", found: [], board: true });
  assert.match(alone.error, /They have found no one else: Goblin 2 moves for a clear view or looks for Vex \(take_action search\)\. Nothing was spent\.$/);
  // Theatre of the mind: there is no square to move to for a view.
  const unmapped = found.unfoundRefusal({ attacker: "Goblin 2", target: "Vex", found: [{ id: "c1", name: "Kara" }], board: false });
  assert.equal(unmapped.error, "Goblin 2's side has not found Vex: Vex is hidden, until one of them finds Vex by searching or Vex attacks. Goblin 2 aims at one they have found (Kara (c1)) or looks for Vex (take_action search). Nothing was spent.");
  assert.match(found.unfoundRefusal({ attacker: "Goblin 2", target: "Vex", found: [], board: false }).error, /They have found no one else: Goblin 2 looks for Vex \(take_action search\)\. Nothing was spent\.$/);
});

test("an enemy's Search: the Stealth kept on the hiding, and what the GM and the table read", () => {
  assert.equal(found.stealthHeld({ hidden: { stealth: 17 } }), 17);
  assert.equal(found.stealthHeld({ Hidden: { rounds: 3 } }), null, "laid by hand, with no roll");
  assert.equal(found.stealthHeld(undefined), null);
  assert.equal(
    found.searchReport("Goblin 2", 14, [{ name: "Vex", stealth: 12, found: true }, { name: "Orin", stealth: 14, found: false }]),
    "Goblin 2 searches, Perception 14. It finds Vex (Stealth 12), no longer hidden: its side may aim there now. Orin (Stealth 14) stays hidden.",
  );
  assert.equal(found.searchLine("Goblin 2", ["Vex", "Orin"]), "Goblin 2 searches and finds Vex and Orin.");
  assert.equal(found.searchLine("Someone unseen", []), "Someone unseen searches and finds no one.");
  assert.equal(found.searchRefusal("Goblin 2").refused, "rules");
});

test("a long party does not make the retry a paragraph", () => {
  const many = Array.from({ length: 9 }, (_, index) => ({ id: `c${index}`, name: `Hero ${index}` }));
  const out = found.unfoundRefusal({ attacker: "Goblin 2", target: "Vex", found: many, board: true });
  assert.ok(out.error.includes(`Hero ${found.FOUND_LISTED - 1} (c${found.FOUND_LISTED - 1})`));
  assert.ok(!out.error.includes(`Hero ${found.FOUND_LISTED} `));
});

test("the board's likely intent passes over a hero the side has not found", () => {
  const goblin = { stats: { attacks: [{ name: "Club", toHit: 4, damage: "1d6+2", type: "bludgeoning" }], speed: "30 ft." }, conditions: [] };
  const at = { id: "t-goblin", x: 5, y: 5 };
  const near = { id: "t-vex", x: 6, y: 5 };
  const far = { id: "t-kara", x: 9, y: 5 };
  assert.equal(likelyIntent(goblin, at, [near, far])?.targetTokenId, "t-vex", "the nearest, while she is found");
  assert.equal(likelyIntent(goblin, at, [{ ...near, hidden: true }, far])?.targetTokenId, "t-kara", "the next, once she is not");
});

console.log(`test-enemy-found-logic: ${passed} passed`);
