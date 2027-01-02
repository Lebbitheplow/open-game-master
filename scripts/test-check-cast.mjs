// Guidance asked for in the words of the check it is for
// (src/lib/dm/check-cast-logic.ts): what counts as casting it now, whom it is
// laid on, and where a cast sent after its check belongs.
import assert from "node:assert/strict";
import { suite } from "./lib/enforce-harness.mjs";
import "./lib/enforce-world.mjs";

const { test, finish } = suite("test-check-cast");
const { castMovesTo, castsForChecks } = await import("../src/lib/dm/check-cast-logic.ts");

const PARTY = [{ id: "tobin", name: "Tobin Brackenhelm" }, { id: "pip", name: "Pip" }, { id: "wren", name: "Wren" }];
const caster = (over = {}) => ({ id: "tobin", name: "Tobin Brackenhelm", ai: false, spells: [{ spell: "Guidance", names: ["Guidance", ...(over.names ?? [])] }], ...(over.ai ? { ai: true } : {}) });
const asked = (content, { by = "tobin", checking = ["tobin"], language = "english", ...over } = {}) =>
  castsForChecks({ lines: [{ characterId: by, content }], casters: [caster(over)], party: PARTY, checking: new Set(checking), language }).map((cast) => `${cast.casterId}>${cast.targetId}`);

await test("A casting the player writes beside the check is read, and laid on the one it names.", () => {
  for (const line of [
    "I cast Guidance on myself and search the desk.",
    "i cast guidance and search the desk",
    "I go through the ledgers. (Investigation, with Guidance)",
    "Using Guidance, I look for a hidden drawer or a loose board.",
    "I whisper a prayer, give myself Guidance, and study the runes.",
  ]) {
    assert.deepEqual(asked(line), ["tobin>tobin"], line);
  }
  for (const line of [
    "I cast Guidance on Pip.",
    "Before Pip tries the lock, I touch their shoulder and give them Guidance.",
    "Guidance on Pip!",
    "I cast Guidance on them before the lock is tried.",
  ]) {
    assert.deepEqual(asked(line, { checking: ["pip"] }), ["tobin>pip"], line);
  }
});

await test("The plain word, a question, a condition, a refusal and a casting that is over are left to the storyteller.", () => {
  for (const line of [
    "I pray to the dawn for guidance and search the altar.",
    "I ask the priest for some guidance about the lock.",
    "Can I cast Guidance on myself first?",
    "I could cast Guidance, but I just search the desk.",
    "I don't cast Guidance. I search the desk.",
    "If the lock looks hard I cast Guidance.",
    "With Guidance still on me, I search the desk.",
    "I search the desk with Guidance from Wren.",
    '"Guidance is what the young need," I say, and search the desk.',
    "I search the desk.",
  ]) {
    assert.deepEqual(asked(line), [], line);
  }
});

await test("Only the one who casts is read for: another player's hero is never made to, a companion is when a player asks them by name.", () => {
  assert.deepEqual(asked("Tobin, cast Guidance on me! I pick the lock.", { by: "pip", checking: ["pip"] }), []);
  for (const line of ["Tobin, cast Guidance on me! I pick the lock.", "I ask Tobin to cast Guidance on me and pick the lock.", "Tobin casts Guidance on me as I pick the lock."]) {
    assert.deepEqual(asked(line, { by: "pip", checking: ["pip"], ai: true }), ["tobin>pip"], line);
  }
  assert.deepEqual(asked("Tobin, can you cast Guidance on me?", { by: "pip", checking: ["pip"], ai: true }), []);
});

await test("Nobody who rolls here, or two who might be meant, gets no cast.", () => {
  assert.deepEqual(asked("I cast Guidance on Pip.", { checking: ["tobin"] }), []);
  assert.deepEqual(asked("I cast Guidance on Pip or Wren, whoever goes first.", { checking: ["pip", "wren"] }), []);
});

await test("A table in another language is read by its own words for casting.", () => {
  assert.deepEqual(asked("Je lance Assistance sur Pip.", { checking: ["pip"], names: ["Assistance"], language: "french" }), ["tobin>pip"]);
  assert.deepEqual(asked("Ich wirke Guidance auf mich und durchsuche den Tisch.", { language: "german" }), ["tobin>tobin"]);
  assert.deepEqual(asked("Ich wirke Guidance nicht und durchsuche den Tisch.", { language: "german" }), []);
  assert.deepEqual(asked("J'offre mon assistance au capitaine.", { names: ["Assistance"], language: "french" }), []);
});

await test("A cast sent after its target's check goes in front of it, unless a later check of theirs follows.", () => {
  const check = (...rolls) => ({ rolls });
  const cast = { cast: { casterId: "tobin", spell: "Guidance", targetIds: ["pip"] } };
  assert.equal(castMovesTo([{}, check("pip"), cast], 2), 1);
  assert.equal(castMovesTo([check("pip"), cast, check("pip")], 1), null);
  assert.equal(castMovesTo([check("tobin"), cast], 1), null);
  assert.equal(castMovesTo([cast, check("pip")], 0), null);
});

finish();
