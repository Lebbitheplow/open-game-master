// Nobody is in two places (a player's report, 2027-01-02): a hero on a coach
// with a companion, and the same companion in another town beside the other
// hero. What of a reading puts somebody where the record does not have them,
// and what goes back to the storyteller for it.
import assert from "node:assert/strict";
import "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-presence");
const { misplaced, misplacedPrompt, renderAbsent, PRESENT_LINE } = await import("../src/lib/dm/presence-logic.ts");
const { checkClaims, claimKindsFor, readerSystem } = await import("../src/lib/dm/claims-logic.ts");

const BRAM = { id: "pc_bram", name: "Bram", aliases: [], place: "The Docks", kind: "party", minutes: null };
const SELA = { id: "npc_sela", name: "Sela", aliases: [], place: "Greywater", kind: "person", minutes: 480 };
const present = (who, as, quote = `${who.name} leans on the coach door`) => ({ kind: "present", id: who.id, name: who.name, as, quote });

await test("A hero of the other group is in two places whether simply here or walking in; a person of the story may come.", () => {
  assert.deepEqual(misplaced([present(BRAM, "here"), present(SELA, "here")], [BRAM, SELA]).map((entry) => entry.who.name), ["Bram", "Sela"]);
  assert.deepEqual(misplaced([present(BRAM, "comes"), present(SELA, "comes")], [BRAM, SELA]).map((entry) => entry.who.name), ["Bram"]);
  assert.deepEqual(misplaced([present(SELA, "comes"), present(SELA, "here")], [SELA]), [], "one who walks in and then stands there has come");
  assert.deepEqual(misplaced([present(BRAM, "here")], []), [], "nobody is elsewhere");
  assert.deepEqual(misplaced([present(BRAM, "here", "a"), present(BRAM, "here", "b")], [BRAM])[0].quotes, ["a", "b"]);
});

await test("What goes back says where each of them is, and the call that would bring them.", () => {
  const hero = misplacedPrompt({ who: BRAM, quotes: ["Bram leans on the coach door"] }, "The Old Mill");
  assert.match(hero, /^\[System\] Your narration has Bram in this scene \("Bram leans on the coach door"\), but the record has Bram at The Docks, and this scene is at The Old Mill\./);
  assert.match(hero, /call move_party with name "The Old Mill" and characterIds \["Bram"\]/);
  const person = misplacedPrompt({ who: SELA, quotes: ["Sela pours the tea"] }, "The Old Mill");
  assert.match(person, /at Greywater, about 8 hours away by the way the party went/);
  assert.match(person, /call set_npc with name "Sela" and location "The Old Mill"/);
});

await test("The kind is asked only where somebody elsewhere is named, and adds nothing to any other reading.", () => {
  const gate = { guard: true, attacks: false, creatures: false, numbers: false, party: false, rollAsk: false, fightStart: false, unrolled: false, speech: false };
  assert.deepEqual(claimKindsFor({ ...gate, presence: true }), ["present"]);
  assert.deepEqual(claimKindsFor(gate), []);
  const plain = readerSystem(["perception"], true);
  assert.equal(plain.includes('"present"'), false, "a reading with nobody elsewhere carries none of the wording");
  assert.ok(readerSystem(["perception"], true, false, null, false, false, false, [], true).includes(PRESENT_LINE));
  assert.match(renderAbsent([{ ref: "r1", name: "Bram", place: "The Docks" }, { ref: "r2", name: "Sela", place: "" }]), /^\n\nAbsent refs: "r1" for Bram \(at The Docks\), "r2" for Sela\. /);
});

await test("A claim counts only for somebody who is elsewhere, in the narration's own words.", () => {
  const text = 'The coach sways. Bram leans on the coach door. "Bram is at the docks," Mira says.';
  const context = { kinds: ["present"], text, party: new Map(), speakers: new Map(), absent: new Map([["pc_bram", "Bram"]]) };
  const read = (claims) => checkClaims(claims, context);
  const raw = { kind: "present", ref: "pc_bram", as: "here", quote: "Bram leans on the coach door" };
  assert.deepEqual(read([raw]), [{ kind: "present", id: "pc_bram", name: "Bram", as: "here", quote: "Bram leans on the coach door" }]);
  assert.deepEqual(read([{ ...raw, quote: "Bram is at the docks" }]), [], "only spoken of");
  assert.deepEqual(read([{ ...raw, quote: "Bram sits by the fire" }]), [], "words the passage does not hold");
  assert.deepEqual(read([{ ...raw, ref: "pc_mira" }]), [], "nobody the record has elsewhere");
  assert.deepEqual(checkClaims([raw], { ...context, kinds: ["speaker"] }), [], "a kind nobody asked for");
});

finish();
