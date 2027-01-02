// The narrator's habits (src/lib/dm/narration-habit-logic.ts): what comes back
// in other words, told to the model as one nudge. The passages are cut from
// two full campaigns of 2026-12-26 and 28.
import { describe, expect, it } from "vitest";
import { habitNote } from "../src/lib/dm/narration-habit-logic.ts";
import { stopWordsFor } from "../src/lib/language/language.ts";

const plain = [
  'Reed sets the crate down. "Two silver, and you carry it yourself," he says.',
  '"Not that one," Marta calls from the ladder. She throws the key and Isk catches it.',
  "Rain comes in under the door. The dog drinks some of it. \"He was thirsty all day,\" the girl says.",
  'Bram counts nine lamps and writes ten. "Close enough for the guild," he says.',
];
const three = (line) => [plain[0], ...[1, 2, 3].map((at) => `${plain[at]} ${line}`)];

describe("a habit", () => {
  it("is nothing in replies that have none", () => {
    expect(habitNote(plain, "english")).toBe("");
    expect(habitNote([], "english")).toBe("");
  });
  it("is told once three of the last four replies share it, and no sooner", () => {
    expect(habitNote(three("The lamp is out — the wick is dry."), "english")).toMatch(/^\[Variety\] .*long dash/);
    expect(habitNote(three("The lamp is out — the wick is dry.").slice(0, 3), "english")).toBe("");
    // One reply without it does not end it; two do.
    const dash = "The lamp is out — the wick is dry.";
    const [a, b, c, d] = plain;
    expect(habitNote([`${a} ${dash}`, `${b} ${dash}`, `${c} ${dash}`, d], "english")).toMatch(/long dash/);
    expect(habitNote([`${a} ${dash}`, `${b} ${dash}`, c, d], "english")).toBe("");
  });
  it("is heard in other words: a hush, a denial, a question", () => {
    expect(habitNote([plain[0], `${plain[1]} The yard goes quiet.`, `${plain[2]} Nobody breaks the silence.`, `${plain[3]} Even the mule stands still.`], "english")).toMatch(/silence or somebody going still/);
    expect(habitNote([plain[0], `${plain[1]} It is not a threat, but a sum.`, `${plain[2]} The mark isn't ink; it's rust.`, `${plain[3]} She is not angry, only tired.`], "english")).toMatch(/what a thing is not/);
    expect(habitNote([plain[0], `${plain[1]} What do you do?`, `${plain[2]} Do you follow her?`, `${plain[3]} Where does Isk look first?`], "english")).toMatch(/ended on a question/);
  });
  it("is the same first word, or nobody speaking, in any language", () => {
    const german = ["Der Regen hört auf. Der Hof ist leer.", "Der Wagen steht am Tor. Ein Rad fehlt.", "Der Schmied hebt den Hammer und lässt ihn sinken.", "Der Hund läuft voraus."];
    expect(habitNote(german, "german")).toMatch(/almost nobody speak/);
    expect(habitNote(german.map((line) => `${line} „Kommt mit mir“, sagt er.`), "german")).toMatch(/opened on the word "der"/);
  });
  it("leaves another language's own dashes and words alone", () => {
    const dash = three("La lámpara — dice — está apagada, en silencio.").map((line, at) => `${["Uno", "Dos", "Tres", "Cuatro"][at]}. ${line}`);
    expect(habitNote(dash, "spanish")).toBe("");
  });
  it("is told one at a time, and they take turns", () => {
    const both = plain.map((line, at) => `${line} The lamp is out — the wick is dry.${at ? " What do you do?" : ""}`);
    const told = [both, [plain[0], ...both]].map((replies) => habitNote(replies, "english"));
    for (const note of told) {
      expect(note.match(/\[Variety\]/g)).toHaveLength(1);
    }
    expect(told.map((note) => (/long dash/.test(note) ? "dash" : /question/.test(note) ? "question" : note)).sort()).toEqual(["dash", "question"]);
  });
  it("is read in the story, not in what is said aloud", () => {
    const said = plain.map((line) => `${line} "Keep quiet, it is not him, but his brother."`);
    expect(habitNote(said, "english")).toBe("");
  });
  // Full epic run 2027-01-01, C14: the line the note asked for was given to a
  // player's own hero twice, and once to nobody.
  it("that asks for a spoken line says whose, and never a hero's", () => {
    const silent = ["Rain on the tiles.", "A cart rolls by.", "Smoke over the yard.", "Two gulls fight for a crust."];
    expect(habitNote(silent, "english", ["Wendel Ash", "Bren Tarrow", "Sela Crone"])).toMatch(/Open on what Wendel Ash or Bren Tarrow says.*say who speaks.*hero is given no line/);
    expect(habitNote(silent, "english")).toMatch(/no player's hero/);
    const same = plain.map((line) => `Hedda waits. ${line}`);
    expect(habitNote(same, "english", ["Wendel Ash"])).toMatch(/what Wendel Ash says or does, and give no hero a line: its first word is not "hedda"/);
  });
  it("is a phrase four of the last twenty tellings lean on, and no place's name", () => {
    const pencil = "Wendel taps the worn nub of his pencil on the slate. A bell hangs in the Hall of the Drowned Bell.";
    const many = Array.from({ length: 16 }, (_, at) => `"${at} silver," he says. Crate ${at} stands by door ${at}.${at % 4 === 0 ? ` ${pencil}` : ""}`);
    const note = habitNote(many, "english", [], stopWordsFor("english"));
    expect(note).toMatch(/^\[Variety\] Your last replies keep coming back to the same words: .*the worn nub of his pencil/);
    expect(note).not.toMatch(/drowned/i);
    expect(habitNote(many.slice(0, 12), "english", [], stopWordsFor("english"))).not.toMatch(/same words/);
    // What people say aloud is their own way of talking.
    expect(habitNote(many.map((text) => text.replace(pencil, `"I keep the worn nub of his pencil," she says.`)), "english", [], stopWordsFor("english"))).not.toMatch(/same words/);
  });
});
