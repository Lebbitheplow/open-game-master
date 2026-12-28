// Leaders the party has to find, the rules (issue 1501, step 5;
// src/lib/dm/leader-logic.ts): whether a leader is plain to see, what the
// party knows, when a study has something to read, what it finds, and who
// catches a leader that rallies. Pure: no database, no dice.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const leader = await import("../src/lib/dm/leader-logic.ts");
const morale = await import("../src/lib/dm/morale-logic.ts");
const rally = await import("../src/lib/dm/rally-logic.ts");
const { ACTIONS } = await import("../src/lib/dm/action-price.ts");
const { actionTools } = await import("../src/lib/dm/action-tools.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

// A goblin unless told otherwise: Small, a humanoid, standing, in sight.
const one = (id, patch = {}) => ({ id, name: id, cr: 0.25, standing: true, seen: true, kind: "humanoid", size: "Small", ...patch });
const boss = (patch = {}) => one("boss", { cr: 1, ...patch });
const band = (patch = {}) => [boss(patch), one("a"), one("b"), one("c")];
const { READ_NOTHING, readNobody, LEADER_DC } = leader;

test("the study adds no tool and no word to the action list: it is Search with Insight", () => {
  assert.ok(ACTIONS.includes("search"));
  assert.ok(!ACTIONS.includes("study"));
  assert.deepEqual(actionTools.map((tool) => tool.function.name), ["take_action", "use_reaction"]);
  // The number is morale's own, a first number to tune with it.
  assert.equal(LEADER_DC, morale.MORALE_DC);
});

test("a leader of the same kind and size as its followers does not show", () => {
  assert.equal(leader.leaderShows(boss(), [one("a"), one("b")]), false, "one goblin among a ragtag dozen");
  assert.equal(leader.leaderShows({ kind: "humanoid", size: "Medium" }, [{ kind: "humanoid", size: "Medium" }]), false, "a captain among its soldiers");
  assert.equal(leader.leaderShows({ kind: "undead", size: "Medium" }, [{ kind: "undead", size: "Medium" }]), false);
});

test("a leader shows when it is a beast, bigger than all it leads, or of another kind than all it leads", () => {
  assert.equal(leader.leaderShows({ kind: "beast", size: "Medium" }, [{ kind: "beast", size: "Medium" }]), true, "the pack's leader");
  assert.equal(leader.leaderShows({ kind: "humanoid", size: "Medium" }, [{ kind: "humanoid", size: "Small" }, { kind: "humanoid", size: "Small" }]), true, "a head taller");
  assert.equal(leader.leaderShows({ kind: "giant", size: "Large" }, [{ kind: "humanoid", size: "Small" }]), true, "an ogre over goblins");
  assert.equal(leader.leaderShows({ kind: "humanoid", size: "Medium" }, [{ kind: "undead", size: "Medium" }, { kind: "undead", size: "Medium" }]), true, "a mage among its zombies");
  // Bigger than some is not bigger than all, and one follower of its own
  // kind is enough for it not to stand out by kind.
  assert.equal(leader.leaderShows({ kind: "humanoid", size: "Medium" }, [{ kind: "humanoid", size: "Small" }, { kind: "humanoid", size: "Medium" }]), false);
  assert.equal(leader.leaderShows({ kind: "humanoid", size: "Medium" }, [{ kind: "undead", size: "Medium" }, { kind: "humanoid", size: "Medium" }]), false);
  // A block with no kind and no size reads as Medium and stands out by nothing.
  assert.equal(leader.leaderShows({}, [{}]), false);
  assert.equal(leader.leaderShows({ kind: "beast" }, []), false, "it leads nobody");
});

test("the leader is morale's own, while it stands", () => {
  const side = band();
  assert.equal(leader.leaderFacts(side, READ_NOTHING).leaderId, morale.leaderOf(side));
  assert.equal(leader.leaderFacts(side, READ_NOTHING).leaderId, rally.rallyLeader(side.map((creature) => ({ ...creature, broken: false }))));
  // Down, nobody leads them any more: the next highest does not take over.
  assert.equal(leader.leaderFacts(band({ standing: false }), READ_NOTHING).leaderId, null);
  assert.equal(leader.leaderFacts([one("a"), one("b")], READ_NOTHING).leaderId, null, "a side of equals");
  assert.equal(leader.leaderFacts([boss()], READ_NOTHING).leaderId, null, "a creature alone");
});

test("a leader that shows is known from the start; one that does not is known once it is read", () => {
  const plain = leader.leaderFacts(band({ size: "Medium" }), READ_NOTHING);
  assert.deepEqual(plain, { leaderId: "boss", shows: true, known: true, open: false });
  const unread = leader.leaderFacts(band(), READ_NOTHING);
  assert.deepEqual(unread, { leaderId: "boss", shows: false, known: false, open: true });
  const found = leader.leaderFacts(band(), "boss");
  assert.deepEqual(found, { leaderId: "boss", shows: false, known: true, open: false });
});

test("the study is open on a group with nothing read, whether or not it has a leader", () => {
  assert.equal(leader.leaderFacts(band(), READ_NOTHING).open, true);
  assert.equal(leader.leaderFacts([one("a"), one("b"), one("c")], READ_NOTHING).open, true, "a side of equals: the card says nothing by being there");
  assert.equal(leader.leaderFacts([one("a"), one("b")], readNobody([one("a"), one("b")])).open, false, "read, and nobody leads it");
  // One creature alone, or one left standing, is no group to read.
  assert.equal(leader.leaderFacts([one("a")], READ_NOTHING).open, false);
  assert.equal(leader.leaderFacts([one("a"), one("b", { standing: false })], READ_NOTHING).open, false);
  // Creatures the GM keeps off the board are not counted.
  assert.equal(leader.leaderFacts([one("a"), one("b", { seen: false })], READ_NOTHING).open, false);
});

test("a reading goes stale when the leader falls or another arrives", () => {
  // Read as leaderless, then a captain joins: worth another look.
  const pair = readNobody([one("a"), one("b")]);
  const joined = [boss(), one("a"), one("b")];
  assert.equal(leader.leaderFacts(joined, pair).open, true);
  assert.equal(leader.leaderFacts(joined, pair).known, false);
  // So is anyone who joins them in sight: coming back only for a leader, the
  // card told the table that the newcomer was one.
  assert.equal(leader.leaderFacts([one("a"), one("b"), one("c")], pair).open, true);
  assert.equal(leader.leaderFacts([one("a"), one("b"), one("c", { seen: false })], pair).open, false, "one nobody can see says nothing");
  // Found, then it fell: the mark goes with it and the rest may be read again.
  const fell = band({ standing: false });
  assert.deepEqual(leader.leaderFacts(fell, "boss"), { leaderId: null, shows: false, known: false, open: true });
  assert.equal(leader.leaderFacts(fell, readNobody(fell)).open, false);
  // Found, then a bigger one of another kind joined: that one shows.
  const ogre = [one("ogre", { cr: 2, kind: "giant", size: "Large" }), ...band()];
  assert.deepEqual(leader.leaderFacts(ogre, "boss"), { leaderId: "ogre", shows: true, known: true, open: false });
});

test("a leader the GM keeps off the board is never marked, and its side stays open to study", () => {
  const side = band({ seen: false, size: "Large" });
  assert.deepEqual(leader.leaderFacts(side, READ_NOTHING), { leaderId: "boss", shows: true, known: false, open: true });
  assert.equal(leader.leaderFacts(side, "boss").known, false, "found before it was hidden: the mark waits until it is back");
});

test("a study is refused, with nothing spent, when there is nothing to learn", () => {
  assert.equal(leader.studyBar(band(), READ_NOTHING), null);
  assert.equal(leader.studyBar([one("a")], READ_NOTHING), "no_group");
  assert.equal(leader.studyBar(band({ size: "Medium" }), READ_NOTHING), "known");
  assert.equal(leader.studyBar(band(), "boss"), "known");
  assert.equal(leader.studyBar([one("a"), one("b")], readNobody([one("a"), one("b")])), "read_none");
  for (const bar of ["no_group", "known", "read_none"]) {
    const refusal = leader.studyRefusal("Kara", bar, "Goblin Boss");
    assert.equal(refusal.refused, "rules");
    assert.match(refusal.error, / Nothing was spent\.$/);
  }
  assert.equal(leader.studyRefusal("Kara", "known", "Goblin Boss").error, "The party already knows who leads them: Goblin Boss. Nothing was spent.");
  assert.equal(leader.studyRefusal("Kara", "no_group", null).error, "There is no group of enemies in sight for Kara to study: picking out a leader needs two or more of them standing. Nothing was spent.");
});

test("a study that meets the number finds the leader, or that there is none", () => {
  assert.deepEqual(leader.studyOutcome(band(), READ_NOTHING, LEADER_DC), { found: "leader", id: "boss", name: "boss" });
  assert.deepEqual(leader.studyOutcome(band(), READ_NOTHING, LEADER_DC - 1), { found: "unclear" });
  assert.deepEqual(leader.studyOutcome([one("a"), one("b")], READ_NOTHING, 15), { found: "nobody" });
  assert.deepEqual(leader.studyOutcome(band({ standing: false }), READ_NOTHING, 15), { found: "nobody" }, "its leader is down: nobody leads it now");
});

test("a study never gives away a leader the GM keeps off the board", () => {
  // The check's card says it met the number, so the answer is the one a side
  // with no leader gets: the same words, the same card gone from the Hand.
  const side = band({ seen: false });
  const equals = [one("a"), one("b"), one("c")];
  const high = leader.studyOutcome(side, READ_NOTHING, 25);
  assert.deepEqual(high, leader.studyOutcome(equals, READ_NOTHING, 25));
  const read = leader.readAfterStudy(high, side);
  assert.equal(read, leader.readAfterStudy(high, equals));
  assert.equal(leader.leaderFacts(side, read).open, leader.leaderFacts(equals, read).open);
  assert.equal(leader.leaderFacts(side, read).open, false);
  // Once it steps out it is there to be found.
  assert.equal(leader.leaderFacts(band(), read).open, true);
  assert.deepEqual(leader.studyOutcome(band(), read, 25), { found: "leader", id: "boss", name: "boss" });
});

test("what a study leaves on the fight's row, and what its result says", () => {
  assert.equal(leader.readAfterStudy({ found: "leader", id: "boss", name: "Goblin Boss" }, band()), "boss");
  assert.equal(leader.readAfterStudy({ found: "nobody" }, band()), "-4");
  assert.equal(leader.readAfterStudy({ found: "unclear" }, band()), null);
  assert.equal(
    leader.studyNote("Kara", 14, { found: "leader", id: "boss", name: "Goblin Boss" }),
    "Kara studies the enemy: Insight 14 against DC 10. Goblin Boss leads them, and is now marked as the leader on the party's board.",
  );
  assert.equal(leader.studyNote("Kara", 14, { found: "nobody" }), "Kara studies the enemy: Insight 14 against DC 10. Nobody in sight leads them.");
  assert.equal(leader.studyNote("Kara", 6, { found: "unclear" }), "Kara studies the enemy: Insight 6 against DC 10. Kara cannot tell who leads them, if anyone does. Name no leader.");
});

test("a hero who hears a rally and whose passive Perception meets the number catches who called", () => {
  const heroes = [
    { name: "Kara", passive: 10, hears: true },
    { name: "Orin", passive: 9, hears: true },
    { name: "Vex", passive: 16, hears: false },
  ];
  assert.deepEqual(leader.rallyNoticedBy(heroes), ["Kara"]);
  assert.deepEqual(leader.rallyNoticedBy(heroes.slice(1)), []);
  assert.equal(
    leader.rallyNoticeNote("Goblin Boss", ["Kara"]),
    "Kara (passive Perception) sees who called: Goblin Boss is now marked as the leader on the party's board.",
  );
  assert.equal(
    leader.rallyNoticeNote("Goblin Boss", ["Kara", "Vex"]),
    "Kara and Vex (passive Perception) see who called: Goblin Boss is now marked as the leader on the party's board.",
  );
  assert.equal(
    leader.rallyNoticeNote("Goblin Boss", []),
    "No hero caught who called (passive Perception under 10): the party does not know Goblin Boss leads them. Say a voice called, and name no leader.",
  );
});

test("the table's line for a rally names no caller the party has not found", () => {
  const rolled = [{ name: "Goblin 2", total: null, back: true }];
  assert.equal(rally.rallyLine("Goblin Boss", rolled), "Goblin Boss rallies its side. Goblin 2 turns back to fight.");
  assert.equal(rally.rallyLine(null, rolled), "A voice among the enemy calls its side back. Goblin 2 turns back to fight.");
});

console.log(`\n${passed} passed`);
