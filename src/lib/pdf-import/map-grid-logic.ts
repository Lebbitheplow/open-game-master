import type { Picture, ReadPage, Run } from "./reading.ts";

// The grid a page prints for a map, which is not in the map's picture: lines
// ruled over it, letters and numbers along its edges, or a caption that says
// "12 x 12 grid". A player's one-shot had all three, and its five battle
// maps came in as illustrations called "A B C D E F G H I J K L". Read from
// the page, so it is exact where a guess from the pixels
// (grid-find-logic.ts detectGrid) is not. Pure.

type Rect = Pick<Picture, "x" | "y" | "w" | "h">;
// The side of a square and where the first line falls, in page points from
// the picture's top left corner.
export type PageGrid = { cell: number; x: number; y: number };
export type Rule = { upright: boolean; at: number; from: number; to: number };

const MIN_CELL = 4;
// The shortest line worth keeping (a hatch or a letter's stroke is less),
// and how many of a page: a grid of squares drawn one by one is a few
// thousand.
const MIN_RULE = MIN_CELL;
export const MAX_RULES = 20_000;

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

// pdf.js's path: a flat list of moves (0 x y), lines (1 x y), curves (2, six
// numbers; 3, four) and closings (4). The level and upright lines of it.
export function rulesOfPath(path: ArrayLike<number>, place: (x: number, y: number) => [number, number], out: Rule[]): void {
  let start: [number, number] | null = null;
  let last: [number, number] | null = null;
  const line = (from: [number, number] | null, to: [number, number] | null) => {
    if (!from || !to || out.length >= MAX_RULES) return;
    const dx = Math.abs(from[0] - to[0]);
    const dy = Math.abs(from[1] - to[1]);
    if (dx < 0.05 && dy >= MIN_RULE) out.push({ upright: true, at: from[0], from: Math.min(from[1], to[1]), to: Math.max(from[1], to[1]) });
    else if (dy < 0.05 && dx >= MIN_RULE) out.push({ upright: false, at: from[1], from: Math.min(from[0], to[0]), to: Math.max(from[0], to[0]) });
  };
  for (let index = 0; index < path.length; ) {
    const step = path[index];
    const values = step === 0 || step === 1 ? 2 : step === 2 ? 6 : step === 3 ? 4 : 0;
    if (step === 4) {
      line(last, start);
      last = start;
    } else {
      if (!values) return;
      const to = place(path[index + values - 1], path[index + values]);
      if (step === 0) start = to;
      else if (step === 1) line(last, to);
      last = to;
    }
    index += values + 1;
  }
}

// The square that evenly spaced marks stand on, and the first of them; null
// when they are not even. A mark may be missing (a line under a wall).
function evenly(marks: number[], fewest: number): { cell: number; first: number } | null {
  if (marks.length < fewest) return null;
  const gaps = marks.slice(1).map((mark, index) => mark - marks[index]);
  const usual = median(gaps);
  if (usual < MIN_CELL) return null;
  const steps = gaps.map((gap) => Math.round(gap / usual));
  if (steps.some((step, index) => step < 1 || Math.abs(gaps[index] - step * usual) > usual * 0.12)) return null;
  if (steps.filter((step) => step === 1).length < steps.length * 0.7) return null;
  return { cell: (marks[marks.length - 1] - marks[0]) / steps.reduce((sum, step) => sum + step, 0), first: marks[0] };
}

// Squares that all but fill the picture do fill it: the marks are placed to
// a point or so, the picture's edges exactly.
function settle(picture: Rect, cell: number, x: number, y: number): PageGrid {
  const within = (value: number) => {
    const rest = ((value % cell) + cell) % cell;
    return Math.min(rest, cell - rest) < cell * 0.08 ? 0 : rest;
  };
  const cols = picture.w / cell;
  const rows = picture.h / cell;
  const grid = { cell, x: within(x), y: within(y) };
  const whole = Math.abs(cols - Math.round(cols)) < 0.25 && Math.abs(rows - Math.round(rows)) < 0.25;
  return grid.x === 0 && grid.y === 0 && whole ? { ...grid, cell: (picture.w / Math.round(cols) + picture.h / Math.round(rows)) / 2 } : grid;
}

// Lines ruled over a picture, both ways and the same distance apart.
export function ruledGrid(picture: Rect, rules: Rule[]): PageGrid | null {
  const marks = (upright: boolean): number[] => {
    const [near, far, from, to] = upright ? [picture.x, picture.x + picture.w, picture.y, picture.y + picture.h] : [picture.y, picture.y + picture.h, picture.x, picture.x + picture.w];
    const over = rules
      .filter((rule) => rule.upright === upright && rule.at >= near - 1 && rule.at <= far + 1 && rule.to > from && rule.from < to)
      .sort((a, b) => a.at - b.at);
    const lines: Array<{ at: number; length: number }> = [];
    for (const rule of over) {
      const length = Math.min(rule.to, to) - Math.max(rule.from, from);
      const line = lines[lines.length - 1];
      if (line && rule.at - line.at < 1) line.length += length;
      else lines.push({ at: rule.at, length });
    }
    return lines.filter((line) => line.length >= (to - from) * 0.6).map((line) => line.at);
  };
  const across = evenly(marks(true), 4);
  const down = across && evenly(marks(false), 4);
  if (!across || !down || Math.abs(across.cell - down.cell) > across.cell * 0.05) return null;
  return settle(picture, (across.cell + down.cell) / 2, across.first - picture.x, down.first - picture.y);
}

// ---- letters and numbers along the edges ----

type Label = { run: Run; kind: "letter" | "number"; value: number; cx: number; cy: number };
export type Coordinates = { grid: PageGrid; runs: Run[]; letters: Map<number, number>; numbers: Map<number, number>; lettersAcross: boolean };

const REACH = 30;
const letterValue = (text: string) => [...text.toUpperCase()].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0);

function labelsOf(page: Pick<ReadPage, "runs">): Label[] {
  return page.runs.flatMap((run) => {
    const text = run.s.trim();
    const kind = /^\d{1,3}$/.test(text) ? "number" : /^(?:[A-Z]{1,2}|[a-z])$/.test(text) ? "letter" : null;
    return kind ? [{ run, kind, value: kind === "number" ? Number(text) : letterValue(text), cx: run.x + run.w / 2, cy: run.y - run.z / 3 }] : [];
  });
}

// The longest run of labels that count up (or down) one at a time, evenly
// spaced along one line.
function sequence(labels: Label[], along: "cx" | "cy"): Label[] {
  const cross = along === "cx" ? "cy" : "cx";
  let best: Label[] = [];
  const lines: Label[][] = [];
  for (const label of [...labels].sort((a, b) => a[cross] - b[cross])) {
    const line = lines[lines.length - 1];
    if (line && label[cross] - line[0][cross] <= Math.max(3, label.run.z * 0.7)) line.push(label);
    else lines.push([label]);
  }
  for (const line of lines) {
    line.sort((a, b) => a[along] - b[along]);
    let current: Label[] = [];
    for (const label of line) {
      const last = current[current.length - 1];
      const step = last && label.kind === last.kind ? label.value - last.value : 0;
      const gap = last ? label[along] - last[along] : 0;
      const steady = current.length < 2 || (step === current[1].value - current[0].value && Math.abs(gap - (current[1][along] - current[0][along])) <= Math.max(2, gap * 0.15));
      if (last && Math.abs(step) === 1 && steady) current.push(label);
      else current = last && Math.abs(step) === 1 ? [last, label] : [label];
      if (current.length > best.length) best = [...current];
    }
  }
  return best.length >= 4 ? best : [];
}

export function edgeCoordinates(page: Pick<ReadPage, "runs">, picture: Rect, labels: Label[] = labelsOf(page)): Coordinates | null {
  if (labels.length < 8) return null;
  const right = picture.x + picture.w;
  const bottom = picture.y + picture.h;
  const over = labels.filter((label) => label.cx > picture.x && label.cx < right);
  const beside = labels.filter((label) => label.cy > picture.y && label.cy < bottom);
  const across = [picture.y, bottom].map((edge) => sequence(over.filter((label) => Math.abs(label.cy - edge) <= REACH), "cx"));
  const down = [picture.x, right].map((edge) => sequence(beside.filter((label) => Math.abs(label.cx - edge) <= REACH), "cy"));
  const top = across[0].length >= across[1].length ? across[0] : across[1];
  const side = down[0].length >= down[1].length ? down[0] : down[1];
  const columns = evenly(top.map((label) => label.cx), 4);
  const rows = evenly(side.map((label) => label.cy), 4);
  if (!columns || !rows || Math.abs(columns.cell - rows.cell) > columns.cell * 0.1) return null;
  const cell = (columns.cell + rows.cell) / 2;
  const places = (from: Label[], along: "cx" | "cy") => new Map(from.map((label) => [label.value, along === "cx" ? (label.cx - picture.x) / picture.w : (label.cy - picture.y) / picture.h]));
  const lettersAcross = top[0].kind === "letter";
  const mixed = top[0].kind !== side[0].kind;
  return {
    // A label stands in the middle of its square.
    grid: settle(picture, cell, columns.first - picture.x - cell / 2, rows.first - picture.y - cell / 2),
    runs: [...across, ...down].flat().map((label) => label.run),
    letters: !mixed ? new Map() : lettersAcross ? places(top, "cx") : places(side, "cy"),
    numbers: !mixed ? new Map() : lettersAcross ? places(side, "cy") : places(top, "cx"),
    lettersAcross,
  };
}

// The page without its maps' coordinates: they are the map's, and would
// otherwise read as a paragraph of single letters.
export function withoutCoordinates(page: ReadPage): ReadPage {
  if (!page.pictures.length) return page;
  const labels = labelsOf(page);
  const out = new Set(page.pictures.flatMap((picture) => edgeCoordinates(page, picture, labels)?.runs ?? []));
  return out.size ? { ...page, runs: page.runs.filter((run) => !out.has(run)) } : page;
}

// "Entry F12; scout F3; exit F1/G1": what a caption says stands where, as a
// share of the picture each way.
export function placesIn(caption: string, coordinates: Coordinates): Array<{ key: string; fx: number; fy: number }> {
  const out: Array<{ key: string; fx: number; fy: number }> = [];
  for (const piece of caption.split(/[|;.,\u2022]/)) {
    const found = /^\s*(.{2,60}?)[\s:=(]+([A-Z]{1,2})(\d{1,3})\b/.exec(piece);
    const letter = found && coordinates.letters.get(letterValue(found[2]));
    const number = found && coordinates.numbers.get(Number(found[3]));
    if (!found || letter == null || number == null) continue;
    const name = found[1].replace(/\s+(?:at|in|on|from|across|near|around|is|are)$/i, "").trim();
    if (!/\p{L}{2}/u.test(name)) continue;
    out.push({ key: name.charAt(0).toUpperCase() + name.slice(1), fx: coordinates.lettersAcross ? letter : number, fy: coordinates.lettersAcross ? number : letter });
  }
  return out;
}

// ---- what a caption says of the grid ----

const SQUARES = "(?:grid|squares?|tiles?|cells?|cases|carreaux|casillas|cuadros|felder|k\u00e4stchen)";
const SIZE = new RegExp(`\\b(\\d{1,3})\\s?(?:x|\u00d7|\u2715|by)\\s?(\\d{1,3})[\\s-]?${SQUARES}\\b|\\b${SQUARES}\\s?(?:of|:)?\\s?(\\d{1,3})\\s?(?:x|\u00d7|\u2715|by)\\s?(\\d{1,3})\\b`, "i");
const FEET = /\b(\d{1,3})[\s-]?(?:feet|foot|ft\b\.?|')\s?(?:per|a|\/|=|to a)\s?(?:1\s|one\s)?(?:square|sq\b|tile|cell)|\b(?:1|one|each|per)\s(?:square|tile|cell)\s?(?:=|is|equals|represents|:)\s?(\d{1,3})[\s-]?(?:feet|foot|ft\b|')/i;

// Whether a caption is about a battle map's squares.
export const saysSquares = (caption: string) => SIZE.test(caption) || FEET.test(caption);

export function captionGrid(caption: string, picture: Rect): PageGrid | null {
  const found = SIZE.exec(caption);
  const cols = Number(found?.[1] ?? found?.[3] ?? 0);
  const rows = Number(found?.[2] ?? found?.[4] ?? 0);
  if (cols < 4 || rows < 4) return null;
  const across = picture.w / cols;
  const down = picture.h / rows;
  return Math.abs(across - down) <= across * 0.06 ? { cell: (across + down) / 2, x: 0, y: 0 } : null;
}

// How many of the board's 5-foot squares one printed square is across: 2 on
// a map drawn at 10 feet a square.
export function boardSquares(caption: string): number {
  const found = FEET.exec(caption);
  const feet = Number(found?.[1] ?? found?.[2] ?? 5);
  return feet >= 5 && feet <= 50 && feet % 5 === 0 ? feet / 5 : 1;
}
