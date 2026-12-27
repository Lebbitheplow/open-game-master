import { MAX_BOXES_PER_PAGE, MAX_IMAGES_PER_PAGE, MAX_RUN_CHARS, MAX_RUNS_PER_PAGE, type Box, type Picture, type ReadPage, type Run } from "./reading.ts";
import { ruledGrid, rulesOfPath, type Rule } from "./map-grid-logic.ts";
import { emptyRegions, isDrawnPage, isScanPicture, joinTiles } from "./picture-logic.ts";

// One page of pdf.js output turned into reading.ts's page: the text runs in
// top-left page points, the tinted panels, and the pictures with where they
// sit. Pure (pdf.js's objects come in through `source`), so the page's
// reader (read-pdf.ts) and the tests (which run pdf.js in Node) walk a page
// the same way.

export type OpCodes = {
  save: number;
  restore: number;
  transform: number;
  paintFormXObjectBegin: number;
  paintFormXObjectEnd: number;
  beginGroup: number;
  endGroup: number;
  setFillRGBColor: number;
  constructPath: number;
  endPath: number;
  paintImageXObject: number;
  paintImageMaskXObject: number;
  paintInlineImageXObject: number;
  fill: number;
  eoFill: number;
  fillStroke: number;
  eoFillStroke: number;
  closeFillStroke: number;
  closeEOFillStroke: number;
  showText: number;
  setTextRenderingMode: number;
};

// The ways to set text that put nothing on the page: hidden, and a shape to
// clip by. A scan's words are set so, over the picture they were read from.
const UNSEEN_TEXT = new Set([3, 7]);

export type TextItem = { str: string; transform: number[]; width: number; fontName: string };
export type ImageInfo = { width: number; height: number };

export type PageSource = {
  pageNumber: number;
  width: number;
  height: number;
  // PDF user space to top-left page points (pdf.js's viewport).
  toPage: (x: number, y: number) => [number, number];
  ops: { fnArray: ArrayLike<number>; argsArray: ArrayLike<unknown> };
  codes: OpCodes;
  textItems: TextItem[];
  // The font's real name for a pdf.js font id.
  fontName: (id: string) => string;
  // The font's index in the reading's table.
  fontIndex: (name: string) => number;
  // A painted picture by its pdf.js object id, or an inline one by its args.
  image: (objId: string) => ImageInfo | null;
  inlineImage: (args: unknown) => ImageInfo | null;
  // The picture's fingerprint (picture-logic.ts averageHash), by object id
  // or inline args.
  hash: (objId: string, args: unknown) => string;
  // Remembers which painted picture a picture id stands for, for the
  // drawing later: by its place among the page's picture paints, since
  // pdf.js names a page's pictures afresh each time it reads the page.
  remember: (pictureId: string, objId: string, paint: number) => void;
  // The book's bookmarks call this page a map (picture-logic.ts mapPagesOf).
  mapPage?: boolean;
};

type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

export function multiply(m1: Matrix, m2: Matrix): Matrix {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

// Every picture a page paints is looked at, up to this many: a map a print
// driver cut into tiles is one of the page's pictures, not sixty.
const MAX_PAINTED = 600;

const round = (value: number) => Math.round(value * 10) / 10;

const isMatrix = (value: unknown): value is Matrix =>
  Array.isArray(value) || ArrayBuffer.isView(value) ? (value as ArrayLike<number>).length === 6 : false;

// The text of a page where it stands: also asked for again, for a page whose
// letters had to be worked out first (coded-text-logic.ts).
export type RunFrame = Pick<PageSource, "width" | "height" | "toPage" | "fontName" | "fontIndex">;
export function placeRuns(items: TextItem[], frame: RunFrame): Run[] {
  const runs: Run[] = [];
  for (const item of items) {
    if (runs.length >= MAX_RUNS_PER_PAGE) break;
    const text = item.str;
    if (!text || !text.trim()) continue;
    const t = item.transform;
    // Text set sideways (a spine, a copyright line up the margin) is not
    // part of the reading.
    // A baseline that is not level is turned text. One that is level with its
    // letters leaning is a font slanted to stand for its italic, which is how
    // many books set titles and read-aloud words: those are the book's own.
    if (Math.abs(t[1]) > Math.abs(t[0]) * 0.05 || Math.abs(t[2]) > Math.abs(t[3]) * 0.6) continue;
    const [x, y] = frame.toPage(t[4], t[5]);
    if (x < -5 || y < -5 || x > frame.width + 5 || y > frame.height + 5) continue;
    const size = Math.hypot(t[2], t[3]);
    runs.push({ s: text.slice(0, MAX_RUN_CHARS), x: round(x), y: round(y), w: round(item.width), z: round(size), f: frame.fontIndex(frame.fontName(item.fontName)) });
  }
  return runs;
}

export function readPageFrom(source: PageSource): ReadPage {
  const { codes, toPage } = source;
  const rectOf = (m: Matrix, x0: number, y0: number, x1: number, y1: number) => {
    const corners = [apply(m, x0, y0), apply(m, x1, y0), apply(m, x0, y1), apply(m, x1, y1)].map(([x, y]) => toPage(x, y));
    const xs = corners.map((point) => point[0]);
    const ys = corners.map((point) => point[1]);
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    return { x: round(left), y: round(top), w: round(Math.max(...xs) - left), h: round(Math.max(...ys) - top) };
  };
  const fillOps = new Set([codes.fill, codes.eoFill, codes.fillStroke, codes.eoFillStroke, codes.closeFillStroke, codes.closeEOFillStroke]);
  const stack: Array<{ ctm: Matrix; fill: string; unseen: boolean; mask: boolean }> = [];
  let ctm: Matrix = IDENTITY;
  let fill = "#000000";
  let unseen = false;
  // Inside the shape another picture is faded by: drawn, never seen.
  let mask = false;
  // Letters on the page, and those of them that can be seen, as they are set.
  let letters = 0;
  let seen = 0;
  const seenUnder = new Map<string, number>();
  // A page-wide stencil: a scan's ink, laid over its paper.
  let inked = false;
  let paths = 0;
  const boxes: Box[] = [];
  const rules: Rule[] = [];
  const painted: Picture[] = [];
  const placed = new Set<string>();
  const push = () => stack.push({ ctm, fill, unseen, mask });
  const pop = () => {
    const top = stack.pop();
    ctm = top?.ctm ?? IDENTITY;
    fill = top?.fill ?? fill;
    unseen = top?.unseen ?? unseen;
    mask = top?.mask ?? mask;
  };

  const { fnArray, argsArray } = source.ops;
  let paints = -1;
  for (let index = 0; index < fnArray.length; index += 1) {
    const fn = fnArray[index];
    const args = (argsArray[index] ?? []) as unknown[];
    if (fn === codes.save) push();
    else if (fn === codes.restore) pop();
    else if (fn === codes.transform) {
      if (isMatrix(args)) ctm = multiply(ctm, Array.from(args as ArrayLike<number>) as Matrix);
    } else if (fn === codes.paintFormXObjectBegin || fn === codes.beginGroup) {
      push();
      const group = fn === codes.beginGroup ? (args[0] as { matrix?: unknown; smask?: unknown } | undefined) : undefined;
      if (group?.smask) mask = true;
      const matrix = fn === codes.beginGroup ? group?.matrix : args[0];
      if (isMatrix(matrix)) ctm = multiply(ctm, Array.from(matrix as ArrayLike<number>) as Matrix);
    } else if (fn === codes.paintFormXObjectEnd || fn === codes.endGroup) pop();
    else if (fn === codes.setFillRGBColor) {
      if (typeof args[0] === "string") fill = args[0];
    } else if (fn === codes.setTextRenderingMode) unseen = UNSEEN_TEXT.has(Number(args[0]));
    else if (fn === codes.showText) {
      const count = Array.isArray(args[0]) ? args[0].filter((glyph) => typeof glyph === "object" && glyph !== null).length : 0;
      letters += count;
      if (!unseen) seen += count;
    } else if (fn === codes.constructPath) {
      paths += 1;
      const minMax = args[2] as ArrayLike<number> | null | undefined;
      if (fillOps.has(args[0] as number) && minMax && minMax.length >= 4 && boxes.length < MAX_BOXES_PER_PAGE && /^#[0-9a-f]{6}$/i.test(fill)) {
        const rect = rectOf(ctm, minMax[0], minMax[1], minMax[2], minMax[3]);
        // A hairline or a dot is a rule or a bullet, not a panel.
        if (rect.w >= 20 && rect.h >= 12) boxes.push({ ...rect, c: fill.toLowerCase() });
      }
      // A path that only clips is not drawn.
      const drawn = args[0] !== codes.endPath ? (args[1] as ArrayLike<ArrayLike<number> | null> | null | undefined)?.[0] : null;
      if (drawn && ArrayBuffer.isView(drawn)) rulesOfPath(drawn, (x, y) => toPage(...apply(ctm, x, y)), rules);
    } else if (fn === codes.paintImageMaskXObject) {
      if (!mask && isScanPicture({ w: source.width, h: source.height }, rectOf(ctm, 0, 0, 1, 1))) inked = true;
    } else if (fn === codes.paintImageXObject || fn === codes.paintInlineImageXObject) {
      if (fn === codes.paintImageXObject) paints += 1;
      if (mask || painted.length >= MAX_PAINTED) continue;
      const inline = fn === codes.paintInlineImageXObject;
      const objId = inline ? "" : String(args[0]);
      const info = inline ? source.inlineImage(args[0]) : source.image(objId);
      if (!info?.width || !info?.height) continue;
      const rect = rectOf(ctm, 0, 0, 1, 1);
      // Specks, rules and dingbats.
      if (info.width < 48 || info.height < 48 || rect.w < 24 || rect.h < 24) continue;
      // One left lying off the page, or cut to a sliver of itself by its edge.
      const across = Math.min(rect.x + rect.w, source.width) - Math.max(rect.x, 0);
      const down = Math.min(rect.y + rect.h, source.height) - Math.max(rect.y, 0);
      if (across <= 0 || down <= 0 || across * down < rect.w * rect.h * 0.1) continue;
      // The same picture drawn twice in one place (a clipped tile) is one.
      const key = `${objId}:${rect.x}:${rect.y}`;
      if (objId && placed.has(key)) continue;
      placed.add(key);
      // An inline picture has no object to draw again later, so only
      // painted ones are offered for upload.
      if (inline) continue;
      const id = `p${source.pageNumber}i${painted.length}`;
      painted.push({ id, ...rect, pw: info.width, ph: info.height, hash: source.hash(objId, args[0]), drawn: false, scan: false });
      seenUnder.set(id, seen);
      source.remember(id, objId, paints);
    }
  }

  const runs = placeRuns(source.textItems, source);

  const pictures = joinTiles(painted, source.pageNumber).slice(0, MAX_IMAGES_PER_PAGE);
  for (const picture of pictures) {
    const grid = ruledGrid(picture, rules);
    if (grid) picture.grid = grid;
  }

  // A scanned page: its one picture is the page. Its art and maps are the
  // parts with no words on them, drawn from the page when uploaded. A
  // page-sized picture with the words printed on top of it is only what they
  // are printed on (parchment, a full-page painting).
  const page = { n: source.pageNumber, w: round(source.width), h: round(source.height), runs, boxes, pictures };
  const scan = pictures.find((picture) => isScanPicture(page, picture) && (seen - (seenUnder.get(picture.id) ?? 0) < letters * 0.5 || !letters));
  if (scan) {
    scan.scan = true;
    // A scanning program stores a page in layers, the paper in one and the
    // ink in another: only the page has the whole picture.
    const layers = pictures.filter((picture) => picture !== scan && isScanPicture(page, picture));
    if (layers.length || inked) {
      scan.drawn = true;
      for (const layer of layers) pictures.splice(pictures.indexOf(layer), 1);
    }
    if (runs.length >= 30) {
      const regions = source.mapPage ? emptyRegions(page, 1, 25) : emptyRegions(page);
      regions.forEach((region, index) => {
        if (pictures.length >= MAX_IMAGES_PER_PAGE) return;
        pictures.push({ id: `p${source.pageNumber}r${index}`, x: round(region.x), y: round(region.y), w: round(region.w), h: round(region.h), pw: 0, ph: 0, hash: "", drawn: true, scan: true, of: scan.id });
      });
    }
  }

  // A page drawn in lines (a vector map) has no picture to lift; the page
  // itself is rendered when it is uploaded.
  if (!scan && isDrawnPage({ paths, runs: runs.length, pictures, width: source.width, height: source.height })) {
    pictures.push({ id: `p${source.pageNumber}d`, x: 0, y: 0, w: round(source.width), h: round(source.height), pw: 0, ph: 0, hash: "", drawn: true, scan: false });
  }

  return { n: source.pageNumber, w: round(source.width), h: round(source.height), runs, boxes, pictures };
}
