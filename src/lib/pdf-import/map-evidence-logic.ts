import { FEW, KEYED, OTHER, type BookPage } from "./map-page-logic.ts";
import type { PictureUpload } from "./picture-kind-logic.ts";

// A map the book does not call one: no caption, no heading, no squares. How
// it looks (map-look-logic.ts) is not enough, for an engraving or a printed
// code can look as much like one, so the page has to bear it out: rooms
// numbered in its text, a scale, or next to nothing on it but the picture.
// Pure.

// What a map has printed by it: a scale, squares, feet, a key.
const SCALE = /(?:^|[^\p{L}\d])(?:maps?|scale|key|(?:1|one|each) ?(?:sq|square|hex) ?(?:=|is|equals)|squares? (?:is|are|=)|(?:5|10|20) ?(?:ft|feet|foot|'|\u2032)|mapas?|escala|leyenda|cartes?|\u00e9chelle|l\u00e9gende|karten?|ma\u00dfstab|legende|\u043c\u0430\u0441\u0448\u0442\u0430\u0431|\u043a\u0430\u0440\u0442\u0430|\u00f6l\u00e7ek)(?=$|[^\p{L}])|\u6bd4\u4f8b\u5c3a|\u5730\u56fe/iu;

// How far the page's own paragraphs count rooms: 1, 2, 3 or A, B, C.
export function roomsCounted({ lines }: Pick<BookPage, "lines">): number {
  const keys = new Set(lines.flatMap((line) => KEYED.exec(line.text)?.[1].toUpperCase() ?? []));
  let numbers = 0;
  while (keys.has(String(numbers + 1))) numbers += 1;
  let letters = 0;
  while (keys.has(String.fromCharCode(65 + letters))) letters += 1;
  return Math.max(numbers, letters);
}

// Squares a room or a level could have, found but not surely.
const squared = ({ grid, width, height }: PictureUpload): boolean => {
  if (!grid || grid.confidence < 0.5) return false;
  const [short, long] = [width / grid.cell, height / grid.cell].sort((a, b) => a - b);
  return short >= 8 && long <= 41;
};

export function evidentMap(page: BookPage, upload: PictureUpload, cover: boolean): boolean {
  const { picture, look } = upload;
  if (typeof look !== "number") return false;
  const share = (picture.w * picture.h) / Math.max(1, page.page.w * page.page.h);
  const said = page.lines.map((line) => line.text).join("\n");
  const bare = page.letters < FEW;
  // "Handout: the seal", and the seal.
  if (bare && OTHER.test(said)) return false;
  // Rooms counted down the page belong to a drawing on it.
  if (share >= 0.08 && look > -0.5 && roomsCounted(page) >= 5) return true;
  // The part of a scanned page its words leave free is a drawing at least.
  if (picture.of && look > (SCALE.test(said) ? 0.4 : 1.4)) return true;
  if (cover || share < 0.35) return false;
  // A page given over to a picture: less has to speak for it.
  return look > (squared(upload) ? 0.4 : bare ? 0.9 : 1.5);
}
