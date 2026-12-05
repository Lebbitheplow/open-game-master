// Who gets a parked roll instead of an immediate one: physical-dice players
// only where the campaign allows physical dice, and digital-dice players
// (their rolls "held" for them to release) everywhere, since the server
// still draws their numbers. And the same asked kind of roll by kind.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const {
  HeldSeats,
  ROLL_GROUPS,
  diceChoicesOf,
  diceFlagsOf,
  diceHandFor,
  heldHandsOf,
  heldRollUserIds,
  mayTypeFaces,
  parkReasonFor,
  readDiceChoices,
  rollGroupOf,
  sameDiceForAll,
  seatHolds,
  uniformDiceHand,
} = await import("../src/lib/dice/held-rolls.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

const members = [
  { userId: "real", useRealDice: true, holdRolls: false },
  { userId: "hold", useRealDice: false, holdRolls: true },
  { userId: "both", useRealDice: true, holdRolls: true },
  { userId: "neither", useRealDice: false, holdRolls: false },
];

test("with real dice allowed, both opt-ins park", () => {
  const ids = heldRollUserIds("real_allowed", members);
  assert.deepEqual([...ids].sort(), ["both", "hold", "real"]);
});

test("with real dice off, only hold-my-rolls parks", () => {
  const ids = heldRollUserIds("digital_only", members);
  assert.deepEqual([...ids].sort(), ["both", "hold"]);
});

test("no members, no one", () => {
  assert.equal(heldRollUserIds("real_allowed", []).size, 0);
});

test("the reason a roll is parked: real dice where allowed, else held", () => {
  const [real, hold, both, neither] = members;
  assert.equal(parkReasonFor("real_allowed", real), "real_dice");
  assert.equal(parkReasonFor("real_allowed", both), "real_dice");
  assert.equal(parkReasonFor("real_allowed", hold), "held");
  assert.equal(parkReasonFor("digital_only", real), null);
  assert.equal(parkReasonFor("digital_only", both), "held");
  assert.equal(parkReasonFor("real_allowed", neither), null);
  assert.equal(parkReasonFor("real_allowed", null), null);
});

test("typed faces count only for a real-dice park the policy still covers", () => {
  const [real, hold, both] = members;
  assert.equal(mayTypeFaces("real_dice", "real_allowed", real), true);
  assert.equal(mayTypeFaces("real_dice", "digital_only", real), false);
  assert.equal(mayTypeFaces("held", "real_allowed", both), false);
  assert.equal(mayTypeFaces("held", "real_allowed", hold), false);
  // A roll parked before the reason was recorded reads the table as it stands.
  assert.equal(mayTypeFaces(null, "real_allowed", real), true);
  assert.equal(mayTypeFaces(null, "real_allowed", hold), false);
  assert.equal(mayTypeFaces(null, "digital_only", both), false);
  assert.equal(mayTypeFaces("real_dice", "real_allowed", undefined), false);
});

// ---- by kind of roll ----

const SERVER = sameDiceForAll("server");
// Initiative on screen, attacks with dice in hand, the rest by the server.
const mixed = { userId: "mixed", useRealDice: true, holdRolls: true, diceRolls: { ...SERVER, initiative: "digital", attack: "physical" } };

test("every stored roll kind falls under one choice, an attack's damage under its attack", () => {
  assert.equal(rollGroupOf("initiative"), "initiative");
  assert.equal(rollGroupOf("attack"), "attack");
  assert.equal(rollGroupOf("damage"), "attack");
  assert.equal(rollGroupOf("skill_check"), "check");
  assert.equal(rollGroupOf("ability_check"), "check");
  assert.equal(rollGroupOf("saving_throw"), "save");
  assert.equal(rollGroupOf("custom"), "other");
  assert.equal(rollGroupOf(undefined), "other");
  assert.deepEqual([...ROLL_GROUPS], ["initiative", "attack", "check", "save", "other"]);
});

test("a member who never chose by kind reads as their two flags, for every kind alike", () => {
  const [real, hold, both, neither] = members;
  assert.equal(uniformDiceHand(diceChoicesOf(real)), "physical");
  assert.equal(uniformDiceHand(diceChoicesOf(hold)), "digital");
  assert.equal(uniformDiceHand(diceChoicesOf(both)), "physical");
  assert.equal(uniformDiceHand(diceChoicesOf(neither)), "server");
  assert.equal(uniformDiceHand(diceChoicesOf(null)), "server");
  assert.equal(uniformDiceHand(diceChoicesOf(mixed)), null);
});

test("a choice by kind parks each kind for its own reason", () => {
  assert.equal(parkReasonFor("real_allowed", mixed, "initiative"), "held");
  assert.equal(parkReasonFor("real_allowed", mixed, "attack"), "real_dice");
  assert.equal(parkReasonFor("real_allowed", mixed, "damage"), "real_dice");
  assert.equal(parkReasonFor("real_allowed", mixed, "saving_throw"), null);
  assert.equal(parkReasonFor("real_allowed", mixed, "custom"), null);
  // With no kind: the strongest reason any of their rolls parks for.
  assert.equal(parkReasonFor("real_allowed", mixed), "real_dice");
  assert.equal(parkReasonFor("real_allowed", { ...mixed, diceRolls: { ...SERVER, check: "digital" } }), "held");
  assert.equal(parkReasonFor("real_allowed", { ...mixed, diceRolls: SERVER }), null);
});

test("physical dice by kind need the table's leave: on screen for one who rolls there, else the server's", () => {
  assert.equal(diceHandFor("digital_only", mixed, "attack"), "digital");
  assert.equal(parkReasonFor("digital_only", mixed, "attack"), "held");
  const onlyPhysical = { userId: "p", useRealDice: true, holdRolls: false, diceRolls: { ...SERVER, check: "physical" } };
  assert.equal(diceHandFor("digital_only", onlyPhysical, "check"), "server");
  assert.equal(parkReasonFor("digital_only", onlyPhysical, "skill_check"), null);
  assert.equal(diceHandFor("real_allowed", onlyPhysical, "check"), "physical");
});

test("typed faces count for the kinds a player rolls with dice in hand, and no other", () => {
  assert.equal(mayTypeFaces("real_dice", "real_allowed", mixed, "attack"), true);
  assert.equal(mayTypeFaces("real_dice", "real_allowed", mixed, "damage"), true);
  // A card that claims real dice for a kind the player rolls on screen.
  assert.equal(mayTypeFaces("real_dice", "real_allowed", mixed, "initiative"), false);
  assert.equal(mayTypeFaces(null, "real_allowed", mixed, "saving_throw"), false);
  assert.equal(mayTypeFaces("held", "real_allowed", mixed, "attack"), false);
  assert.equal(mayTypeFaces("real_dice", "digital_only", mixed, "attack"), false);
});

test("the seats that hold a roll are asked by kind, and a plain set holds every kind", () => {
  const seats = heldRollUserIds("real_allowed", [...members, mixed]);
  assert.ok(seats instanceof HeldSeats);
  assert.deepEqual([...seats].sort(), ["both", "hold", "mixed", "real"]);
  assert.equal(seatHolds(seats, "mixed", "initiative"), true);
  assert.equal(seatHolds(seats, "mixed", "damage"), true);
  assert.equal(seatHolds(seats, "mixed", "saving_throw"), false);
  assert.equal(seatHolds(seats, "hold", "saving_throw"), true);
  assert.equal(seatHolds(seats, "neither", "attack"), false);
  assert.equal(seatHolds(seats, "", "attack"), false);
  assert.equal(seatHolds(seats, null, "attack"), false);
  assert.equal(seatHolds(new Set(["old"]), "old", "saving_throw"), true);
  // A player all of whose kinds are the server's holds nothing.
  assert.equal(heldRollUserIds("real_allowed", [{ ...mixed, diceRolls: SERVER }]).size, 0);
});

test("a choice is read strictly, and says what an older screen's flags come to", () => {
  assert.deepEqual(readDiceChoices({ ...SERVER, save: "digital" }), { ...SERVER, save: "digital" });
  assert.equal(readDiceChoices({ ...SERVER, save: "loaded" }), null);
  assert.equal(readDiceChoices({ initiative: "server" }), null, "every kind is named");
  assert.equal(readDiceChoices(null), null);
  assert.equal(readDiceChoices([]), null);
  assert.equal(readDiceChoices("digital"), null);
  assert.deepEqual(diceFlagsOf(SERVER), { useRealDice: false, holdRolls: false });
  assert.deepEqual(diceFlagsOf(sameDiceForAll("digital")), { useRealDice: false, holdRolls: true });
  assert.deepEqual(diceFlagsOf(sameDiceForAll("physical")), { useRealDice: true, holdRolls: false });
  assert.deepEqual(diceFlagsOf(mixed.diceRolls), { useRealDice: true, holdRolls: true });
});


test("heldHandsOf names each hand a player rolls with, physical first, with the kinds it covers, and nothing for the server's", () => {
  assert.deepEqual(heldHandsOf("real_allowed", members[3]), []);
  assert.deepEqual(heldHandsOf("real_allowed", null), []);
  assert.deepEqual(heldHandsOf("real_allowed", members[0]), [{ hand: "physical", groups: [...ROLL_GROUPS] }]);
  assert.deepEqual(heldHandsOf("real_allowed", members[1]), [{ hand: "digital", groups: [...ROLL_GROUPS] }]);
  // Physical dice at a table without them: held where the player holds, the server's otherwise.
  assert.deepEqual(heldHandsOf("digital_only", members[0]), []);
  assert.deepEqual(heldHandsOf("digital_only", members[2]), [{ hand: "digital", groups: [...ROLL_GROUPS] }]);
  const mixed = { useRealDice: true, holdRolls: true, diceRolls: { initiative: "digital", attack: "physical", check: "server", save: "physical", other: "digital" } };
  assert.deepEqual(heldHandsOf("real_allowed", mixed), [
    { hand: "physical", groups: ["attack", "save"] },
    { hand: "digital", groups: ["initiative", "other"] },
  ]);
  assert.deepEqual(heldHandsOf("digital_only", mixed), [{ hand: "digital", groups: ["initiative", "attack", "save", "other"] }]);
});
console.log(`test-held-rolls: ${passed} checks passed`);
