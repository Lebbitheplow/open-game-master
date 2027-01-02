// A card that rides with a typed message (discussion 1762): the line's words
// are the player's and the card's sentence is the intent's own. Every reader
// of "what the player wrote" asks src/lib/dm/typed-words-logic.ts, so these
// cases hold the one answer. Pure: no database, no server.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { cardAlone, isAttachedCard, typedWordsOf, cardSentenceOf, attachedCardProblem, amountOverPool } = await import("../src/lib/dm/typed-words-logic.ts");
const { queuedIntents } = await import("../src/lib/dm/intent-queue.ts");
const { messageIntentSchema, parseMessageIntent, describeIntent, directCardCall } = await import("../src/lib/dm/intent-logic.ts");
const { isStoryText } = await import("../src/lib/story-language-logic.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

const guidance = { card: "spell", spell: "Guidance", slotLevel: null, targetId: "s2", targetName: "Bram", targetKind: "ally" };
const attached = { ...guidance, attached: "I cast Guidance on Bram." };

test("a typed line's words are its content", () => {
  assert.equal(typedWordsOf({ content: "I search the desk." }), "I search the desk.");
  assert.equal(typedWordsOf({ content: "I search the desk.", intent: null }), "I search the desk.");
  assert.equal(cardSentenceOf({ content: "I search the desk." }), null);
});

test("a card played alone has no typed words: its content is the Hand's sentence", () => {
  const line = { content: "I cast Guidance on Bram.", intent: guidance };
  assert.equal(typedWordsOf(line), null);
  assert.equal(cardSentenceOf(line), "I cast Guidance on Bram.");
  assert.equal(cardAlone(line.intent), guidance);
  assert.equal(isAttachedCard(line.intent), false);
});

test("a card attached to a message leaves the words the player's and keeps its own sentence", () => {
  const line = { content: "I search the desk.", intent: attached };
  assert.equal(typedWordsOf(line), "I search the desk.");
  assert.equal(cardSentenceOf(line), "I cast Guidance on Bram.");
  assert.equal(cardAlone(line.intent), null);
  assert.equal(isAttachedCard(line.intent), true);
});

test("a reaction typed in words and a line said out of turn keep the answer they had", () => {
  // Both carry an intent and no card's sentence of their own: readers that
  // skipped them before still do.
  assert.equal(typedWordsOf({ content: "I raise my shield!", intent: { card: "reaction" } }), null);
  assert.equal(typedWordsOf({ content: "\"Behind you!\"", intent: { card: "reaction", aside: true } }), null);
});

test("the stored intent keeps the attached sentence and the amount, and drops an empty or oversized one", () => {
  assert.equal(parseMessageIntent(attached)?.attached, "I cast Guidance on Bram.");
  assert.equal(parseMessageIntent({ card: "feature", resourceId: "lay_on_hands", amount: 7 })?.amount, 7);
  assert.equal(messageIntentSchema.safeParse({ ...guidance, attached: "" }).success, false);
  assert.equal(messageIntentSchema.safeParse({ ...guidance, attached: "x".repeat(401) }).success, false);
  assert.equal(messageIntentSchema.safeParse({ card: "feature", resourceId: "lay_on_hands", amount: 0 }).success, false);
});

test("a card that asks for a number sends it as the spend's amount", () => {
  const call = directCardCall({ card: "feature", resourceId: "lay_on_hands", amount: 7, targetId: "s2", targetKind: "ally" }, "s1", { inFight: false });
  assert.deepEqual(call, { name: "use_resource", args: { characterId: "s1", resource: "lay_on_hands", targetCharacterId: "s2", amount: 7 } });
  // A card with no number sends none, as before.
  const plain = directCardCall({ card: "feature", resourceId: "second_wind" }, "s1", { inFight: false });
  assert.equal("amount" in plain.args, false);
});

test("the model is told the words beside an attached card are a deed of their own", () => {
  const resolved = describeIntent(attached, "s1", { resolved: true });
  assert.match(resolved, /The engine has resolved it/);
  assert.match(resolved, /typed beside the card/);
  // A card given back takes nothing from the words.
  const returned = describeIntent(attached, "s1", { returned: true });
  assert.match(returned, /did not happen/);
  assert.match(returned, /words above still stand/);
  // A card played alone reads as it always did.
  assert.doesNotMatch(describeIntent(guidance, "s1", { resolved: true }), /typed beside the card/);
});

test("the words beside an attached card are story text a reader may have translated", () => {
  assert.equal(isStoryText({ authorType: "player", content: "I search the desk.", intent: attached }), true);
  assert.equal(isStoryText({ authorType: "player", content: "I cast Guidance on Bram.", intent: guidance }), false);
});

test("a card rides only with an action, outside a fight, and only when it helps", () => {
  const at = { kind: "do", inFight: false };
  assert.equal(attachedCardProblem(attached, at), null);
  assert.equal(attachedCardProblem(guidance, { kind: "say", inFight: true }), null, "a card played alone is not this gate's to judge");
  assert.equal(attachedCardProblem(attached, { kind: "say", inFight: false }), "kind");
  assert.equal(attachedCardProblem(attached, { kind: "ooc", inFight: false }), "kind");
  assert.equal(attachedCardProblem({ card: "reaction", attached: "I cast Shield." }, at), "reaction");
  assert.equal(attachedCardProblem(attached, { kind: "do", inFight: true }), "fight");
  assert.equal(attachedCardProblem({ card: "attack", attached: "I attack." }, at), "unhelpful");
  assert.equal(attachedCardProblem({ card: "rider", attached: "I smite." }, at), "unhelpful");
  assert.equal(attachedCardProblem({ card: "spell", targetKind: "enemy", attached: "I cast." }, at), "unhelpful");
  assert.equal(attachedCardProblem({ card: "spell", atX: 3, attached: "I cast." }, at), "unhelpful");
  assert.equal(attachedCardProblem({ card: "spell", towardX: 0, attached: "I cast." }, at), "unhelpful");
});

test("a number past what the pool has left is caught with what is left", () => {
  assert.deepEqual(amountOverPool({ amount: 9 }, { max: 25, used: 21 }), { left: 4, asked: 9 });
  assert.equal(amountOverPool({ amount: 4 }, { max: 25, used: 21 }), null);
  assert.equal(amountOverPool({}, { max: 25, used: 21 }), null, "a card with no number");
  assert.equal(amountOverPool({ amount: 4 }, null), null, "no pool under that name: the tool has the last word");
  assert.deepEqual(amountOverPool({ amount: 1 }, { max: 5, used: 9 }), { left: 0, asked: 1 });
});

test("the words beside a resolved card still wait for the GM; a card resolved alone is answered", () => {
  const line = (id, seq, intent, cardResolvedAt) => ({ id, seq, authorType: "player", userId: "u1", characterId: "s1", content: "x", intent, ...(cardResolvedAt ? { cardResolvedAt } : {}) });
  const rows = queuedIntents([line("alone", 1, guidance, "2027-01-01"), line("beside", 2, attached, "2027-01-01"), line("waiting", 3, guidance)], []).map((row) => row.messageId);
  assert.deepEqual(rows, ["beside", "waiting"]);
});

console.log(`test-typed-words: ${passed} passed`);
