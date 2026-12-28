import type { KeptPicture } from "./draft-logic.ts";
import type { GridGuess } from "./grid-find-logic.ts";
import { bodySize } from "./layout-logic.ts";
import { captionLines, headingsOver, mapName, nameIn, pageTitles, readable } from "./map-name-logic.ts";
import { evidentMap } from "./map-evidence-logic.ts";
import { boardSquares, captionGrid, edgeCoordinates, placesIn, saysSquares, type Coordinates } from "./map-grid-logic.ts";
import { bookPages, bookPagesWork, isSheet, mapPagesIn, mapTitle, onePageMaps, saysMap, type BookPage } from "./map-page-logic.ts";
import { isScanPicture } from "./picture-logic.ts";
import type { Picture, ReadPage } from "./reading.ts";
import { finish } from "./slices-logic.ts";

// What each picture kept from a book is (a map, art, or what the page is
// printed on) and what it is called, from where it sits and the words
// around it. The server's half of picture-logic.ts: it has the pages, the
// page's reader has the pixels. Pure.

export type PictureKind = "map" | "art" | "backdrop";
// `look` is how much its pixels look like a map (map-look-logic.ts), from a
// page that measured it; an older app sends none.
export type PictureUpload = { picture: Picture; page: number; width: number; height: number; grid: GridGuess | null; look?: number | null };

type Rect = Pick<Picture, "x" | "y" | "w" | "h">;
const inside = (rect: Rect, x: number, y: number) => x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;

const KEY = /^[A-Z]?\d{1,3}[a-z]?$/;

// Room keys printed as text over a map picture, where they sit as a share
// of the picture (0..1 each way). A map whose numbers are part of its
// painting yields none; those are read by a model that can see, if any.
export function mapKeys(page: Pick<ReadPage, "runs">, picture: Rect): Array<{ key: string; fx: number; fy: number }> {
  const out: Array<{ key: string; fx: number; fy: number }> = [];
  if (picture.w <= 0 || picture.h <= 0) return out;
  for (const run of page.runs) {
    const key = run.s.trim();
    if (!KEY.test(key)) continue;
    const cx = run.x + run.w / 2;
    const cy = run.y - run.z / 3;
    if (!inside(picture, cx, cy)) continue;
    out.push({ key, fx: (cx - picture.x) / picture.w, fy: (cy - picture.y) / picture.h });
    if (out.length >= 200) break;
  }
  return out;
}

// ---- the words by it ----

// The words printed beside a picture: a caption just under or over it, or
// failing that the heading it stands under, or the page's biggest words.
type Words = { near: string; captioned: boolean; lines: string[] };
function wordsBy(page: BookPage, picture: Picture, headings: string[], ofMap: (words: string) => boolean): Words {
  const lines = captionLines(page, picture, ofMap);
  const caption = lines.join(" ").trim();
  if (caption && (caption.length <= 140 || ofMap(caption))) return { near: caption, captioned: true, lines };
  const biggest = [...page.lines].filter((line) => /\p{L}{3}/u.test(line.text)).sort((a, b) => b.size - a.size)[0];
  return { near: headings[0] || (biggest?.text.slice(0, 140) ?? ""), captioned: false, lines: [] };
}

// ---- what it is ----

// A storey: what a book calls a map of one. ("The Village" over a picture is
// as often a painting of it.)
const STOREY = /\b(?:(?:first|second|third|fourth|ground|upper|lower|main|dungeon|cellar|\d(?:st|nd|rd|th)?) (?:level|floor)|(?:level|floor) (?:\d|one|two|three|four))\b/i;
const HERO = /character|player|spell|adventurer|personaje|personnage/i;
// The letters printed over a picture that make it the page's own paper.
const PAPER = 600;

// Squares found in the pixels, plain enough to say on their own that the
// picture is a battle map: as many as a room or a level has. Parchment, a
// weave and a photograph's grain repeat too, many times smaller.
function plainlySquared(upload: PictureUpload, share: number, leaflet: boolean): boolean {
  const { grid } = upload;
  if (!grid || share < 0.1 || Math.max(upload.width, upload.height) < 340 || Math.abs(grid.cell - 16) < 0.1) return false;
  const [short, long] = [upload.width / grid.cell, upload.height / grid.cell].sort((a, b) => a - b);
  return short >= 8 && ((grid.confidence >= 0.7 && long <= (leaflet ? 60 : 41)) || (grid.confidence >= 0.85 && long <= 45));
}

// Rooms' numbers printed over a picture as text: each on its own, and not
// one under the other as a contents page has them.
function roomNumbers(over: ReadPage["runs"]): Set<string> {
  const alone = over.filter((run) => KEY.test(run.s.trim()) && !over.some((other) => other !== run && Math.abs(other.y - run.y) < run.z * 0.5 && other.x < run.x + run.w + run.z && other.x + other.w > run.x - run.z));
  const columns = new Set(alone.map((run) => Math.round((run.x + run.w) / 12)));
  return new Set(columns.size >= 2 ? alone.map((run) => run.s.trim()) : []);
}

// Paper with a large picture lying on it.
const under = (page: ReadPage, picture: Picture) => {
  const at = page.pictures.findIndex((other) => other.id === picture.id);
  return page.pictures.slice(at + 1).some((other) => !other.of && other.w * other.h >= page.w * page.h * 0.3 && other.w * other.h < picture.w * picture.h * 0.98);
};

// Lying over or under a larger picture of the page: a stain, a frame, a
// torn corner set round the map.
const lapped = (page: ReadPage, picture: Picture) =>
  page.pictures.some((other) => {
    if (other.id === picture.id || other.w * other.h <= picture.w * picture.h || isScanPicture(page, other)) return false;
    const across = Math.min(picture.x + picture.w, other.x + other.w) - Math.max(picture.x, other.x);
    const down = Math.min(picture.y + picture.h, other.y + other.h) - Math.max(picture.y, other.y);
    return across > 0 && down > 0 && across * down >= picture.w * picture.h * 0.2;
  });

type Told = {
  page: BookPage;
  upload: PictureUpload;
  words: Words;
  title: string;
  // The page is one of the book's maps, or the picture a one-page
  // adventure's.
  mapPage: boolean;
  onePage: boolean;
  // The whole book is a page or two.
  leaflet: boolean;
};

function kindOf({ page, upload, words, title, mapPage, onePage, leaflet }: Told): PictureKind {
  const { picture } = upload;
  const { page: sheet } = page;
  const share = (picture.w * picture.h) / Math.max(1, sheet.w * sheet.h);
  const aspect = Math.max(picture.w / Math.max(1, picture.h), picture.h / Math.max(1, picture.w));
  if (picture.grid || saysSquares(words.near)) return "map";
  const over = sheet.runs.filter((run) => inside(picture, run.x, run.y));
  const lettersOver = over.reduce((sum, run) => sum + run.s.replace(/\s/g, "").length, 0);
  // A page drawn in lines is its map, unless it is a sheet to fill in or a
  // page of words with rules round them.
  if (picture.drawn && !picture.scan && share >= 0.9) return isSheet(page) || (lettersOver >= PAPER * 2 && !onePage) ? "backdrop" : "map";
  if (share >= 0.8 && !picture.of && (lettersOver >= PAPER || under(sheet, picture))) return "backdrop";
  if (onePage) return "map";
  if (share < 0.05 || aspect > 4) return "art";
  if (mapPage && share >= 0.08 && !lapped(sheet, picture)) return "map";
  if (words.captioned ? mapTitle(words.near) : mapTitle(title)) return "map";
  if (plainlySquared(upload, share, leaflet)) return "map";
  if (share >= 0.45 && lettersOver < PAPER / 2 && words.near.length <= 60 && STOREY.test(words.near) && !HERO.test(words.near)) return "map";
  if (lettersOver < PAPER && roomNumbers(over).size >= 3) return "map";
  // Words set all over it: a wash of colour or a torn sheet they stand on.
  const inked = over.reduce((sum, run) => sum + run.w * run.z, 0);
  if (lettersOver >= 80 && inked >= picture.w * picture.h * 0.25) return "backdrop";
  return !lapped(sheet, picture) && evidentMap(page, upload, sheet.n === 1 && !leaflet) ? "map" : "art";
}

// What the server knows of each uploaded picture once the pages are in:
// its kind, the room keys printed over a map, and its name. Yields between
// pages and pictures (slices-logic.ts).
export function* describePicturesWork(pages: ReadPage[], uploads: PictureUpload[], outline: Array<{ title: string; page: number }> = []): Generator<void, KeptPicture[]> {
  const body = bodySize(pages);
  const book = yield* bookPagesWork(pages);
  const byNumber = new Map(book.map((page) => [page.page.n, page]));
  // A book's bookmarks often name its maps ("[Map 1.1: Fortress Level]").
  // ("Appendix B: Maps" says where they are and not what they are of.)
  const marks = new Map<number, string>();
  for (const item of outline) if (saysMap(item.title) && !marks.has(item.page)) marks.set(item.page, item.title.replace(/^\[|\]$/g, "").trim());
  const mapPages = mapPagesIn(book, body);
  const onePagers = new Set(pages.length <= 2 ? book.flatMap((page) => [...onePageMaps(page, uploads.filter((upload) => upload.page === page.page.n).map((upload) => upload.picture))]) : []);
  const out: KeptPicture[] = [];
  for (const upload of uploads) {
    yield;
    const whole = byNumber.get(upload.page);
    if (!whole) continue;
    const { picture } = upload;
    const mark = marks.get(upload.page);
    const marked = mark && mapName(mark) ? mark : undefined;
    const coordinates = edgeCoordinates(whole.page, picture);
    const page = coordinates ? bookPages([{ ...whole.page, runs: whole.page.runs.filter((run) => !coordinates.runs.includes(run)) }])[0] : whole;
    // A caption about the squares, or of what stands on which.
    const ofSquares = (caption: string) => saysSquares(caption) || Boolean(coordinates && placesIn(caption, coordinates).length);
    const headings = headingsOver(page, picture, body);
    const heading = headings[0] ?? "";
    const words: Words = marked ? { near: marked, captioned: true, lines: [marked] } : wordsBy(page, picture, headings, ofSquares);
    const onePage = onePagers.has(picture.id);
    const printed = printedGrid(upload, words.near, coordinates);
    const large = picture.w * picture.h >= page.page.w * page.page.h * 0.25;
    const kind = (mark && large) || printed ? "map" : kindOf({ page, upload, words, title: heading, mapPage: mapPages.has(upload.page), onePage, leaflet: pages.length <= 2 });
    const squares = kind === "map" && ofSquares(words.near);
    const captions = words.near.length <= 60 ? [words.near, ...words.lines] : words.lines;
    // On a page of maps the heading is the map's; elsewhere it is the
    // chapter's, and the caption nearer.
    const ofMaps = mapPages.has(upload.page);
    const own = [words.captioned ? captions : [], ofMaps ? headings : []];
    if (ofMaps && !mapTitle(words.near)) own.reverse();
    const first = (lines: string[]) => lines.map(nameIn).find(Boolean) ?? "";
    const itsOwn = onePage ? "" : first(own.flat());
    const title = kind !== "map" ? "" : marked ? mapName(marked) : squares ? heading : itsOwn || first([...(onePage ? [] : headings), ...pageTitles(page)]);
    out.push({
      id: picture.id,
      page: upload.page,
      kind,
      width: upload.width,
      height: upload.height,
      grid: printed ?? upload.grid,
      keys: [...mapKeys(page.page, picture), ...(coordinates ? placesIn(words.near, coordinates) : [])],
      near: readable(words.near) || marked ? words.near : "",
      ...(squares ? { squares } : {}),
      ...(title || squares ? { title } : {}),
      ...(marked || (title && title === itsOwn) ? { named: true } : {}),
    });
  }
  return out;
}

export function describePictures(pages: ReadPage[], uploads: PictureUpload[], outline: Array<{ title: string; page: number }> = []): KeptPicture[] {
  return finish(describePicturesWork(pages, uploads, outline));
}

// The grid the page prints for a map, in the uploaded picture's pixels and
// the board's squares: the lines ruled over it, else its coordinates, else
// the size its caption gives.
function printedGrid(upload: PictureUpload, words: string, coordinates: Coordinates | null): GridGuess | null {
  const { picture } = upload;
  const grid = picture.grid ?? coordinates?.grid ?? captionGrid(words, picture);
  if (!grid || picture.w <= 0 || picture.h <= 0) return null;
  const pixels = (upload.width / picture.w + upload.height / picture.h) / 2;
  const cell = (grid.cell * pixels) / boardSquares(words);
  const phase = (at: number) => Math.round(((at * pixels) % cell) * 100) / 100;
  return { cell: Math.round(cell * 1_000) / 1_000, offsetX: phase(grid.x), offsetY: phase(grid.y), confidence: 1 };
}
