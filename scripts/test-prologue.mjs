// The prologue read before the first scene (src/lib/dm/prologue-logic.ts):
// what it is asked for, what it is told, and how its reply is read. Begin
// itself is played in test-begin-first-turn.mjs.
import assert from "node:assert/strict";
import { PROLOGUE_PROMPT_START, prologueRequest, prologueSystem, prologueWords, readPrologue } from "../src/lib/dm/prologue-logic.ts";

const hero = (over = {}) => ({ who: "Pella (she/her)", calling: "level 1 halfling rogue, background criminal", companion: false, appearance: "", manner: "", backstory: "", deeds: [], ...over });
const facts = (over = {}) => ({ world: ["High fantasy."], premise: "The harvest rots.", scene: "The market square at dusk.", place: "Market Square, Cradlemoor", when: "evening, autumn", heroes: [hero()], together: "", ...over });

// The fake narrator of the other suites answers by how the prompt starts.
assert.ok(prologueSystem(2, 2).startsWith(PROLOGUE_PROMPT_START));
// Longer for more heroes, and never a lecture.
assert.ok(prologueWords(1) < prologueWords(4));
assert.equal(prologueWords(12), prologueWords(6));
// One player is spoken to even with a companion along; several are told of.
assert.match(prologueSystem(2, 1), /told to them as "you"[^\n]*told of by name/);
assert.match(prologueSystem(3, 3), /by name and in the third person/);

const asked = prologueRequest(facts({ heroes: [hero({ backstory: "Owes\n forty gold.", deeds: ["Broke the Salt Gate."] }), hero({ who: "Moss (they/them)", companion: true })], together: "Cousins." }));
assert.match(asked, /backstory: Owes forty gold\.; known for: Broke the Salt Gate\./);
assert.match(asked, /Moss \(they\/them\):[^\n]*travels with them as a companion/);
assert.match(asked, /The place: Market Square, Cradlemoor\nThe time: evening, autumn/);
assert.match(asked, /Why they are together, as the table wrote it:\nCousins\./);
assert.doesNotMatch(prologueRequest(facts()), /Why they are together|backstory:|known for:/, "what nobody wrote is not asked about");

const body = "The valleys were green by midsummer once. Now the granaries smell of weevil, and every merchant swears by the same paste. ".repeat(3).trim();
const more = "Pella is small and quick with her hands, and nobody in the square can say where she slept last night.";
const whole = `${body}\n\n${more}`;
assert.equal(readPrologue(whole), whole);
assert.equal(readPrologue(`# The Last Harvest\n\n${whole}`), whole, "a heading");
assert.equal(readPrologue(`**The Last Harvest**\n${whole}`), whole, "a title in bold");
assert.equal(readPrologue(`Prologue:\n\n${whole}\n\n---`), whole, "a label and a rule");
assert.equal(readPrologue(`${whole} What do you do?`), whole, "the first scene asks, not the prologue");
assert.equal(readPrologue(`${whole} The road bends and the`), whole, "a sentence the cap cut in two");
assert.equal(readPrologue(`${whole}\n\n"Nobody goes up twice," they say.`), `${whole}\n\n"Nobody goes up twice," they say.`);
assert.equal(readPrologue("I cannot help with that."), "", "a refusal is no prologue");
assert.equal(readPrologue(""), "");
const han = "山谷里的人靠麦子和盐过日子，天黑以后没有人过桥。今年的谷仓有一股霉味，商人们都说只有塔里的药膏能救收成。".repeat(3);
assert.equal(readPrologue(han), han, "Chinese has no spaces to count words by");

console.log("test-prologue: all checks passed");
