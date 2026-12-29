import { CONTENTS, fold } from "./title-words-logic.ts";
import { printedLines, readsAsProse, type PrintedLine } from "./runs-logic.ts";
import type { Picture, ReadPage } from "./reading.ts";
import { finish } from "./slices-logic.ts";

// Which pages of a book are its maps. An adventure gathers its maps at the
// back ("Appendix A: Maps", and then a page a map with a place's name over
// it), or is one page with its key beside the drawing, and in neither case
// do the words beside a map say that it is one. Pure.

export type BookPage = {
  page: ReadPage;
  // Its lines, top to bottom, without the running heads, feet and numbers.
  lines: PrintedLine[];
  letters: number;
};

const NOT_A_LETTER = "(?:^|[^\\p{L}])";
const ENDS = "(?=$|[^\\p{L}])";
// The word for a map in the languages books come in. ("Carta" is a letter
// in Spanish, and "plan" is what the heroes make.)
const MAP_WORD = new RegExp(`${NOT_A_LETTER}(?:(?:battle ?)?maps?|floor ?plans?|cartes?|plans? d(?:e|u|es)|mapas?|planos?|(?:land|lage|gel\u00e4nde)?karten?|(?:lage|gebäude)pl[a\u00e4]ne?|grundrisse?|mapp[ae]|mapy|harita(?:s\u0131|lar|lar\u0131)?|\u043a\u0430\u0440\u0442\u0430|\u043a\u0430\u0440\u0442\u044b)${ENDS}|\u5730\u56fe|\u5730\u5716`, "iu");
// Under a map's heading or not, these are something else to hand round.
export const OTHER = new RegExp(`${NOT_A_LETTER}(?:handouts?|letters?|messages?|notes?|posters?|cards?|sheets?|tokens?|portraits?|credits?|contents|statist?i?cs?|stats?|monsters?|creatures?|npcs?|spells?|items?|lettres?|aides? de jeu|cr\u00e9atures?|monstres?|fiches?|cartas?|mensajes?|monstruos?|criaturas?|fichas?|briefe?|nachricht(?:en)?|monster|zauber|\u043f\u0438\u0441\u044c\u043c[\u043e\u0430]|\u043c\u043e\u043d\u0441\u0442\u0440\u044b)${ENDS}`, "iu");

export const saysMap = (words: string): boolean => MAP_WORD.test(words);

const words = (text: string) => text.split(/\s+/).filter((word) => /\p{L}/u.test(word)).length;

// "Appendix A: Maps", "Map of the caves": a map's title rather than a line
// of a contents page or a sentence that mentions one.
export const mapTitle = (text: string): boolean => MAP_WORD.test(text) && words(text) <= 10 && text.length <= 80 && !OTHER.test(text) && !/\.{3}|\u2026|,$|[a-z]\s+\d{1,3}$/.test(text);

const folded = (text: string) => text.replace(/\d+/g, "#").replace(/\s+/g, " ").trim().toLowerCase();

export function bookPages(pages: ReadPage[]): BookPage[] {
  return finish(bookPagesWork(pages));
}

// The same, yielding between pages (slices-logic.ts).
export function* bookPagesWork(pages: ReadPage[]): Generator<void, BookPage[]> {
  const read: Array<{ page: ReadPage; lines: PrintedLine[] }> = [];
  for (const page of pages) {
    yield;
    read.push({ page, lines: printedLines(page) });
  }
  const edge = (page: ReadPage, line: PrintedLine) => line.y < page.h * 0.09 || line.y > page.h * 0.92;
  // Words printed at the edge of three pages or more are the book's own.
  const seen = new Map<string, Set<number>>();
  for (const { page, lines } of read) for (const line of lines) if (edge(page, line)) seen.set(folded(line.text), (seen.get(folded(line.text)) ?? new Set()).add(page.n));
  return read.map(({ page, lines: all }) => {
    const lines = all.filter((line) => !edge(page, line) || !(/^\W*(?:page\s+)?\d{1,4}\W*$/i.test(line.text) || (seen.get(folded(line.text))?.size ?? 0) >= 3));
    return { page, lines, letters: lines.reduce((sum, line) => sum + line.text.replace(/\s/g, "").length, 0) };
  });
}

// Set larger than the book's words.
export const isTitleLine = (line: PrintedLine, body: number): boolean => line.size >= body * 1.12 && /\p{L}{2}/u.test(line.text) && line.text.length <= 100 && !readsAsProse(line.text);

// A page with next to no words on it beside its pictures.
export const FEW = 400;

// The book's map pages: one titled so, the pages of pictures that follow it
// until the words begin again, and an appendix its text calls the map.
export function mapPagesIn(book: BookPage[], body: number): Set<number> {
  const out = new Set<number>();
  const said = new Set<string>();
  for (const { lines } of book) {
    const text = lines.map((line) => line.text).join(" ");
    for (const match of text.matchAll(/\bmaps?\b[^.]{0,80}\bappendix\s+([A-Z]|\d{1,2})\b|\bappendix\s+([A-Z]|\d{1,2})\b[^.]{0,40}\bmaps?\b/gi)) said.add((match[1] ?? match[2]).toUpperCase());
  }
  const marked = book.some(({ lines }) => /\b(?:on|to) the map\b/i.test(lines.map((line) => line.text).join(" ")));
  const unsaid: Array<{ page: number; appendix: string }> = [];
  let running = false;
  for (const { page, lines, letters } of book) {
    const titles = lines.filter((line) => isTitleLine(line, body) || letters < FEW);
    if (lines.some((line) => CONTENTS.test(fold(line.text)))) {
      running = false;
      continue;
    }
    if (titles.some((line) => mapTitle(line.text))) {
      running = true;
      if (letters < FEW * 2) out.add(page.n);
      continue;
    }
    running = running && letters < FEW && !titles.some((line) => OTHER.test(line.text));
    if (running) out.add(page.n);
    else if (letters < 100 && !OTHER.test(lines.map((line) => line.text).join(" "))) {
      const appendix = printedLines(page).flatMap((line) => /^appendix\s+([A-Z]|\d{1,2})\b/i.exec(line.text)?.[1]?.toUpperCase() ?? [])[0];
      if (appendix) unsaid.push({ page: page.n, appendix });
    }
  }
  // "The areas are marked on the map of the house": with no page titled so,
  // it is an appendix that is all picture.
  for (const { page, appendix } of unsaid) if (said.has(appendix) || (!out.size && marked)) out.add(page);
  return out;
}

// "1. Entrance", "(3) The well", "B: Kitchen": a paragraph that opens on a
// room's key.
export const KEYED = /^(?:(?:area|room)\s+)?\(?([A-Z]?\d{1,2}[a-z]?|[A-Z])(?:\)|\s?[.:\u2013-])\s*\p{L}/iu;

// An adventure of a page or two, its rooms keyed to a drawing on it: the
// largest picture there is the map, and others of about its size.
export function onePageMaps({ page, lines }: BookPage, pictures: Picture[]): Set<string> {
  const keys = new Set(lines.flatMap((line) => KEYED.exec(line.text)?.[1] ?? []));
  if (keys.size < 4) return new Set();
  const area = page.w * page.h;
  const fit = pictures.filter((picture) => {
    const share = (picture.w * picture.h) / area;
    const words = page.runs.filter((run) => run.x >= picture.x && run.x <= picture.x + picture.w && run.y >= picture.y && run.y <= picture.y + picture.h).reduce((sum, run) => sum + run.s.trim().length, 0);
    return share >= 0.1 && share < 0.8 && words < FEW && Math.max(picture.w / picture.h, picture.h / picture.w) <= 3.5;
  });
  const largest = Math.max(0, ...fit.map((picture) => picture.w * picture.h));
  const maps = fit.filter((picture) => picture.w * picture.h >= largest * 0.6);
  // A page laid out over washes of colour, or built up of layers, has more
  // than a map or two, or has them one on another: none is told from the rest.
  const lapped = maps.some((a, at) => maps.slice(at + 1).some((b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > a.w * 0.2 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > a.h * 0.2));
  return new Set(maps.length > 3 || lapped ? [] : maps.map((picture) => picture.id));
}

// What a character sheet, a spell sheet or a printed stat block says, in
// the languages the app has: a page of them is drawn in lines as a map is.
const SHEET = /armou?r class|hit points|hit dice|saving throws?|proficienc|spell ?(?:slots?|casting|save)|character name|personality traits|equipment|ability|classe d.armure|points de vie|jets? de sauvegarde|ma\u00eetrise|emplacements?|incantation|sorts?\b|nom du personnage|clase de armadura|puntos de golpe|salvaci\u00f3n|competencia|conjuros?|r\u00fcstungsklasse|trefferpunkte|rettungsw|zauber/gi;
export const isSheet = (page: BookPage): boolean => {
  const found = page.lines.map((line) => line.text).join("\n").match(SHEET) ?? [];
  return new Set(found.map((word) => word.toLowerCase())).size >= 3;
};
