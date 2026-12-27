// The many ways people make an adventure PDF, read by the import
// (src/lib/pdf-import/*). Each case here is one a real free adventure set
// its pages in, made again with words of our own: a word processor's bold
// capitals, a slide deck's sentences as large as titles, a print driver's
// misnamed "fi", a dungeon keyed across chapters, stat blocks in Spanish and
// French, maps gathered at the back. No model and no database.
import assert from "node:assert/strict";
import { PDFDocument, setGraphicsState, StandardFonts } from "pdf-lib";
import { suite } from "./lib/enforce-harness.mjs";
import { gridMap, png } from "./lib/pdf-fixture.mjs";
import { readPdfInNode } from "./lib/pdf-read-node.mjs";
import { layoutBlocks } from "../src/lib/pdf-import/layout-logic.ts";
import { buildDraft } from "../src/lib/pdf-import/draft-logic.ts";
import { mergeFindings, NO_FINDINGS } from "../src/lib/pdf-import/ai-logic.ts";
import { withStory } from "../src/lib/pdf-import/story-logic.ts";
import { partyOf } from "../src/lib/pdf-import/party-logic.ts";
import { bookTitle } from "../src/lib/pdf-import/book-title-logic.ts";
import { oddLetters } from "../src/lib/pdf-import/odd-letter-logic.ts";
import { describePictures } from "../src/lib/pdf-import/picture-kind-logic.ts";
import { detectGrid } from "../src/lib/pdf-import/grid-find-logic.ts";
import { readsAsProse, textOf } from "../src/lib/pdf-import/runs-logic.ts";
import { areaOf } from "../src/lib/pdf-import/tables-logic.ts";

const { test, finish } = suite("test-pdf-books");

// ---- a page set by hand ----

const FONTS = [{ name: "Serif", bold: false, italic: false }, { name: "Serif-Bold", bold: true, italic: false }];
const WIDE = 0.5;
// Lines of words top down: a string is a paragraph of the book's own size,
// ["words", { z, bold, x, y, gap }] anything else.
function page(n, lines, more = {}) {
  const runs = [];
  let y = 80;
  for (const line of lines) {
    const [text, { z = 10, bold = false, x = 60, gap = z * 0.9, y: at } = {}] = Array.isArray(line) ? line : [line];
    y = at ?? y + gap;
    const fits = Math.floor((552 - x) / (z * WIDE));
    let row = "";
    const put = () => {
      runs.push({ s: row, x, y, w: row.length * z * WIDE, z, f: bold ? 1 : 0 });
      y += z * 1.25;
      row = "";
    };
    for (const word of text.split(" ")) {
      if (row && row.length + 1 + word.length > fits) put();
      row = row ? `${row} ${word}` : word;
    }
    put();
  }
  return { n, w: 612, h: 792, runs, boxes: [], pictures: [], ...more };
}
const title = (text, z = 20) => [text, { z, bold: true, gap: z * 1.4 }];
const book = (pages, more = {}) => ({ fileName: "book.pdf", title: "The Test", pageCount: pages.length, outline: [], fonts: FONTS, pages, ...more });
const blocksOf = (...pages) => layoutBlocks(pages, FONTS);
const headings = (blocks) => blocks.filter((block) => block.kind === "heading").map((block) => block.text);
const read = (pages, more, pictures = []) => withStory(buildDraft(book(pages, more), pictures));
const scenes = (draft) => draft.records.filter((record) => record.kind === "beat" && record.data.beatKind !== "backstory").map((record) => record.name);

const TALE = "The ferryman has not come back from the far bank, and his lamp still burns there every night. The village will pay whoever goes to look. ";
const HALL = "The door on the north wall is barred from inside. Rain comes through the ceiling and pools on the floor. ";
const long = (text, times = 3) => text.repeat(times).trim();

// ---- titles ----

await test("A sentence set as large as a title is not one; a title's two lines and a number's title are one heading.", () => {
  assert.ok(readsAsProse("You wake to the sound of oars. Someone is on the river."));
  assert.ok(readsAsProse("and the lamp went out for good"));
  assert.ok(!readsAsProse("What the Ferryman Saw"));
  const blocks = blocksOf(
    page(1, [
      ["The Lamp Upon", { z: 24, bold: true, x: 200 }],
      ["the Far Bank", { z: 24, bold: true, x: 206, gap: 2 }],
      long(TALE),
      ["You wake to the sound of oars. Someone is out there on the river, and they are calling your name.", { z: 14, bold: true, gap: 30 }],
      long(TALE),
    ]),
  );
  assert.deepEqual(headings(blocks), ["The Lamp Upon the Far Bank"]);
  const draft = read([page(1, [title("The Far Bank", 28), long(TALE)]), page(2, [title("ENCOUNTER 1:"), ["A COLD LANDING", { z: 20, bold: true, gap: 6 }], long(TALE), title("ENCOUNTER 2:"), ["THE FERRYMAN", { z: 20, bold: true, gap: 6 }], long(TALE)])]);
  assert.deepEqual(scenes(draft).map((name) => name.toLowerCase()), ["encounter 1: a cold landing", "encounter 2: the ferryman"]);
});

await test("A title with its letters set apart, or built of pieces that lap, is read as its words.", () => {
  const run = (s, x, w) => ({ s, x, y: 100, w, z: 20, f: 0 });
  assert.equal(textOf([run("D E A T H", 50, 90), run("H O U S E", 160, 90)]), "DEATH HOUSE");
  assert.equal(textOf([run("Appen", 50, 50), run("ndix", 90, 40)]), "Appendix");
});

await test("A chapter's tall first letter goes back to its word.", () => {
  const set = (cap, rest) => page(1, [title("Chapter 1"), [cap, { z: 36, y: 160 }], [rest, { x: 86, y: 140 }], long(`${TALE}His lamp burns after dark. A light is seen. `)]);
  assert.ok(blocksOf(set("T", "he river runs cold here, and nobody swims.")).some((block) => /The river runs cold/.test(block.text)));
  assert.ok(blocksOf(set("A", "light is seen after dark, and nobody swims.")).some((block) => /A light is seen after dark/.test(block.text)));
});

await test("Running heads are not chapters, and a contents page's titles are not the chapters it lists.", () => {
  const names = ["The Landing", "The Causeway", "The Lamp Room", "The Far Shore", "Homeward"];
  const past = page(2, [title("Background"), long(TALE)]);
  const pages = names.map((name, index) => page(index + 3, [["THE FAR BANK", { z: 14, bold: true, y: 60 }], [name, { z: 20, bold: true, y: 120 }], long(TALE)]));
  const draft = read([page(1, [title("Contents"), ...names.map((name, index) => [`${name} ${index + 3}`, { z: 16, bold: true }])]), past, ...pages]);
  assert.deepEqual(scenes(draft), names);
});

await test("A list keeps its dots, whatever font drew them, and each point is a paragraph.", () => {
  const dot = (y, s) => [["\uf0b7", { x: 60, y }], [s, { x: 84, y }]];
  const blocks = blocksOf(page(1, [title("Rumors"), long(TALE), ...dot(300, "The lamp was lit by the dead."), ...dot(316, "The ferry sank last winter."), ...dot(332, "Nobody owns the far bank.")]));
  assert.deepEqual(blocks.filter((block) => block.text.startsWith("\u2022 ")).map((block) => block.text), ["\u2022 The lamp was lit by the dead.", "\u2022 The ferry sank last winter.", "\u2022 Nobody owns the far bank."]);
});

// ---- letters a font misnames ----

await test("The one shape a font misnames is read by its look, and a figure stays a figure.", () => {
  // Each letter's ink is a mark of its own; the font numbers them from 33.
  const drawn = ["T", "h", "e", "r", "i", "v", "n", "d", "l", "o", "fi", "5"];
  const ink = (letter) => {
    const cells = new Array(256).fill(0);
    cells[drawn.indexOf(letter)] = 1;
    return { cells, filled: cells, top: 0.7, bottom: 0, width: 0.5 };
  };
  const codes = new Map(drawn.map((letter, at) => [letter === "fi" ? 50 : letter === "5" ? 53 : 65 + at, letter]));
  const code = new Map([...codes].map(([number, letter]) => [letter, number]));
  const font = {
    shapes: new Map([...codes].map(([number, letter]) => [number, letter])),
    // "2" and "5" are the codes 50 and 53 by their own numbers.
    named: new Map([...codes].map(([number, letter]) => [number, letter === "fi" ? "2" : letter])),
  };
  const run = (...letters) => ({ font: "F", codes: letters.map((letter) => code.get(letter)), transform: [], width: 0 });
  const known = drawn.map((letter) => ({ letter, ink: ink(letter) }));
  const mended = oddLetters([run("fi", "n", "d"), run("fi", "l", "l"), run("5", "T", "h")], font, ink, known);
  assert.deepEqual([...mended], [[50, "fi"]]);
  // Beside figures it is the figure the book says it is.
  assert.equal(oddLetters([run("fi", "5"), run("5", "fi")], font, ink, known).size, 0);
});

// ---- places ----

await test("Rooms are known however a book keys them, and a dungeon told over chapters is one place.", () => {
  const cases = [["AREA 8A: The Plunder", "8A", "The Plunder"], ["K1: Main Bar", "K1", "Main Bar"], ["5- Office", "5", "Office"], ["Sala 3. La cripta", "3", "La cripta"], ["12. Lamp Room", "12", "Lamp Room"]];
  for (const [text, key, name] of cases) assert.deepEqual([areaOf(text)?.key, areaOf(text)?.name], [key, name], text);
  assert.equal(areaOf("The year 1200"), null);
  const draft = read([
    page(1, [title("The Lamp Tower", 28), long(TALE), title("The Cellar"), long(TALE), title("Area 1: Landing", 14), long(HALL), title("Area 2: Boat Store", 14), long(HALL)]),
    page(2, [title("The Middle Floors"), long(TALE), title("Area 3: Kitchen", 14), long(HALL)]),
    page(3, [title("The Top"), long(TALE), title("Area 4: Lamp Room", 14), long(HALL)]),
  ], { title: "The Lamp Tower" });
  const rooms = draft.records.filter((record) => record.kind === "location" && record.data.areaKey);
  assert.deepEqual(rooms.map((room) => room.name), ["1. Landing", "2. Boat Store", "3. Kitchen", "4. Lamp Room"]);
  assert.deepEqual([...new Set(rooms.map((room) => room.data.partOf))], ["The Lamp Tower"]);
});

// ---- people ----

await test("People are found in a line, in a sentence and in a chapter of their own; a kind of creature is not one.", () => {
  const draft = read([
    page(1, [
      title("The Lamp Upon the Water", 28),
      long(TALE),
      title("The Quay"),
      `${long(TALE)} Wren Calloway (LG halfling sailor) waves the heroes over and asks for help.`,
      title("Who Is Here"),
      "Captain Ilse Marrable, CG human veteran",
      "\u2022 Wants: To see her brother home.",
      "\u2022 Secret: She lit the lamp herself.",
      long(TALE),
    ]),
    page(2, [title("Notable NPCs"), title("Old Tobbin Reeve", 14), "A ferryman of seventy who has not slept in a week. He hums when he lies.", title("Sable Orrin", 14), "She keeps the inn and hears everything said in it."]),
  ]);
  const people = draft.records.filter((record) => record.kind === "npc");
  assert.deepEqual(people.map((person) => person.name).sort(), ["Captain Ilse Marrable", "Old Tobbin Reeve", "Sable Orrin", "Wren Calloway"]);
  const captain = people.find((person) => person.name.startsWith("Captain"));
  assert.deepEqual([captain.data.race, captain.data.role, captain.data.goals, captain.data.secret], ["human", "veteran", "To see her brother home.", "She lit the lamp herself."]);
});

// ---- stat blocks ----

const attack = "**Lanza.** Ataque de arma cuerpo a cuerpo: +4 a impactar, alcance 5 pies, un objetivo. Impacto: 5 (1d6 + 2) de da\u00f1o perforante.";
await test("A stat block in Spanish or French, or run into one paragraph, is a monster.", () => {
  const monsters = (...lines) => read([page(1, [title("El Faro", 28), long(TALE), title("Ap\u00e9ndice"), ...lines])]).records.filter((record) => record.kind === "monster");
  const [guard] = monsters(title("Vig\u00eda del faro", 14), "Humanoide Mediano, neutral", "Clase de Armadura 13 (armadura de cuero)", "Puntos de golpe 22 (4d8 + 4)", "Velocidad 30 pies", "FUE DES CON INT SAB CAR", "14 (+2) 12 (+1) 13 (+1) 10 (+0) 11 (+0) 9 (-1)", "Sentidos Percepci\u00f3n pasiva 10", "Idiomas com\u00fan", "Desaf\u00edo 1/2 (100 PX)", "Acciones", attack.replace(/\*\*/g, ""));
  assert.equal(guard.name, "Vig\u00eda del faro");
  assert.match(JSON.stringify(guard.data), /"armou?r_?class":13|"ac":13/i);
  const [wolf] = monsters(title("Loup des mar\u00e9es", 14), "B\u00eate de taille M, non align\u00e9", "Classe d'armure 12", "Points de vie 16 (3d8 + 3)", "Vitesse 12 m", "FOR DEX CON INT SAG CHA", "13 (+1) 14 (+2) 12 (+1) 3 (-4) 12 (+1) 6 (-2)", "Sens Perception passive 13", "Langues -", "Puissance 1/4 (50 PX)");
  assert.equal(wolf.name, "Loup des mar\u00e9es");
  assert.match(JSON.stringify(wolf.data), /40/, "12 m is 40 feet");
  const [eel] = monsters(title("Lamp Eel", 14), "Medium beast, unaligned", "Armor Class 12 Hit Points 18 (4d8) Speed 5 ft., swim 40 ft. STR DEX CON INT WIS CHA 12 (+1) 15 (+2) 10 (+0) 2 (-4) 10 (+0) 4 (-3) Senses passive Perception 10 Languages - Challenge 1/4 (50 XP) Actions Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) piercing damage.");
  assert.equal(eel.name, "Lamp Eel");
  // A narrow box breaks the six scores over three rows.
  const [broken] = monsters(title("Lamp Crab", 14), "Small beast, unaligned", "Armor Class 14", "Hit Points 9 (2d6 + 2)", "Speed 20 ft.", "STR DEX CON", "13 (+1) 11 (+0) 12 (+1)", "INT", "1 (-5)", "WIS CHA", "10 (+0) 3 (-4)", "Senses passive Perception 10", "Languages -", "Challenge 1/8 (25 XP)");
  assert.ok(!broken.check.some((note) => /ability scores/.test(note)), "the six scores were not joined");
});

// ---- what the book is ----

await test("The party is read in the words and the language a book says it in.", () => {
  const cases = [
    ["for 4 to 6 characters of 3rd level", 4, 3],
    ["A Level 5 one-shot for four players", 4, 5],
    ["Pour 4 personnages de niveau 3", 4, 3],
    ["Aventura para 5 personajes de nivel 2", 5, 2],
    ["Ein Abenteuer f\u00fcr vier Charaktere der Stufe 1", 4, 1],
    ["for 3 to 5 5th-level players", 3, 5],
  ];
  for (const [words, size, level] of cases) {
    const party = partyOf(words);
    assert.deepEqual([party?.size, party?.level], [size, level], words);
  }
  assert.deepEqual([partyOf("Nothing said.", "The Far Bank Level 2.pdf")?.level, partyOf("Each time one character is hurt, the level rises.")], [2, null]);
});

await test("A book is called what its cover says, not what a program or a draft called the file.", () => {
  const cover = blocksOf(page(1, [title("The Lamp Upon the Water", 30), long(TALE)]));
  const called = (fileName, meta = "") => bookTitle({ fileName, title: meta }, cover);
  assert.equal(called("The_Lamp_Upon_the_Water_V8-1.pdf"), "The Lamp Upon the Water");
  assert.equal(called("lamp-water.pdf", "Microsoft Word - The Lamp Upon the Water.docx"), "The Lamp Upon the Water");
  assert.equal(called("scan0001.pdf", "PowerPoint Presentation"), "The Lamp Upon the Water");
  assert.equal(called("x.pdf", "The Lamp Upon the Water V8"), "The Lamp Upon the Water");
});

await test("Credits, an advert, a list of stat blocks and the appendices are not scenes; a box for the GM is not read aloud.", () => {
  const draft = read([
    page(1, [title("The Far Bank", 28), title("Background"), long(TALE, 4)]),
    page(2, [title("The Landing"), long(TALE), title("The Lamp Room"), long(TALE)]),
    page(3, [title("Credits"), "Writing: A. Example. Editing: B. Example. Layout: C. Example. Art: D. Example. Playtesters: E, F and G.", title("Stat Blocks"), long(TALE), title("Appendix A: Handouts"), long(TALE)]),
  ]);
  assert.deepEqual(scenes(draft), ["The Landing", "The Lamp Room"]);
});

await test("A scene carries the parts set under its own small titles.", () => {
  const draft = read([page(1, [title("The Far Bank", 28), title("Background"), long(TALE), title("An Evening at the Inn"), "Use some or all of these to bring the heroes in, on any evening of rain:", ["Appeal to Coin", { bold: true }], "The innkeeper offers forty silver for word of the ferryman.", ["Appeal to Pity", { bold: true }], "The ferryman's daughter has stopped speaking.", title("The Landing"), long(TALE)])]);
  const rumors = draft.records.find((record) => record.kind === "beat" && record.name === "An Evening at the Inn");
  assert.match(rumors.data.body, /Appeal to Coin: The innkeeper offers forty silver[\s\S]*Appeal to Pity: The ferryman's daughter/);
});

// ---- the book and a model's telling of it ----

const landing = "The ferry grounds on black shingle and the lamp above goes dark. A hooded woman counts the heroes twice and asks which of them has drowned before.";
const lampRoom = "Glass crunches underfoot where the lantern burst. The keeper, Tobbin Reeve, hides behind the oil casks and will bargain for his life.";
const twiceTold = (found, more = "") => {
  const draft = buildDraft(book([
    page(1, [title("The Lamp Tower", 28), title("Background"), "Forty years ago the keeper sold the light to a thing beneath the river, and the village has paid it a sailor every winter since."]),
    page(2, [title("The Black Shingle"), landing, title("The Burst Lantern"), `${lampRoom} ${more}`, title("Area 1: Oil Store", 14), long(HALL), title("Area 2: Keeper's Bed", 14), long(HALL)]),
    page(3, [title("Dramatis Personae"), "Captain Ilse Marrable, CG human veteran", "\u2022 Wants: To see her brother home.", "Tobbin Reeve, N human commoner", "\u2022 Wants: To be forgiven."]),
  ]), []);
  const chunk = { index: 0, title: "", path: [], pages: [1, 3], text: "" };
  return withStory(mergeFindings(draft, [{ chunk, found: { ...NO_FINDINGS, ...found } }]));
};
const telling = (name, kind, summary, where = "", npc = "") => ({ title: name, kind, summary, place: where, npc });

await test("A model's scenes add to the book's own and never tell them twice.", () => {
  const draft = twiceTold({
    scenes: [
      telling("Arrival at night", "npc_moment", "The ferry grounds on black shingle; a hooded woman counts the heroes and asks who has drowned.", "", "Ilse Marrable, a sailor"),
      telling("Bargain in the glass", "encounter", "Among the crunching glass of the burst lantern, Tobbin hides behind oil casks and bargains.", "Area 1", "Tobbin"),
      telling("The old sale", "backstory", "Forty years ago the keeper sold the light to a thing beneath the river, and the village has paid a sailor every winter."),
      telling("A wedding upriver", "hook", "Two families quarrel over an orchard, a dowry and a stolen fiddle."),
    ],
  });
  const beats = draft.records.filter((record) => record.kind === "beat");
  assert.deepEqual(beats.map((beat) => beat.name), ["Background", "A wedding upriver", "The Black Shingle", "The Burst Lantern"]);
  const [, , shingle, lantern] = beats;
  assert.match(shingle.data.body, /asks which of them has drowned before/, "the book's own words stay");
  assert.deepEqual([shingle.data.beatKind, shingle.data.npc], ["npc_moment", "Captain Ilse Marrable"]);
  assert.deepEqual([lantern.data.beatKind, lantern.data.place, lantern.data.npc], ["encounter", "The Burst Lantern", "Tobbin Reeve"]);
  assert.deepEqual(withStory(draft).records.map((record) => [record.name, record.data.order]), draft.records.map((record) => [record.name, record.data.order]), "a second pass changed the story");
});

await test("What a model finds in a chapter many pages long stands after the chapter's card.", () => {
  const draft = twiceTold({ scenes: [telling("Bargain in the glass", "encounter", "Among the crunching glass of the burst lantern, Tobbin hides behind oil casks and bargains.")] }, long(TALE, 80));
  assert.deepEqual(scenes(draft), ["The Black Shingle", "The Burst Lantern", "Bargain in the glass"]);
});

await test("A person or a room the model names in other words is the one the book has; a family's shared name is nobody's.", () => {
  const person = (name, more = {}) => ({ name, role: "", race: "", gender: "", attitude: "indifferent", description: "", personality: "", goals: "", secret: "", location: "", faction: "", statBlock: "", ...more });
  const place = (name) => ({ name, description: "Smells of oil.", partOf: "", connections: [] });
  const draft = twiceTold({
    npcs: [person("Ilse Marrable", { secret: "She lit the lamp." }), person("Tobbin"), person("Joan Harrow"), person("Peter Harrow"), person("Harrow")],
    places: [place("Area 1: Oil Store"), place("The Oil Store (tower)"), place("Marrow Bridge"), place("La Halte du Pont"), place("Halte du Pont"), place("Antre du Passeur"), place("L\u2019antre du Passeur")],
  });
  const names = (kind) => draft.records.filter((record) => record.kind === kind).map((record) => record.name);
  assert.deepEqual(names("npc"), ["Captain Ilse Marrable", "Tobbin Reeve", "Joan Harrow", "Peter Harrow", "Harrow"]);
  assert.equal(draft.records.find((record) => record.name === "Captain Ilse Marrable").data.secret, "She lit the lamp.");
  assert.equal(names("location").filter((name) => /oil store/i.test(name)).length, 1);
  assert.ok(names("location").includes("Marrow Bridge"));
  assert.deepEqual(names("location").filter((name) => /halte|antre/i.test(name)), ["La Halte du Pont", "Antre du Passeur"], "an article makes no second place");
});

// ---- maps and pictures ----

const picture = (id, more = {}) => ({ id, x: 80, y: 160, w: 450, h: 450, pw: 900, ph: 900, hash: "", drawn: false, scan: false, ...more });
const upload = (number, one) => ({ picture: one, page: number, width: 900, height: 900, grid: null });
const kinds = (pages, uploads) => describePictures(pages, uploads).map((each) => [each.id, each.kind, each.title ?? ""]);

await test("Maps gathered at the back are maps by the page that says so, each with its place's name; a contents page starts none.", () => {
  const art = picture("a1", { w: 200, h: 200 });
  const pages = [
    page(1, [title("Contents"), "The Landing 2", "Appendix A: Maps 4"], { pictures: [art] }),
    page(2, [title("The Landing"), long(TALE, 8)], { pictures: [picture("a2", { y: 420, w: 200, h: 200 })] }),
    page(3, [title("The Lamp Room"), long(TALE, 8)]),
    page(4, [title("Appendix A: Maps"), title("The Landing Stage", 16)], { pictures: [picture("m1", { y: 200 })] }),
    page(5, [title("The Lamp Tower", 16)], { pictures: [picture("m2")] }),
    page(6, [title("Appendix B: Handouts"), title("The Ferryman's Letter", 16)], { pictures: [picture("h1", { y: 200 })] }),
  ];
  const found = kinds(pages, pages.flatMap((each) => each.pictures.map((one) => upload(each.n, one))));
  assert.deepEqual(found.map(([id, kind]) => [id, kind]), [["a1", "art"], ["a2", "art"], ["m1", "map"], ["m2", "map"], ["h1", "art"]]);
  assert.deepEqual(found.filter(([, kind]) => kind === "map").map(([, , name]) => name), ["The Landing Stage", "The Lamp Tower"]);
});

await test("On a one-page adventure the drawing its rooms are keyed to is the map.", () => {
  const rooms = ["1. Landing: wet stone.", "2. Boat store: two hulls.", "3. Kitchen: the fire is lit.", "4. Lamp room: nobody."];
  const one = (lines) => {
    const at = picture("m1", { y: 360, h: 380 });
    return kinds([page(1, [title("The Lamp Tower", 28), ...lines], { pictures: [at] })], [upload(1, at)]);
  };
  assert.deepEqual(one(rooms), [["m1", "map", "The Lamp Tower"]]);
  assert.equal(one([long(TALE)])[0][1], "art");
});

await test("A faint grid is found under dark walls, and none in a painting's grain.", () => {
  const pixels = (width, height, shade) => {
    const out = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) out.set([shade(x, y), shade(x, y), shade(x, y), 255], (y * width + x) * 4);
    return out;
  };
  const wall = (x, y) => (x > 90 && x < 104 && y > 60 && y < 420) || (y > 200 && y < 214 && x > 90 && x < 500);
  const grain = (x, y) => 190 + ((x * 31 + y * 17 + ((x * y) % 13)) % 11);
  const grid = detectGrid(pixels(600, 480, (x, y) => (wall(x, y) ? 20 : grain(x, y) - (x % 40 === 0 || y % 40 === 0 ? 22 : 0))), 600, 480);
  assert.ok(grid && Math.abs(grid.cell - 40) < 0.5, JSON.stringify(grid));
  assert.equal(detectGrid(pixels(600, 480, (x, y) => (wall(x, y) ? 20 : grain(x, y))), 600, 480), null);
  // The seams of a picture stored in quarters are no squares.
  assert.equal(detectGrid(pixels(480, 480, (x, y) => grain(x, y) - (x % 120 === 0 || y % 120 === 0 ? 40 : 0)), 480, 480), null);
});

await test("A page's paper, the shape a picture is faded by and a map cut in tiles are each seen for what they are.", async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  const paper = await doc.embedPng(png(300, 400, (x, y) => [225 + ((x * y) % 9), 210, 180]));
  const words = (sheet, top) => {
    for (let row = 0; row < 40; row += 1) sheet.drawText("The ferryman has not come back from the far bank, and his lamp still burns there.", { x: 60, y: top - row * 13, size: 10, font });
  };
  // Words printed on parchment: the page is not a scan of them.
  const first = doc.addPage([612, 792]);
  first.drawImage(paper, { x: 0, y: 0, width: 612, height: 792 });
  words(first, 720);
  // A picture faded at its edges by another nobody sees.
  const second = doc.addPage([612, 792]);
  const { context } = doc;
  const shape = await doc.embedPng(png(200, 200, () => [255, 255, 255]));
  await doc.flush();
  const group = context.register(
    context.stream("q 300 0 0 300 100 100 cm /Shape Do Q", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 612, 792], Group: { S: "Transparency", CS: "DeviceGray" }, Resources: { XObject: { Shape: shape.ref } } }),
  );
  second.node.normalize();
  const faded = second.node.newExtGState("Faded", context.obj({ Type: "ExtGState", SMask: { S: "Luminosity", G: group } }));
  second.pushOperators(setGraphicsState(faded));
  const shown = await doc.embedPng(png(220, 220, (x, y) => [x, y, 90]));
  second.drawImage(shown, { x: 100, y: 100, width: 300, height: 300 });
  // A print driver's map in four pieces.
  const third = doc.addPage([612, 792]);
  third.drawText("Map of the lamp tower", { x: 60, y: 730, size: 18, font });
  for (const [col, row] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    third.drawImage(await doc.embedPng(gridMap(240, 192)), { x: 60 + col * 240, y: 500 - row * 192, width: 240, height: 192 });
  }
  const { pages } = await readPdfInNode(await doc.save(), { fileName: "paper.pdf" });
  assert.deepEqual(pages[0].pictures.map((one) => one.scan), [false]);
  assert.deepEqual(pages[1].pictures.map((one) => one.pw), [220]);
  assert.deepEqual(pages[2].pictures.map((one) => [Math.round(one.w), Math.round(one.h)]), [[480, 384]]);
  assert.deepEqual(describePictures(pages, pages.flatMap((each) => each.pictures.map((one) => upload(each.n, one)))).map((each) => each.kind), ["backdrop", "art", "map"]);
});

await finish();
