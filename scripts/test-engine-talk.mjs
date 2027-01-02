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

check("a sentence with engine talk on both sides of its dash keeps the story it began", () => {
  assert.equal(
    tidy("The residue lies above the old quarter.\n\nPip's perception goes unrolled — he is watching the water with the shortbow across his knees, and what he sees is nothing that can be pinned to a number. He sees the chop break over the same patch of black water."),
    "The residue lies above the old quarter.\n\nHe is watching the water with the shortbow across his knees. He sees the chop break over the same patch of black water.",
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
    "The map is right about the stair and wrong about everything below it.",
    "Corl's dice say nothing a sober man would trust.",
    "The engine of the old pump has not turned in a century.",
    "No spell holds the door; the slot in the stone is where a bar once ran.",
    "\"The roll says we lose the tide,\" Corl mutters over his knucklebones.",
    "The scene in the nave is one Tobin will carry to his grave.",
  ]) {
    assert.equal(tidy(told), told, told);
  }
});

check("the GM's notes, the sheet's words and a turn order read out go (full arc run 2026-12-28, #64)", () => {
  const story = "The yard is quiet, and the banner over the eastern quarters still burns.";
  for (const told of [
    "Let me place them properly in the new area and tick what's been accomplished.",
    "The fight is paid. Now the aftermath.",
    "The table is reading.",
    "Nothing was spent.",
    "Soldier 1, Soldier 3, and Soldier 4 all act before Isk's turn resolves. Let me resolve them in order.",
    "The rest was too soon to count as a full night's sleep, so the eight hours count as a short rest.",
    "It is too soon since the last long rest — the eight hours count as a short rest, and each of you chooses how many hit dice you spend on your own sheet, or tell me a number; a full long rest will count again from the next night on.",
    "The party is split: Ode, Isk and Wren at the monastery and the market row.",
    "Wren has no such spell — no Fog Cloud on her list, and nothing in the druid's pack that thins or thickens the air.",
  ]) {
    assert.equal(tidy(`${told} ${story}`), story, told);
    assert.equal(tidy(`${story} ${told}`), story, told);
  }
});

check("a sentence that tells the story as well keeps what it tells", () => {
  for (const [told, left] of [
    ["The road runs flat and grey for the first hour of the march, and then the server of the day stops them: the clock stands at eight in the morning, and a full day's march from here would run an hour past the eight-hour mark.", "The road runs flat and grey for the first hour of the march."],
    ["At twenty-five on the stealth ladder he crosses the last hundred yards.", "He crosses the last hundred yards."],
    ["She is indifferent to them, guarded, and she has no reason yet to hand over a year of work.", "She is guarded, and she has no reason yet to hand over a year of work."],
    ["She is still hostile to the party as a whole — she has no reason to trust the people who came up out of the fog with blood on them — but she stands aside for Sarnivax.", "She has no reason to trust the people who came up out of the fog with blood on them — but she stands aside for Sarnivax."],
    ["Wren's wild shape is refused — a dire wolf is too big for a druid of her level.", "Wren's wild shape is refused."],
    ["Pass without Trace did not take \u2014 the lattice opened and she climbed, but the spell was never cast.", "Pass without Trace did not take \u2014 the lattice opened and she climbed."],
    ["The road runs flat and grey for the first hour of the march, and then the server of the day stops them: the clock stands at eight in the morning \u2014 a stretch of forced marching, with its toll on whoever's legs give first.", "The road runs flat and grey for the first hour of the march \u2014 a stretch of forced marching, with its toll on whoever's legs give first."],
    ["The imp's sting never lands \u2014 Ledger drops from the dark, but the Warden is not within reach, and nothing was spent.", "The imp's sting never lands \u2014 Ledger drops from the dark, but the Warden is not within reach."],
    ["Let me handle the travel (the table note says they've already rested \u2014 the arrival is mine to write), then resolve the attempts. The tower rises out of the haze.", "The tower rises out of the haze."],
    ["**The party is split: Sarnivax in the tent; Isk in the passage under it.** What do they do?", "What do they do?"],
  ]) {
    assert.equal(tidy(told), left, told);
  }
});

check("story that only sounds like a note stays", () => {
  for (const told of [
    "The ferryman runs a finger down the page: her name is not on the list.",
    "\"Let me through,\" Ode says, and the sentry does not move.",
    "Let me have it, or the river takes the town.",
    "The innkeeper is friendly to them, and to anyone else with coin.",
    "She saves her strength for the climb.",
    "It is too soon to say whether the fever has broken.",
    "Every coin was spent before the bell rang.",
    "The party is split over it, and nobody sleeps well.",
    "They rest a while, and the long road waits.",
    "The party is split: half want the bridge, half want the ford.",
    "Now the aftermath: smoke, and a child calling for her dog.",
    "The old server of the shrine sets down her tray and bows.",
    "The captain's men are hostile to the party and will not open the gate.",
    "The war was declared but never fought.",
    "They must act before the tide's turn, or the causeway is gone.",
    "Nothing is spent, nothing is wasted, in the kitchens of the Ember Hall.",
    "For a mage of her level the lock is a toy, and it falls open.",
    "It is too soon to count the dead, and nobody can sleep.",
    "By the fire they take a full long rest, and wake to birdsong.",
    "The spell was never cast in anger before tonight.",
    "The con saves him: the guard believes every word of it.",
    "He climbs, at forty on the harbour ladder, and does not look down.",
    "*Let me set up the camp before you come. Do not follow the lamps.*",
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

// Issue 1681: a figure met on the road, "registered", and the server's own
// dice told as a danger of the climb.
check("what a call wrote down and what the server will roll are not told as the scene", () => {
  assert.equal(
    tidy("The stranger lowers his hands. First, the man's story is registered with the party \u2014 he is Edric, a farmer's son from the burned croft."),
    "The stranger lowers his hands. He is Edric, a farmer's son from the burned croft.",
  );
  assert.equal(
    tidy("Corwin has already walked eight hours since leaving the inn, and pressing on would be a forced march \u2014 the kind that costs a man for every hour past the eighth, and the server will roll each save one at a time until one fails."),
    "Corwin has already walked eight hours since leaving the inn, and pressing on would be a forced march \u2014 the kind that costs a man for every hour past the eighth.",
  );
  assert.equal(tidy("The ridge is steep and the wind has turned cold, and the server is going to track the hours."), "The ridge is steep and the wind has turned cold.");
  assert.equal(tidy("The torch is lit, and as the server resolves the check you see the stair go down."), "The torch is lit.", "no \"and\" is left hanging");
  assert.equal(tidy("The server will resolve the climb. The wind has turned cold."), "The wind has turned cold.");
  for (const told of [
    "The server will bring the ale when she has a hand free.",
    "The server will roll her eyes if he orders another.",
    "The engine rolls into the station in a cloud of steam.",
    "The insult barely registered with the party.",
    "His name is recorded in the guild's ledger.",
  ]) {
    assert.equal(tidy(told), told, told);
  }
});

// The full epic run of 2027-01-01 (#43): one passage in six counted out a turn
// or explained a roll. Every line below was read by the table.
check("what a hero has left to spend, and what a roll means, is none of the story", () => {
  const STORY = "The fog closes behind the skiff.";
  for (const told of [
    "Jory has his action still this turn.",
    "He has his movement and his bonus action.",
    "Jory has his action left and fifteen feet to move.",
    "Fen has his bonus action and a free hand.",
    "Jory has his action and ten feet of movement.",
    "He has movement left and the whole forward deck to read.",
    "Her action is spent on the run; nothing else of the turn is left but a word.",
    "No swing left this turn \u2014 her action went into the run.",
    "It cost her bonus action, and that's done.",
    "What she has left is her action, a reaction, and thirty feet of walk.",
    "Her turn is still hers.",
    "Jory's player still owes the rest of their turn: a bonus action, a word, or the end of it.",
    "Vesper's Sleep, Hedda's shot and Jory's mockery are all held for their turns.",
    "Fen's Survival check has not been made yet.",
    "The d6 Jory gave her still turns in her hand.",
    "That is not the same as the wall being clear, and he says so from the water.",
    "That is not the same as the room beyond being empty, and she makes no claim either way.",
    "That is not the same as nothing being there.",
  ]) {
    assert.equal(tidy(`${STORY} ${told}`).trim(), STORY, told);
  }
});

check("a sentence that counts and tells keeps what it tells", () => {
  for (const [told, left] of [
    ["Jory has movement and a reaction left this turn \u2014 anything else, or does he end his turn?", "Anything else, or does he end his turn?"],
    ["Jory's low hum carries across the water to Hedda \u2014 a small bright note laid into her grip, a d6 of luck she'll spend when it matters most.", "Jory's low hum carries across the water to Hedda \u2014 a small bright note laid into her grip, a measure of luck she'll spend when it matters most."],
    ["Fen's hand hovers over the dropped handaxe on the basin floor, but the card names nothing \u2014 what is he reaching for?", "Fen's hand hovers over the dropped handaxe on the basin floor \u2014 what is he reaching for?"],
    ["One breathes, shallow and slow, and Fen binds him up with a Medicine check that holds.", "One breathes, shallow and slow, and Fen binds him up."],
    ["Vesper spends her hit die, and the bronze scales along her jaw go back under powder.", "The bronze scales along her jaw go back under powder."],
    ["Hedda's wind comes back with the rest, her Action Surge refilled and her count steady, her rope still coiled at her belt.", "Hedda's wind comes back with the rest, her count steady, her rope still coiled at her belt."],
    ["There is no sound of oars anywhere, which is not the same as no oars anywhere.", "There is no sound of oars anywhere."],
    ["Fen kneels by the prints and his Survival check reads the room like a chart.", "Fen kneels by the prints and he reads the room like a chart."],
  ]) {
    assert.equal(tidy(told), left);
  }
});

check("turns, cards, debts and dice of the story's own stay", () => {
  for (const told of [
    "The engine coughs once more and dies.",
    "His name was struck off the roll in the spring.",
    "The tide turns, and the lamp turns with it.",
    "He turns the key and the sea owes you an answer.",
    "The ebb is spent, and the ten minutes are spent with it.",
    "She studies him like a card she has not finished reading.",
    "His card clatters off the board.",
    "They take the long rest in turns.",
    "What does Fen do this turn?",
    "It's Jory's move \u2014 anything else, or does he end his turn?",
    "Jory, it's your turn.",
    "It is not much, but that is not the same as nothing.",
    "That is not the same as being safe.",
    "The water has movement and weight, and no light.",
    "The captain calls for action, and nobody moves.",
    "\"That's my bonus action gone,\" the jester says, and nobody laughs.",
    "The guard stumbles back against the rail. (OOC: I'll allow the shove as a bonus action this once. Your action is spent.) The rail holds.",
  ]) {
    assert.equal(tidy(told), told, told);
  }
});

console.log(`engine talk: ${passed} tests passed`);
