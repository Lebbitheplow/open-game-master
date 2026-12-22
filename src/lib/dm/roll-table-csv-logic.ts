// A roll table from a spreadsheet: a .csv file, or cells copied out of a
// sheet and pasted (which arrive tab-separated). The columns are found
// rather than asked for: the one whose cells read as roll ranges ("1-5",
// "01–05", "00") is the range, a column of small whole numbers beside a
// result is a weight, and the column with the most words is the result. The
// author sees the rows and each row's problem before anything is written,
// and can point any column elsewhere.
//
// It writes the editor's own text (roll-table-logic.ts), so what it makes
// is exactly what a paste would make, and the save checks run on it as on
// any table. Pure.

import { TABLE_MAX_ENTRIES, TABLE_TEXT_MAX } from "./roll-table-logic.ts";

export type CsvColumns = {
  // Column indexes, or -1 for none. The result is required.
  range: number;
  weight: number;
  result: number;
};

export type CsvProblem = { row: number; message: string; skipped: boolean };

export type CsvRead = {
  cells: string[][];
  header: boolean;
  columns: CsvColumns;
  // The column titles to show in the pickers: the header's, or "Column 1".
  titles: string[];
};

const RANGE_CELL = /^(\d{1,3})(?:\s*(?:-|–|—|to)\s*(\d{1,3}))?$/i;
const WHOLE = /^\d{1,3}$/;
const HEADER_WORDS = /\b(?:d\d+|roll|range|result|results|entry|outcome|weight|chance|odds|text|what|description|#)\b|^#$/i;
const WEIGHT_WORDS = /\b(?:weight|chance|odds|times|count)\b/i;
const RANGE_WORDS = /\b(?:d\d+|roll|range|#)\b|^#$/i;

// One line of quoted, delimited cells, the way spreadsheets write them:
// a quoted cell may hold the delimiter, a doubled quote and a line break.
function splitCells(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (char === delimiter) {
      row.push(cell);
      cell = "";
    } else if (char === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (char !== "\r") {
      cell += char;
    }
  }
  row.push(cell);
  rows.push(row);
  return rows
    .map((cells) => cells.map((value) => value.replace(/\s+/g, " ").trim()))
    .filter((cells) => cells.some(Boolean));
}

// Tabs when any line has one (a paste from a sheet), else whichever of a
// comma or a semicolon (the comma-decimal locales' CSV) splits the first
// lines into more cells.
function delimiterOf(text: string): string {
  const head = text.split("\n").slice(0, 10).join("\n");
  if (head.includes("\t")) return "\t";
  const count = (mark: string) => splitCells(head, mark).reduce((sum, cells) => sum + cells.length, 0);
  return count(";") > count(",") ? ";" : ",";
}

function ratio(cells: string[], test: (value: string) => boolean): number {
  const filled = cells.filter(Boolean);
  return filled.length ? filled.filter(test).length / filled.length : 0;
}

function wordiness(cells: string[]): number {
  const filled = cells.filter(Boolean);
  return filled.length ? filled.reduce((sum, value) => sum + (value.match(/[\p{L}]+/gu)?.length ?? 0), 0) / filled.length : 0;
}

// Ranges that step up from 1 (1, 2, 3...) are a die's faces, not weights.
function climbs(cells: string[]): boolean {
  const numbers = cells.filter(Boolean).map((value) => Number(RANGE_CELL.exec(value)?.[1] ?? NaN));
  return numbers.length > 1 && numbers[0] <= 1 && numbers.every((value, index) => index === 0 || value > numbers[index - 1]);
}

export function readCsv(text: string): CsvRead {
  const raw = String(text ?? "").replace(/^\uFEFF/, "");
  const cells = splitCells(raw, delimiterOf(raw));
  const width = cells.reduce((max, row) => Math.max(max, row.length), 0);
  const first = cells[0] ?? [];
  // A first row is titles when it holds no roll while the rows under it do,
  // or when its cells are short and say what a column is ("d8", "Result").
  const firstHasNumber = first.some((value) => RANGE_CELL.test(value) || value === "00");
  const laterHaveNumbers = cells.slice(1).some((row) => row.some((value) => RANGE_CELL.test(value)));
  const titled = first.every((value) => value.length <= 24) && first.some((value) => HEADER_WORDS.test(value));
  const header = cells.length > 1 && !firstHasNumber && (laterHaveNumbers || titled);
  const body = header ? cells.slice(1) : cells;
  const column = (index: number) => body.map((row) => row[index] ?? "");
  const titles = Array.from({ length: width }, (_, index) => (header && first[index]) || `Column ${index + 1}`);

  let range = -1;
  let weight = -1;
  let result = -1;
  let bestWords = -1;
  for (let index = 0; index < width; index += 1) {
    const values = column(index);
    const title = header ? first[index] ?? "" : "";
    const ranged = ratio(values, (value) => RANGE_CELL.test(value) || value === "00");
    // Mostly rolls, or half rolls under a title that says so: the column
    // with a typo in it is still the range, and the typo is named below.
    if (ranged >= 0.8 || (ranged >= 0.5 && (RANGE_WORDS.test(title) || WEIGHT_WORDS.test(title)))) {
      const dashed = values.some((value) => /\d\s*(?:-|–|—|to)\s*\d/i.test(value));
      const whole = ratio(values.filter((value) => RANGE_CELL.test(value)), (value) => WHOLE.test(value)) === 1;
      const looksWeight = whole && !dashed && (WEIGHT_WORDS.test(title) || (!RANGE_WORDS.test(title) && !climbs(values)));
      if (looksWeight && weight < 0) weight = index;
      else if (!looksWeight && range < 0) range = index;
      continue;
    }
    const words = wordiness(values);
    if (words > bestWords) {
      bestWords = words;
      result = index;
    }
  }
  if (result < 0 && width) result = width - 1;
  // A range beats a weight: both together mean the weight is a note.
  if (range >= 0) weight = -1;
  return { cells, header, columns: { range, weight, result }, titles };
}

function rangeOf(value: string): { min: number; max: number } | null {
  const cell = value === "00" ? "100" : value;
  const match = RANGE_CELL.exec(cell);
  if (!match) return null;
  const read = (part: string) => (part === "00" ? 100 : Number(part));
  const min = read(match[1]);
  const max = match[2] !== undefined ? read(match[2] === "00" ? "00" : match[2]) : min;
  // "96-00" on a d100 ends at 100.
  const top = max === 0 ? 100 : max;
  if (min < 1 || top < 1 || min > 999 || top > 999) return null;
  return { min: Math.min(min, top), max: Math.max(min, top) };
}

// The rows as the editor's text, and what went wrong on each row by its
// number in the sheet (the header is row 1 when there is one).
export function csvToTableText(read: CsvRead, columns: CsvColumns = read.columns): { text: string; rows: number; problems: CsvProblem[] } {
  const lines: string[] = [];
  const problems: CsvProblem[] = [];
  const offset = read.header ? 2 : 1;
  const body = read.header ? read.cells.slice(1) : read.cells;
  if (columns.result < 0) {
    return { text: "", rows: 0, problems: [{ row: 0, message: "Pick the column that holds what each row says.", skipped: true }] };
  }
  let next = 1;
  body.forEach((row, index) => {
    const at = index + offset;
    let result = (row[columns.result] ?? "").trim();
    if (!result) {
      problems.push({ row: at, message: `Row ${at} has nothing in its result column, so it is left out.`, skipped: true });
      return;
    }
    if (lines.length >= TABLE_MAX_ENTRIES) {
      problems.push({ row: at, message: `A table keeps ${TABLE_MAX_ENTRIES} rows, so row ${at} and the rows after it are left out.`, skipped: true });
      return;
    }
    if (result.length > TABLE_TEXT_MAX) {
      problems.push({ row: at, message: `Row ${at} is longer than ${TABLE_TEXT_MAX} letters, so its end is cut.`, skipped: false });
      result = result.slice(0, TABLE_TEXT_MAX).trim();
    }
    if (columns.range >= 0) {
      const cell = (row[columns.range] ?? "").trim();
      const span = rangeOf(cell);
      if (!span) {
        problems.push({ row: at, message: cell ? `Row ${at}: "${cell}" is not a roll like 3 or 1-5, so the row is left out.` : `Row ${at} has no roll in its range column, so it is left out.`, skipped: true });
        return;
      }
      lines.push(`${span.min === span.max ? span.min : `${span.min}-${span.max}`}. ${result}`);
      return;
    }
    // Weights and bare rows are written as the ranges they come to, so a
    // result that starts with a number ("3 goblins") is never read as one.
    if (columns.weight >= 0) {
      const cell = (row[columns.weight] ?? "").trim();
      const weight = Number(cell);
      if (!WHOLE.test(cell) || weight < 1 || weight > 99) {
        problems.push({ row: at, message: cell === "0" ? `Row ${at} has a weight of 0, which never comes up, so it is left out.` : `Row ${at}: "${cell}" is not a weight from 1 to 99, so the row is left out.`, skipped: true });
        return;
      }
      lines.push(`${next === next + weight - 1 ? next : `${next}-${next + weight - 1}`}. ${result}`);
      next += weight;
      return;
    }
    lines.push(`${next}. ${result}`);
    next += 1;
  });
  return { text: lines.join("\n"), rows: lines.length, problems };
}
