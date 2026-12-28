import { saysMap } from "./map-page-logic.ts";
import type { Picture, ReadPage } from "./reading.ts";

// The pictures of a book worth keeping, told in the page that reads it. What
// each one is, the server tells from the words around it
// (picture-kind-logic.ts). Pure.

// An 8 x 8 average hash of RGBA pixels: one bit per cell, set where the cell
// is brighter than the mean. Two drawings of the same ornament agree on it
// even after different scaling.
export function averageHash(rgba: ArrayLike<number>): string {
  const cells = Math.floor(rgba.length / 4);
  if (cells < 64) return "";
  const grey: number[] = [];
  for (let index = 0; index < 64; index += 1) {
    const at = index * 4;
    grey.push(rgba[at] * 0.299 + rgba[at + 1] * 0.587 + rgba[at + 2] * 0.114);
  }
  const mean = grey.reduce((sum, value) => sum + value, 0) / 64;
  let hex = "";
  for (let nibble = 0; nibble < 16; nibble += 1) {
    let value = 0;
    for (let bit = 0; bit < 4; bit += 1) value = (value << 1) | (grey[nibble * 4 + bit] > mean ? 1 : 0);
    hex += value.toString(16);
  }
  return hex;
}

// A page drawn rather than pasted: many paths, little text and no big
// picture. That is how a vector map reaches a PDF; the page is rendered to
// keep it.
export function isDrawnPage(page: { paths: number; runs: number; pictures: Array<Pick<Picture, "w" | "h">>; width: number; height: number }): boolean {
  const area = page.width * page.height;
  const pictured = page.pictures.reduce((sum, picture) => sum + picture.w * picture.h, 0);
  return page.paths >= 400 && page.runs <= 250 && pictured < area * 0.3;
}

// A picture a print driver cut into pieces: Word and older Acrobats write a
// map as rows of tiles set edge to edge, and each came in as a picture of
// its own. Four or more that touch and fill a rectangle between them are one
// picture, rendered from the page where it stands.
const TOUCH = 1.5;
const MIN_TILES = 4;
export function joinTiles(pictures: Picture[], pageNumber: number): Picture[] {
  const group = pictures.map((_, index) => index);
  const root = (index: number): number => (group[index] === index ? index : (group[index] = root(group[index])));
  // Side by side (or one over the other), an edge in common.
  const joined = (a: Picture, b: Picture) => {
    const across = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const down = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    const beside = Math.abs(across) <= TOUCH && Math.abs(a.y - b.y) <= TOUCH && Math.abs(a.h - b.h) <= TOUCH;
    const over = Math.abs(down) <= TOUCH && Math.abs(a.x - b.x) <= TOUCH && Math.abs(a.w - b.w) <= TOUCH;
    return beside || over;
  };
  for (let a = 0; a < pictures.length; a += 1) for (let b = a + 1; b < pictures.length; b += 1) if (joined(pictures[a], pictures[b])) group[root(b)] = root(a);
  const sets = new Map<number, Picture[]>();
  pictures.forEach((picture, index) => sets.set(root(index), [...(sets.get(root(index)) ?? []), picture]));
  const out: Picture[] = [];
  for (const tiles of sets.values()) {
    const x = Math.min(...tiles.map((tile) => tile.x));
    const y = Math.min(...tiles.map((tile) => tile.y));
    const w = Math.max(...tiles.map((tile) => tile.x + tile.w)) - x;
    const h = Math.max(...tiles.map((tile) => tile.y + tile.h)) - y;
    const filled = tiles.reduce((sum, tile) => sum + tile.w * tile.h, 0);
    if (tiles.length < MIN_TILES || filled < w * h * 0.75) {
      out.push(...tiles);
      continue;
    }
    // The tiles' marks run together, so the same picture on another page is
    // known for the same.
    const hash = [...Array(16).keys()].map((place) => (tiles.reduce((sum, tile, index) => sum + (index + 1) * parseInt(tile.hash[place] ?? "0", 16), 0) % 16).toString(16)).join("");
    out.push({ id: `p${pageNumber}t${out.length}`, x: r1(x), y: r1(y), w: r1(w), h: r1(h), pw: 0, ph: 0, hash, drawn: true, scan: false });
  }
  return out;
}
const r1 = (value: number) => Math.round(value * 10) / 10;

// Pictures that are page furniture: the same picture (by hash) on several
// pages, or one too small to be anything but a flourish. A drawn page is
// kept only when few pages are drawn: a book that draws its border on every
// page in lines would otherwise send every page.
export function furnitureIds(pages: ReadPage[], mapPages: Set<number> = new Set()): Set<string> {
  const pagesByHash = new Map<string, Set<number>>();
  for (const page of pages) {
    for (const picture of page.pictures) {
      if (!picture.hash) continue;
      const seen = pagesByHash.get(picture.hash) ?? new Set<number>();
      seen.add(page.n);
      pagesByHash.set(picture.hash, seen);
    }
  }
  const wholePage = (picture: Picture) => picture.drawn && !picture.hash && !picture.of;
  const drawnPages = pages.filter((page) => page.pictures.some(wholePage)).length;
  const tooManyDrawn = drawnPages > Math.max(6, pages.length * 0.2);
  const out = new Set<string>();
  for (const page of pages) {
    const area = Math.max(1, page.w * page.h);
    for (const picture of page.pictures) {
      if (wholePage(picture)) {
        if (tooManyDrawn) out.add(picture.id);
        continue;
      }
      // A scanned page under its words is the page; its parts with no
      // words (picture.of) are what is kept of it. A scan with almost no
      // words is itself the picture (a map, a full-page painting).
      // A page the book's bookmarks call a map keeps its whole scan (its
      // room numbers are words on it, not a sign of a text page).
      if (picture.scan && !picture.of) {
        // A map page with the map cut out of it keeps the cut-out instead.
        const cut = page.pictures.some((other) => other.of === picture.id);
        if ((page.runs.length >= 60 && !mapPages.has(page.n)) || (mapPages.has(page.n) && cut)) out.add(picture.id);
        continue;
      }
      if (picture.of) continue;
      const share = (picture.w * picture.h) / area;
      // A flat hash (all one tone) is a fill, not art.
      const flat = picture.hash === "0000000000000000" || picture.hash === "ffffffffffffffff";
      const repeated = (pagesByHash.get(picture.hash)?.size ?? 0) >= 3;
      if (repeated || flat || share < 0.012) out.add(picture.id);
    }
  }
  return out;
}

// ---- scanned pages ----

// A scanned page: one picture covering the page, with the words over it.
export function isScanPicture(page: Pick<ReadPage, "w" | "h">, picture: Pick<Picture, "w" | "h">): boolean {
  return picture.w * picture.h >= page.w * page.h * 0.8;
}

// The parts of a scanned page with no words on them, big enough to hold a
// picture: a grid of the page marked wherever a word sits (and a little
// around it), its empty cells grouped, and the groups that make a solid
// block kept. Margins are left out. Whether a part holds a picture or
// blank paper is told from its pixels when it is drawn.
export function emptyRegions(page: ReadPage, limit = 3, minRunChars = 0): Array<{ x: number; y: number; w: number; h: number }> {
  const cell = 12;
  const cols = Math.max(1, Math.ceil(page.w / cell));
  const rows = Math.max(1, Math.ceil(page.h / cell));
  const busy = new Uint8Array(cols * rows);
  const mark = (x0: number, y0: number, x1: number, y1: number) => {
    for (let row = Math.max(0, Math.floor(y0 / cell) - 1); row <= Math.min(rows - 1, Math.floor(y1 / cell) + 1); row += 1) {
      for (let col = Math.max(0, Math.floor(x0 / cell) - 1); col <= Math.min(cols - 1, Math.floor(x1 / cell) + 1); col += 1) busy[row * cols + col] = 1;
    }
  };
  // On a map page only prose counts as words: a run with other words packed
  // round it. A room number, a scale or the map's own title stands alone,
  // and is part of the picture.
  const crowded = (run: ReadPage["runs"][number]) =>
    page.runs.filter((other) => other !== run && Math.abs(other.y - run.y) <= run.z * 2.6 && other.x < run.x + run.w + 40 && other.x + other.w > run.x - 40).length >= 3;
  for (const run of page.runs) {
    if (minRunChars && run.s.trim().length < minRunChars && !crowded(run)) continue;
    mark(run.x, run.y - run.z, run.x + Math.max(run.w, run.z), run.y);
  }
  const marginX = Math.ceil(cols * 0.06);
  const marginY = Math.ceil(rows * 0.05);
  // Thin gaps (the blank line under a heading, the space between columns)
  // would join a picture to the whole page: a cell counts as empty only
  // when everything within two cells of it is, and a found part grows back
  // by those two cells.
  const reach = 2;
  const open = new Uint8Array(cols * rows);
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      let clear = true;
      for (let dy = -reach; dy <= reach && clear; dy += 1) {
        for (let dx = -reach; dx <= reach; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || busy[ny * cols + nx]) {
            clear = false;
            break;
          }
        }
      }
      open[y * cols + x] = clear ? 1 : 0;
    }
  }
  for (let index = 0; index < busy.length; index += 1) busy[index] = open[index] ? 0 : 1;
  const seen = new Uint8Array(cols * rows);
  const found: Array<{ x: number; y: number; w: number; h: number; fill: number }> = [];
  for (let start = 0; start < cols * rows; start += 1) {
    const sx = start % cols;
    const sy = Math.floor(start / cols);
    if (busy[start] || seen[start] || sx < marginX || sx >= cols - marginX || sy < marginY || sy >= rows - marginY) continue;
    const queue = [start];
    seen[start] = 1;
    let count = 0;
    let minX = sx;
    let maxX = sx;
    let minY = sy;
    let maxY = sy;
    while (queue.length) {
      const at = queue.pop()!;
      count += 1;
      const x = at % cols;
      const y = Math.floor(at / cols);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < marginX || nx >= cols - marginX || ny < marginY || ny >= rows - marginY) continue;
        const next = ny * cols + nx;
        if (busy[next] || seen[next]) continue;
        seen[next] = 1;
        queue.push(next);
      }
    }
    minX = Math.max(0, minX - reach);
    minY = Math.max(0, minY - reach);
    maxX = Math.min(cols - 1, maxX + reach);
    maxY = Math.min(rows - 1, maxY + reach);
    const boxCells = (maxX - minX + 1) * (maxY - minY + 1);
    count += (maxX - minX + 1) * 2 * reach + (maxY - minY + 1) * 2 * reach;
    const fill = count / boxCells;
    const area = boxCells * cell * cell;
    if (area >= page.w * page.h * 0.08 && fill >= 0.6 && maxX - minX >= 6 && maxY - minY >= 6) {
      found.push({ x: minX * cell, y: minY * cell, w: (maxX - minX + 1) * cell, h: (maxY - minY + 1) * cell, fill });
    }
  }
  return found
    .sort((a, b) => b.w * b.h - a.w * a.h)
    .slice(0, limit)
    .map(({ x, y, w, h }) => ({ x, y, w: Math.min(w, page.w - x), h: Math.min(h, page.h - y) }));
}

// How much a picture's pixels vary: blank paper (a scan's empty margin)
// hardly does; art and maps do. RGBA in, a standard deviation of grey out.
export function pixelSpread(rgba: ArrayLike<number>): number {
  const count = Math.floor(rgba.length / 4);
  if (!count) return 0;
  let sum = 0;
  let squares = 0;
  for (let index = 0; index < count; index += 1) {
    const at = index * 4;
    const grey = rgba[at] * 0.299 + rgba[at + 1] * 0.587 + rgba[at + 2] * 0.114;
    sum += grey;
    squares += grey * grey;
  }
  const mean = sum / count;
  return Math.sqrt(Math.max(0, squares / count - mean * mean));
}

// The pages a book's bookmarks name as maps ("[Map 2.1: The Stone Tooth]").
export function mapPagesOf(outline: Array<{ title: string; page: number }>): Set<number> {
  return new Set(outline.filter((item) => saysMap(item.title)).map((item) => item.page));
}
