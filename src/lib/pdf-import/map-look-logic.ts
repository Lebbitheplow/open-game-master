// How much a picture looks like a map, from its pixels. A map is drawn in few
// tones, spread evenly over its paper, its edges mostly level or upright, and
// full of flat floors with walls round them; a portrait stands in the middle
// of nothing, and a painting has no flat places. Never enough by itself: an
// engraving of a brick wall has all of that too, so the page has to agree
// (map-evidence-logic.ts). Pure.

// The long side a picture is measured at: enough for a map's corridors.
export const LOOK_EDGE = 320;

// How steep a step between two pixels is an edge, and how slight one is not.
const STEEP = 0.14;
const CALM = 0.045;

type Look = {
  // Shares of the picture: see-through, and in its two commonest tones.
  clear: number;
  plain: number;
  // Of its edges, those level or upright.
  square: number;
  // How unevenly the drawing covers the paper.
  uneven: number;
  // The flat places closed in on themselves: rooms and passages.
  rooms: number;
};

// The middle and the spread of each measure, and what it weighs, fitted to
// some 380 pictures of 45 published adventures sorted by hand.
const WEIGHTS: Record<keyof Look, [middle: number, spread: number, weight: number]> = {
  clear: [0.141, 0.258, -1.691],
  plain: [0.68, 0.238, 0.394],
  square: [0.357, 0.198, 0.752],
  uneven: [0.807, 0.532, -0.824],
  rooms: [2.41, 1.436, 0.827],
};
const BIAS = -1.044;

// Above nought it looks more like a map than like art; past 1.5 plainly so.
export function mapLook(rgba: ArrayLike<number>, width: number, height: number): number | null {
  const look = measure(rgba, width, height);
  if (!look) return null;
  const sum = (Object.keys(WEIGHTS) as Array<keyof Look>).reduce((total, key) => {
    const [middle, spread, weight] = WEIGHTS[key];
    return total + ((look[key] - middle) / spread) * weight;
  }, BIAS);
  return Math.round(Math.max(-9, Math.min(9, sum)) * 100) / 100;
}

export function measure(rgba: ArrayLike<number>, width: number, height: number): Look | null {
  const size = width * height;
  if (width < 24 || height < 24 || rgba.length < size * 4) return null;
  const grey = new Float32Array(size);
  const tones = new Map<number, number>();
  let clear = 0;
  for (let index = 0; index < size; index += 1) {
    const at = index * 4;
    const alpha = rgba[at + 3] / 255;
    if (alpha < 0.5) clear += 1;
    // What is see-through lies on the page's white.
    const over = (value: number) => value * alpha + 255 * (1 - alpha);
    const [r, g, b] = [over(rgba[at]), over(rgba[at + 1]), over(rgba[at + 2])];
    grey[index] = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
    const tone = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    tones.set(tone, (tones.get(tone) ?? 0) + 1);
  }

  const calm = new Uint8Array(size);
  const cells = 7;
  const drawn = new Float64Array(cells * cells);
  let edges = 0;
  let level = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const at = y * width + x;
      const dx = Math.abs((grey[at + 1] - grey[at - 1]) / 2 + (grey[at - width + 1] - grey[at - width - 1] + grey[at + width + 1] - grey[at + width - 1]) / 4);
      const dy = Math.abs((grey[at + width] - grey[at - width]) / 2 + (grey[at + width - 1] - grey[at - width - 1] + grey[at + width + 1] - grey[at - width + 1]) / 4);
      const slope = Math.hypot(dx, dy) / 2;
      if (slope < CALM) calm[at] = 1;
      else drawn[Math.floor((y * cells) / height) * cells + Math.floor((x * cells) / width)] += 1;
      if (slope < STEEP) continue;
      edges += 1;
      if (Math.min(dx, dy) <= Math.max(dx, dy) * 0.18) level += 1;
    }
  }
  const mean = drawn.reduce((sum, value) => sum + value, 0) / drawn.length;
  const uneven = Math.sqrt(drawn.reduce((sum, value) => sum + (value - mean) ** 2, 0) / drawn.length) / Math.max(1, mean);
  const common = [...tones.values()].sort((a, b) => b - a);
  return { clear: clear / size, plain: ((common[0] ?? 0) + (common[1] ?? 0)) / size, square: level / Math.max(1, edges), uneven, rooms: Math.log(roomsIn(calm, width, height) + 1) };
}

// The flat places of a room's size: larger than a speck, and smaller than the
// paper round the drawing.
function roomsIn(calm: Uint8Array, width: number, height: number): number {
  const size = width * height;
  const seen = new Uint8Array(size);
  const queue = new Int32Array(size);
  let rooms = 0;
  for (let start = 0; start < size; start += 1) {
    if (!calm[start] || seen[start]) continue;
    let tail = 0;
    const visit = (at: number) => {
      if (!calm[at] || seen[at]) return;
      seen[at] = 1;
      queue[tail] = at;
      tail += 1;
    };
    visit(start);
    // The picture's rim is never calm, so no neighbour runs off its edge.
    for (let head = 0; head < tail; head += 1) for (const step of [-1, 1, -width, width]) visit(queue[head] + step);
    if (tail >= Math.max(6, size * 0.0008) && tail < size * 0.12) rooms += 1;
  }
  return rooms;
}
