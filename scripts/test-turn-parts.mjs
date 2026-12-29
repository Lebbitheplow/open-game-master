// Each beat of a turn read once, in order (src/lib/dm/turn-parts-logic.ts), and
// a cut that leaves no sentence without its subject (quote-logic.ts). The
// passages are a storyteller's own, from a four-hero campaign played start to
// end (2026-12-28).
import assert from "node:assert/strict";
import { register } from "node:module";
import { describe, test } from "vitest";

register("./lib/register-alias.mjs", import.meta.url);
const { withoutRetellings, withQuestionsOnce } = await import("../src/lib/dm/turn-parts-logic.ts");
const { withoutOrphans } = await import("../src/lib/dm/quote-logic.ts");

const MARKET_FIRST = "The market takes them in the way a city takes its own heroes — slowly, and with questions. Word has been moving faster than the road: a refugee column from the east camped outside the gate two nights ago, and their story is already half the market's talk. The Third Lamp burns green now — not amber, not the old white — visible a hundred miles, they say, and Ibbeth's people have lit it and keep it lit. But the garrison has stopped answering the signal-lanterns, a supply-runner came back eleven days ago with his throat full of glass and cannot speak, and the Compact's own survey-men are said to be coming east behind the green light. Whatever the new verse is, the market has decided, it has teeth — and everyone wants to know what the four strangers standing in the stalls are going to do about that.\n\nSarnivax hands the sleeping Curator over to the city's own guard — not a rope, not a cell, a hearing — and Aldric Voss pays the contract's coin at the lamp-warden's table, blunt as ever, counting the pieces twice before he slides them across. Ode haggles her disguise kit and her bag of sand down to a trader at the outer row, and Wren finds a jar — a good one, thick glass, a ground-glass stopper — and asks what it costs, thinking of the thin blue flame in Ode's pack. Isk walks Mother Quill up the Ninth Step himself, Quill's pack on his own shoulder, and waits at the door until she goes in first.\n\nThe market stalls and the steps that climb to the monastery are the party's now; Veydra holds Sarnivax at the warden's table.";
const MARKET_AGAIN = "The market takes them in the way a city takes its own heroes — slowly, and with questions. Word has been moving faster than the road: a refugee column camped outside the gate two nights ago, and their story is already half the market's talk. The Third Lamp burns green now — not amber, not the old white — visible a hundred miles, they say, and Ibbeth's people keep it lit. But the garrison has stopped answering the signal-lanterns, a supply-runner came back eleven days ago with his throat full of glass and cannot speak, and the Compact's own survey-men are said to be coming east behind the green light. Whatever the new verse is, the market has decided it has teeth — and everyone wants to know what the four strangers standing in the stalls are going to do about that.\n\nSarnivax hands the sleeping Curator over to the city's own guard — not a rope, not a cell, a hearing — and the lamp-warden's table pays the contract's coin, counted twice before the pieces slide across. Ode haggles her disguise kit and her bag of sand down at the outer row, and Wren asks the glasswright what a good jar costs, thinking of the thin blue flame in Ode's pack. Isk walks Mother Quill up the Ninth Step himself, Quill's pack on his own shoulder, and waits at the door until she goes in first.\n\nThe market stalls and the steps that climb to the monastery are the party's now; Veydra holds Sarnivax at the warden's table.";
const STALL = "The glasswright's stall is the last on the row before the steps, a table of thick glass and thin paper, and the woman behind it looks at Wren's bare feet and the sand in her hair and says, without preamble, \"The good jars go to the people who need them. Not the people who want them.\" She sets a heavy stoppered jar on the cloth — ground glass, a lip that seals, thick enough to hold light — and waits.\n\nMother Quill goes up the Ninth Step on Isk's arm, slow, counting the steps the way she taught him to, and at the top she stops and looks back down at the market and the green light on the eastern road and says nothing for a long moment.\n\nThe party is split: Ode, Isk and Wren at the monastery and the market row. Sarnivax is still at the lamp-warden's table in Veydra.";
const CONFESSION = "Ode watches the captain's face for the place a lie would go — the half-breath, the glance that isn't quite the answer — and finds none she can name; the captain speaks like a woman who has rehearsed this confession until it is true, and Ode, who has sold a hundred false maps, cannot put a seam in her. She writes the seal's description in her book and says nothing. Across the room Wren works down the row of cots with steady hands; the herbs hold most of them, but one soldier under a blanket is already going, and she asks him quietly what the light looked like when it went, and he says, in a thread of a voice, \"It didn't go out. It was *asked* to leave, and it walked.\"";
const READS = "Ode reads nothing. Ibbeth's answer lands clean — no breath caught, no glance that runs a half-second late, no seam where a lie would want to go. The captain speaks like a woman who has rehearsed this confession until it is true, and Ode, who has sold a hundred false maps and knows exactly what a practiced untruth sounds like, cannot find one in her. Either the seal really was hers and the Compact really used it, or Ibbeth is a better liar than anyone in this room has a right to be. Ode does not say either of those things aloud. She writes the seal's description in her book, in her own cramped hand, and says nothing.";
const SECOND_STRIKE = "Isk's second strike lands clean and hard — the Warden's cracked plate rings like a struck bell, lamp-residue spilling from the seam where the blow landed. The construct staggers back a half-step, its longsword hanging loose in its grip, and for the first time since it rose the chamber's dark glass catches a reflection of it: a thing that can be hurt.";
const FLURRY = "Isk spends his ki on the Flurry. Two strikes land — the first hard enough to crack the lamp-residue seam wider, the second a clean snap of knuckles against the glass plate. The Warden staggers back a half-step, bleeding light, and for the first time the dark glass catches a reflection of it: a thing that can be hurt.";
const STAIR = "Isk offers the small one his open hand, and it takes it — a joint of cold glass folded into his palm, light as a bird, steady as a held breath. Wren's invitation lands the way her voice always does, and the small one turns its head toward the gathered ones and tilts it once. One by one, hundreds turn east, and they file down the ridge's crown behind the party in perfect silence, all facing the same way, following the channel's own line. Sarnivax makes room between himself and Isk without a word, and the lattice opens the way down for all of them.\n\nThey go down. The root-stair uncoils east beneath the ridge, the lit seam running ahead and behind them both — walkers' eyes and channel-light in the same direction — and the singing rises until it is not coming from below at all but from everywhere, the walls of the lattice humming it, the glass underfoot carrying it, the air itself holding the note. Ode's imp circles ahead into the dark where the light fails, and Isk's count, held all night, finally stops: the breath between verses is gone. The song is one long phrase now, and it is still being asked.";
const DEEPER = "The root-stair descends past the vault where the channel-light pooled, and deeper — the lattice walls thickening until the passage is barely wide enough for shoulders, the singing no longer coming from below but from the glass itself, the air, the soles of their feet. The night-walkers file down behind them in perfect silence, hundreds of them, all facing east, their eyes catching the channel-light and holding it. Sarnivax makes room for the small one between himself and Isk without a word, and the paladin's hand stays open, empty, a promise kept in the only language that matters down here.\n\nThe passage narrows, then opens. The lattice parts into a broader space ahead — not a vault, not a chamber, but a throat of fused glass where the channel runs wide and the song is so dense it is less a sound than a weather. The night-walkers stop at the threshold, hundreds of them, and do not follow further. They only stand, facing the way the light goes, and the small one in Isk's hand turns toward the opening and tilts its head once, as if to say *this far*.";

describe("a beat told in two passages of one turn", () => {
  test("the homecoming the reply after a call told again stands once", () => {
    const kept = withoutRetellings([MARKET_FIRST, MARKET_AGAIN, STALL]).join("\n\n");
    assert.equal(kept.match(/The market takes them in the way/g).length, 1);
    assert.equal(kept.match(/hands the sleeping Curator over/g).length, 1);
    assert.equal(kept.match(/hold/g) !== null, true);
    assert.ok(kept.includes(STALL.split("\n\n")[0]), "what the later passage adds stays");
  });
  test("the same look at the same face, told twice over in long paragraphs, stands once", () => {
    assert.equal(withoutRetellings([CONFESSION, READS]).length, 1);
  });
  test("a second strike and the flurry after it are two beats, though they share a word in two", () => {
    assert.deepEqual(withoutRetellings([SECOND_STRIKE, FLURRY]), [SECOND_STRIKE, FLURRY]);
  });
  test("going down the stair and going deeper are two beats", () => {
    assert.deepEqual(withoutRetellings([STAIR, DEEPER]), [STAIR, DEEPER]);
  });
  test("one passage that comes back to a thing is left alone", () => {
    const twice = `${SECOND_STRIKE}\n\n${SECOND_STRIKE}`;
    assert.deepEqual(withoutRetellings([twice]), [twice]);
  });
  test("a letter read out twice is read out twice", () => {
    const letter = "\"To whoever tends the seventh lamp after me: the oil is under the third step, the wick wants trimming at dusk, and the song must never stop.\"";
    assert.deepEqual(withoutRetellings([letter, letter]), [letter, letter]);
  });
});

describe("a question to the table", () => {
  test("asked three times it is asked once, last", () => {
    const yard = "Sergeant Thessaly's banner burns in the eastern quarters. The converted garrison closes the yard's inner ring.\n\nWhat does the party do?\n\nWhat does the party do?\n\nWhat does the party do?";
    assert.deepEqual(withQuestionsOnce([yard]), ["Sergeant Thessaly's banner burns in the eastern quarters. The converted garrison closes the yard's inner ring.\n\nWhat does the party do?"]);
  });
  test("one the next passage has moved on from goes when that passage asks its own", () => {
    const [first, last] = withQuestionsOnce(["The column is scattered, not broken. What else does Sarnivax do?", "Two are down. He has one more swing this turn. What does he make of it?"]);
    assert.equal(first, "The column is scattered, not broken.");
    assert.ok(last.endsWith("What does he make of it?"));
  });
  test("a question the story asks itself stays, whatever the turn ends on", () => {
    const parts = ["Fresh prints cross the ash. Whose boots are these, so far from the road?", "The door is barred from inside. What do you do?"];
    assert.deepEqual(withQuestionsOnce(parts), parts);
  });
  test("one that is still open stays when nothing after it asks", () => {
    const parts = ["The lamp gutters. What does Ode do?", "The wind comes up off the glass."];
    assert.deepEqual(withQuestionsOnce(parts), parts);
  });
  test("somebody in the story may ask twice", () => {
    const asks = '"Who else sees three?" Isk says. Nobody answers. "Who else sees three?"';
    assert.deepEqual(withQuestionsOnce([asks]), [asks]);
  });
  test("a turn that is only a question keeps it", () => {
    assert.deepEqual(withQuestionsOnce(["What does the party do?"]), ["What does the party do?"]);
  });
});

describe("a cut takes the sentence that leaned on it", () => {
  test("a stagger from a blow that is gone goes too", () => {
    const before = "The veteran's blade bites into Isk's arm. He staggers back, bleeding. Behind him the fog closes.";
    assert.equal(withoutOrphans(before, "He staggers back, bleeding. Behind him the fog closes."), "Behind him the fog closes.");
  });
  test("a sentence that points at nobody, or tells more than how the blow was taken, stays", () => {
    for (const next of [
      "It is raining again.",
      "Ihr steht vor dem offenen Tor.",
      "Il y a une porte au nord.",
      "She points at the north door, which stands open on a stair going down, and says the captain went that way an hour ago.",
    ]) {
      assert.equal(withoutOrphans(`The veteran's blade bites into Isk's arm. ${next} The fog closes.`, `${next} The fog closes.`), `${next} The fog closes.`);
    }
    assert.equal(withoutOrphans("Die Klinge trifft Isk. Ihr Schwert sinkt. Der Nebel kommt.", "Ihr Schwert sinkt. Der Nebel kommt."), "Der Nebel kommt.");
  });
  test("a paragraph that opened on a pronoun of its own keeps it, and nothing changes without a cut", () => {
    const before = "The gate shuts.\n\nShe waits. The veteran's blade bites into Isk's arm.";
    assert.equal(withoutOrphans(before, "The gate shuts.\n\nShe waits."), "The gate shuts.\n\nShe waits.");
    assert.equal(withoutOrphans("He waits. It rains.", "He waits. It rains."), "He waits. It rains.");
  });
});
