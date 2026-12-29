// The grid a battle map is drawn on, from its pixels. Pure.

export type GridGuess = { cell: number; offsetX: number; offsetY: number; confidence: number };

// The most one pixel says for a line through it: a printed grid is faint and
// runs the whole way across, where a wall or a table's edge is dark and
// short. Held to this, the walls no longer drown the grid.
const MOST = 24;

// Squares this small in the picture looked at are as likely its grain, the
// weave of a parchment or the blocks a JPEG is saved in: they must be plain.
const SMALL = 16.5;
const PLAIN = 0.6;

// Thin lines summed down each column and along each row repeat every square,
// so the autocorrelation of each profile peaks at the square's size. Both
// directions must agree, and the peak must stand clear, or there is no grid
// to report (a region map, a painting) and the GM sets the scale by hand.
export function detectGrid(rgba: ArrayLike<number>, width: number, height: number): GridGuess | null {
  if (width < 64 || height < 64 || rgba.length < width * height * 4) return null;
  const grey = new Float32Array(width * height);
  for (let index = 0; index < width * height; index += 1) {
    const at = index * 4;
    grey[index] = rgba[at] * 0.299 + rgba[at + 1] * 0.587 + rgba[at + 2] * 0.114;
  }
  const columns = new Float64Array(width);
  const rows = new Float64Array(height);
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const at = y * width + x;
      const here = 2 * grey[at];
      columns[x] += Math.min(MOST, Math.abs(here - grey[at - 1] - grey[at + 1]));
      rows[y] += Math.min(MOST, Math.abs(here - grey[at - width] - grey[at + width]));
    }
  }
  const down = periodsOf(rows);
  const shared = periodsOf(columns).flatMap((across) => {
    const same = down.filter((other) => Math.abs(across.period - other.period) <= Math.max(2, across.period * 0.05)).sort((a, b) => Math.abs(a.period - across.period) - Math.abs(b.period - across.period))[0];
    return same ? [{ cell: (across.period + same.period) / 2, score: Math.min(across.score, same.score) }] : [];
  });
  // A grid repeats at twice and three times its square as well: the smallest
  // that is about as clear as the clearest is the square itself.
  const most = Math.max(0, ...shared.map((entry) => entry.score));
  const found = shared.find((entry) => entry.score >= most * 0.7 && (entry.cell >= SMALL || entry.score >= PLAIN));
  if (!found) return null;
  return {
    cell: Math.round(found.cell * 100) / 100,
    offsetX: phaseOf(columns, found.cell),
    offsetY: phaseOf(rows, found.cell),
    confidence: Math.round(found.score * 100) / 100,
  };
}

function detrended(profile: ArrayLike<number>): Float64Array {
  const out = new Float64Array(profile.length);
  const half = 8;
  let sum = 0;
  let count = 0;
  for (let index = 0; index < Math.min(profile.length, half); index += 1) {
    sum += profile[index];
    count += 1;
  }
  for (let index = 0; index < profile.length; index += 1) {
    const add = index + half;
    if (add < profile.length) {
      sum += profile[add];
      count += 1;
    }
    const drop = index - half - 1;
    if (drop >= 0) {
      sum -= profile[drop];
      count -= 1;
    }
    out[index] = profile[index] - sum / Math.max(1, count);
  }
  return out;
}

// How far apart a profile's lines may stand, nearest first.
function periodsOf(raw: ArrayLike<number>): Array<{ period: number; score: number }> {
  const profile = detrended(raw);
  const n = profile.length;
  let energy = 0;
  for (let index = 0; index < n; index += 1) energy += profile[index] * profile[index];
  const minLag = 12;
  // Four repeats across a picture are its composition, or the quarters its
  // file is stored in; a map has more squares than that.
  const maxLag = Math.min(400, Math.floor(n / 5));
  if (energy <= 0 || maxLag <= minLag + 2) return [];
  const score = new Float64Array(maxLag + 2);
  for (let lag = minLag; lag <= maxLag + 1; lag += 1) {
    let sum = 0;
    for (let index = 0; index + lag < n; index += 1) sum += profile[index] * profile[index + lag];
    score[lag] = sum / energy;
  }
  const out: Array<{ period: number; score: number }> = [];
  // Clear peaks: a local maximum that is strong on its own, whose double is
  // strong too (a real grid repeats; a single strong line pair does not).
  for (let lag = minLag + 1; lag <= maxLag; lag += 1) {
    const value = score[lag];
    if (value < 0.25 || value < score[lag - 1] || value < score[lag + 1]) continue;
    const double = lag * 2 <= maxLag + 1 ? Math.max(score[lag * 2 - 1], score[lag * 2], score[lag * 2 + 1] ?? 0) : value;
    if (double < 0.15) continue;
    // Refine to a fraction of a pixel with a parabola through the peak.
    const left = score[lag - 1];
    const right = score[lag + 1];
    const bend = left - 2 * value + right;
    const shift = bend !== 0 ? (0.5 * (left - right)) / bend : 0;
    out.push({ period: lag + Math.max(-0.5, Math.min(0.5, shift)), score: value });
  }
  return out;
}

function phaseOf(raw: ArrayLike<number>, cell: number): number {
  const profile = detrended(raw);
  let best = 0;
  let bestSum = -Infinity;
  for (let phase = 0; phase < Math.ceil(cell); phase += 1) {
    let sum = 0;
    for (let at = phase; at < profile.length; at += cell) sum += profile[Math.round(at)] ?? 0;
    if (sum > bestSum) {
      bestSum = sum;
      best = phase;
    }
  }
  return best;
}

// How a map picture sits on a board so its printed squares are the board's
// squares: the board's size in squares, and the backdrop's scale and offset
// (src/lib/battlemap/backdrop.ts stretches the picture over the board, then
// scales it about the centre and shifts it by whole or part squares).
// Without a grid the long edge is given 30 squares, the size of a room
// map drawn at an inch a square on a page.
export function gridFit(width: number, height: number, grid: GridGuess | null): { width: number; height: number; scale: number; offsetX: number; offsetY: number } {
  const clampSize = (value: number) => Math.max(4, Math.min(200, Math.round(value)));
  if (!grid || grid.cell <= 0) {
    const long = Math.max(width, height) || 1;
    return { width: clampSize((30 * width) / long), height: clampSize((30 * height) / long), scale: 1, offsetX: 0, offsetY: 0 };
  }
  const cols = clampSize(width / grid.cell);
  const rows = clampSize(height / grid.cell);
  const scale = Math.max(0.2, Math.min(5, ((width / (grid.cell * cols)) + (height / (grid.cell * rows))) / 2));
  const shift = (squares: number, phase: number) => {
    const start = (squares - squares * scale) / 2 + phase / grid.cell;
    let offset = -(start - Math.floor(start));
    if (offset < -0.5) offset += 1;
    // Never a minus nought.
    return Math.round(offset * 100) / 100 + 0;
  };
  return { width: cols, height: rows, scale: Math.round(scale * 1000) / 1000, offsetX: shift(cols, grid.offsetX), offsetY: shift(rows, grid.offsetY) };
}
