// A creature the GM keeps off the board is "someone unseen" in what a
// player's seat is sent (src/lib/hidden-names-logic.ts, run on every event
// that can name one by src/lib/table-delivery.ts). The stream walk is
// scripts/test-enforce-sweep-modelio-leaks.mjs; this reads the words alone.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);
const { hideNames, namesToHide } = await import("../src/lib/hidden-names-logic.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

test("a roll's detail, its attacker and a sheet change's reason name nobody unseen", () => {
  const roll = { roll: { detail: "Mira: DEX save vs Bandit's Light Crossbow", attacker: { name: "Bandit" }, total: 14 } };
  assert.deepEqual(hideNames(roll, ["Bandit"]), {
    roll: { detail: "Mira: DEX save vs someone unseen's Light Crossbow", attacker: { name: "Someone unseen" }, total: 14 },
  });
  assert.deepEqual(hideNames({ entry: { reason: "Bandit's Scimitar" } }, ["Bandit"]), { entry: { reason: "Someone unseen's Scimitar" } });
});

test("a sentence that opens on the name opens on Someone; one that holds it reads someone", () => {
  assert.equal(hideNames({ content: "Mira catches Bandit with an opportunity attack. Bandit staggers." }, ["Bandit"]).content, "Mira catches someone unseen with an opportunity attack. Someone unseen staggers.");
});

test("a tracker entry for the creature is marked hidden with its name", () => {
  const out = hideNames({ order: [{ name: "Bandit", hidden: false }, { name: "Goblin", hidden: false }] }, ["Bandit"]);
  assert.deepEqual(out.order, [{ name: "Someone unseen", hidden: true }, { name: "Goblin", hidden: false }]);
});

// Audit 2026-12-06, C8: the prose set the name's apostrophe or hyphen as
// another mark than the creature's row holds, and the table read the name.
test("a hidden name written with another apostrophe or hyphen is still nobody the table sees", () => {
  for (const [stored, written] of [["Kra'thuk", "Kra’thuk"], ["Kra’thuk", "Kra'thuk"], ["Jean-Luc", "Jean‑Luc"], ["Jean-Luc", "Jean–Luc"]]) {
    assert.equal(hideNames({ content: `${written} looses an arrow from the dark.` }, [stored]).content, "Someone unseen looses an arrow from the dark.", `${stored} written ${written}`);
  }
  const decomposed = "Zoë".normalize("NFD");
  assert.equal(hideNames({ content: `An arrow from ${decomposed} hisses past.` }, ["Zoë"]).content, "An arrow from someone unseen hisses past.", "either Unicode form");
});

test("only whole names: Banditry is no bandit", () => {
  assert.equal(hideNames({ content: "Talk of banditry on the road." }, ["Bandit"]).content, "Talk of banditry on the road.");
});

test("nothing to hide hands the same payload back", () => {
  const payload = { content: "Goblin swings." };
  assert.equal(hideNames(payload, ["Bandit"]), payload);
  assert.equal(hideNames(payload, []), payload);
});

test("a name a creature the table sees, or a hero, also answers to is kept, and the longest name goes first", () => {
  assert.deepEqual(namesToHide(["Goblin", "Bandit Captain"], ["goblin", "Mira"]), ["Bandit Captain"]);
  assert.deepEqual(namesToHide(["Bandit", "Bandit Captain"], []), ["Bandit Captain", "Bandit"]);
  assert.equal(hideNames({ content: "Bandit Captain shouts." }, namesToHide(["Bandit", "Bandit Captain"], [])).content, "Someone unseen shouts.");
});

test("outside the stream, a row written before the fight began is left as it reads", () => {
  const began = "2026-01-02T10:00:00.000Z";
  const old = { id: "m1", content: "The bandit camp lies north.", createdAt: "2026-01-01T09:00:00.000Z" };
  const fresh = { id: "m2", content: "Bandit rolls to hit.", createdAt: "2026-01-02T10:00:05.000Z" };
  const out = hideNames({ messages: [old, fresh], encounter: { createdAt: began, lastHits: [{ attacker: "Bandit" }] } }, ["Bandit"], { since: began });
  assert.equal(out.messages[0], old, "the older row is the row itself");
  assert.equal(out.messages[1].content, "Someone unseen rolls to hit.");
  assert.equal(out.encounter.lastHits[0].attacker, "Someone unseen", "the fight itself began then, and is no older row");
  assert.deepEqual(hideNames([old, fresh], ["Bandit"], { since: began }), [old, { ...fresh, content: "Someone unseen rolls to hit." }]);
});

test("outside the stream, a thing with no time of its own takes the replacement, and nothing to hide hands the same payload back", () => {
  const began = "2026-01-02T10:00:00.000Z";
  assert.deepEqual(hideNames({ hide: "Mira cannot hide: Bandit sees them clearly." }, ["Bandit"], { since: began }), { hide: "Mira cannot hide: Someone unseen sees them clearly." });
  const payload = { messages: [{ content: "Goblin swings.", createdAt: began }] };
  assert.equal(hideNames(payload, ["Bandit"], { since: began }), payload);
  assert.equal(hideNames(payload, [], { since: began }), payload);
});

// A seat could count the creatures it is not shown, tell one from another and
// know an earlier "someone unseen" once it steps out, by the id a roll kept
// beside its words.
test("a roll says a creature kept from the table by no id: not as who made it, not as whom its damage landed on", () => {
  const bandit = { kind: "enemy", id: "e-hid", name: "Bandit" };
  const goblin = { kind: "enemy", id: "e-seen", name: "Goblin" };
  const mira = { kind: "sheet", id: "s-mira", name: "Mira" };
  const hidden = { ids: new Set(["e-hid"]) };
  const made = { roll: { id: "r1", attacker: bandit, targetEnemyId: null, parts: { die: { say: "own", who: bandit }, targets: [mira] } } };
  assert.deepEqual(hideNames(made, ["Bandit"], hidden).roll, {
    id: "r1",
    attacker: { kind: "enemy", name: "Someone unseen" },
    targetEnemyId: null,
    // The roller its words name is the one in front of the card, and says so.
    parts: { die: { say: "own", who: { kind: "unseen", front: true } }, targets: [mira] },
  });
  const struck = { roll: { id: "r2", attacker: mira, targetEnemyId: "e-hid", parts: { targets: [bandit] } }, pendingRoll: { id: "p1", targetEnemyId: "e-hid" } };
  assert.deepEqual(hideNames(struck, ["Bandit"], hidden), { roll: { id: "r2", attacker: mira, targetEnemyId: null, parts: { targets: [{ kind: "unseen" }] } }, pendingRoll: { id: "p1", targetEnemyId: null } });
  // A creature the table sees keeps its id in both, whoever else is hidden.
  const seen = { roll: { id: "r3", attacker: goblin, targetEnemyId: "e-seen", parts: { die: { say: "own", who: goblin } } } };
  assert.equal(hideNames(seen, ["Bandit"], hidden), seen);
  // Another the roll names, hidden too, is no roller in front.
  const other = { roll: { attacker: bandit, parts: { die: { say: "own", who: { kind: "enemy", id: "e-hid-2", name: "Bandit" } } } } };
  assert.deepEqual(hideNames(other, ["Bandit"], { ids: new Set(["e-hid", "e-hid-2"]) }).roll.parts.die.who, { kind: "unseen" });
  // A roll held inside another's record is read by its own roller.
  const nested = { roll: { attacker: bandit, held: { attacker: mira, parts: { die: { say: "own", who: bandit } } } } };
  assert.deepEqual(hideNames(nested, ["Bandit"], hidden).roll.held.parts.die.who, { kind: "unseen" });
  assert.deepEqual(hideNames(nested, [], hidden).roll.held.parts.die.who, { kind: "unseen" });
  // Whom a roll is against is never the one in front.
  assert.deepEqual(hideNames({ roll: { attacker: bandit, parts: { targets: [bandit] } } }, ["Bandit"], hidden).roll.parts.targets, [{ kind: "unseen" }]);
});

test("a hidden creature that shares a seen one's name keeps the name and loses the id", () => {
  const lurker = { kind: "enemy", id: "e-hid", name: "Goblin" };
  const hidden = { ids: new Set(["e-hid"]) };
  const made = { roll: { attacker: lurker, targetEnemyId: "e-hid", parts: { die: { say: "own", who: lurker }, targets: [lurker] } } };
  assert.deepEqual(hideNames(made, [], hidden).roll, {
    attacker: { kind: "enemy", name: "Goblin" },
    targetEnemyId: null,
    parts: { die: { say: "own", who: { kind: "unseen", front: true } }, targets: [{ kind: "unseen" }] },
  });
  const seen = { roll: { attacker: { kind: "enemy", id: "e-seen", name: "Goblin" }, targetEnemyId: "e-seen" } };
  assert.equal(hideNames(seen, [], hidden), seen);
});

console.log(`hidden-names: ${passed} tests passed`);
