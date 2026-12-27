// A paragraph told again in another tense, the players' own lines quoted
// back, and a hero given words nobody typed (src/lib/dm/retold-logic.ts).
// The passages are a narrator's own, from a four-hero campaign played start
// to end on a local model (2026-12-26).
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);
const { echoedLines, inventedLine, stemsOf, withoutEchoedLines, withoutRetoldParagraphs } = await import("../src/lib/dm/retold-logic.ts");

let passed = 0;
const check = (name, fn) => {
  fn();
  passed += 1;
};

const SLAMS_NOW = "The Tidefather's fists come down on Grusha twice — the black water strikes like a pile-driver, and even her rage only softens it enough to keep her standing, though the blow drives her back a step in the rising water. Blood runs from a split across her brow.";
const SLAMS_AGAIN = "The Tidefather's fists came down on Grusha twice — the black water struck like a pile-driver, and even her rage only softened it enough to keep her standing, though the blows drove her back a step and blood ran from a split across her brow. She is on her feet, but she is bleeding.";

check("a paragraph told again in the past tense, two sentences run into one, goes", () => {
  const earlier = [`${SLAMS_NOW}\n\nVesh's spear finds the thing's flank — a thin line of light where the black water parts, and it barely registers.\n\nTobin's turn. What does he do?`];
  const reply = `${SLAMS_AGAIN}\n\nVesh stepped back from the altar, spear lowered, not striking — she is watching the rite, not fighting it, and the hammer of light still hovers at the Tidefather's flank while the water climbs the pilasters.`;
  const kept = withoutRetoldParagraphs([reply], earlier);
  assert.equal(kept.length, 1);
  assert.ok(!kept[0].includes("pile-driver"), kept[0]);
  assert.ok(kept[0].startsWith("Vesh stepped back from the altar"), kept[0]);
});

check("a new blow told in some of the last one's words stays", () => {
  const earlier = ["Pip draws the bow and looses at the place where the light goes in and does not come out — and the shaft goes wide. It cuts the dark water a hand's breadth past the thing's mass, and the Undertow folds away from the arrow like smoke from a struck match, the black water closing over the miss without a sound. The shadow is turned, wounded and slow, and it has not yet chosen which of them to answer."];
  const reply = "Vesh's spear — the one the party has not let her draw — strikes down at the Undertow's mass as it rises, and the shaft goes wide. It cuts the black water a hand's breadth past the shadow and the water closes over the miss without a sound. The thing is turned, wounded, and slow, but it is not where the spear landed.\n\nGrusha's rage has not banked, and the stair is hers to hold.";
  assert.deepEqual(withoutRetoldParagraphs([reply], earlier), [reply]);
});

check("a short line, a question to the table and a reply that is only the repeat are left", () => {
  const earlier = [SLAMS_NOW];
  assert.deepEqual(withoutRetoldParagraphs([SLAMS_AGAIN], earlier), [SLAMS_AGAIN], "the turn is never emptied");
  const asked = "The bell has not tolled in the hour of their rest, and the breathing on the far side of the gate arch has stopped. Who goes first?";
  assert.deepEqual(withoutRetoldParagraphs([`${asked}\n\nPip counts the taps again and shakes his head at the door.`], [asked]), [`${asked}\n\nPip counts the taps again and shakes his head at the door.`]);
  assert.ok(stemsOf("softens softened strikes blows").join(" ") === "soften soften strik blow");
});

const POSTS = [
  "Tobin stops her mid-sentence, eyes shut. \"Osseth was no fool. What words did the man actually use?\"",
  "Grusha sits with her back to the door, wrapping her ribs. \"And who goes under if we get it wrong?\"",
  "\"We go in tied, or we don't go.\" Pip passes the rope round.",
  "Grusha shouts \"Orsk!\" across the water.",
];
const ECHOING =
  "Ilvane's reading stumbles. The passages that matter to the rite are ruined: water-bleached, the ink run to grey clouds, whole lines lost.\n\nTobin catches it too. He stops her mid-sentence, eyes shut. \"Osseth was no fool. What words did the man actually use?\" The scripture in the journal is Maerin's, not Osseth's — her hand, her grief, her conviction.\n\nGrusha sits with her back to the door, wrapping her ribs. \"And who goes under if we get it wrong?\" The journal has not answered that yet.";

check("a player's own line quoted back inside the reply goes, and the story around it stays", () => {
  assert.deepEqual(echoedLines(ECHOING, POSTS), ["Osseth was no fool. What words did the man actually use?", "And who goes under if we get it wrong?"]);
  const [kept] = withoutEchoedLines([ECHOING], POSTS);
  assert.ok(!kept.includes("Osseth was no fool") && !kept.includes("who goes under"), kept);
  assert.ok(kept.includes("He stops her mid-sentence, eyes shut. The scripture in the journal is Maerin's"), kept);
  assert.ok(kept.includes("wrapping her ribs. The journal has not answered that yet."), kept);
});

check("a line with its speech tag goes with the tag", () => {
  const reply = "The rope goes round waists one after another. \"We go in tied, or we don't go,\" Pip says, and nobody argues. The tide-relic hangs from his open hand over the black water, and it does not dangle.";
  const [kept] = withoutEchoedLines([reply], POSTS);
  assert.equal(kept, "The rope goes round waists one after another. The tide-relic hangs from his open hand over the black water, and it does not dangle.");
});

check("a cry taken up, a line retold in other words and somebody else's line are the story's", () => {
  for (const reply of [
    "Grusha's call goes out across the water — \"Orsk!\" — and the bell chamber takes it and gives nothing back.",
    "Tobin wants the man's own words, and says so: \"What did Osseth actually say?\" The journal does not hold them.",
    "Vesh does not look up. \"Osseth was no fool,\" she agrees, \"and neither was Maerin.\"",
  ]) {
    assert.deepEqual(withoutEchoedLines([reply], POSTS), [reply], reply);
  }
});

check("a line most of whose words are the player's own is theirs; one nobody typed is invented; a cry is anybody's", () => {
  const pip = ["Pip keeps his voice small through the crack. Who's there, he wants to know, and whether it has a name.", "Pip wedges the spikes under the door and watches it."];
  assert.equal(inventedLine("That thing knew what we finished. What was it waiting for, exactly?", pip), true);
  assert.equal(inventedLine("Whatever it was — it didn't break in and it didn't give up. It just... left.", pip), true);
  assert.equal(inventedLine("Who's there? If you have a name, say it.", pip), false, "their own words, set in quotation marks");
  assert.equal(inventedLine("It's gone.", pip), false, "a cry of a few words");
  assert.equal(inventedLine("—bound by the hand of Osseth the Unbending, and the bell that rings in his name, and the water that knows no light.", []), true, "a player who wrote nothing this beat");
});

console.log(`retold: ${passed} tests passed`);
