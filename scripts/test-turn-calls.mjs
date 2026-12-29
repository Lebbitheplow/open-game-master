// Whose move it is comes from the server (src/lib/dm/turn-call-logic.ts): the
// narration's own turn calls are held to the fight's pointer when it is
// stored. The sentences are the narrator's own, from a four-hero campaign
// played start to end on a local model (2026-12-26).
import assert from "node:assert/strict";
import { turnCalledFor, withoutTurnsAfterFight, withoutWrongTurnCalls } from "../src/lib/dm/turn-call-logic.ts";

let passed = 0;
const check = (name, fn) => {
  fn();
  passed += 1;
};

const NAMES = ["Vesh", "Grusha Ashtusk", "Pip Tansy", "Tobin Brackenhelm", "Ilvane Merrow", "The Wardenless", "Drowned Sailor 1"];
const tidy = (text, holder, language = "english") => withoutWrongTurnCalls(text, { names: NAMES, holder, language });

check("a call for the wrong hero goes, with its bold marks, and the question after it stays", () => {
  const told = "The three drowned sailors halt at the edge of the light.\n\n**Grusha, it's your move.** What do you do?";
  assert.equal(tidy(told, "Tobin Brackenhelm"), "The three drowned sailors halt at the edge of the light.\n\nWhat do you do?");
});

check("the same call stays when the pointer rests on that hero", () => {
  const told = "The three drowned sailors halt at the edge of the light.\n\n**Grusha, it's your move.** What do you do?";
  assert.equal(tidy(told, "Grusha Ashtusk"), told);
});

check("a question to the table about whose move it is always goes", () => {
  const told = "The other two stop. The thing below the waterline shifts again.\n\n**Whose move is it?**";
  assert.equal(tidy(told, "Tobin Brackenhelm"), "The other two stop. The thing below the waterline shifts again.");
  assert.equal(tidy(told, null), "The other two stop. The thing below the waterline shifts again.", "with the pointer about to move, too");
  const long = "The bell's echo is dying beyond the gate arch.\n\nWhose turn is it now — and what does Ilvane do when the table hands it back to her?";
  assert.equal(tidy(long, "Tobin Brackenhelm"), "The bell's echo is dying beyond the gate arch.");
});

check("a foe named as next on a hero's turn goes", () => {
  assert.equal(tidy("The greataxe bites deep.\n\nThe automaton's turn is next — what does it do?", "Pip Tansy"), "The greataxe bites deep.");
  assert.equal(tidy("Vesh's spear goes wild.\n\nThe Wardenless's turn is next after hers.", "Tobin Brackenhelm"), "Vesh's spear goes wild.");
  assert.equal(tidy("The shadow does not follow up. Ilvane's turn is next — what does she do?", "Grusha Ashtusk"), "The shadow does not follow up.");
});

check("the order recited in running prose goes, whoever holds the turn", () => {
  const told = "Ilvane's turn. Her Fire Bolt, her Magic Missile, or the rite?\n\nGrusha and Tobin are still ahead of her in the order, and the gap in the ward-line is still bleeding.";
  assert.equal(tidy(told, "Ilvane Merrow"), "Ilvane's turn. Her Fire Bolt, her Magic Missile, or the rite?");
  assert.equal(tidy("Tobin lays Guidance over her again.\n\nGrusha is next in the order, still dodging, still bleeding.", null), "Tobin lays Guidance over her again.");
  assert.equal(tidy("Ilvane is first in the order.", "Ilvane Merrow"), "");
});

check("a line that names the holder stays as written", () => {
  for (const [told, holder] of [
    ["It is Tobin's turn still. Five feet of movement left, and the warhammer at his belt. What does he do?", "Tobin Brackenhelm"],
    ["It is Grusha's turn: her action, her bonus action, and thirty feet of movement. What does she do?", "Grusha Ashtusk"],
    ["It is Pip's turn now, and he is on his knees beside the thrall with his tools at the nest under its ribs.", "Pip Tansy"],
    ["Tobin's turn. The hammer of light still hovers at the Tidefather's flank. What does he do?", "Tobin Brackenhelm"],
    ["Pip, you're up.", "Pip Tansy"],
  ]) {
    assert.equal(tidy(told, holder), told);
  }
});

check("the same lines go when the pointer rests on somebody else", () => {
  assert.equal(tidy("The blow lands. It is Tobin's turn still. What does he do?", "Pip Tansy"), "The blow lands. What does he do?");
  assert.equal(tidy("The hall is quiet.\n\nTobin's turn. What does he do?", "Ilvane Merrow"), "The hall is quiet.\n\nWhat does he do?");
  assert.equal(tidy("Pip, you're up.", "Grusha Ashtusk"), "");
});

check("with the pointer about to move on, a named call is left to the server's own line", () => {
  const told = "The blow lands.\n\n**Grusha, it's your move.** What do you do?";
  assert.equal(tidy(told, null), told);
});

check("the story's own turns, moves and orders are no call", () => {
  for (const told of [
    "Vesh's turn came and went — she holds her spear up between the thrall and the party's flank, not thrusting.",
    "Ilvane's turn is spent.",
    "The thrall's next move is to drag Grusha toward the water.",
    "Tobin makes his move: the shield comes up and the hammer follows.",
    "Grusha turns on her heel and brings the axe round.",
    "Pip has 25 feet of movement left — anything else before you end your turn?",
    "Osseth's order walked this route a century ago, in order of rank.",
    "\"Grusha, it's your move,\" Tobin growls, not taking his eyes off the water.",
    "\"Whose turn is it to row?\" Corl asks.",
    "It is her turn to hold the rope while the others climb.",
    "The altar is next to the pilaster, and the water is already at its foot.",
    "The name was cut first in the order's later copy, not in Osseth's own hand.",
    "It is Tobin's turn of phrase that stops her, not his hammer.",
    "Grusha's move to the doorway leaves the thrall nowhere to go but the water.",
    "What does Grusha do this turn?",
  ]) {
    assert.equal(tidy(told, "Pip Tansy"), told, told);
  }
});

check("who a sentence calls to move", () => {
  assert.equal(turnCalledFor("**Grusha, it's your move.**"), "Grusha");
  assert.equal(turnCalledFor("It is Tobin's turn still."), "Tobin");
  assert.equal(turnCalledFor("The Wardenless's turn is next after hers."), "The Wardenless");
  assert.equal(turnCalledFor("Ilvane's turn."), "Ilvane");
  assert.equal(turnCalledFor("Grusha is next."), "Grusha");
  assert.equal(turnCalledFor("It is your turn."), null);
  assert.equal(turnCalledFor("Vesh's turn came and went."), null);
});

check("no fight, or another table language, leaves the text alone", () => {
  const told = "The blow lands.\n\n**Whose move is it?**";
  assert.equal(withoutWrongTurnCalls(told, { names: [], holder: null, language: "english" }), told);
  assert.equal(tidy(told, "Pip Tansy", "german"), told);
});

// Issue 1689: the last foe down in the middle of the hero's turn, and the
// narrator handed the player what was left of it.
check("once the fight is over nobody is told of a turn, an action or movement left", () => {
  const over = (text, names = NAMES, language = "english") => withoutTurnsAfterFight(text, { names, language });
  const fall = "The sentry folds over the rail and does not get up. The ridge is quiet.";
  assert.equal(over(`${fall}\n\nPip's turn is not over yet \u2014 he still has his action and thirty feet of movement. What does he do?`), `${fall}\n\nWhat does he do?`);
  assert.equal(over(`${fall} Tobin still has his bonus action.`), fall);
  assert.equal(over(`${fall} Grusha has fifteen feet of movement left.`), fall);
  assert.equal(over(`${fall}\n\n**Grusha, it's your move.**`), fall);
  for (const told of [
    `${fall} The night is not over yet, and the road still has its dangers.`,
    `${fall} Pip still has his knife, and the will to use it.`,
    `${fall} The tide has turned, and there is no time left for grief.`,
    `${fall} "My turn is not over," Vesh mutters.`,
  ]) {
    assert.equal(over(told), told, told);
  }
  assert.equal(over("Pip's turn is not over yet."), "Pip's turn is not over yet.", "the reply is never emptied");
  const same = `${fall} Pip's turn is not over yet.`;
  assert.equal(over(same, []), same, "no fight ended this turn");
  assert.equal(over(same, NAMES, "german"), same);
});

console.log(`turn calls: ${passed} tests passed`);
