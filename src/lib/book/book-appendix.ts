import { frameBand } from "./book-look-logic.ts";
import { textKey } from "../language/text-logic.ts";
import { formatPrice } from "../srd/currency.ts";
import type { Locale } from "../i18n/translate.ts";
import type { AdventureBook, BookNpc, BookPregen, BookStatBlock } from "./book-model.ts";
import { creditLines, writeEntries } from "./book-entries.ts";
import { chapter, truthLine } from "./book-sections.ts";
import { BODY, heading, INK, labelled, LEADING, MUTED, pageOf, PARCHMENT, picture, prose, sidebar, span, STAT_FILL, taper, type Writer } from "./book-style.ts";
import { breakLines } from "./book-type.ts";

// The back of the adventure book: who is in it, what the players are
// handed, the tables, every creature's block, the pregens, the maps whole
// and the credits.

const ATTITUDE: Record<string, string> = {
  friendly: "friendly",
  indifferent: "indifferent",
  hostile: "hostile",
  wary: "wary",
  neutral: "neutral",
  allied: "allied",
};

// Measured off public/assets/ui/portrait-medallion.webp: its opening is 180
// of 384 pixels across and its ring 311, and the picture tucks just under it.
const MEDALLION_SCALE = 384 / 311;
const MEDALLION_FACE = 190 / 311;

// A round portrait at the right of the column, with the lines beside it set
// narrower (book-flow.ts aside).
function portrait(w: Writer, src: string, size = 62): void {
  if (!src || !w.flow.imageSize(src)) return;
  const medallion = w.look.art.medallion;
  // In the medallion the app's own portraits sit in, a little larger so the
  // face keeps its size inside the ring.
  if (medallion) size *= 1.4;
  const x = w.flow.x + w.flow.width - size;
  const top = w.flow.y;
  const face = medallion ? size * MEDALLION_FACE : size;
  const edge = (size - face) / 2;
  w.flow.op({ k: "image", src, x: x + edge, y: top - size + edge, w: face, h: face, fit: "cover", round: true, ring: w.look.rule });
  if (medallion) {
    const whole = size * MEDALLION_SCALE;
    w.flow.op({ k: "image", src: medallion, x: x + (size - whole) / 2, y: top - size + (size - whole) / 2, w: whole, h: whole, fit: "contain" });
  }
  w.flow.aside = { page: w.flow.pageIndex, col: w.flow.col, foot: top - size - 4, width: size + 8 };
}

// Past the foot of the portrait beside the text, whatever was written.
function endAside(w: Writer): void {
  const aside = w.flow.aside;
  if (aside && aside.page === w.flow.pageIndex && aside.col === w.flow.col) w.flow.y = Math.min(w.flow.y, aside.foot);
  w.flow.aside = null;
}

// Keeps a block whole in one column when it fits in one. The block is
// written once into a throwaway column to learn its height.
function keepWhole(w: Writer, write: () => void): void {
  const height = w.flow.measure((scratch) => {
    const real = w.flow;
    w.flow = scratch;
    try {
      write();
    } finally {
      w.flow = real;
    }
  });
  const column = w.flow.geometry.height - w.flow.geometry.top - w.flow.geometry.bottom;
  w.flow.stop();
  if (height < column) w.flow.need(height);
  write();
}

function npcCard(w: Writer, npc: BookNpc): void {
  const write = () => {
    w.flow.advance(4);
    portrait(w, npc.portrait);
    w.flow.text([span(npc.name, "displayBold", 12, w.look.title)], 15, { align: "left", keep: 1 });
    const facts = [npc.race, npc.gender, npc.role].filter(Boolean).join(", ");
    const attitude = ATTITUDE[npc.attitude] ? w.t(ATTITUDE[npc.attitude], { context: "book.attitude" }) : "";
    const line = [facts, attitude ? w.t("{attitude} to the party", { attitude }) : ""].filter(Boolean).join("; ");
    if (line) w.flow.text([span(line, "italic", 8.8, MUTED)], 11.5, { align: "left", keep: 1 });
    w.flow.advance(2);
    if (npc.trait) prose(w, npc.trait, { after: 2 });
    if (npc.personality) labelled(w, w.t("Personality:"), npc.personality);
    if (npc.goals) labelled(w, w.t("Wants:"), npc.goals);
    if (npc.relations) labelled(w, w.t("Ties:"), npc.relations);
    if (npc.article) prose(w, npc.article, { after: 2 });
    truthLine(w, npc.truth);
    if (npc.statBlock) {
      const page = pageOf(w, `creature:${textKey(npc.statBlock)}`);
      labelled(w, w.t("In a fight:"), page ? `${npc.statBlock} (${page})` : npc.statBlock);
    }
    endAside(w);
    w.flow.advance(6);
  };
  keepWhole(w, write);
}

export function writeCast(w: Writer, book: AdventureBook): void {
  if (!book.cast.length && !book.factions.length) return;
  chapter(w, "cast", w.t("Cast of Characters"));
  for (const npc of book.cast) npcCard(w, npc);
  if (book.factions.length) {
    heading(w, w.t("Factions"), { anchor: "factions", contents: true });
    for (const faction of book.factions) {
      keepWhole(w, () => {
        w.flow.advance(3);
        portrait(w, faction.portrait, 54);
        w.flow.text([span(faction.name, "displayBold", 11.5, w.look.title)], 14, { align: "left", keep: 1 });
        if (faction.attitude) w.flow.text([span(w.t("{attitude} to the party", { attitude: w.t(ATTITUDE[faction.attitude] ?? faction.attitude, { context: "book.attitude" }) }), "italic", 8.8, MUTED)], 11.5, { align: "left", keep: 1 });
        prose(w, faction.blurb, { after: 2 });
        labelled(w, w.t("Wants:"), faction.goal);
        labelled(w, w.t("Members:"), faction.members.join(", "));
        truthLine(w, faction.truth);
        endAside(w);
        w.flow.advance(5);
      });
    }
  }
}

export function writeLore(w: Writer, book: AdventureBook): void {
  if (!book.gmLore.length && !book.handouts.length) return;
  chapter(w, "lore", w.t("Lore and Handouts"));
  if (book.gmLore.length) {
    heading(w, w.t("For the GM"), { anchor: "lore-gm", contents: true });
    for (const entry of book.gmLore) {
      heading(w, entry.title, { level: 3 });
      picture(w, entry.image, { maxHeight: 180 });
      prose(w, entry.body);
      truthLine(w, entry.truth);
    }
  }
  if (book.handouts.length) {
    heading(w, w.t("Handouts"), { anchor: "handouts", contents: true });
    prose(w, w.t("What the players may read for themselves: show or print these when the story reaches them."), { italic: true, size: 8.8 });
    for (const entry of book.handouts) {
      sidebar(w, entry.title, () => {
        picture(w, entry.image, { maxHeight: 190 });
        prose(w, entry.body, { italic: entry.style === "notice" });
      }, entry.style === "plain" ? [0.975, 0.96, 0.925] : PARCHMENT);
      // Outside the box: the box is what the players are handed.
      truthLine(w, entry.truth);
    }
  }
}

export function writeTables(w: Writer, book: AdventureBook, locale: Locale): void {
  const tables = book.tables.filter((table) => table.rows.length);
  if (!tables.length && !book.shops.length) return;
  chapter(w, "tables", w.t("Tables and Shops"));
  for (const table of tables) {
    heading(w, table.name, { level: 3 });
    const dieWidth = 34;
    w.flow.need(LEADING * 3);
    w.flow.under({ k: "rect", x: w.flow.x, y: w.flow.y - 13, w: w.flow.width, h: 13, fill: w.look.title, opacity: 0.12 });
    w.flow.text([span(table.die || "#", "bold", 9, w.look.title)], 13, { align: "left", keep: 1, onLine: (_, baseline) => w.flow.op({ k: "text", x: w.flow.x + dieWidth, y: baseline, text: w.t("Result"), font: "bold", size: 9, color: w.look.title }) });
    table.rows.forEach((row, index) => {
      const lines = breakLines(w.flow.faces, [span(row.text, "serif", 9)], { width: w.flow.width - dieWidth - 4, align: "left" });
      const height = lines.length * 11.6 + 2;
      w.flow.need(height);
      if (index % 2 === 1) w.flow.under({ k: "rect", x: w.flow.x, y: w.flow.y - height, w: w.flow.width, h: height, fill: w.look.title, opacity: 0.06 });
      w.flow.op({ k: "text", x: w.flow.x + 3, y: w.flow.y - 9.6, text: row.range, font: "bold", size: 9, color: INK });
      w.flow.advance(1);
      w.flow.lines(lines, 11.6, { indent: dieWidth });
      w.flow.advance(1);
    });
    w.flow.advance(8);
  }
  for (const shop of book.shops) {
    heading(w, shop.name, { level: 3 });
    const who = [shop.keeper ? w.t("kept by {name}", { name: shop.keeper }) : "", shop.place ? w.t("in {place}", { place: shop.place }) : ""].filter(Boolean).join(", ");
    if (who) w.flow.text([span(who, "italic", 8.8, MUTED)], 11.5, { align: "left", keep: 1 });
    for (const line of shop.stock) {
      const price = formatPrice(line.priceCp, " ", locale);
      const priceWidth = w.flow.faces.serif.widthOf(price, 9);
      w.flow.text([span(line.name, "serif", 9)], 11.6, {
        align: "left",
        keep: 1,
        narrow: { count: 99, width: w.flow.width - priceWidth - 10 },
        onLine: (index, baseline) => {
          if (index === 0) w.flow.op({ k: "text", x: w.flow.x + w.flow.width - priceWidth, y: baseline, text: price, font: "serif", size: 9, color: INK });
        },
      });
    }
    w.flow.advance(8);
  }
}

// Also the printed card's (card-pdf.ts): one creature on one page.
export function statBlock(w: Writer, block: BookStatBlock): void {
  w.flow.box({ fill: STAT_FILL, pad: 7, rule: w.look.title, ruleWidth: 2.6 }, () => {
    w.flow.advance(3);
    w.flow.text([span(block.name, "displayBold", 13, w.look.title)], 15.5, { align: "left", keep: 1 });
    if (block.subtitle) w.flow.text([span(block.subtitle, "italic", 8.8, INK)], 11, { align: "left", keep: 1 });
    taper(w);
    const line = (label: string, value: string) =>
      value && w.flow.text([span(`${w.t(label)} `, "bold", 9, w.look.title), span(value, "serif", 9, INK)], 11.6, { align: "left", keep: 1 });
    line("Armor Class", block.ac);
    line("Hit Points", block.hp);
    line("Speed", block.speed);
    if (block.abilities.length) {
      taper(w);
      const cell = w.flow.width / 6;
      w.flow.need(24);
      block.abilities.forEach((entry, index) => {
        // Drawn in the bold face alone, with no fallback face: a translation
        // it cannot draw (Chinese 力量) printed nothing, so the English stays.
        const read = w.t(entry.ability.toUpperCase());
        const head = [...read].every((char) => w.flow.faces.bold.covers(char.codePointAt(0)!)) ? read : entry.ability.toUpperCase();
        const value = `${entry.score} (${entry.mod})`;
        const cx = w.flow.x + cell * index + cell / 2;
        w.flow.op({ k: "text", x: cx - w.flow.faces.bold.widthOf(head, 8.6) / 2, y: w.flow.y - 9, text: head, font: "bold", size: 8.6, color: w.look.title });
        w.flow.op({ k: "text", x: cx - w.flow.faces.serif.widthOf(value, 8.6) / 2, y: w.flow.y - 20, text: value, font: "serif", size: 8.6, color: INK });
      });
      w.flow.advance(24);
    }
    taper(w);
    for (const detail of block.details) line(detail.label, detail.text);
    for (const section of block.sections) {
      if (section.title) {
        w.flow.advance(4);
        w.flow.need(30);
        w.flow.text([span(w.t(section.title), "display", 11, w.look.title)], 13, { align: "left", keep: 1 });
        w.flow.op({ k: "line", x1: w.flow.x, y1: w.flow.y + 1.5, x2: w.flow.x + w.flow.width, y2: w.flow.y + 1.5, color: w.look.title, width: 0.6 });
        w.flow.advance(4);
      } else {
        taper(w);
      }
      if (section.intro) prose(w, section.intro, { size: 9, after: 2 });
      for (const entry of section.entries) {
        w.flow.text([span(entry.name ? `${entry.name}. ` : "", "bold", 9, INK), ...prosePlain(entry.text)], 11.6, { align: "justify" });
        w.flow.advance(3);
      }
    }
  });
  w.flow.advance(10);
}

// A stat block entry is one paragraph, its line breaks read as spaces.
function prosePlain(text: string) {
  return [span(text.replace(/\s*\n\s*/g, " "), "serif", 9, INK)];
}

function appendixLetter(index: number): string {
  return String.fromCharCode(65 + index);
}

function pregenCard(w: Writer, pregen: BookPregen): void {
  keepWhole(w, () => {
    sidebar(w, "", () => {
      portrait(w, pregen.portrait, 56);
      w.flow.text([span(pregen.name, "displayBold", 12, w.look.title)], 15, { align: "left", keep: 1 });
      w.flow.text([span(pregen.summary, "italic", 8.8, MUTED)], 11.5, { align: "left", keep: 1 });
      w.flow.advance(2);
      labelled(w, w.t("Armor Class"), `${pregen.ac}   ${w.t("Hit Points")} ${pregen.hp}   ${w.t("Speed")} ${w.t("{range} ft.", { range: pregen.speed })}`, { size: 9 });
      endAside(w);
      if (pregen.abilities.length) {
        w.flow.text([span(pregen.abilities.map((entry) => `${w.t(entry.ability.toUpperCase())} ${entry.score} (${entry.mod})`).join("  "), "serif", 8.8)], 11.5, { align: "left", keep: 1 });
        w.flow.advance(2);
      }
      labelled(w, w.t("Skills:"), pregen.skills, { size: 9 });
      labelled(w, w.t("Features:"), pregen.features, { size: 9 });
      labelled(w, w.t("Spells:"), pregen.spells, { size: 9 });
      labelled(w, w.t("Equipment:"), pregen.equipment, { size: 9 });
    });
  });
}

export function writeAppendices(w: Writer, book: AdventureBook): void {
  let letter = 0;
  // A collection has no story for these to be the appendix of.
  const title = (name: string) => (book.form === "collection" ? name : w.t("Appendix {letter}: {title}", { letter: appendixLetter(letter++), title: name }));
  if (book.creatures.length) {
    chapter(w, "creatures", title(w.t("Creatures")));
    for (const block of book.creatures) {
      w.flow.anchor(`creature:${textKey(block.name)}`);
      keepWhole(w, () => statBlock(w, block));
      if (block.lore?.trim()) prose(w, block.lore);
      if (block.credit?.length) creditLines(w, block.credit);
    }
  }
  if (book.entries.length) {
    writeEntries(w, book, title(w.t("Homebrew")));
  }
  if (book.pregens.length) {
    chapter(w, "pregens", title(w.t("Pregenerated Characters")));
    for (const pregen of book.pregens) pregenCard(w, pregen);
  }
  const maps = book.maps.filter((map) => w.flow.imageSize(map.image));
  if (maps.length) {
    const heading = title(w.t("Maps"));
    w.contents.push({ id: "maps", title: heading, level: 1 });
    maps.forEach((map, index) => mapPlate(w, map, heading, index === 0));
  }
}

// A map alone on its page, as large as the page allows, turned on its side
// when it is wider than tall.
function mapPlate(w: Writer, map: AdventureBook["maps"][number], kicker: string, first: boolean): void {
  const flow = w.flow;
  const g = flow.geometry;
  w.onChapterEnd?.();
  flow.head = kicker;
  flow.newPage("plate");
  if (first) flow.anchor("maps");
  const size = flow.imageSize(map.image)!;
  const top = g.height - 44;
  flow.op({ k: "text", x: 40, y: top, text: kicker.toUpperCase(), font: "display", size: 8.5, color: w.look.label });
  flow.op({ k: "text", x: 40, y: top - 18, text: map.name || w.t("Region map"), font: "displayBold", size: 15, color: w.look.title });
  const frame = w.look.art.frame;
  const band = frame ? frameBand(13, frame.slice) : 0;
  const box = { x: 40 + band, y: 54 + band, w: g.width - 80 - band * 2, h: top - 30 - 54 - band * 2 };
  const landscape = size.width > size.height * 1.1;
  const [iw, ih] = landscape ? [size.height, size.width] : [size.width, size.height];
  const scale = Math.min(box.w / iw, box.h / ih);
  const drawnW = iw * scale;
  const drawnH = ih * scale;
  const x = box.x + (box.w - drawnW) / 2;
  const y = box.y + (box.h - drawnH) / 2;
  flow.op({ k: "image", src: map.image, x, y, w: drawnW, h: drawnH, fit: "contain", rotate: landscape });
  // A little over the map's edge: a painted rail does not reach the very
  // edge of its own strip.
  const out = band - 3;
  if (frame) flow.op({ k: "frame", src: frame.src, x: x - out, y: y - out, w: drawnW + out * 2, h: drawnH + out * 2, band, slice: frame.slice });
  else flow.op({ k: "rect", x, y, w: drawnW, h: drawnH, stroke: w.look.rule, width: 0.8 });
  if (w.look.art.compass) flow.op({ k: "image", src: w.look.art.compass, x: g.width - 40 - 34, y: top - 24, w: 34, h: 34, fit: "contain" });
  if (map.notes.trim()) {
    const lines = breakLines(flow.faces, [span(map.notes.replace(/\s*\n\s*/g, " "), "italic", 8, MUTED)], { width: g.width - 80 }).slice(0, 2);
    lines.forEach((line, index) => line.pieces.forEach((piece) => flow.op({ k: "text", x: 40 + piece.x, y: 40 - index * 10, text: piece.text, font: piece.font, size: piece.size, color: piece.color })));
  }
}

export function writeCredits(w: Writer, book: AdventureBook): void {
  chapter(w, "credits", w.t("Credits"));
  labelled(w, w.t("Written by"), book.author);
  labelled(w, w.t("Version"), book.version);
  labelled(w, w.t("Homepage"), book.homepage);
  labelled(w, w.t("Inspired by"), book.inspiredBy);
  if (book.uncredited) prose(w, w.t("Its author has not said yet what it is inspired by."), { size: 8.8 });
  w.flow.advance(6);
  const holder = book.rightsHolder.trim();
  prose(
    w,
    book.form === "collection"
      ? w.t("This collection is community-created content and does not ship with Open Game Master.")
      : holder
        ? w.t("This adventure is a fan-created work and is not affiliated with, sponsored by, or endorsed by {holder}.", { holder })
        : w.t("This adventure is community-created content and does not ship with Open Game Master."),
    { size: 8.8 },
  );
  prose(
    w,
    w.t(
      "This work includes material taken from the System Reference Document 5.1 (“SRD 5.1”) by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.",
    ),
    { size: 8.8 },
  );
  w.flow.advance(10);
  w.flow.text([span(w.t("Made with Open Game Master."), "italic", BODY, MUTED)], LEADING, { align: "left" });
}
