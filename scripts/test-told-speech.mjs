// A speech the table already heard, set into a new paragraph, is not told
// again (src/lib/dm/told-speech-logic.ts). The passages are the full epic
// run's of 2027-01-01 (#44). Pure logic, plain Node.
import assert from "node:assert/strict";
import { withoutSpeechesToldTwice } from "../src/lib/dm/told-speech-logic.ts";

let passed = 0;
function check(name, run) {
  run();
  passed += 1;
  console.log(`  ok  ${name}`);
}
const told = (text, earlier, asked = []) => withoutSpeechesToldTwice([text], [earlier].flat(), asked).join("\n\n");

const BELLS = "The answer comes out of Aldous one word at a time. \"No. I never saw her name. I don't ship what I don't sign for.\" Then, quieter, almost to himself: \"But I'll tell you what I never said to a clerk, because you asked before anyone else did. Those crates the grey coats loaded at the weighbridge \u2014 the ones that went down to the water \u2014 I heard them off the deck of the Grey Passage before it left. There was no wind, and I still heard them ring.\" He looks at Vesper squarely for the first time. \"Twelve little bells. They are on that ship, and whatever Teague wants them for, it is not the tide.\"";
const BREN = "Bren answers Vesper's tea and her question together. \"There's a fisher's wife there keeps the tide-bell schedule,\" he says. He wipes the rail again for no reason at all. \"Strokes? No \u2014 those numbers you read, they don't read to me like strokes. But I'll tell you what I never said to a clerk, because you asked before anyone else did. Those crates the grey coats loaded at the weighbridge, the ones that went down to the water \u2014 I heard them off the deck of the Grey Passage before it left. There was no wind, and I still heard them ring. Twelve little bells.\" He looks at Vesper squarely. \"They are on that ship, and whatever Teague wants them for, it is not the tide.\"\n\nThe quay comes up out of the rain as a line of moored boats and a low stone wall, and the outer moorings lie beyond it.";

check("one man's confession does not come back from another mouth", () => {
  assert.equal(
    told(BREN, BELLS),
    "Bren answers Vesper's tea and her question together. \"There's a fisher's wife there keeps the tide-bell schedule,\" he says. He wipes the rail again for no reason at all. \"Strokes? No \u2014 those numbers you read, they don't read to me like strokes.\" He looks at Vesper squarely.\n\nThe quay comes up out of the rain as a line of moored boats and a low stone wall, and the outer moorings lie beyond it.",
  );
});

check("the same account of the same man is given once, and what is new in it stays", () => {
  const first = "He holds the blackened key out, flat on his palm. \"Teague's,\" he says, low and flat. \"The harbourmaster. Two of us came up through the channel to see what was sealed. We didn't break anything in \u2014 the lock was already snapped. Brand's men did that.\"";
  const second = "The key-bearer's scimitar goes down before anyone can blink. He speaks flat and quick: \"Teague's. The harbourmaster sent us up through the channel to see what was sealed. We didn't break anything in \u2014 the lock was already snapped. Brand's men did that.\"\n\nThe basin is quiet.";
  assert.equal(told(second, first), "The key-bearer's scimitar goes down before anyone can blink. He speaks flat and quick: \"Teague's. The harbourmaster sent us up through the channel to see what was sealed.\"\n\nThe basin is quiet.");
});

check("a speech that is wholly old goes with its marks", () => {
  const first = "\"I agree. But that page is not his to take, and it is not yours.\" Her hand is still on the sea-rope at her waist. \"So: the page stays where it is for now. Ask me who pays, and I will tell you. Take it by force, and you take it from the island, not from Teague.\"";
  const second = "\"Teague pays,\" Muriella says, plain as a ledger. \"I do not know his buyer's name.\" Her hand is still on the sea-rope at her waist. \"So: the page stays where it is for now. Ask me who pays, and I will tell you. Take it by force, and you take it from the island, not from Teague.\"\n\nFen's hand stays in the water.";
  assert.equal(told(second, first), "\"Teague pays,\" Muriella says, plain as a ledger. \"I do not know his buyer's name.\" Her hand is still on the sea-rope at her waist.\n\nFen's hand stays in the water.");
});

const ASKS = "Wendel Ash taps his worn pencil once against his slate and asks, in the voice that settles things, whether the shelf's plates show a spring that runs to the sea without touching it, and whether any clerk ever wrote down whose water that was.";

check("a question put in the telling's own words is put once", () => {
  const scrape = "Hedda's piton scrapes the copper-green crust into the tinderbox's pan and she keeps the lid shut on it, no fingers, and says nothing about the scrape until they are back on the stair.";
  assert.equal(told(`${scrape} ${ASKS}`, `A phrase is cut there in the old hand. ${ASKS}`), scrape);
});

check("a last line that only says again what stands above it goes", () => {
  const scene = "Jory rows to his own beat with the pages dry inside his shirt. Two hours in, and the coast opens into long white water with no headland in front of it yet.\n\nThe row is good work and the hours go quietly.";
  assert.equal(told(`${scene}\n\nTwo hours in, and the row is good work.`, "The quay is cold."), scene);
  const on = `${scene}\n\nTwo hours in, and the first gull turns back.`;
  assert.equal(told(on, "The quay is cold."), on);
});

check("what a story says twice on purpose stays", () => {
  for (const [now, before, asked] of [
    // Asked for again.
    [BREN, BELLS, ["Bren, say that again, slowly?"]],
    [BREN, BELLS, ["Bren, sag das noch einmal."]],
    // A letter or a verse that is a paragraph of its own.
    ["Jory holds the page to the light.\n\n\"Asked of the water, and the water went where it was told, and nobody came back to ask.\"", "On the wall stands: \"Asked of the water, and the water went where it was told, and nobody came back to ask.\""],
    // A short line, a name called, a cry.
    ["Hedda turns on the stair. \"Down! Everybody down, and stay down!\" The bolt goes over them.", "\"Down! Everybody down, and stay down!\" she had shouted on the quay."],
    // A question to the players.
    ["The guard has not moved. \"Who sent you up this stair at this hour of the night?\"", "\"Who sent you up this stair at this hour of the night?\" asks the guard."],
    // A blow like the one before it.
    ["Avery's scimitar bites deep into the goblin's side, and it staggers back against the cart. It does not fall.", "Avery's scimitar bites deep into the goblin's side, and it staggers back against the cart."],
    // Other words for a like thing.
    ["\"The harbourmaster signs the freight, and he signs the passes too, if the coin is good.\" She shrugs at the rain.", "\"The harbourmaster signs nothing for free, and the freight least of all, whatever the coin.\""],
  ]) {
    assert.equal(told(now, before, asked), now);
  }
});

check("a turn that is nothing but the old speech is left for the checks that send it back", () => {
  const only = "\"But I'll tell you what I never said to a clerk, because you asked before anyone else did.\" He nods.";
  assert.equal(told(only, BELLS), only);
});

console.log(`told speech: ${passed} tests passed`);
