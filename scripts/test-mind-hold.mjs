// What a spell leaves on a mind (src/lib/dm/mind-hold-logic.ts): each spell its
// own SRD 5.1 text, the attitude laid over the person's own and never written
// into it, and the words the roster says it in.
import assert from "node:assert/strict";
import {
  attitudeUnder,
  beyondWords,
  charmFor,
  colder,
  endedLine,
  laidLine,
  leftWords,
  mindConditions,
  mindRuleFor,
  mindWords,
  parseMindHolds,
  parseMindKnown,
  withMindHold,
} from "../src/lib/dm/mind-hold-logic.ts";
import { isDefaultNpcState, parseNpcState } from "../src/lib/dm/npc-state-logic.ts";

const hold = (over = {}) => ({ by: "Fen Oakapple", byId: "fen", spell: "Charm Person", kind: "friend", until: 60, laid: "2027-01-01T10:00:00.000Z", charms: true, harmEnds: true, knows: true, slotLevel: 1, ...over });

// ---- each spell its own text ----
assert.deepEqual(mindRuleFor("Charm Person"), { kind: "friend", charms: true, harmEnds: true, knows: true });
assert.equal(mindRuleFor("animal friendship").knows, undefined, "Animal Friendship's text says nothing of knowing");
assert.equal(mindRuleFor("Calm Emotions").charms, undefined, "a calmed man is nobody's friend");
assert.equal(mindRuleFor("Dominate Person").harmEnds, undefined, "harm gives the dominated a new save, not their freedom");
assert.equal(mindRuleFor("Suggestion").charms, undefined);
assert.equal(mindRuleFor("Awaken").willing, true);
assert.equal(mindRuleFor("Fireball"), null);
assert.deepEqual(mindRuleFor("Everybody's Friend", { condition: "charmed" }), { kind: "charmed", charms: true });
assert.deepEqual(mindRuleFor("Dreadful Song", { condition: "charmed", endsOnDamage: true }), { kind: "charmed", charms: true, harmEnds: true });

// ---- whose friend they are ----
assert.equal(attitudeUnder("hostile", [hold()], "fen"), "friendly");
assert.equal(attitudeUnder("hostile", [hold()], "hedda"), "hostile", "the charm is the caster's and nobody else's");
assert.equal(attitudeUnder("hostile", [hold({ spell: "Calm Emotions", kind: "indifferent" })], "hedda"), "indifferent");
assert.equal(attitudeUnder("friendly", [hold({ kind: "indifferent" })], "hedda"), "friendly");
assert.equal(attitudeUnder("indifferent", [hold({ kind: "charmed" })], "fen"), "indifferent", "charmed alone makes no friend of them");
assert.equal(charmFor([hold()], "fen").spell, "Charm Person");
assert.equal(charmFor([hold()], "hedda"), null);
assert.equal(beyondWords([hold()]), null);
assert.equal(beyondWords([hold({ kind: "asleep" })]).kind, "asleep");
assert.deepEqual(["friendly", "indifferent", "hostile"].map(colder), ["indifferent", "hostile", "hostile"]);

// ---- one casting after another ----
assert.equal(withMindHold([hold()], hold({ until: 200 })).length, 1);
assert.equal(withMindHold([hold()], hold({ byId: "vesper" })).length, 2);

// ---- what is read back ----
assert.deepEqual(parseMindHolds([hold(), { by: "x" }, "junk", null, hold({ kind: "nonsense" })]), [hold()]);
assert.deepEqual(parseMindHolds("no"), []);
assert.equal(parseMindKnown({ by: "Fen Oakapple" }), null);
const state = parseNpcState(JSON.stringify({ minds: [hold()], known: { by: "Fen Oakapple", spell: "Charm Person" } }));
assert.deepEqual(state.minds, [hold()]);
assert.equal(isDefaultNpcState(state), false);
assert.equal(isDefaultNpcState(parseNpcState("{}")), true);

// ---- the words ----
assert.equal(leftWords(60, 0), "60 minutes left");
assert.equal(leftWords(1, 0), "1 minute left");
assert.equal(leftWords(8 * 60, 0), "8 hours left");
assert.equal(leftWords(30 * 1440, 0), "30 days left");
assert.equal(leftWords(null, 0), "until it is ended");
assert.match(mindWords(hold(), 15), /^charmed by Fen Oakapple \(Charm Person, 45 minutes left\): takes Fen Oakapple alone for a friendly acquaintance; a secret or a risk still needs social_check$/);
assert.match(mindWords(hold({ kind: "course", spell: "Suggestion", what: "walk home and sleep" }), 0), /to one course: walk home and sleep$/);
assert.match(laidLine("Aldous Peen", hold(), 0), /for 60 minutes, or until the party harms them.*do not write it down with set_npc.*social_check/);
assert.match(endedLine("Aldous Peen", hold(), "hostile"), /knows Fen Oakapple charmed them, and is hostile toward the party/);
assert.doesNotMatch(endedLine("the grey mare", hold({ knows: undefined, spell: "Animal Friendship" }), "indifferent"), /knows/);

// ---- on the board ----
assert.deepEqual(mindConditions(hold({ until: 10 }), 4), { conditions: ["charmed"], rounds: 60 });
assert.deepEqual(mindConditions(hold({ kind: "asleep", charms: undefined, until: 1 }), 0), { conditions: ["unconscious"], rounds: 10 });
assert.deepEqual(mindConditions(hold({ kind: "indifferent", charms: undefined }), 0).conditions, []);

console.log("test-mind-hold: ok");
