// Scanned books, maps nobody names, and creatures that are not people, in
// the PDF import (src/lib/pdf-import/*): a scan's misread words put right, a
// scan stored in layers drawn whole, a map known by its look and its page, the
// GM's word where the import is wrong, a map's name and its place, and a model
// that lists a creature among the people. Original content throughout. No
// model.
import assert from "node:assert/strict";
import { degrees, drawImage, PDFDocument, PDFName, setTextRenderingMode, StandardFonts, TextRenderingMode } from "pdf-lib";
import { suite } from "./lib/enforce-harness.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { book, page, picture, title, upload } from "./lib/pdf-pages.mjs";
import { png } from "./lib/pdf-fixture.mjs";
import { readPdfInNode } from "./lib/pdf-read-node.mjs";

const world = await openWorld({ status: "lobby" });
const load = (name) => import(`../src/lib/pdf-import/${name}.ts`);
const { legible, mendNumbers, mendScansWork, mendWords } = await load("scan-words-logic");
const { vocabulary } = await load("vocabulary");
const { mapLook } = await load("map-look-logic");
const { describePictures, describePicturesWork } = await load("picture-kind-logic");
const { finish: allAtOnce } = await load("slices-logic");
const mendScans = (pages, words) => allAtOnce(mendScansWork(pages, words));
const { nameIn } = await load("map-name-logic");
const { buildDraft } = await load("draft-logic");
const { draftToBundle } = await load("bundle-logic");
const { turnPictures } = await load("picture-turn-logic");
const { withoutCreatures } = await load("creature-people-logic");
const { reviewView } = await load("view");
const { placeOfMap } = await load("map-place-logic");

const { test, finish } = suite("test-pdf-scans-maps");
const TALE = "The ferryman has not come back from the far bank, and his lamp still burns there every night. The village will pay whoever goes to look. ";
const HALL = "The door on the north wall is barred from inside. Rain comes through the ceiling and pools on the floor. ";
const long = (times = 3) => TALE.repeat(times).trim();
const draftOf = (pages, uploads, more) => buildDraft(book(pages, more), describePictures(pages, uploads));
const of = (draft, kind) => draft.records.filter((record) => record.kind === kind);

// ---- a scan's words ----

await test("A scan's misread words and dice are put right, and nothing that could be a word is.", () => {
  const words = vocabulary();
  assert.equal(mendNumbers("ld6 rats, 2dlO gold, d2O, l5 feet"), "1d6 rats, 2d10 gold, d20, 15 feet");
  assert.equal(mendWords("Tbe door opens on tlie corridor ofthe tower.", words), "The door opens on the corridor of the tower.");
  assert.equal(mendWords("Marrow^s bridge, ofMarrowford", words), "Marrow's bridge, of Marrowford");
  const plain = "Langenkamp and Orsolya invaded Marrowford with 1st-level acolytes; see www.example.com, room 10l.";
  assert.equal(mendWords(plain, words).slice(0, 80), plain.slice(0, 80));
  for (const line of ["The Lamp Room", "Orsolya Venn", "12", "B", "2d6 rats"]) assert.ok(legible(line, words), line);
  for (const line of [";i|~ .:'r. _j", "liAa 'o laovuo ~\u00bb", "fjrt; xvq |i|"]) assert.ok(!legible(line, words), line);
});

await test("Only a scanned page is mended: a printed book keeps every letter, its own odd names too.", () => {
  const scanned = picture("p1i0", { x: 0, y: 0, w: 612, h: 792, scan: true });
  const lines = [title("Tbe Lamp Room"), "Six ores wait at tbe door with ld6 torches.", [";i|~ .:'r. _j", { gap: 30 }], [long(), { gap: 30 }]];
  const [before] = [page(1, lines)];
  assert.equal(mendScans([before], vocabulary())[0], before);
  const [after] = mendScans([{ ...before, pictures: [scanned] }], vocabulary());
  const text = after.runs.map((run) => run.s).join("\n");
  assert.match(text, /^The Lamp Room\nSix orcs wait at the door with 1d6 torches\./);
  assert.ok(!text.includes("_j"), "a line of marks is left out");
});

await test("A scanned book is mended a page at a time, so it never holds the server, and no line of marks takes longer than a line.", () => {
  const words = vocabulary();
  const scan = (n) => ({ ...page(n, [title("Tbe Lamp Room"), "Six ores wait at tbe door."]), pictures: [picture(`p${n}i0`, { x: 0, y: 0, w: 612, h: 792, scan: true })] });
  const pages = [1, 2, 3, 4, 5].map(scan);
  const steps = (work) => {
    for (let count = 0; ; count += 1) {
      const step = work.next();
      if (step.done) return { count, value: step.value };
    }
  };
  const mended = steps(mendScansWork(pages, words));
  assert.ok(mended.count >= pages.length, `${mended.count} pauses`);
  assert.deepEqual(mended.value, mendScans(pages, words));
  const uploads = pages.map((each) => upload(each.n, each.pictures[0]));
  const told = steps(describePicturesWork(pages, uploads));
  assert.ok(told.count >= pages.length, `${told.count} pauses`);
  assert.deepEqual(told.value, describePictures(pages, uploads));
  // 1,000 letters that misread everywhere took three seconds; the most a
  // piece of a page may hold, half a minute.
  for (const line of ["tbrnvvcl".repeat(125), "1".repeat(2_000), ".".repeat(2_000)]) {
    const from = performance.now();
    assert.equal(mendWords(line, words), line);
    legible(line, words);
    assert.ok(performance.now() - from < 500, `${line.slice(0, 8)} took ${Math.round(performance.now() - from)} ms`);
  }
});

await test("A scan stored in layers, paper and ink, is drawn from the page and never sent as blank paper.", async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  const sheet = doc.addPage([612, 792]);
  sheet.drawImage(await doc.embedPng(png(120, 160, () => [235, 228, 210])), { x: 0, y: 0, width: 612, height: 792 });
  const ink = doc.context.register(doc.context.flateStream(new Uint8Array(16 * 160).fill(0x5a), { Type: "XObject", Subtype: "Image", Width: 128, Height: 160, ImageMask: true, BitsPerComponent: 1 }));
  sheet.node.setXObject(PDFName.of("Ink"), ink);
  sheet.pushOperators(...drawImage("Ink", { x: 0, y: 0, width: 612, height: 792, rotate: degrees(0), xSkew: degrees(0), ySkew: degrees(0) }));
  sheet.pushOperators(setTextRenderingMode(TextRenderingMode.Invisible));
  for (let row = 0; row < 34; row += 1) sheet.drawText("The ferryman has not come back from the far bank, and his lamp burns.", { x: 60, y: 740 - row * 12, size: 10, font });
  const { pages } = await readPdfInNode(await doc.save(), { fileName: "layers.pdf" });
  const [whole, ...parts] = pages[0].pictures;
  assert.deepEqual([whole.scan, whole.drawn], [true, true]);
  assert.ok(parts.length > 0 && parts.every((part) => part.of === whole.id && part.drawn), JSON.stringify(pages[0].pictures));
});

// ---- maps nobody names ----

const shade = (width, height, tone) => {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) out.set([tone(x, y), tone(x, y), tone(x, y), 255], (y * width + x) * 4);
  return out;
};
const rooms = (x, y) => (x % 48 < 4 || y % 40 < 4 ? 30 : 240);
const face = (x, y) => 128 + 110 * Math.sin(Math.hypot(x - 120, y - 90) / 6) * Math.max(0, 1 - Math.hypot(x - 120, y - 120) / 90);

await test("Rooms and passages look like a map; a round thing in the middle of the paper does not.", () => {
  assert.ok(mapLook(shade(240, 240, rooms), 240, 240) > 1.5);
  assert.ok(mapLook(shade(240, 240, face), 240, 240) < 0);
  assert.equal(mapLook(new Uint8ClampedArray(4), 1, 1), null);
});

await test("A picture that looks like a map is one only where its page bears it out.", () => {
  const kind = (lines, look, shape = {}) => {
    const one = picture("m1", { y: 300, ...shape });
    const pages = [page(1, [title("The Test", 30), long()]), page(2, lines, { pictures: [one] }), page(3, [long(8)])];
    return describePictures(pages, [upload(2, one, { look })])[0].kind;
  };
  const keyed = ["1. Landing: wet stone.", "2. Boat store: two hulls.", "3. Kitchen: the fire is lit.", "4. Lamp room: nobody.", "5. Cellar: nobody either."];
  const small = { w: 260, h: 260 };
  assert.equal(kind(keyed, 0.2, small), "map");
  assert.equal(kind(keyed, -2, small), "art");
  assert.equal(kind([long()], 1, small), "art");
  assert.equal(kind([], 1.2), "map", "a page given over to a drawing");
  assert.equal(kind([], 0.2), "art");
  assert.equal(kind([title("Handout: the seal")], 3), "art");
  assert.equal(kind([], undefined), "art", "an older app says nothing of the look");
});

await test("The GM turns an illustration into a map and back, and loses nothing.", async () => {
  const one = picture("a1", { y: 420, w: 200, h: 200 });
  const pages = [page(1, [title("The Landing"), long()], { pictures: [one] })];
  const draft = draftOf(pages, [upload(1, one)]);
  const [art] = of(draft, "art");
  const before = structuredClone(draft);
  assert.equal(reviewView(draft).records.find((record) => record.key === art.key).turn, "map");
  turnPictures(draft, { [art.key]: "map", [draft.records[0].key]: "map" });
  assert.deepEqual([art.kind, art.name.startsWith("Map: "), art.check.length], ["map", true, 1]);
  assert.equal(draftToBundle(draft, "x.pdf", () => "x").maps.length, 1);
  turnPictures(draft, { [art.key]: "art" });
  assert.deepEqual(draft, before);

  // The same through the review's own route.
  const imports = await import("../src/lib/db/pdf-imports.ts");
  const { PATCH } = await world.route("pdf-imports/[importId]");
  world.signIn(world.owner);
  const item = imports.createPdfImport({ userId: world.owner.id, campaignId: null, fileName: "x.pdf", title: "", pageCount: 1, outline: [] });
  imports.saveDraft(item.id, draft);
  imports.setImportState(item.id, { state: "review" });
  const patch = (pictures) => PATCH(new Request("http://x/", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ pictures }) }), { params: Promise.resolve({ importId: item.id }) });
  assert.equal((await patch({ [art.key]: "map" })).status, 200);
  assert.equal(imports.readDraft(item.id).records.find((record) => record.key === art.key).kind, "map");
  assert.equal((await patch({ [art.key]: "world" })).status, 400);
});

// ---- names and places ----

await test("A map's name is the name in the line by it, never a sentence, a byline, a table or a web address.", () => {
  assert.equal(nameIn("Appendix B: Map of the Lamp Tower"), "Map of the Lamp Tower");
  assert.equal(nameIn("The Sunken Hall by Some Author"), "The Sunken Hall");
  assert.equal(nameIn("The Sunken Hall The Sunken Hall"), "The Sunken Hall");
  assert.equal(nameIn("The Sunken Hall http://example.org/licence"), "The Sunken Hall");
  assert.equal(nameIn("2nd Floor"), "2nd Floor");
  for (const line of ["The attacking creatures are apes. The", "by Some Author", "Random Encounters 1d12", "Appendix A: Maps", "7. 4 bats in a", "Black line: wall", "Room Key"]) assert.equal(nameIn(line), "", line);
});

const keyedRooms = (from, names) => names.flatMap((name, at) => [title(`Area ${from + at}: ${name}`, 14), `${name.includes("Cave") ? "The cave is wet and dark here. " : ""}${HALL.repeat(3)}`]);

await test("Maps at the back go to the places they name, a part's map to that part's rooms, and the rest to a place the book tells of.", () => {
  const map = (id) => picture(id, { y: 200 });
  const pages = [
    page(1, [title("The Lamp Tower"), long(), ...keyedRooms(1, ["Hall", "Kitchen"])]),
    page(2, keyedRooms(3, ["Long Cave", "Salt Cave"])),
    page(3, [title("On the Water"), `The Marigold Kate is moored at the quay with nobody aboard. ${TALE}`, long(5)]),
    ...[4, 5, 6].map((n) => page(n, [long(12)])),
    page(7, [title("Appendix A: Maps"), title("The Lamp Tower", 16)], { pictures: [map("m1")] }),
    page(8, [title("Lamp Tower Caves", 16)], { pictures: [map("m2")] }),
    page(9, [title("The Marigold Kate", 16)], { pictures: [map("m3")] }),
    page(10, [title("A Town Nobody Mentions", 16)], { pictures: [map("m4")] }),
  ];
  const draft = draftOf(pages, pages.flatMap((each) => each.pictures.map((one) => upload(each.n, one))));
  assert.deepEqual(of(draft, "map").map((record) => record.name), ["Map: The Lamp Tower", "Map: Lamp Tower Caves", "Map: The Marigold Kate", "Map: A Town Nobody Mentions"]);
  const { locations, maps } = draftToBundle(draft, "x.pdf", () => "x");
  const mapOf = Object.fromEntries(locations.map((place) => [place.name.replace(/^\d+\. /, ""), place.map === null || place.map === undefined ? null : maps[place.map].name]));
  assert.deepEqual(mapOf, { "The Lamp Tower": "Map: The Lamp Tower", Hall: "Map: The Lamp Tower", Kitchen: "Map: The Lamp Tower", "Long Cave": "Map: Lamp Tower Caves", "Salt Cave": "Map: Lamp Tower Caves", "The Marigold Kate": "Map: The Marigold Kate" });
  assert.match(of(draft, "location").find((record) => record.name === "The Marigold Kate").data.layoutDescription, /moored at the quay/);
});

await test("A level's map is of the dungeon it names, not of another one's level.", () => {
  const place = (key, name, partOf = "") => ({ key, name, partOf, page: 1, areaKey: "", text: "" });
  const places = [place("old", "The Old Fort"), place("old3", "Dungeon Level 3", "The Old Fort"), place("glass", "The Glass Dungeon"), place("m2", "Mission 2: The Bell")];
  assert.equal(placeOfMap("Glass Dungeon Level 3 Map", places).key, "glass");
  assert.equal(placeOfMap("Dungeon Level 3", places).key, "old3");
  assert.equal(placeOfMap("Appendix Mission 2: Map", places).key, "m2");
  assert.equal(placeOfMap("The Salt Road", places), null);
});

// ---- creatures that are not people ----

await test("A creature the model lists as a person is only a creature; a villain with a stat block stays both.", () => {
  const record = (kind, name, from, data = {}) => ({ key: `${kind}:${name}`, kind, name, from, data, pages: [1], source: "", check: [], include: true });
  const records = [
    record("monster", "Crowned Ogre", "book"),
    record("monster", "Diable ail\u00e9 noir", "book"),
    record("monster", "Witch\u2019s Shade", "book"),
    record("monster", "Granny Marsh", "book"),
    record("npc", "Crowned Ogre", "model", { role: "Met in the cave", statBlock: "Crowned Ogre" }),
    record("npc", "Diable ail\u00e9 noir", "model", { personality: "Cruel." }),
    record("npc", "Witch's Shade", "model", { goals: "To be left alone." }),
    record("npc", "Granny Marsh", "model", { role: "Villain", gender: "female", goals: "The bell." }),
    record("npc", "Orsolya Venn", "model", { statBlock: "Witch's Shade" }),
    record("npc", "Owlbear", "model", { role: "Beast in the wood" }),
  ];
  const text = "Il invoque un Diable ail\u00e9 noir. The heroes meet Granny Marsh at the ford, and Granny Marsh lies to them.";
  const names = withoutCreatures(records, [{ text }], (name) => name === "Owlbear").filter((each) => each.kind === "npc").map((each) => each.name);
  assert.deepEqual(names, ["Granny Marsh", "Orsolya Venn"]);
  const own = [record("monster", "Tobbin", "book"), record("npc", "Tobbin", "book")];
  assert.equal(withoutCreatures(own, [{ text: "" }]), own, "the book's own cast is never doubted");
});

await finish();
