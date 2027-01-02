// What a turn told and took back still reaches the table (arc run 2026-12-26,
// #8): src/lib/dm/draft-keep-logic.ts. A guard that sends a reply back, and
// text written beside a roll, used to leave the next reply as the only story
// the table read; that reply goes on from the draft the model can still see,
// so Vesh naming the way down, a lock picked on a real roll and a failed
// reading were never shown. The sentences below are that run's, cut short.
//   - what the final narration does not tell again comes back in front of it;
//   - a draft the final narration tells again comes back in no part;
//   - the sentence a guard quoted does not come back unless the state was put
//     right, nor what rested on it, nor a paragraph about someone the dice
//     beside it decided for, nor a made-up roll and what it "found".
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);
const { calledBy, keptOfDraft, keptThroughRewrite, numbersIn, paragraphsOf, sharedWith, withKeptDrafts } = await import("../src/lib/dm/draft-keep-logic.ts");

let checks = 0;
const test = (name, run) => {
  try {
    run();
    checks += 1;
  } catch (error) {
    console.error(`FAILED ${name}`);
    throw error;
  }
};
const draft = (text, more = {}) => ({ text, at: 0, quotes: [], rests: false, mended: false, ruledFor: [], ...more });
const NONE = new Set();

// ---- turn 51bb8b: the item guard, the grant made, a short last reply ----

const VESH_NAMES_THE_WAY = [
  'Grusha\'s question lands on the room like a stone dropped into still water. Pip counts on his fingers and gives them the shape of it: the bell is a leash, the relic a tag on it, and the thing to cut is not the bell but whatever the leash is tied to. He turns to Vesh. "Where does the light go under there?"',
  'Vesh does not answer at once. "Not under the water," she says slowly. "Through it. The light goes down the bell\'s mouth and keeps going. The leash runs down through the bell, and the anchor is at the bottom of the stair that goes down from here."',
  "Tobin reads the last band of the inscription aloud with Vesh confirming each word, and the reading stumbles at the end. The abjuration script resists him even with the word supplied. What he cannot say is what the rite does when spoken whole.",
  "Ilvane writes the finished rite out whole, the missing word in its place, in a clean page of her spellbook, and one copy for Tobin.",
].join("\n\n");
const AFTER_THE_GRANT =
  "Ilvane writes the finished rite out whole, the calls in order, the name Osseth used, the word that was missing, on a clean page, and tears it from her book to hand across to Tobin. He tucks it into his alms box at his belt beside the potion.\n\nThe rope is still round five waists. And the stair that goes down from this chamber, the one Vesh has just named, is the way they all stand looking at.";

test("A reply that goes on from a draft taken back for one thing: everything else the draft told comes back in front of it.", () => {
  const taken = draft(VESH_NAMES_THE_WAY, { quotes: ["and one copy for Tobin"], mended: true });
  const kept = keptOfDraft(taken, AFTER_THE_GRANT, NONE);
  assert.equal(kept.length, 3, kept.join("\n---\n"));
  assert.ok(kept[1].includes("the anchor is at the bottom of the stair"), "Vesh's answer, which the last reply speaks of, is not there");
  assert.ok(kept[2].includes("the reading stumbles"), "Tobin's failed reading is not there");
  assert.ok(!kept.some((paragraph) => paragraph.includes("clean page of her spellbook")), "the paragraph the last reply tells again came back too");
  const whole = withKeptDrafts([AFTER_THE_GRANT], [taken], NONE);
  assert.equal(whole.length, 2);
  assert.ok(whole[0].startsWith("Grusha's question lands") && whole[1] === AFTER_THE_GRANT, "the draft does not stand before the reply that followed it");
});

test("Not put right, the quoted sentence stays out and the rest still comes back.", () => {
  const kept = keptOfDraft(draft(VESH_NAMES_THE_WAY, { quotes: ["Tobin reads the last band of the inscription aloud with Vesh confirming each word, and the reading stumbles at the end"] }), AFTER_THE_GRANT, NONE);
  assert.ok(kept.some((paragraph) => paragraph.includes("Not under the water")));
  assert.ok(!kept.join(" ").includes("the reading stumbles"), "the sentence the guard quoted came back");
  assert.ok(kept.join(" ").includes("The abjuration script resists him"), "a sentence beside the quoted one was lost with it");
});

// ---- a retelling: nothing comes back ----

test("A draft the final narration tells again, in other words, comes back in no part (turn 2ad65e, the opening told twice).", () => {
  const first =
    "The ferry touches the Harrowmere wharf just as the lake gives a single deep chime that no one aboard can explain. The black water around the boat stirs once, then stills.\n\nAn old ferryman stands at the foot of the landing steps, his hands wrapped around the oar. Behind him a young woman in a mourning shawl waits with a basket at her side.";
  const second =
    "The ferry's keel grates along the planks, and Harrowmere's wharf receives you. The lake stirs once and then stills, as though it has swallowed your arrival.\n\nAn old ferryman stands at the foot of the landing steps, still in his coat, his hands wrapped around the oar he just used. He has not moved since the chime. Behind him on the planks a young woman in a mourning shawl waits with a basket at her side.";
  assert.deepEqual(keptOfDraft(draft(first, { quotes: ["The ferry touches the Harrowmere wharf"], rests: true, mended: true }), second, NONE), []);
  assert.equal(withKeptDrafts([second], [draft(first)], NONE), null);
  assert.ok(sharedWith(first, new Set(second.toLowerCase().match(/\p{L}{5,}/gu))) >= 0.4);
});

// Sent back for one strand nobody had granted, the scene came back as its last
// paragraph, word for word: seven in ten of its words, so that the whole draft
// was taken for told again, and the rite was lost (full epic run 2027-01-01, #9).
const THE_RITE = "Fen does it quickly, as he said he would: the bowl's rim is swept clean, the spring water runs over his own hands, and the hook goes into the shallow water with Pim and Dorrit written on the rope above his fist. Muriella says nothing while he does it, and Wendel Ash taps his worn pencil once against his slate and writes nothing.\n\nThe water answers, but it answers the way a letter answers \u2014 plainly and not with names. The spring's flow stops for one breath, as if the shelf had inhaled, and comes back warmer, and up out of the channel's east end a single strand of sea-rope fibre rises and drifts onto the bowl's surface and turns once and lies there, dry, salt-stiff, and not the bundle's fibre and not any rope a boat carries. It came up out of the water that runs east, from wherever the shelf's underside goes, and it is not an answer to \"where is Dorrit\" and it is not no answer either. Vesper's ring-light is on it and Hedda's hand is already going for her belt, and Muriella looks at the strand and says, \"Somebody has been on that water. Not a boat. Not a swimmer. Whatever it is, it is not the tide's own doing, and it is not nine days old.\"\n\nHedda's count says half an hour and she does not argue twice: she hauls Fen in on the rope, counts heads at the ledge, and they go back west along the run with Vesper's light ahead of them and the tide's pull at their backs, up the black stair that turns twice and comes up to the shelf's underside, and out to the low-water gap where the markers are going under and the door is already shutting. Jory walks with the pages inside his coat and does not hum, and Fen keeps the sea-rope strand in his pocket with his own name written beside it.";
const ONLY_ITS_END = "Hedda's count says half an hour and she does not argue twice: she hauls Fen in on the rope, counts heads at the ledge, and they go back west along the run with Vesper's light ahead of them and the tide's pull at their backs, up the black stair that turns twice and comes up to the shelf's underside, and out to the low-water gap where the markers are going under and the door is already shutting. Jory walks with the pages inside his coat and does not hum, and Fen keeps the sea-rope strand in his pocket with his own name written beside it.\n\nMuriella speaks at the gap, as she said she would, flat and unhurried: \"I said an hour, maybe two, and I meant it. The tide is already inside the door, so your shoes are wetter than they will ever be again. And the bard's nod is no. A roof is a town's ear, and this is a hole in a shelf with an ear of its own. You do not sing a call into a channel that runs to the sea. Whatever Jory means to do with that song, he does it where the houses can hear it, or he does not do it.\"\n\nWendel Ash taps his worn pencil against his slate and says, in the same flat voice he uses for the record room: \"That's on record too. A spring that comes out of the rock and runs to the sea without ever touching the sea. Who cut the channel to make it run where it runs, and when?\"";

test("A retelling that gives a scene's end word for word and drops what led to it: the dropped paragraphs come back, the one told again does not.", () => {
  const kept = keptOfDraft(draft(THE_RITE, { quotes: ["Fen keeps the sea-rope strand in his pocket with his own name written beside it."], mended: true }), ONLY_ITS_END, NONE);
  assert.equal(kept.length, 2, kept.map((paragraph) => paragraph.slice(0, 60)).join("\n"));
  assert.ok(kept[0].startsWith("Fen does it quickly") && kept[1].startsWith("The water answers"));
});

// ---- turn 00940b: text beside a roll and beside the check after it ----

const BESIDE_THE_LOCK = "Pip's ear goes to the door, and the hinges are oiled but the lock is a good one. He drops to one knee with the thieves' tools out and works it, slow and quiet, while Grusha plants herself between the door and the gate arch.";
const BESIDE_THE_REACTION = [
  "The lock gives, the bolt slides back with a soft click, and the door swings inward on oiled hinges into warm, dry air.",
  "The chamber beyond is a pocket of the drowned quarter that has stayed dry: a raised stone floor, a bedroll, a lamp still burning on a shelf, a desk piled with dried-out pages. And standing between the fire and the door, a candle raised, is a young scholar in a robe gone grey with dust. Her voice comes out steady though it shakes at the edges:",
  '"Whoever you are, you\'re the first faces I\'ve seen in a hundred and eleven days. Talk slowly. Is that a bell outside?"',
  "Since this is their first meeting and how she takes them is genuinely uncertain, the dice decide:",
].join("\n\n");
const AFTER_THE_REACTION =
  'Vesh takes in the torchlight, the half-orc with her axe, the dwarf in chain and shield, and her shoulders come down a fraction. Friendly, and relieved.\n\n"The bell," she says, and her voice steadies. "Yes, it\'s been tolling for two days. My name is Vesh. I was Maerin\'s apprentice."\n\nHow does the party answer her?';

test("Text beside a later check is the telling of the roll before it: it comes back but for the lead-in to the new call. Text beside the turn's first dice is set-up or a guess, and does not.", () => {
  const drafts = [draft(BESIDE_THE_LOCK, { beside: "first", ruledFor: [calledBy("Pip Tansy", true)] }), draft(BESIDE_THE_REACTION, { beside: "later", ruledFor: [calledBy("Vesh", false)] })];
  const whole = withKeptDrafts([AFTER_THE_REACTION], drafts, new Set([15, 10, 5, 11]));
  assert.equal(whole.length, 2, JSON.stringify(whole).slice(0, 600));
  assert.ok(whole[0].startsWith("The lock gives"), `the roll's telling is not there: ${whole[0].slice(0, 120)}`);
  assert.ok(whole[0].includes("Whoever you are"), "the line of speech the colon led into was parted from it");
  assert.ok(!whole[0].includes("the dice decide"), "the lead-in to the call reached the table");
  assert.ok(!whole.join(" ").includes("Pip's ear goes to the door"), "the set-up of Pip's own roll came back beside its result");
  assert.equal(whole[1], AFTER_THE_REACTION);
  // Issue 531: a discovery written beside the roll that decides it, told as "you".
  const guess = "Your fingers find a loose stone low in the wall. Behind it a maintenance crawl runs to a flooded chamber, where the missing bell lies on its side.";
  assert.deepEqual(keptOfDraft(draft(guess, { beside: "first" }), "You work along the wall and find nothing but damp brick.", NONE), []);
  // And a single paragraph beside a later call may be all guess: it stays out.
  assert.deepEqual(keptOfDraft(draft(guess, { beside: "later" }), "You work along the wall and find nothing but damp brick.", NONE), []);
});

test("One hero's deed told with nothing behind it: only what plainly belongs to another hero comes back, and nothing at a table told as \"you\".", () => {
  const told = [
    'Vesh answers them without lowering her voice. "It sees light, and it tastes magic." She glances at Ilvane. "Your mage armor glows faintly, scholar."',
    "The halfling melts into the wall of the side passage, a small shape gone from where a small shape stood, and is away down the stair before anyone can stop him.",
    "The route runs south along the passage to a stair-head sunk in the floor.",
  ].join("\n\n");
  const after = "Pip does not make a sound on the stairs, but the Wardenless is not watching the stair-head.";
  const deed = { quotes: ["the halfling melts into the wall of the side passage"], ruledFor: ["pip"], others: ["grusha", "tobin", "ilvane"] };
  const kept = keptOfDraft(draft(told, deed), after, NONE);
  assert.equal(kept.length, 1, kept.join("\n---\n"));
  assert.ok(kept[0].startsWith("Vesh answers them"));
  assert.deepEqual(keptOfDraft(draft("Nothing stirs below; the water runs on undisturbed and the culvert keeps its secrets.", { ruledFor: ["mira"], others: [] }), "You hold still and listen.", NONE), []);
});

test("Taken back for something no sentence was quoted for, a draft that rests on it comes back only once the turn made it true.", () => {
  const announced = "Three goblins burst from the reeds, blades out, and the marsh erupts around the causeway.";
  const after = "The reeds hiss and go still; whatever moved there is gone.";
  assert.deepEqual(keptOfDraft(draft(announced, { rests: true }), after, NONE), []);
  assert.deepEqual(keptOfDraft(draft(announced, { rests: true, mended: true }), after, NONE), [announced]);
});

test("Who a telling calls by which word: a hero by the first of their name, anyone else by the longest, never an article.", () => {
  assert.equal(calledBy("Pip Tansy", true), "pip");
  assert.equal(calledBy("The Undertow", false), "undertow");
  assert.equal(calledBy("The thrall in Orsk's face", false), "thrall");
  assert.equal(calledBy("Sailor 1", false), "sailor");
  assert.equal(calledBy("", false), "");
});

// ---- turn 5a4722: what rests on the thing taken back ----

test("A night told with no rest behind it: the evening before the quoted sentence comes back, the dawn after it does not.", () => {
  const told = [
    "The evening passes quiet behind the barred door. Tobin takes the first watch and cooks what he can over the cold hearth while Vesh folds her chalk maps. Ilvane copies the parts of the map that matter into her notebook.",
    "They sleep a full eight hours and wake at dawn on Goldfall 3. The ward-circle behind them is complete.",
    "The door out to the flooded gallery is unbarred and waiting. What does the party do at dawn?",
  ].join("\n\n");
  const midnight = "The night did not pass quiet.\n\nIn the third stretch of the night something finds them: a slow, deliberate tapping, wet palms against barred wood. Pip is on the door. What does he do?";
  const kept = keptOfDraft(draft(told, { quotes: ["They sleep a full eight hours and wake at dawn on Goldfall 3"], rests: true }), midnight, NONE);
  assert.equal(kept.length, 1, kept.join("\n---\n"));
  assert.ok(kept[0].startsWith("The evening passes quiet"));
  // A quote the draft does not hold: nothing of it can be placed.
  assert.deepEqual(keptOfDraft(draft(told, { quotes: ["the party beds down in the gallery until morning"], rests: true }), midnight, NONE), []);
  // Made true after all (the move was made): all of it stands.
  assert.equal(keptOfDraft(draft(told, { quotes: ["They sleep a full eight hours and wake at dawn on Goldfall 3"], rests: true, mended: true }), midnight, NONE).length, 2);
});

// ---- cap 0053: made-up dice ----

test("A roll written with no roll behind it does not come back, nor what it found: no made-up dice survive a correction.", () => {
  const made = [
    'Tobin\'s Insight check against Neris: the roll comes back a 17. She is holding something back. When she finally answers, her voice is very small: "He said he heard it. He said it was beautiful."',
    "Ilvane's Arcana check: a 20. The ward beneath the water is not failing, it is being unmade from below, deliberately.",
    "Corl steps into the boat and Grusha's weight settles the hull low in the black water. He takes the oars without a word, turning the boat toward the lake's centre.",
    "Pip's voice comes from the ferry house's shadow, quiet and sharp, about two voices and a name he heard through the wall.",
  ].join("\n\n");
  const after = "The boat glides out from the wharf. Twenty strokes out, the sound rises again, up through the hull from the lake's own belly. Corl's oars pause mid-stroke.";
  const kept = keptOfDraft(draft(made, { quotes: ["turning the boat toward the lake's centre"], rests: true }), after, new Set([9]));
  // Neither "roll" nor what it found, nor the paragraph that leads up to the
  // arrival that was taken back.
  assert.deepEqual(kept, [], kept.join(" | "));
  // A number a real roll of the turn made is no made-up die.
  const real = "The Stealth roll comes up 17 against the watcher's 12, and the halfling is simply not there when the lamp swings round. Nothing in the hall has heard him.";
  assert.equal(keptOfDraft(draft(real), "Vesh marks the stair-head with her chalk and waits for the others.", numbersIn(['{"ok":true,"total":17,"dc":12,"success":true}'])).length, 1);
  assert.deepEqual(keptOfDraft(draft(real), "Vesh marks the stair-head with her chalk and waits for the others.", NONE), []);
});

// ---- the small things ----

test("A closing question to the players, a paragraph of a few words and a lone lead-in are not worth putting back.", () => {
  const told = "Vesh sets the journal down on a pew-arm with the care of someone handling something that might break.\n\nTwo rolls to settle it.\n\nWhat does the party do?";
  assert.deepEqual(keptOfDraft(draft(told), "The water arrives all at once through the cut in the ward-line.", NONE), ["Vesh sets the journal down on a pew-arm with the care of someone handling something that might break."]);
  assert.deepEqual(paragraphsOf("She says:\n\n\"Sit.\"\n\nThe lamp gutters."), ['She says:\n\n"Sit."', "The lamp gutters."]);
});

test("Two drafts that told the same paragraph bring it back once, each where it stood; a draft that already stands is left alone.", () => {
  const answer = "Hesta answers the question in the only coin she has, a name said quietly across the counter of the general store.";
  const last = "They cross the row to the apothecary and find the door propped open with a stone.";
  const whole = withKeptDrafts(["The wind leans on the shutters.", last], [draft(answer, { at: 1 }), draft(answer, { at: 1 })], NONE);
  assert.deepEqual(whole, ["The wind leans on the shutters.", answer, last]);
  assert.equal(withKeptDrafts([answer, last], [draft(answer)], NONE), null);
  assert.equal(withKeptDrafts([], [draft(answer)], NONE), null);
});

test("The outcome check's rewrite keeps what the first telling held before the first thing found wrong, and nothing when a finding quotes no sentence.", () => {
  const first = "The thing in the water is not Orsk. It rises the way the drowned sailors rose, a shape that takes the water's black into itself and leaves the shield-light sliding off it. Grusha's axe is already coming down before anyone else can speak. The blow opens it from shoulder to hip.";
  const rewritten = "Ilvane's Fire Bolt catches the thing as it rises, a searing streak that lights the shaft white. Pip's readied arrow waits for his turn.";
  const scene = "The stair ends at a landing a hand's width above the black water, and the rope goes taut between the five of them.";
  const kept = keptThroughRewrite(`${scene}\n\n${first}`, rewritten, ["Grusha's axe is already coming down before anyone else can speak"], NONE);
  assert.equal(kept, `${scene}\n\n${rewritten}`);
  assert.ok(!kept.includes("Grusha's axe") && !kept.includes("opens it from shoulder"), "the blow nobody rolled, or what rested on it, came back");
  assert.equal(keptThroughRewrite(first, rewritten, [""], NONE), rewritten);
  assert.equal(keptThroughRewrite(first, rewritten, [], NONE), rewritten);
});

console.log(`test-draft-keep: ${checks} checks passed`);
