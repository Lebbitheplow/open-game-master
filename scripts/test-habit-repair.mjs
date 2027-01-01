// Habits of the telling mended in code (src/lib/dm/habit-repair-logic.ts).
// The sentences are the full epic run's of 2027-01-01 (C15).
import { describe, expect, it } from "vitest";
import { withoutHandingOver, withoutLongDashes } from "../src/lib/dm/habit-repair-logic.ts";

const plain = (text, language = "english") => withoutLongDashes(text, language);

describe("the long dash", () => {
  it("is a comma before what goes on with the sentence, and a stop before a sentence of its own", () => {
    for (const [told, left] of [
      ["Bren Tarrow looks at the axe, then at the door behind her, and says nothing \u2014 but his blade-hand does not drop.", "Bren Tarrow looks at the axe, then at the door behind her, and says nothing, but his blade-hand does not drop."],
      ["Fen's ear to the second passage catches the tide's slow breath and nothing else \u2014 no oars, no boots, no third set of feet coming down the channel.", "Fen's ear to the second passage catches the tide's slow breath and nothing else, no oars, no boots, no third set of feet coming down the channel."],
      ["Fen moves first, hidden and off his own ground \u2014 he has the bells' lines.", "Fen moves first, hidden and off his own ground. He has the bells' lines."],
      ["It rings out of the water itself \u2014 a brass note under the wind \u2014 and nobody speaks.", "It rings out of the water itself, a brass note under the wind, and nobody speaks."],
      ["The watch officer hands it back without letting go at the wrong moment \u2014 a man who has been trained to check paper.", "The watch officer hands it back without letting go at the wrong moment, a man who has been trained to check paper."],
    ]) {
      expect(plain(told)).toBe(left);
    }
  });
  it("stays where a comma would run two sentences together, or where nothing says which it is", () => {
    for (const told of [
      "Wendel Ash hangs back by the bell crate \u2014 a chart-keeper has no business with a cutlass.",
      "The basin is open to them now \u2014 the boat is ready to go.",
      "It's Jory's move \u2014 anything else, or does he end his turn?",
      "Charm Person does not land on the oilskin man \u2014 his will is a harder thing \u2014 but Vesper's paper does.",
      "A pause \u2014 and then nothing.",
    ]) {
      expect(plain(told)).toBe(told);
    }
  });
  it("stays in speech, in what is set apart and in another table language", () => {
    for (const told of [
      "\"Strokes? No \u2014 and those numbers you read, they are not strokes \u2014 \" He stops.",
      "\"I never saw her name,\" he says, and the pen stops \u2014 \"and I never will.\"",
      "- A chart-plate \u2014 with a coast drawn on it in raised line",
      "On the door stands *Keep out of the chapel \u2014 and keep your lamp low*.",
    ]) {
      expect(plain(told)).toBe(told);
    }
    const spanish = "La l\u00e1mpara se apaga despacio \u2014 y nadie habla.";
    expect(plain(spanish, "spanish")).toBe(spanish);
  });
});

describe("the line that hands the turn over", () => {
  const cut = (text, language = "english") => withoutHandingOver(text, language);
  it("goes from the end of a passage that told something", () => {
    for (const [told, left] of [
      ["The slipway hangs taut and singing. The grey coat has not moved. What the party does next is theirs to decide.", "The slipway hangs taut and singing. The grey coat has not moved."],
      ["The ship is there, waiting.\n\nWhat the party does next, and how Vesper plays the captain, is theirs.", "The ship is there, waiting."],
      ["The labourer is waiting on a name. What she gives him, or whether Hedda steps in first, is the players' call.", "The labourer is waiting on a name."],
      ["The water runs east into the dark, and the choice of what to do with the source of the rot is theirs.", "The water runs east into the dark."],
    ]) {
      expect(cut(told)).toBe(left);
    }
  });
  it("stays when it is the whole answer, tells something, or is not the end", () => {
    for (const told of [
      "What the party does next is theirs to decide.",
      "The cutlass by the rail is theirs to take; so is the ship.",
      "The choice is theirs: follow Muriella to the gap, or take the argument somewhere else.",
      "He bows. What the party found is theirs to keep, by the harbour's own law.",
      "He waits. What the party does next is theirs to decide. Then the bell rings.",
      "The crew divides the purse. What the captain took is his.",
    ]) {
      expect(cut(told)).toBe(told);
    }
    const german = "Der Graue wartet. Was die Gruppe tut, ist ihre Sache.";
    expect(cut(german, "german")).toBe(german);
  });
});
