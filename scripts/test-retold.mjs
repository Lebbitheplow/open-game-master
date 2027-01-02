// A paragraph told again in another tense, and the players' own lines quoted
// back (src/lib/dm/retold-logic.ts).
// The passages are a narrator's own, from a four-hero campaign played start
// to end on a local model (2026-12-26).
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);
const { echoedLines, stemsOf, withoutEchoedLines, withoutRetoldParagraphs, withoutScenesToldTwice } = await import("../src/lib/dm/retold-logic.ts");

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

// Full arc run 2026-12-28: what a cut line left standing.
check("a line goes with what only led into it, and never leaves a sentence with nobody in it", () => {
  const counts = `Isk's voice carries over the ranks in the hard wind: "I counted four stones behind us. Now I count three." He keeps counting, and keeps saying it. The column hears it, and the pack-beasts hear it, and the silence after it is worse than any alarm.`;
  assert.equal(
    withoutEchoedLines([counts], [`"I counted four stones behind us. Now I count three." I call it out loud to the whole column, and I keep counting. "Three. Who else sees three?"`])[0],
    "Isk's voice carries over the ranks in the hard wind. He keeps counting, and keeps saying it. The column hears it, and the pack-beasts hear it, and the silence after it is worse than any alarm.",
  );
  const tag = `Ode turns the supply tag over once more in the channel-light and reads the date aloud again, and her voice is quieter than it was in the depot — "Supply for the re-cut, three days before the Third went dark. So the Compact knew. I'm billing somebody for that." She does not say who, and she does not have to: the tag names the work.`;
  assert.equal(
    withoutEchoedLines([tag], [`"Supply for the re-cut, three days before the Third went dark. So the Compact knew. I'm billing somebody for that."`])[0],
    "Ode turns the supply tag over once more in the channel-light and reads the date aloud again, and her voice is quieter than it was in the depot. She does not say who, and she does not have to: the tag names the work.",
  );
});

const QUILL = `"Then we take her home to her orchard, and after that Quill wants to show me the tenth step. She says there always was one."`;
check("the sentence that only says who speaks goes with the line (Isk says the quiet part plainly.)", () => {
  const reply = `The keeper wraps the jar in cloth and will not take a coin for it. Outside the light is going off the steps, one by one, and the bell on the ninth gives its evening note.\n\nIsk says the quiet part plainly. "Then we take her home to her orchard. And after that, Quill wants to show me the tenth step. She says there always was one."`;
  assert.deepEqual(withoutEchoedLines([reply], [QUILL]), ["The keeper wraps the jar in cloth and will not take a coin for it. Outside the light is going off the steps, one by one, and the bell on the ninth gives its evening note."]);
});

check("both halves of a line its tag splits go together", () => {
  const post = `"I am here. If you have been writing my name for a year, you can say it to my face."`;
  const reply = `The mirrors turn, one after another, until every one of them holds him.\n\n"You have been writing my name for a year," Sarnivax said. "Say it to my face."`;
  assert.deepEqual(withoutEchoedLines([reply], [post]), ["The mirrors turn, one after another, until every one of them holds him."]);
});

check("a line the story leans on stays: nobody else is named", () => {
  const reply = `The fog parts for a breath.\n\n"I counted four stones behind us. Now I count three." He keeps counting, and the column hears it.`;
  assert.deepEqual(withoutEchoedLines([reply], [`"I counted four stones behind us. Now I count three."`]), [reply]);
});

// Full epic run 2027-01-01, C8: the table read "her voice carries to the cabin when."
check("the sentence that led into a player's line does not stop on a hanging word", () => {
  const line = "Vesper, take the agent's coat and the cabin; we're gone inside ten minutes.";
  const reply = `She binds the two breathing ones hand and foot with her hempen rope, tight enough that no man slips it, and her voice carries to the cabin when she says, "${line}"\n\nVesper goes through the coat, and the agent's purse is light.`;
  assert.deepEqual(withoutEchoedLines([reply], [line]), ["She binds the two breathing ones hand and foot with her hempen rope, tight enough that no man slips it, and her voice carries to the cabin.\n\nVesper goes through the coat, and the agent's purse is light."]);
});

// Issue 1684: the arrival told beside the move, and told again in other words
// by the call that read the move's result.
const ARRIVES = "The last light stretches along the ridge, and by the time the path tops out the fog has burned off the slope entirely. Pip and Vesh drop flat behind a line of bent pines, and the quarry camp lies below them in a shallow clearing \u2014 a dozen men, a watchtower of poles and canvas, crates stacked under oilcloth, and a cook fire throwing long shadows across the grass.\n\nVesh watches from the same cover, her voice low. \"Two guards on the ridge path, a third by the crates. That one's the rider.\"\n\nThe guards' backs are partly turned as the light fails, and the rider stands alone near the tower.";
const ARRIVES_AGAIN = "Pip and Vesh crouch behind the bent pines, and the quarry camp below is close enough to hear the men talking. The fog has burned off the ridge entirely, and the last light lies flat across the clearing: the watchtower at the edge, the crates under oilcloth, the cook fire throwing long shadows, and a dozen men gathered around it.\n\nVesh speaks from the same cover, her voice barely a whisper. \"Two guards on the ridge path, one by the crates. That one's the rider.\"\n\nThe rider stands alone. The guards' backs are partly turned as the light fails.";

check("a scene two calls of one turn both told is told once, by the later call", () => {
  assert.deepEqual(withoutScenesToldTwice([ARRIVES, ARRIVES_AGAIN]), [ARRIVES_AGAIN]);
  const own = "Behind them the mule has slipped its halter and wandered down toward the stream, where somebody's washing hangs forgotten between two alders and a child's wooden boat turns slowly in the shallows.";
  assert.deepEqual(withoutScenesToldTwice([`${own}\n\n${ARRIVES}`, ARRIVES_AGAIN]), [own, ARRIVES_AGAIN], "what the later call never told is kept");
  const key = "Osric slides the iron key across to Pip and tells him to burn the letter.";
  assert.deepEqual(withoutScenesToldTwice([`${key}\n\n${ARRIVES}`, ARRIVES_AGAIN]), [key, ARRIVES_AGAIN], "a line the later call never told is kept too");
});

check("two calls that tell a scene on are both kept", () => {
  const next = "The rider never hears him. Pip comes up through the bracken with the rope looped over one shoulder, waits for the wind to lift the canvas, and has a hand over the man's mouth before the lantern stops swinging. Down by the fire somebody laughs at a throw of the dice. The satchel is heavier than it looks, sealed twice in black wax, and the strap comes away in his fingers without a sound while the tower above them creaks.";
  assert.deepEqual(withoutScenesToldTwice([ARRIVES, next]), [ARRIVES, next]);
  assert.deepEqual(withoutScenesToldTwice(["Pip lifts the latch.", "Pip lifts the latch again."]), ["Pip lifts the latch.", "Pip lifts the latch again."], "a line or two is no scene");
});

console.log(`retold: ${passed} tests passed`);
