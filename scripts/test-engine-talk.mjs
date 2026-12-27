// The engine's words in the story's voice (src/lib/dm/engine-talk-logic.ts).
// The sentences are a narrator's own, from a four-hero campaign played start
// to end on a local model (2026-12-26): the ones that must go, and the ones
// of the same run that only sound alike and must stay.
import assert from "node:assert/strict";
import { withoutEngineTalk } from "../src/lib/dm/engine-talk-logic.ts";

let passed = 0;
const check = (name, fn) => {
  fn();
  passed += 1;
};
const tidy = (text, language = "english") => withoutEngineTalk(text, language);

check("a sentence that is the engine's own goes, and the story on either side stays", () => {
  assert.equal(
    tidy("Ilvane's fire bolt does not leave her hand — the table says it is no longer her turn to act, and a spell cast off her own turn is refused, not fumbled. Nothing was tried, and no slot was spent.\n\nThe gallery holds its breath."),
    "Ilvane's fire bolt does not leave her hand.\n\nThe gallery holds its breath.",
  );
  assert.equal(
    tidy("Tobin's last line is the one that moves them. Vesh rises, and Grusha takes the lead.\n\nThe scene follows those who went. The scriptorium holds the others for now, and the lake's news will reach them when it does."),
    "Tobin's last line is the one that moves them. Vesh rises, and Grusha takes the lead.",
  );
});

check("an aside set off by dashes goes alone", () => {
  assert.equal(
    tidy("Grusha and Tobin still heave — the roll says the bar does not move, iron holding iron against a door that has stopped asking to open — but there is nothing left to hold back. The pull is gone."),
    "Grusha and Tobin still heave — but there is nothing left to hold back. The pull is gone.",
  );
  assert.equal(
    tidy("His feet make no sound in the water, and he crosses the gallery to the scriptorium stairs with a careful, listening quiet — a roll that says nothing in the dark heard him coming."),
    "His feet make no sound in the water, and he crosses the gallery to the scriptorium stairs with a careful, listening quiet.",
  );
  assert.equal(
    tidy("The map is right now — everyone is together in the Bell Chamber.\n\nGrusha crosses the chamber with Orsk's shirt carried in her fist."),
    "Everyone is together in the Bell Chamber.\n\nGrusha crosses the chamber with Orsk's shirt carried in her fist.",
  );
});

check("a sentence that is engine talk on both sides of its dash goes whole", () => {
  assert.equal(
    tidy("The residue lies above the old quarter.\n\nPip's perception goes unrolled — he is watching the water with the shortbow across his knees, and what he sees is nothing that can be pinned to a number. He sees the chop break over the same patch of black water."),
    "The residue lies above the old quarter.\n\nHe sees the chop break over the same patch of black water.",
  );
});

check("the story's own maps, rolls, tables and servers stay", () => {
  for (const told of [
    "Vesh unrolled the chalk map on the floor of the side-chamber and weighted its corners with stones.",
    "The bedroll stays unrolled by the cold hearth.",
    "Pip rolls his shoulders and tests the knots twice.",
    "The server has brought the ale before anyone asks, and sets the bowls down without a word.",
    "The whole table says a prayer for people in small boats.",
    "Ilvane copies the parts of the map that matter into her notebook.",
    "The map is right about the stair and wrong about everything below it.".replace("is right about", "shows"),
    "Corl's dice say nothing a sober man would trust.",
    "The engine of the old pump has not turned in a century.",
    "No spell holds the door; the slot in the stone is where a bar once ran.",
    "\"The roll says we lose the tide,\" Corl mutters over his knucklebones.",
    "The scene in the nave is one Tobin will carry to his grave.",
  ]) {
    assert.equal(tidy(told), told, told);
  }
});

check("an out-of-character answer may speak of the rules", () => {
  const told = "(ooc) You're right: the Mage Armor from this morning was still running, so no slot was spent for the second casting once it is put back.\n\nThe gallery is quiet.";
  assert.equal(tidy(told), told);
});

check("another table language is left as it is", () => {
  const told = "The scene follows those who went.";
  assert.equal(tidy(told, "german"), told);
});

console.log(`engine talk: ${passed} tests passed`);
