// Small slips in a finished passage, mended by the server, and the refrain
// note (full arc run 2026-12-28, #96 and #97). The texts are the run's own.
import { describe, expect, it } from "vitest";
import { stopWordsFor } from "../src/lib/language/language.ts";
import { phraseVarietyNote, repeatedPhrase, tagsInPresent, withoutLoneStars } from "../src/lib/dm/text-repair-logic.ts";

describe("an emphasis mark with no partner", () => {
  it("goes, and the words stay", () => {
    expect(withoutLoneStars('The two blue flames lean toward each other across the fog.* And then a sound like a page turning: *"We have many names."')).toBe('The two blue flames lean toward each other across the fog. And then a sound like a page turning: "We have many names."');
    expect(withoutLoneStars("He is *choosing, the way a card-sharp does.")).toBe("He is choosing, the way a card-sharp does.");
  });
  it("leaves a pair, bold, a bullet and a footnoted sum alone", () => {
    for (const text of ["He is *choosing*, the way a card-sharp does.", "**The gate** stands open.", "* a rope\n* a lamp", "*Banner still burning, three of them at the door.* Then silence.", "The *second* lamp and the *third*.", "***", "No mark here.", "*Dear Isk,\nthe lamp is out.\nCome home.*"]) {
      expect(withoutLoneStars(text)).toBe(text);
    }
  });
});

describe("a tag that slips into the past", () => {
  const scene = "Reed looks up and is still. He holds the order flat and has no word for it. The lamp stands between them, and nobody comes.";
  it("is told in the story's own tense", () => {
    expect(tagsInPresent(`"Say it to my face." Sarnivax said. ${scene}`, "english")).toBe(`"Say it to my face." Sarnivax says. ${scene}`);
    expect(tagsInPresent(`"I make maps too," she said, flat. ${scene}`, "english")).toBe(`"I make maps too," she says, flat. ${scene}`);
  });
  it("stays in a story told in the past, in reported speech, and at a table of another language", () => {
    const past = '"Go," she said. The door was shut and the lamp had gone out. He looked back once and turned away.';
    expect(tagsInPresent(past, "english")).toBe(past);
    const told = `${scene} Reed said the lamp went out on the ninth day.`;
    expect(tagsInPresent(told, "english")).toBe(told);
    for (const spoken of ['"You asked me what the lamp did when it went," she says.', '"Voss said the road holds."', '*"We asked to wait for the dawn.', '"She asked to read the ending," the old teacher says.']) {
      expect(tagsInPresent(`${spoken} ${scene}`, "english")).toBe(`${spoken} ${scene}`);
    }
    expect(tagsInPresent(`"Go," Reed said. ${scene}`, "german")).toBe(`"Go," Reed said. ${scene}`);
  });
});

describe("a refrain", () => {
  const stop = stopWordsFor("english");
  const three = [
    "The tower is ahead. It is a day's walk at best, and the pay falls due there. Isk hums.",
    "Dust lifts off the road. A day's walk at best, and the pay falls due there, says nobody.",
    "The dunes give way to glass; it is a day's walk at best, and the pay falls due there.",
  ];
  it("is found in three replies running, and named to the model", () => {
    expect(repeatedPhrase(three, stop)).toContain("walk at best and the pay falls due there");
    expect(phraseVarietyNote("a day s walk")).toMatch(/^\[Variety\]/);
  });
  it("is not two replies, a line said aloud, or words every story uses", () => {
    expect(repeatedPhrase(three.slice(1), stop)).toBeNull();
    expect(repeatedPhrase(three.map(() => 'Ode laughs. "The seven lamps burn for all of us."'), stop)).toBeNull();
    expect(repeatedPhrase(["He is on the other side of it now.", "She is on the other side of it.", "It is on the other side of it."], stop)).toBeNull();
  });
});
