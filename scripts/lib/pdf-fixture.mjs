// A small adventure PDF made on the spot, laid out the way published
// adventures are: a cover, two-column chapters with full-width titles, a
// tinted read-aloud box, a numbered key of rooms, a d6 table, a stat block
// in the SRD's form, a gridded map with room numbers printed over it, a
// portrait with its caption, a repeated corner ornament and running feet
// with page numbers. Original content (no published book's words), built
// with pdf-lib so the suites need no binary fixture.

import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import fontkit from "@pdf-lib/fontkit";
import { decodePDFRawStream, degrees, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, rgb, StandardFonts } from "pdf-lib";

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const byte of bytes) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, "latin1"), data])), 8 + data.length);
  return out;
}
// An RGB PNG from a pixel function.
export function png(width, height, pixel) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 3 + 1)] = 0;
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = pixel(x, y);
      const at = y * (width * 3 + 1) + 1 + x * 3;
      raw[at] = r;
      raw[at + 1] = g;
      raw[at + 2] = b;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

// A battle map: stone floor, a grid line every `cell` pixels.
export const MAP_CELL = 24;
export function gridMap(width = 480, height = 360, cell = MAP_CELL) {
  return png(width, height, (x, y) => (x % cell === 0 || y % cell === 0 ? [40, 40, 40] : [((x * 7 + y * 3) % 30) + 150, 140, 120]));
}

const W = 612;
const H = 792;
const LEFT = [54, 294];
const RIGHT = [318, 558];

export async function adventurePdf() {
  const doc = await PDFDocument.create();
  doc.setTitle("The Sunken Mill");
  const serif = await doc.embedFont(StandardFonts.TimesRoman);
  const italic = await doc.embedFont(StandardFonts.TimesRomanItalic);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const boldItalic = await doc.embedFont(StandardFonts.HelveticaBoldOblique);
  const ornament = await doc.embedPng(png(64, 64, (x, y) => ((x + y) % 16 < 8 ? [120, 30, 30] : [230, 200, 150])));
  const portrait = await doc.embedPng(png(160, 200, (x, y) => [80 + (x % 60), 60 + (y % 90), 90]));
  const map = await doc.embedPng(gridMap());

  let pageNumber = 0;
  const newPage = () => {
    const page = doc.addPage([W, H]);
    pageNumber += 1;
    page.drawImage(ornament, { x: 560, y: 740, width: 40, height: 40 });
    page.drawText("The Sunken Mill", { x: 54, y: 30, size: 8, font: serif });
    page.drawText(String(pageNumber), { x: 550, y: 30, size: 8, font: serif });
    return page;
  };

  // Lines of wrapped text in a column, top down from `y`; returns the y
  // under the last line.
  const write = (page, text, [from, to], y, { font = serif, size = 10, lead = "" } = {}) => {
    const words = text.split(/\s+/);
    let line = "";
    let first = true;
    const lines = [];
    for (const word of words) {
      const tryLine = line ? `${line} ${word}` : word;
      const width = (first && lead ? bold.widthOfTextAtSize(`${lead} `, size) : 0) + font.widthOfTextAtSize(tryLine, size);
      if (width > to - from && line) {
        lines.push({ text: line, first });
        first = false;
        line = word;
      } else line = tryLine;
    }
    if (line) lines.push({ text: line, first });
    for (const entry of lines) {
      let x = from;
      if (entry.first && lead) {
        page.drawText(lead, { x, y, size, font: boldItalic });
        x += boldItalic.widthOfTextAtSize(`${lead} `, size);
      }
      page.drawText(entry.text, { x, y, size, font });
      y -= size * 1.25;
    }
    return y - size * 0.6;
  };

  // Cover.
  {
    const page = newPage();
    page.drawText("The Sunken Mill", { x: 140, y: 560, size: 36, font: bold });
    page.drawText("An adventure for four characters of 3rd level", { x: 150, y: 520, size: 14, font: italic });
  }

  // Chapter 1: two columns, a read-aloud box, a portrait, a d6 table.
  {
    const page = newPage();
    page.drawText("Chapter 1: The Drowned Village", { x: 54, y: 730, size: 22, font: bold });
    let y = write(
      page,
      "Rain has fallen on Marrowford for forty days, and the river has swallowed the lower village. The villagers blame the old mill upstream, where lights burn at night though no miller has lived there in a generation.",
      LEFT,
      690,
    );
    // The read-aloud box.
    page.drawRectangle({ x: 50, y: y - 40, width: 248, height: 52, color: rgb(0.91, 0.86, 0.75) });
    y = write(
      page,
      "Black water laps at the doorsteps. Somewhere upstream a great wheel groans as it turns, though the river has no strength left to turn it.",
      LEFT,
      y - 4,
      { font: italic },
    );
    y = write(
      page,
      "Mother Reed, a gaunt woman in a cloak of river weed, keeps the mill. She trades favors for names and wants the village's bell, which she believes will call the drowned back to her.",
      LEFT,
      y - 14,
    );
    page.drawImage(portrait, { x: 330, y: 470, width: 160, height: 200 });
    page.drawText("Mother Reed", { x: 380, y: 456, size: 9, font: italic });
    page.drawText("Random Encounters", { x: 318, y: 420, size: 13, font: bold });
    const rows = [
      ["d6", "Encounter"],
      ["1", "Two hungry wolves"],
      ["2", "A drowned villager calling for help"],
      ["3", "A raft of eels"],
      ["4", "Mother Reed's crow, watching"],
      ["5", "A lost child on a rooftop"],
      ["6", "The bell tolls on its own"],
    ];
    let rowY = 400;
    for (const [die, text] of rows) {
      page.drawText(die, { x: 324, y: rowY, size: 10, font: die === "d6" ? bold : serif });
      page.drawText(text, { x: 380, y: rowY, size: 10, font: die === "d6" ? bold : serif });
      rowY -= 14;
    }
    write(page, "When the heroes reach the mill, go to chapter 2. The villagers will pay twenty gold pieces for the bell's safe return.", RIGHT, rowY - 10);
  }

  // Chapter 2: keyed rooms beside a gridded map with its room numbers.
  {
    const page = newPage();
    page.drawText("Chapter 2: The Mill", { x: 54, y: 730, size: 22, font: bold });
    let y = 690;
    const rooms = [
      ["1. Waterwheel", "A rotting waterwheel turns against the wall of the mill. A narrow door on the north side opens into the grinding room. The floor here is slick with weed."],
      ["2. Grinding Room", "Two millstones fill this room, twenty feet across. A ladder climbs to the loft and stairs descend to the cellar. Mother Reed waits here at night."],
      ["3. Cellar", "Water stands a foot deep on the cellar floor. The village bell hangs from a beam in the corner, wrapped in chains. Four giant eels guard it."],
    ];
    for (const [title, body] of rooms) {
      page.drawText(title, { x: 54, y, size: 12, font: bold });
      y = write(page, body, LEFT, y - 16);
    }
    page.drawImage(map, { x: 318, y: 420, width: 240, height: 180 });
    for (const [key, x, yy] of [["1", 340, 560], ["2", 420, 520], ["3", 500, 450]]) page.drawText(key, { x, y: yy, size: 12, font: bold });
    page.drawText("Map 1: The Sunken Mill", { x: 360, y: 405, size: 9, font: italic });
  }

  // Appendix: a stat block.
  {
    const page = newPage();
    page.drawText("Appendix: Creatures", { x: 54, y: 730, size: 22, font: bold });
    let y = 690;
    page.drawText("Bog Hag", { x: 54, y, size: 13, font: bold });
    y -= 15;
    page.drawText("Medium fey, neutral evil", { x: 54, y, size: 10, font: italic });
    y -= 18;
    for (const [label, value] of [
      ["Armor Class", "13 (natural armor)"],
      ["Hit Points", "39 (6d8 + 12)"],
      ["Speed", "30 ft., swim 30 ft."],
    ]) {
      page.drawText(label, { x: 54, y, size: 10, font: bold });
      page.drawText(value, { x: 54 + bold.widthOfTextAtSize(`${label} `, 10), y, size: 10, font: serif });
      y -= 14;
    }
    y -= 4;
    page.drawText("STR      DEX      CON      INT      WIS      CHA", { x: 60, y, size: 10, font: bold });
    y -= 13;
    page.drawText("16 (+3)  12 (+1)  14 (+2)  11 (+0)  13 (+1)  15 (+2)", { x: 56, y, size: 10, font: serif });
    y -= 18;
    for (const [label, value] of [
      ["Senses", "darkvision 60 ft., passive Perception 11"],
      ["Languages", "Common, Sylvan"],
      ["Challenge", "2 (450 XP)"],
    ]) {
      page.drawText(label, { x: 54, y, size: 10, font: bold });
      page.drawText(value, { x: 54 + bold.widthOfTextAtSize(`${label} `, 10), y, size: 10, font: serif });
      y -= 14;
    }
    y = write(page, "The hag can breathe air and water.", LEFT, y - 6, { lead: "Amphibious." });
    page.drawText("Actions", { x: 54, y, size: 11, font: bold });
    y = write(page, "The hag makes two claw attacks.", LEFT, y - 16, { lead: "Multiattack." });
    write(page, "Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 10 (2d6 + 3) slashing damage.", LEFT, y, { lead: "Claws." });
  }

  return Buffer.from(await doc.save());
}

// The smallest book there is, for a check that is about the reader starting
// and not about what a book holds: one page, one line, a title.
export async function onePagePdf(title = "One Page Book") {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  const page = doc.addPage([420, 300]);
  page.drawText("The ferry leaves at dusk.", { x: 40, y: 220, size: 14, font: await doc.embedFont(StandardFonts.Helvetica) });
  return Buffer.from(await doc.save());
}

// An Old-School module of two pages, for the review's Match to SRD 5.1: a
// creature the SRD has outright (Skeleton), one whose name only ends in an
// SRD one (Starved Grey Ooze), and one the SRD has no name for (Glass
// Golem), each a bold name over its stat line as B/X books print them.
export async function oldSchoolPdf() {
  const doc = await PDFDocument.create();
  doc.setTitle("The Glass Tower");
  const serif = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  {
    const page = doc.addPage([W, H]);
    page.drawText("The Glass Tower", { x: 150, y: 560, size: 36, font: bold });
    page.drawText("An adventure for characters of levels 3 to 5", { x: 150, y: 520, size: 14, font: serif });
  }
  const page = doc.addPage([W, H]);
  page.drawText("Chapter 1: The Tower", { x: 54, y: 730, size: 22, font: bold });
  let y = 690;
  const para = (text) => {
    page.drawText(text, { x: 54, y, size: 10, font: serif });
    y -= 22;
  };
  para("A tower of green glass stands on the moor, and its keeper has not been seen in a year.");
  para("Whatever walks its halls was made, not born, and it guards the stair.");
  const creature = (name, line) => {
    page.drawText(name, { x: 54, y, size: 10, font: bold });
    y -= 14;
    page.drawText(line, { x: 54, y, size: 9, font: serif });
    y -= 26;
  };
  creature("Glass Golem", "AC 3 [16], HD 6** (27hp), Att 2 x fist (1d8), THAC0 14 [+5], MV 90' (30'), SV D10 W11 P12 B13 S14 (6), ML 12, AL Lawful, XP 950");
  creature("Starved Grey Ooze", "AC 8 [11], HD 3* (13hp), Att 1 x touch (2d8), THAC0 17 [+2], MV 10' (3'), SV D12 W13 P14 B15 S16 (2), ML 12, AL Neutral, XP 50");
  creature("Skeleton", "AC 7 [12], HD 1 (4hp), Att 1 x weapon (1d6), THAC0 19 [0], MV 60' (20'), SV D12 W13 P14 B15 S16 (1), ML 12, AL Chaotic, XP 10");
  return Buffer.from(await doc.save());
}

// A short one-shot, laid out as small publishers lay them out: titles set
// with a drop shadow (printed twice), the credits before anything else, the
// background inside an "Introduction", scenes with titles and no numbers,
// a GM's sidebar in the same tinted box as the read-aloud text, and a hero's
// sheet at the back whose skills include History. Original content. `faces`
// sets it in typefaces of its own ({ prose, title }, font files' bytes).
export async function oneShotPdf({ faces } = {}) {
  const doc = await PDFDocument.create();
  doc.setTitle("The Salt Lantern");
  if (faces) doc.registerFontkit(fontkit);
  const serif = await (faces ? doc.embedFont(faces.prose, { subset: true }) : doc.embedFont(StandardFonts.TimesRoman));
  const bold = await (faces ? doc.embedFont(faces.title, { subset: true }) : doc.embedFont(StandardFonts.HelveticaBold));
  let page;
  let y;
  const open = () => {
    page = doc.addPage([W, H]);
    y = 730;
  };
  const title = (text, size) => {
    page.drawText(text, { x: 55.2, y: y - 1.2, size, font: bold, color: rgb(0.6, 0.6, 0.6) });
    page.drawText(text, { x: 54, y, size, font: bold });
    y -= size * 1.6;
  };
  const prose = (text, boxed = false) => {
    const lines = [];
    let line = "";
    for (const word of text.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (serif.widthOfTextAtSize(next, 10) > 480 && line) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
    if (boxed) page.drawRectangle({ x: 48, y: y - lines.length * 12.5 + 4, width: 500, height: lines.length * 12.5 + 12, color: rgb(0.91, 0.86, 0.75) });
    for (const entry of lines) {
      page.drawText(entry, { x: 56, y, size: 10, font: serif });
      y -= 12.5;
    }
    y -= boxed ? 20 : 10;
  };

  open();
  y = 560;
  title("The Salt Lantern", 36);
  prose("A fourth/fifth level adventure for a single evening.");
  open();
  title("Credits", 22);
  prose("Lead designer: A. Writer. Editor: B. Reader. Layout and art director: C. Setter. Cartography: D. Mapper. Playtesters: the whole harbour. Copyright the authors, all rights reserved. Published by nobody at all, for the sake of a test that reads it.");
  open();
  title("Introduction", 22);
  prose("This adventure is written for one evening of play. It can be set on any coast the Game Master likes.");
  title("Background", 15);
  prose("Ten years ago the lighthouse keeper Orsolya Venn put out the lamp on the night the grain fleet came home, because the smugglers of Cold Quay had taken her son. Forty sailors drowned on the Teeth.");
  prose("The smugglers never gave the boy back. Orsolya walked into the sea with the lamp in her arms, and she has burned beneath the water ever since, calling ships onto the rocks until somebody tells her where he lies.");
  // Words leaning in a font with no italic of its own.
  page.drawText("They call the light the Salt Lantern.", { x: 56, y, size: 10, font: serif, ySkew: degrees(10) });
  y -= 24;
  title("Adventure Hook", 15);
  prose("The harbour master of Cold Quay offers two hundred gold pieces to anyone who can say why three ships in a month have steered straight for the Teeth in clear weather.");
  prose("Running the adventure: the characters should reach the lighthouse before midnight, and the Game Master decides how rough the sea is on the way.", true);
  open();
  title("A Light Under the Water", 22);
  prose("The adventure begins on the quay at dusk, as a fourth ship turns toward the rocks while its crew stand smiling at the rail.");
  prose("A green light swells beneath the black water, and for a moment you smell lamp oil and hear a woman calling a name you do not know.", true);
  title("The Drowned Stair", 22);
  prose("The lighthouse door is barred with driftwood. Inside, the stair goes down where it should go up, and every step below the seventh is under the sea.");
  title("What the Smugglers Kept", 22);
  prose("In the cellar of the Gull and Anchor the party can find the boy's sea chest, his letters, and the name of the man who buried him.");
  open();
  title("Conclusion", 22);
  prose("If Orsolya learns where her son lies she lets the lamp go out for good. If she is destroyed instead, the Teeth stay dark and the drowned go on calling.");
  open();
  title("Maren, Sea-Born Scout", 22);
  title("History", 15);
  prose("Add your Intelligence modifier and your proficiency bonus when you try to recall lore about old wars, lost kingdoms and the great families of the coast.");
  return doc.save();
}

// A one-shot whose battle maps carry their squares on the page and not in the
// picture: lines ruled over it, letters and numbers along its edges, a
// caption with the size, or one of the three alone. Small titles inside each
// place, and at the end a numbered list beside a picture that is no map.
// Original content.
export const PRINTED_MAPS = [
  { title: "The Ferry Landing", squares: 12, ruled: true, lettered: true, caption: "12 \u00d7 12 grid | 5 ft. per square | North is up. Entry F12; ferryman D7; bell rope F3-F4; way out A1/B1. Crates give half cover." },
  { title: "The Bell House", squares: 12, lettered: true, caption: "Entry A12; the bell L1" },
  { title: "The Long Pier", squares: 8, ruled: true, caption: "Each square is 10 feet." },
  { title: "The Ice Cave", squares: 14, caption: "14 x 14 squares" },
];
export async function printedGridPdf() {
  const doc = await PDFDocument.create();
  doc.setTitle("The Bell Under the Ice");
  const serif = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  // Ground with nothing regular in it: noise from the place, never a line.
  const ground = (seed) => png(240, 240, (x, y) => {
    const n = Math.sin((x >> 3) * 12.9898 + (y >> 3) * 78.233 + seed) * 43758.5453;
    const v = Math.floor((n - Math.floor(n)) * 50);
    return Math.hypot(x - 120, y - 110) < 60 ? [70 + v, 90 + v, 120 + v] : [130 + v, 120 + v, 100 + v];
  });
  let page;
  let y;
  const prose = (text, size = 10) => {
    let line = "";
    for (const word of [...text.split(/\s+/), null]) {
      const next = word === null ? "" : line ? `${line} ${word}` : word;
      if (word === null || serif.widthOfTextAtSize(next, size) > 500) {
        page.drawText(line, { x: 42, y, size, font: serif });
        y -= size * 1.3;
        line = word ?? "";
      } else line = next;
    }
    y -= 8;
  };
  const open = (title) => {
    page = doc.addPage([W, H]);
    page.drawText(title, { x: 42, y: 717, size: 26, font: bold });
    y = 690;
  };
  open("The Bell Under the Ice");
  prose("A one-hour adventure for one character of 1st level. The river has frozen in midsummer, and a bell is ringing somewhere beneath it. The ferryman's daughter followed the sound yesterday and has not come home, and nobody in the village will say why the old bell was sunk.");
  for (const [index, map] of PRINTED_MAPS.entries()) {
    open(map.title);
    prose("Frost climbs the posts while the player watches, and something under the ice keeps time with the bell.");
    const side = 336;
    const [left, base] = [138, 278];
    const cell = side / map.squares;
    page.drawImage(await doc.embedPng(ground(index)), { x: left, y: base, width: side, height: side });
    if (map.ruled) {
      for (let at = 0; at <= map.squares; at += 1) {
        page.drawLine({ start: { x: left + at * cell, y: base }, end: { x: left + at * cell, y: base + side }, thickness: 0.5 });
        page.drawLine({ start: { x: left, y: base + at * cell }, end: { x: left + side, y: base + at * cell }, thickness: 0.5 });
      }
    }
    if (map.lettered) {
      for (let at = 0; at < map.squares; at += 1) {
        const letter = String.fromCharCode(65 + at);
        const number = String(at + 1);
        page.drawText(letter, { x: left + (at + 0.5) * cell - serif.widthOfTextAtSize(letter, 8) / 2, y: base + side + 5, size: 8, font: serif });
        page.drawText(number, { x: left - 6 - serif.widthOfTextAtSize(number, 8), y: base + side - (at + 0.5) * cell - 3, size: 8, font: serif });
      }
    }
    page.drawText(map.caption, { x: 42, y: 254, size: 9.8, font: serif });
    y = 230;
    page.drawText("SETUP", { x: 42, y, size: 9, font: bold });
    y -= 16;
    prose("The player comes in from the south. Anyone who listens hears the bell a moment before it rings.");
    page.drawText("CHOICE", { x: 42, y, size: 9, font: bold });
    y -= 16;
    prose("Cross the ice quickly and be heard, or go round by the bank and arrive after dark.");
  }
  open("What the River Keeps");
  prose("The ferryman tells the truth in six pieces, one for every hour that he is kept from sleeping, and never in the same order twice.");
  page.drawImage(await doc.embedPng(ground(9)), { x: 138, y: 470, width: 140, height: 160 });
  for (let at = 0; at < 6; at += 1) page.drawText(String(at + 1), { x: 124, y: 614 - at * 26, size: 9, font: serif });
  page.drawText("The ferryman", { x: 180, y: 455, size: 9, font: serif });
  return Buffer.from(await doc.save());
}

// Two typefaces at hand that the PDF reader does not compare letters with
// (glyph-ink.ts KNOWN_FACES).
export const ownFaces = () => ({
  prose: readFileSync(new URL("../../node_modules/pdfjs-dist/standard_fonts/LiberationSans-BoldItalic.ttf", import.meta.url)),
  title: readFileSync(new URL("../../public/assets/fonts/book/book-display.ttf", import.meta.url)),
});

// The same book as a "print friendly" copy printed to PDF on a Mac: every
// font cut down to the shapes used, numbered from 33 in the order they came,
// and nothing anywhere saying which letter a number is. `oneByte:
// false` keeps pdf-lib's own two-byte numbering, as other printers write it.
export async function withoutLetters(bytes, { oneByte = true } = {}) {
  const doc = await PDFDocument.load(bytes);
  const { context } = doc;
  const get = (dict, key) => dict.lookup(PDFName.of(key));
  for (const [ref, font] of context.enumerateIndirectObjects()) {
    if (!(font instanceof PDFDict) || get(font, "Subtype") !== PDFName.of("Type0")) continue;
    font.delete(PDFName.of("ToUnicode"));
    if (!oneByte) continue;
    const drawn = get(font, "DescendantFonts").lookup(0, PDFDict);
    const descriptor = get(drawn, "FontDescriptor");
    const file = Buffer.from(decodePDFRawStream(get(descriptor, "FontFile2")).decode());
    const glyphs = file.readUInt16BE(tableOf(file, "maxp").offset + 4);
    const widths = new Array(glyphs - 1).fill(0);
    const listed = get(drawn, "W");
    for (let index = 0; index < listed.size(); index += 2) {
      const first = listed.lookup(index).asNumber();
      listed.lookup(index + 1, PDFArray).asArray().forEach((width, at) => {
        if (first + at > 0) widths[first + at - 1] = width.asNumber();
      });
    }
    context.assign(
      descriptor.get(PDFName.of("FontFile2")),
      context.flateStream(numbered(file, glyphs)),
    );
    descriptor.set(PDFName.of("Flags"), context.obj(4));
    context.assign(ref, context.obj({ Type: "Font", Subtype: "TrueType", BaseFont: get(font, "BaseFont"), FirstChar: 33, LastChar: 32 + widths.length, Widths: widths, FontDescriptor: drawn.get(PDFName.of("FontDescriptor")) }));
  }
  if (oneByte) {
    for (const [ref, stream] of context.enumerateIndirectObjects()) {
      if (!(stream instanceof PDFRawStream) || stream.dict.has(PDFName.of("Subtype")) || stream.dict.has(PDFName.of("Length1"))) continue;
      const text = Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1");
      if (!/> Tj/.test(text)) continue;
      const renumbered = text.replace(/<([0-9A-Fa-f]+)> Tj/g, (_, hex) => `<${hex.replace(/.{4}/g, (code) => (parseInt(code, 16) + 32).toString(16).padStart(2, "0"))}> Tj`);
      context.assign(ref, context.flateStream(Buffer.from(renumbered, "latin1")));
    }
  }
  return doc.save();
}

function tableOf(file, name) {
  for (let index = 0; index < file.readUInt16BE(4); index += 1) {
    const at = 12 + index * 16;
    if (file.toString("latin1", at, at + 4) === name) return { offset: file.readUInt32BE(at + 8), length: file.readUInt32BE(at + 12) };
  }
  throw new Error(`no ${name} table`);
}

// The font file with a table naming its shapes by number alone, the first
// shape 33: what a Mac's printer driver writes.
function numbered(file, glyphs) {
  const map = Buffer.alloc(12 + 262);
  map.writeUInt16BE(1, 2);
  map.writeUInt16BE(1, 4);
  map.writeUInt32BE(12, 8);
  map.writeUInt16BE(262, 14);
  for (let glyph = 1; glyph < glyphs; glyph += 1) map[18 + 32 + glyph] = glyph;
  const count = file.readUInt16BE(4);
  const tables = Array.from({ length: count }, (_, index) => {
    const name = file.toString("latin1", 12 + index * 16, 16 + index * 16);
    const { offset, length } = tableOf(file, name);
    return [name, file.subarray(offset, offset + length)];
  }).concat([["cmap", map]]).sort(([a], [b]) => (a < b ? -1 : 1));
  const head = Buffer.alloc(12 + tables.length * 16);
  file.copy(head, 0, 0, 4);
  head.writeUInt16BE(tables.length, 4);
  const body = [];
  let at = head.length;
  tables.forEach(([name, data], index) => {
    head.write(name, 12 + index * 16, "latin1");
    head.writeUInt32BE(at, 20 + index * 16);
    head.writeUInt32BE(data.length, 24 + index * 16);
    const padded = Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4)]);
    body.push(padded);
    at += padded.length;
  });
  return Buffer.concat([head, ...body]);
}
