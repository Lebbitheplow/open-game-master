import { hexOf, lchOf } from "@/lib/custom-themes/palette";

// What the theme editor does to an uploaded picture before it is kept
// (docs/custom-themes.md), on plain arrays of pixels so the tests run it
// without a browser. Most image generators cannot return a see-through
// background, so a frame or a corner comes painted on flat green or magenta
// and is cut out here.

export type Pixels = { data: Uint8ClampedArray; width: number; height: number };
export type PictureProblem = "background" | "empty" | "shape" | "sides" | "middle" | "corner";

type Key = "green" | "magenta";
// How far a pixel leans to the flat colour, 0 for none.
const lean = (key: Key, r: number, g: number, b: number) => (key === "green" ? g - Math.max(r, b) : Math.min(r, b) - g);

// What is behind the painting: already see-through, one of the two flat
// colours, or something that cannot be told from the painting itself.
export function backgroundOf({ data }: Pixels): "clear" | Key | "painted" {
  const total = data.length / 4;
  let clear = 0;
  const flat = { green: 0, magenta: 0 };
  for (let at = 0; at < data.length; at += 4) {
    if (data[at + 3] < 16) clear += 1;
    else if (lean("green", data[at], data[at + 1], data[at + 2]) > 90) flat.green += 1;
    else if (lean("magenta", data[at], data[at + 1], data[at + 2]) > 90) flat.magenta += 1;
  }
  if (clear / total > 0.03) return "clear";
  const key: Key = flat.green >= flat.magenta ? "green" : "magenta";
  return flat[key] / total > 0.08 ? key : "painted";
}

// The painting with the flat colour taken out. Generators do not hit the
// exact colour asked for, so the cut follows the one that is there: the
// usual strength of the lean is fully clear, and up to a third of it is
// paint, so a mossy frame keeps its moss.
export function cutOut(picture: Pixels, key: Key): Pixels {
  const { width, height } = picture;
  const source = picture.data;
  const data = new Uint8ClampedArray(source);
  const strengths = new Uint32Array(256);
  let counted = 0;
  for (let at = 0; at < source.length; at += 4) {
    const strength = lean(key, source[at], source[at + 1], source[at + 2]);
    if (strength > 90) {
      strengths[Math.min(255, strength)] += 1;
      counted += 1;
    }
  }
  let full = 255;
  for (let seen = 0; full > 90 && seen < counted / 2; full -= 1) seen += strengths[full];
  const from = full * 0.35;
  const to = full * 0.8;
  for (let at = 0; at < data.length; at += 4) {
    const strength = lean(key, source[at], source[at + 1], source[at + 2]);
    const solid = strength >= to ? 0 : strength <= from ? 1 : 1 - (strength - from) / (to - from);
    data[at + 3] = Math.round(source[at + 3] * solid);
  }
  // The flat colour also rubs off on the painting's edge. Only pixels beside
  // the cut are cleaned, so moss on an oak frame stays green.
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      const strength = lean(key, source[at], source[at + 1], source[at + 2]);
      if (strength <= 0 || data[at + 3] === 0) continue;
      let edge = data[at + 3] < 255;
      for (let dy = -2; dy <= 2 && !edge; dy += 1) {
        for (let dx = -2; dx <= 2 && !edge; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          edge = nx >= 0 && ny >= 0 && nx < width && ny < height && data[(ny * width + nx) * 4 + 3] < 128;
        }
      }
      if (!edge) continue;
      if (key === "green") data[at + 1] = source[at + 1] - strength;
      else {
        data[at] = source[at] - strength;
        data[at + 2] = source[at + 2] - strength;
      }
    }
  }
  return { data, width, height };
}

type Box = { left: number; top: number; width: number; height: number };

export function paintedBox({ data, width, height }: Pixels): Box | null {
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] <= 128) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  return right < 0 ? null : { left, top, width: right - left + 1, height: bottom - top + 1 };
}

// A part of a picture. A box that runs past the edge is clear there.
export function crop(picture: Pixels, box: Box): Pixels {
  const data = new Uint8ClampedArray(box.width * box.height * 4);
  const run = Math.min(box.width, picture.width - box.left) * 4;
  for (let y = Math.max(0, -box.top); y < Math.min(box.height, picture.height - box.top); y += 1) {
    const start = ((y + box.top) * picture.width + box.left) * 4;
    data.set(picture.data.subarray(start, start + run), y * box.width * 4);
  }
  return { data, width: box.width, height: box.height };
}

// How deep a frame's paint runs in from its edges, as shares of its size:
// the rails along the middle of each side, and the corners on the diagonal.
// `sides` counts the sides that have a rail at all.
export function measureFrame({ data, width, height }: Pixels): { rail: number; corner: number; sides: number } {
  const painted = (x: number, y: number) => data[(Math.min(height - 1, Math.floor(y)) * width + Math.min(width - 1, Math.floor(x))) * 4 + 3] > 64;
  const railed = [false, false, false, false];
  let rail = 0;
  let corner = 0;
  const steps = 400;
  for (let depth = 0; depth < steps / 2; depth += 1) {
    const d = depth / steps;
    for (let along = 0.35; along <= 0.65; along += 0.01) {
      const here = [painted(d * width, along * height), painted((1 - d) * width - 1, along * height), painted(along * width, d * height), painted(along * width, (1 - d) * height - 1)];
      if (!here.includes(true)) continue;
      rail = d;
      if (d <= 0.25) here.forEach((yes, side) => (railed[side] ||= yes));
    }
    const [x, y, farX, farY] = [d * width, d * height, (1 - d) * width - 1, (1 - d) * height - 1];
    if (painted(x, y) || painted(farX, y) || painted(x, farY) || painted(farX, farY)) corner = d;
  }
  return { rail, corner, sides: railed.filter(Boolean).length };
}

export type PreparedPicture = { picture: Pixels; frameSlice?: number } | { problem: PictureProblem };

function cleared(picture: Pixels): Pixels | null {
  const background = backgroundOf(picture);
  if (background === "painted") return null;
  return background === "clear" ? picture : cutOut(picture, background);
}

// A frame, trimmed to its own outer edge, with the place to cut it: just
// past the deepest of its rails and corners. The cut keeps both whole, and
// falling close to them is what lets a thin frame show at a readable width.
export function prepareFrame(source: Pixels): PreparedPicture {
  const picture = cleared(source);
  if (!picture) return { problem: "background" };
  const box = paintedBox(picture);
  if (!box || box.width < 64 || box.height < 64) return { problem: "empty" };
  const ratio = box.width / box.height;
  if (ratio < 0.75 || ratio > 1.34) return { problem: "shape" };
  const trimmed = crop(picture, box);
  const { rail, corner, sides } = measureFrame(trimmed);
  // A corner piece put in the frame's place has only two.
  if (sides < 4) return { problem: "sides" };
  if (rail > 0.25 || corner > 0.33) return { problem: "middle" };
  return { picture: trimmed, frameSlice: Math.min(35, Math.max(8, Math.ceil((Math.max(rail, corner) + 0.01) * 100))) };
}

// A left corner piece, moved into its corner so its arms meet the
// rails, on a square that keeps the rest of the picture clear.
export function prepareCorner(source: Pixels, lower = false): PreparedPicture {
  const picture = cleared(source);
  if (!picture) return { problem: "background" };
  const box = paintedBox(picture);
  if (!box || box.width < 32 || box.height < 32) return { problem: "empty" };
  const bottom = box.top + box.height;
  const side = Math.max(picture.width - box.left, lower ? bottom : picture.height - box.top);
  // A wide lower fitting needs transparent padding above it, never below.
  const square = crop(picture, { left: box.left, top: lower ? bottom - side : box.top, width: side, height: side });
  // The opposite corner sits over the page's text.
  let covered = 0;
  const from = Math.floor(side * 0.6);
  for (let y = from; y < side; y += 1) {
    const row = lower ? side - 1 - y : y;
    for (let x = from; x < side; x += 1) if (square.data[(row * side + x) * 4 + 3] > 64) covered += 1;
  }
  if (covered / (side - from) ** 2 > 0.05) return { problem: "corner" };
  return { picture: square };
}

// Two colours that go with a picture: what most of it is, and the strongest
// hue in it. Offered beside the pickers, never applied by themselves.
export function colorsFrom({ data }: Pixels): { surface: string; accent: string } | null {
  const sum = [0, 0, 0];
  let seen = 0;
  const hues = Array.from({ length: 24 }, () => ({ weight: 0, r: 0, g: 0, b: 0 }));
  const step = Math.max(1, Math.floor(data.length / 4 / 6000)) * 4;
  const hexByte = (value: number) => Math.round(value).toString(16).padStart(2, "0");
  for (let at = 0; at < data.length; at += step) {
    if (data[at + 3] < 200) continue;
    const [r, g, b] = [data[at], data[at + 1], data[at + 2]];
    sum[0] += r;
    sum[1] += g;
    sum[2] += b;
    seen += 1;
    const { c, h } = lchOf(`#${hexByte(r)}${hexByte(g)}${hexByte(b)}`);
    if (c < 0.03) continue;
    const bin = hues[Math.floor((((h / (2 * Math.PI)) * 24) % 24) + 24) % 24];
    const weight = c * c;
    bin.weight += weight;
    bin.r += r * weight;
    bin.g += g * weight;
    bin.b += b * weight;
  }
  if (!seen) return null;
  const surface = `#${sum.map((value) => hexByte(value / seen)).join("")}`;
  const best = hues.reduce((most, bin) => (bin.weight > most.weight ? bin : most));
  if (!best.weight) return { surface, accent: surface };
  // Lifted to a lightness an accent is worn at, so the swatch offered looks
  // like what the theme will do with it.
  const accent = lchOf(`#${[best.r, best.g, best.b].map((value) => hexByte(value / best.weight)).join("")}`);
  return { surface, accent: hexOf({ ...accent, l: Math.min(0.75, Math.max(0.55, accent.l)) }) };
}
