// The adventure book: a workshop read out in story order, set as a PDF in
// the book's own typefaces, and read back the way the PDF importer reads a
// published adventure. Pure and offline: the bundle is a fixture, the
// pictures are drawn here, the fonts are the ones the browser fetches.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { register } from "node:module";
import { PDFDocument } from "pdf-lib";
import { crc32, deflateSync } from "node:zlib";

register("./lib/register-alias.mjs", import.meta.url);

const { adventureBookOf, readingOrder, tableOf, pregenOf } = await import("../src/lib/book/book-logic.ts");
const { statBlockOf, averageOf, crLabel } = await import("../src/lib/book/book-statblock-logic.ts");
const { breakLines, proseBlocks, splitByCoverage } = await import("../src/lib/book/book-type.ts");
const { buildAdventureBookPdf } = await import("../src/lib/book/book-pdf.ts");
const { workshopBundleSchema, WORKSHOP_BUNDLE_KIND, WORKSHOP_BUNDLE_VERSION } = await import("../src/lib/workshop/bundle-schema.ts");
const { readPdfInNode } = await import("./lib/pdf-read-node.mjs");
const { createSheetSchema } = await import("../src/lib/schemas/sheet.ts");

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

// A picture: a soft gradient, as PNG and as the data URL a bundle carries.
function png(width, height, tint) {
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = y * (width * 3 + 1) + 1 + x * 3;
      rows[at] = Math.round(tint[0] * (0.5 + x / width / 2));
      rows[at + 1] = Math.round(tint[1] * (0.5 + y / height / 2));
      rows[at + 2] = tint[2];
    }
  }
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, "ascii");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, "ascii"), data])) >>> 0, 0);
    return Buffer.concat([head, data, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const bytes = new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]));
  return { bytes, url: `data:image/png;base64,${Buffer.from(bytes).toString("base64")}` };
}

const cover = png(300, 400, [120, 60, 30]);
const map = png(480, 320, [40, 90, 60]);
const face = png(120, 120, [150, 110, 80]);

const card = (kind, title, body, extra = {}) => ({ kind, title, body, edges: [], routes: [], links: {}, x: 0, y: 0, ...extra });

const bundle = workshopBundleSchema.parse({
  kind: WORKSHOP_BUNDLE_KIND,
  version: WORKSHOP_BUNDLE_VERSION,
  manifest: { name: "The Lantern Under Saltmere", blurb: "A drowned shrine, a missing lamplighter and the thing that keeps the light.", version: "1.0.0", author: "A. Writer", homepage: "", inspiredBy: "Original work", rightsHolder: "" },
  genre: "high_fantasy",
  theme: "",
  premise: "Every night for forty years the lamp on Saltmere's sea wall has been lit. Three nights ago it went dark.",
  targetParty: { size: 4, level: 3 },
  houseRulesText: "",
  variantRules: {},
  lore: [
    { category: "history", title: "The Lamplighters' Oath", body: "Whoever keeps the lamp swears to **never** let it fail.", tags: [], visibility: "party", pinned: false, image: map.url, style: "parchment" },
    { category: "other", title: "What the drowned want", body: "The light keeps them asleep.", tags: [], visibility: "dm", pinned: false, image: "", style: "plain" },
  ],
  locations: [{ name: "The Sea Wall", layoutDescription: "A crumbling wall of black stone, slick with spray.", connections: ["Saltmere"], map: 0, ambience: null, partOf: null }],
  npcs: [
    { name: "Wenna Hale", attitude: "friendly", trait: "Talks to the gulls.", location: "Saltmere", role: "the old lamplighter", gender: "Female", race: "human", aliases: [], personality: "Stubborn, warm", goals: "Find her apprentice", relations: "", portrait: face.url, statBlock: "" },
    { name: "The Pale Keeper", attitude: "hostile", trait: "Wears the apprentice's coat.", location: "", role: "the drowned thing", gender: "", race: "", aliases: [], personality: "", goals: "Put the light out for good", relations: "", portrait: "", statBlock: "Pale Keeper" },
  ],
  encounters: [{ name: "Drowned on the stair", enemies: [{ monster: "Drowned One", count: 3 }], battlefield: "Narrow wet steps; the sea below.", notes: "They try to drag a lit torch into the water.", map: { map: 0 } }],
  tables: [{ name: "What washes up", entries: [{ min: 1, max: 2, text: "A lamp glass, cracked" }, { min: 3, max: 4, text: "A boot with a foot in it" }, { min: 5, max: 6, text: "Nothing, and the gulls go quiet" }], noReplacement: false }],
  maps: [{ name: "The Stair", notes: "Each square is 5 feet.", tags: [], width: 10, height: 8, terrain: "", ambient: "night", theme: "field", lights: [], seed: 1, backdrop: map.url }],
  storyboard: [
    card("backstory", "The oath", "Forty years ago the first keeper made a bargain."),
    card("hook", "A dark lamp", "Wenna begs the party to relight the lamp.", { edges: [2], links: { npc: 0 } }),
    card("event", "Up the sea wall", "The climb is slick.", { edges: [3, 4], routes: [{ to: 3, kind: "choice", label: "they take the stair" }, { to: 4, kind: "choice", label: "they climb the rocks" }], links: { location: 0 } }),
    card("encounter", "The drowned stair", "Grey hands rise from the water.", { edges: [5], links: { encounter: 0 } }),
    card("event", "The rocks", "A longer way round.", { edges: [5] }),
    card("npc_moment", "The Pale Keeper", "It is waiting by the lamp.", { links: { npc: 1 } }),
    card("secret", "The apprentice lives", "He is asleep in the lamp room, dreaming the drowned awake."),
  ],
  monsters: [],
  homebrew: [{ kind: "item", name: "Keeper's Lamp", data: { desc: "While lit, undead within 30 feet have disadvantage on attack rolls.", rarity: "uncommon" } }],
  pregens: [{ name: "Tamsin", level: 3, role: "pc", sheet: createSheetSchema.parse({
    name: "Tamsin",
    race: "halfling",
    class: "rogue",
    level: 3,
    abilities: { str: 8, dex: 17, con: 12, int: 13, wis: 10, cha: 14 },
    maxHp: 21,
    ac: 14,
    speed: 25,
    hitDice: { die: "d8", total: 3, spent: 0 },
    proficiencies: { saves: ["dex", "int"], skills: ["stealth", "sleight-of-hand"], languages: ["common"], tools: [], armor: ["light armor"], weapons: ["simple weapons"] },
    equipment: [{ name: "Shortsword", qty: 1 }, { name: "Dagger", qty: 2 }],
    features: [{ name: "Sneak Attack", source: "class", level: 1 }],
  }) }],
});

const drowned = statBlockOf("Drowned One", {
  ac: 12,
  maxHp: 22,
  dexMod: 1,
  speed: "20 ft., swim 30 ft.",
  attacks: [{ name: "Grasp", toHit: 4, damage: "1d6+2", type: "bludgeoning", mode: "melee", reach: 5 }],
  traits: ["Waterlogged: The drowned one has resistance to fire damage.", "Reaction: Drag Under. When a creature within 5 feet misses it, it pulls that creature 5 feet toward the water."],
  resist: "fire",
  immune: "poison",
  vulnerable: "",
  conditionImmune: "poisoned",
  cr: 1,
  xp: 200,
  size: "Medium",
  type: "undead",
  alignment: "neutral evil",
  abilities: { str: 14, dex: 12, con: 15, int: 4, wis: 8, cha: 5 },
  senses: { darkvision: 60, passivePerception: 9 },
});
const keeper = statBlockOf("Pale Keeper", {
  ac: 14,
  maxHp: 52,
  dexMod: 2,
  speed: "30 ft.",
  attacks: [],
  traits: [],
  resist: "",
  immune: "",
  vulnerable: "",
  conditionImmune: "",
  cr: 3,
  xp: 700,
  printed: {
    traits: [{ name: "Light Hunger", desc: "The keeper knows where every lit flame within a mile is.", engine: "text" }],
    actions: [{ name: "Chill Touch", desc: "Melee Spell Attack: +5 to hit, reach 5 ft., one target. Hit: 13 (3d8) cold damage.", engine: "runs" }],
    reactions: [],
    legendary: [],
  },
}, { hitDice: "8d8+16" });
const creatures = { "drowned one": { name: "Drowned One", xp: 200, cr: 1 }, "pale keeper": { name: "Pale Keeper", xp: 700, cr: 3 } };
const book = adventureBookOf(bundle, {
  cover: cover.url,
  creatures: [drowned, keeper],
  creatureOf: (ref) => creatures[ref.toLowerCase()] ?? null,
  pregenPortraits: [face.url],
});

await test("scenes read in the order the arrows run, and two routes meet after both", () => {
  assert.deepEqual(book.scenes.map((scene) => scene.title), ["Up the sea wall", "The drowned stair", "The rocks", "The Pale Keeper", "The apprentice lives"]);
  assert.deepEqual(book.scenes.map((scene) => scene.number), [1, 2, 3, 4, 5]);
  assert.deepEqual(book.background.map((scene) => scene.title), ["The oath"]);
  assert.deepEqual(book.hooks.map((scene) => scene.title), ["A dark lamp"]);
  assert.deepEqual(book.hooks[0].leads, [{ kind: "then", label: "", to: 1, title: "Up the sea wall" }]);
  assert.deepEqual(book.scenes[0].leads.map((lead) => [lead.kind, lead.label, lead.to]), [["choice", "they take the stair", 2], ["choice", "they climb the rocks", 3]]);
});

await test("a loop is broken at its earliest card, and nothing is lost", () => {
  const loop = [card("event", "A", "", { edges: [1] }), card("event", "B", "", { edges: [2] }), card("event", "C", "", { edges: [0] })];
  assert.deepEqual(readingOrder(loop), [0, 1, 2]);
});

await test("a place is told where the story first stands in it; a fight carries its roster and difficulty", () => {
  const climb = book.scenes[0];
  assert.equal(climb.place?.name, "The Sea Wall");
  assert.equal(climb.place?.map, map.url, "the place's map is shown the first time");
  const stair = book.scenes[1];
  assert.deepEqual(stair.fight?.roster, [{ name: "Drowned One", count: 3 }]);
  assert.equal(stair.fight?.xp, 600);
  assert.equal(stair.fight?.difficulty, "hard", "1,200 adjusted XP against a hard threshold of 900 for four level 3 characters");
  assert.equal(stair.fight?.map, "", "the same map is not printed twice in the chapters");
  assert.deepEqual(book.places, [], "every place was told in a scene");
  assert.deepEqual(book.fights, [], "every fight was told in a scene");
  assert.equal(book.cast[1].statBlock, "Pale Keeper");
  assert.equal(book.handouts.length, 1);
  assert.equal(book.gmLore.length, 1);
  assert.deepEqual(book.maps.map((entry) => entry.name), ["The Stair"]);
});

await test("tables, shelf entries and pregens read as a book prints them", () => {
  assert.deepEqual(tableOf("t", [{ min: 1, max: 3, text: "a" }, { min: 4, max: 6, text: "b", ref: { name: "Goblin" } }]), { name: "t", die: "d6", rows: [{ range: "1–3", text: "a" }, { range: "4–6", text: "Goblin" }] });
  assert.equal(book.tables[0].die, "d6");
  assert.deepEqual(book.entries, [{ name: "Keeper's Lamp", kind: "item", line: "uncommon", text: "While lit, undead within 30 feet have disadvantage on attack rolls." }]);
  const tamsin = pregenOf(bundle.pregens[0], "");
  assert.equal(tamsin.summary, "Level 3 Halfling Rogue");
  assert.equal(tamsin.skills, "Stealth, Sleight Of Hand");
  assert.equal(tamsin.equipment, "Shortsword, Dagger ×2");
  assert.equal(tamsin.abilities[1].mod, "+3");
});

await test("a stat block written out from the compact lines, and one kept in its book's words", () => {
  assert.equal(drowned.subtitle, "Medium undead, neutral evil");
  assert.deepEqual(drowned.sections.map((section) => section.title), ["", "Actions", "Reactions"]);
  assert.equal(drowned.sections[1].entries[0].text, "Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6+2) bludgeoning damage.");
  assert.deepEqual(drowned.sections[2].entries[0].name, "Drag Under");
  assert.ok(drowned.details.some((detail) => detail.label === "Challenge" && detail.text === "1 (200 XP)"));
  assert.ok(drowned.details.some((detail) => detail.label === "Senses" && detail.text === "darkvision 60 ft., passive Perception 9"));
  assert.equal(keeper.hp, "52 (8d8+16)");
  assert.deepEqual(keeper.sections.map((section) => section.title), ["", "Actions"]);
  assert.equal(averageOf("2d6+3"), 10);
  assert.equal(crLabel(0.25), "1/4");
});

await test("lines break at spaces, Chinese breaks anywhere, and each character finds a face", () => {
  const faces = {
    serif: { widthOf: (text, size) => text.length * size * 0.5, covers: (cp) => cp < 0x2e80 },
    bold: { widthOf: (text, size) => text.length * size * 0.55, covers: (cp) => cp < 0x2e80 },
    italic: { widthOf: (text, size) => text.length * size * 0.5, covers: (cp) => cp < 0x2e80 },
    display: { widthOf: (text, size) => text.length * size * 0.6, covers: (cp) => cp < 0x400 },
    displayBold: { widthOf: (text, size) => text.length * size * 0.6, covers: (cp) => cp < 0x400 },
    cjk: { widthOf: (text, size) => text.length * size, covers: (cp) => cp >= 0x2e80 },
  };
  const span = (text, font = "serif") => ({ text, font, size: 10, color: [0, 0, 0] });
  const lines = breakLines(faces, [span("one two three four five six")], { width: 60, align: "justify" });
  assert.deepEqual(lines.map((line) => line.pieces.map((piece) => piece.text).join(" ")), ["one two", "three four", "five six"]);
  assert.equal(lines[1].width, 60, "a justified line fills the column");
  assert.equal(lines[0].width, 35, "a line that would open gaps wider than three spaces is set ragged");
  const chinese = breakLines(faces, [span("灯塔熄灭了三个夜晚")], { width: 40 });
  assert.equal(chinese.length, 3);
  assert.deepEqual(splitByCoverage(faces, span("Свет", "display")).map((part) => part.font), ["bold"], "the capitals have no Cyrillic, the serif does");
  assert.deepEqual(splitByCoverage(faces, span("Lamp 灯", "display")).map((part) => [part.font, part.text]), [["display", "Lamp "], ["cjk", "灯"]]);
  assert.deepEqual(proseBlocks("Intro **bold** here\n- one\n2. two\n# Head").map((block) => [block.kind, block.bullet]), [["p", ""], ["li", "•"], ["li", "2."], ["h", ""]]);
});

await test("a fallback face sets what the book's faces lack, Thai breaks between words, and right-to-left words read right to left", () => {
  const latin = (cp) => cp < 0x2e80 && !(cp >= 0x0590 && cp <= 0x0e7f);
  const faces = {
    serif: { widthOf: (text, size) => [...text].length * size * 0.5, covers: latin },
    bold: { widthOf: (text, size) => [...text].length * size * 0.55, covers: latin },
    italic: { widthOf: (text, size) => [...text].length * size * 0.5, covers: latin },
    display: { widthOf: (text, size) => [...text].length * size * 0.6, covers: (cp) => cp < 0x400 },
    displayBold: { widthOf: (text, size) => [...text].length * size * 0.6, covers: (cp) => cp < 0x400 },
    fallback1: { widthOf: (text, size) => [...text].length * size * 0.5, covers: (cp) => (cp >= 0x0590 && cp <= 0x0e7f) || cp >= 0x2e80 },
    cjk: { widthOf: (text, size) => [...text].length * size, covers: () => true },
  };
  const span = (text, font = "serif") => ({ text, font, size: 10, color: [0, 0, 0] });
  assert.deepEqual(splitByCoverage(faces, span("Lamp 灯", "display")).map((part) => [part.font, part.text]), [["display", "Lamp "], ["fallback1", "灯"]], "a real face before the browser's picture of the words, Latin kept in the book's face");
  const thai = "ผู้ใหญ่กำลังเดินทางไปที่นี่";
  const lines = breakLines(faces, [span(thai)], { width: 40 });
  assert.ok(lines.length > 1);
  assert.equal(lines.map((line) => line.pieces.map((piece) => piece.text).join("")).join(""), thai);
  assert.ok(lines.every((line) => !/^[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]/u.test(line.pieces[0].text)), "no line starts with a vowel or tone mark torn from its letter");
  assert.ok(lines.every((line) => ["ผู้ใหญ่", "กำลัง", "เดิน", "ทาง", "ไป", "ที่", "นี่"].some((word) => line.pieces[0].text.startsWith(word))), "each line starts on a word");
  const hebrew = breakLines(faces, [span("Mira: שלום עולם.")], { width: 400, align: "justify" });
  assert.deepEqual(hebrew[0].pieces.map((piece) => piece.text), ["Mira: .", "עולם", "שלום"], "the Hebrew words turn round, the full stop lands at their left");
});

const font = (name) => new Uint8Array(readFileSync(new URL(`../public/assets/fonts/book/${name}.ttf`, import.meta.url)));
const fonts = { serif: font("book-serif"), bold: font("book-serif-bold"), italic: font("book-serif-italic"), display: font("book-display"), displayBold: font("book-display-bold") };
const images = new Map([cover, map, face].map((picture) => [picture.url, { bytes: picture.bytes, format: "png" }]));
const t = (key, vars = {}) => key.replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? `{${name}}`));

const bytes = await buildAdventureBookPdf(book, { fonts, images, t, locale: "en", pageSize: "letter" });
if (process.env.BOOK_OUT) writeFileSync(process.env.BOOK_OUT, bytes);

await test("the book is a real PDF with its title, author and pages", async () => {
  const doc = await PDFDocument.load(bytes);
  assert.equal(doc.getTitle(), "The Lantern Under Saltmere");
  assert.equal(doc.getAuthor(), "A. Writer");
  assert.ok(doc.getPageCount() >= 9, `pages: ${doc.getPageCount()}`);
  const [width, height] = [doc.getPage(0).getWidth(), doc.getPage(0).getHeight()];
  assert.deepEqual([width, height], [612, 792]);
});

await test("the PDF importer reads the book back: scenes, creatures and the page numbers between them", async () => {
  const read = await readPdfInNode(bytes);
  const text = read.pages.map((page) => page.runs.map((run) => run.s).join(" ")).join("\n");
  assert.ok(read.pages.some((page) => page.boxes.length), "the shaded boxes read as boxes, as a published book's sidebars do");
  assert.ok(read.pages.some((page) => page.pictures.length), "the pictures read as pictures");
  const cover = read.pages[0].runs.map((run) => run.s).join(" ");
  assert.match(cover, /Made with Open Game Master/, "the cover carries the maker's mark");
  for (const words of ["The Lantern Under Saltmere", "Contents", "Introduction", "Up the sea wall", "The drowned stair", "Drowned One", "Armor Class", "Wenna Hale", "Keeper's Lamp", "Tamsin", "System Reference Document 5.1", "What washes up"]) {
    assert.ok(text.includes(words), `the book says "${words}"`);
  }
  assert.ok(/If they take the stair: 2\. The drowned stair \(page \d+\)/.test(text.replace(/\s+/g, " ")), "a choice names its scene and page");
  assert.doesNotMatch(text, /undefined|NaN|\{\w+\}/);
});

await test("an A4 book in another language is set on A4 with the reader's words", async () => {
  const french = (key, vars = {}) => t(key === "Contents" ? "Sommaire" : key, vars);
  const a4 = await buildAdventureBookPdf({ ...book, scenes: [], cast: [], creatures: [] }, { fonts, images, t: french, locale: "fr", pageSize: "a4" });
  const doc = await PDFDocument.load(a4);
  assert.equal(Math.round(doc.getPage(1).getWidth()), 595);
  const read = await readPdfInNode(a4);
  assert.ok(read.pages.some((page) => page.runs.some((run) => run.s.includes("Sommaire"))));
});

await test("words no typeface of the book has are drawn by the browser's own fonts, not left as empty boxes", async () => {
  const drawn = [];
  const rasterizer = {
    widthOf: (text, size) => [...text].length * size,
    draw: async (text) => {
      drawn.push(text);
      return { bytes: face.bytes, format: "png" };
    },
  };
  const chinese = { ...book, title: "盐沼下的灯", scenes: book.scenes.slice(0, 1).map((scene) => ({ ...scene, title: "爬上海堤", body: "海堤很滑。Lamp glass." })) };
  const pdf = await buildAdventureBookPdf(chinese, { fonts, images, t, locale: "zh", pageSize: "a4", rasterizer });
  assert.ok(drawn.some((text) => text.includes("爬上海堤")), `drawn: ${drawn.slice(0, 5).join(" | ")}`);
  assert.ok(drawn.every((text) => !/[A-Za-z]/.test(text)), "Latin words stay real text in the book's typeface");
  assert.ok((await PDFDocument.load(pdf)).getPageCount() > 3);
});

console.log(`adventure book: ${passed} passed`);
