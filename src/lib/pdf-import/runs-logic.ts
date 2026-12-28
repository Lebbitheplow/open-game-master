import type { ReadPage, Run } from "./reading.ts";

// The pieces of text a PDF prints, as the words they spell: pieces on one
// baseline joined into a line, a title printed over itself read once,
// letters set apart one by one read as the word they are. Pure.

export type Segment = {
  runs: Run[];
  x: number;
  right: number;
  y: number;
  size: number;
};

// The dots lists are set with, the ones drawn from a symbol font
// (which have no letter of their own) among them.
const DOTS = "\\u2022\\u25cf\\u25aa\\u25e6\\u2023\\u2219\\u25a0\\u25a1\\u25ba\\u25b6\\u27a2\\u2756\\u2726\\ue000-\\uf8ff";
const DOT = new RegExp(`^[${DOTS}]$`);
const isDot = (text: string) => DOT.test(text.trim());
const DOTTED = new RegExp(`^[${DOTS}]\\s*(?=\\S)`);
export const startsList = (text: string): boolean => DOTTED.test(text);

// Runs on one baseline that touch become a segment; a wide gap (a column's
// gutter, a table's cell break) starts another.
export function segmentsOf(runs: Run[]): Segment[] {
  const sorted = [...runs].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: Run[][] = [];
  for (const run of sorted) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row[0].y - run.y) <= Math.max(1.5, Math.min(row[0].z, run.z) * 0.35)) row.push(run);
    else rows.push([run]);
  }
  const out: Segment[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    let current: Run[] = [];
    let right = -Infinity;
    for (const run of row) {
      const gap = run.x - right;
      // A list's dot belongs to the words it stands before, however far.
      const dotted = current.length === 1 && isDot(current[0].s) && gap < run.z * 4;
      if (current.length && gap > Math.max(run.z * 1.2, 9) && !dotted) {
        out.push(segmentFrom(current));
        current = [];
      }
      current.push(run);
      right = Math.max(right, run.x + run.w);
    }
    if (current.length) out.push(segmentFrom(current));
  }
  return out;
}

function segmentFrom(runs: Run[]): Segment {
  const x = Math.min(...runs.map((run) => run.x));
  const right = Math.max(...runs.map((run) => run.x + run.w));
  const y = runs.reduce((sum, run) => sum + run.y, 0) / runs.length;
  let size = 0;
  let longest = -1;
  for (const run of runs) {
    if (run.s.length > longest) {
      longest = run.s.length;
      size = run.z;
    }
  }
  return { runs, x, right, y, size };
}

// A title set with its letters apart ("D E A T H"): every word of it is a
// single letter, so the gaps between the pieces are what parts its words.
export function setApart(runs: Run[]): boolean {
  const words = runs.flatMap((run) => run.s.trim().split(/\s+/)).filter(Boolean);
  const single = words.filter((word) => /^\p{L}\p{P}?$/u.test(word)).length;
  return single >= 4 && single >= words.length * 0.8;
}

const closedUp = (text: string) => text.trim().replace(/(\S) (?=\S)/g, "$1");

export function textOf(runs: Run[], apart = setApart(runs)): string {
  let out = "";
  let right = -Infinity;
  for (const run of runs) {
    const gap = run.x - right;
    let words = apart ? closedUp(run.s) : run.s;
    // A title built up in pieces that lap over each other ("Appen" and then
    // "ndix" on top of its last letter) has those letters once.
    if (out && gap < -run.z * 0.2 && run.w > 0) {
      const letter = run.w / run.s.length;
      for (let lap = Math.min(words.length, Math.floor((-gap / letter) * 1.6)); lap > 0; lap -= 1) {
        if (!out.endsWith(words.slice(0, lap))) continue;
        words = words.slice(lap);
        break;
      }
    }
    if (out && gap > run.z * 0.15 && !out.endsWith(" ") && !words.startsWith(" ")) out += " ";
    out += words;
    right = Math.max(right, run.x + run.w);
  }
  // Soft hyphens and the odd hyphen pair a typesetter leaves behind.
  return out.replace(/\u00ad/g, "").replace(/-\u2010|\u2010/g, "-").replace(DOTTED, "\u2022 ").replace(/\s+/g, " ").trim();
}

// Whether words set as large as a heading are a sentence all the same: a
// box of text to read out, an advertisement, a cover's blurb.
// An address on the web or a licence is no title either.
const ADDRESS = /https?\s?:|\bwww\.|\b[\w.-]+@[\w-]+\.\w|\.(?:com|org|net)\b|\b(?:released|licen[sc]ed|issued) under\b|\bcreative commons?\b/i;
export function readsAsProse(text: string): boolean {
  if (ADDRESS.test(text)) return true;
  const count = text.split(/\s+/).filter((word) => /\p{L}/u.test(word)).length;
  if (count > 16) return true;
  if (count >= 4 && /^["\u201c]?\p{Ll}/u.test(text)) return true;
  // A sentence that closes, or one that closes with another begun.
  if (count >= 8 && /[.!?\u2026]["\u201d]?$/.test(text)) return true;
  return count >= 6 && /\p{L}{3}[.!?]["\u201d]?\s+["\u201c]?\p{Lu}/u.test(text);
}

// A title set with a drop shadow or an outline is printed twice, a hair
// apart and sometimes cut into other pieces, and was read as both:
// "BackgroundBackground", a heading no reader below would know. A run whose
// words another run already prints over the same place is dropped. Letters
// set one at a time ("ll") sit beside each other, so they are never it.
const SHADOW_ROW = 12;
export function withoutShadows(runs: Run[]): Run[] {
  const rows = new Map<number, Run[]>();
  const dropped = new Set<Run>();
  // The longest first, so a piece is held against the whole it belongs to.
  for (const run of [...runs].sort((a, b) => b.s.trim().length - a.s.trim().length)) {
    const words = run.s.trim();
    if (!words || run.w <= 0) continue;
    const reach = run.z * 0.25;
    const over = (other: Run) =>
      Math.abs(other.y - run.y) <= reach &&
      Math.abs(other.z - run.z) <= other.z * 0.35 &&
      Math.min(other.x + other.w, run.x + run.w) - Math.max(other.x, run.x) >= run.w * 0.6 &&
      other.s.includes(words);
    let shadow = false;
    for (let row = Math.floor((run.y - reach) / SHADOW_ROW); row <= Math.floor((run.y + reach) / SHADOW_ROW) && !shadow; row += 1) shadow = (rows.get(row) ?? []).some(over);
    if (shadow) {
      dropped.add(run);
      continue;
    }
    const row = Math.floor(run.y / SHADOW_ROW);
    rows.set(row, [...(rows.get(row) ?? []), run]);
  }
  return dropped.size ? runs.filter((run) => !dropped.has(run)) : runs;
}

export type PrintedLine = { text: string; x: number; right: number; y: number; size: number };

// A page's lines as printed, top to bottom, whatever column they are in.
export function printedLines(page: Pick<ReadPage, "runs">): PrintedLine[] {
  return segmentsOf(withoutShadows(page.runs))
    .map((segment) => ({ text: textOf(segment.runs), x: segment.x, right: segment.right, y: segment.y, size: segment.size }))
    .filter((line) => line.text);
}

// A chapter's first letter set three lines tall is the first letter of its
// first word: "T" beside "his section lists..." is "This section lists...".
// `words` are the book's own, to tell "A" + "fter" from "A" + "dragon".
export function withDropCaps(runs: Run[], body: number, words: Set<string>): Run[] {
  const caps = runs.filter((run) => run.z >= body * 1.9 && /^\s*[\p{Lu}]\s*$/u.test(run.s));
  if (!caps.length) return runs;
  let out = runs;
  for (const cap of caps) {
    const beside = out
      .filter((run) => run !== cap && run.z < body * 1.45 && run.z > body * 0.7 && /^\s*["\u201c]?\p{L}/u.test(run.s) && run.x >= cap.x + cap.w * 0.4 && run.x <= cap.x + cap.w + cap.z * 0.6 && run.y > cap.y - cap.z && run.y <= cap.y + body * 0.6)
      .sort((a, b) => a.y - b.y || a.x - b.x)[0];
    if (!beside) continue;
    const letter = cap.s.trim();
    const rest = beside.s.trimStart();
    const next = /^\p{L}+/u.exec(rest)?.[0].toLowerCase() ?? "";
    const apart = /^[AIOYE]$/.test(letter) && !words.has(letter.toLowerCase() + next) && words.has(next);
    out = out.filter((run) => run !== cap).map((run) => (run === beside ? { ...run, s: `${letter}${apart ? " " : ""}${rest}` } : run));
  }
  return out;
}
