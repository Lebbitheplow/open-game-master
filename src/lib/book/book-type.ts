// Setting words in lines: the part of the adventure book that knows about
// fonts. It measures through the `Face` it is handed, so the same code
// breaks lines in the browser and in scripts/test-adventure-book.mjs, and
// it never touches a page.

export type BaseFont = "serif" | "bold" | "italic" | "display" | "displayBold";

// Typefaces for writing the book's own lack (Chinese, Thai, Hebrew), tried
// in this order after them: the story export finds them on the host or
// fetches them (src/lib/export/pdf-fonts.ts). "cjk" is the browser's last
// resort, the words drawn as a picture (book-pdf.ts), which covers anything.
export const FALLBACK_FACES = ["fallback1", "fallback2", "fallback3", "fallback4", "fallback5", "fallback6"] as const;

export type FontName = BaseFont | (typeof FALLBACK_FACES)[number] | "cjk";

const BASE_FONTS: ReadonlySet<FontName> = new Set<BaseFont>(["serif", "bold", "italic", "display", "displayBold"]);

export type Face = {
  widthOf(text: string, size: number): number;
  covers(codePoint: number): boolean;
};

export type Faces = Partial<Record<FontName, Face>> & Record<"serif" | "bold" | "italic" | "display" | "displayBold", Face>;

export type RGB = [number, number, number];

export type Span = { text: string; font: FontName; size: number; color: RGB };

export type Piece = Span & { width: number };

export type PlacedPiece = Piece & { x: number };

export type Line = { pieces: PlacedPiece[]; width: number; size: number };

// The face a character is set in when the one asked for has no glyph for
// it: the capitals of the display face have no Cyrillic, the serif has no
// Chinese. The last resort is the serif, whose missing glyph is at least
// visible.
const AFTER: FontName[] = [...FALLBACK_FACES, "cjk"];
const FALLBACK: Record<BaseFont, FontName[]> = {
  display: ["display", "bold", ...AFTER],
  displayBold: ["displayBold", "bold", ...AFTER],
  serif: ["serif", ...AFTER],
  italic: ["italic", "serif", ...AFTER],
  bold: ["bold", ...AFTER],
};

function faceFor(faces: Faces, wanted: FontName, codePoint: number): FontName {
  const base = BASE_FONTS.has(wanted) ? (wanted as BaseFont) : "serif";
  for (const name of FALLBACK[base]) {
    if (faces[name]?.covers(codePoint)) return name;
  }
  return base;
}

// A span cut where its characters need another face.
export function splitByCoverage(faces: Faces, span: Span): Span[] {
  const out: Span[] = [];
  for (const char of span.text) {
    const font = faceFor(faces, span.font, char.codePointAt(0) ?? 32);
    const last = out[out.length - 1];
    if (last && last.font === font) last.text += char;
    else out.push({ ...span, text: char, font });
  }
  return out;
}

// Characters a line may break after without a space: Chinese, Japanese and
// Korean are written without spaces between words.
const CJK = /[⺀-鿿가-힯豈-﫿＀-￯　-〿]/u;

const CJK_PART = new RegExp(`(${CJK.source})`, "u");

// Thai and Lao leave no space between words either, but a line may not
// break inside a word: the runtime's dictionary finds the words.
const THAI = /[\u0e00-\u0eff]/u;

// Hebrew and Arabic read right to left: the shaper turns each word round,
// and visualOrder below turns round the order of the words.
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/u;
const LETTER = /\p{L}/u;

const segmenters = new Map<string, Intl.Segmenter | null>();
function segmenter(granularity: "word" | "grapheme"): Intl.Segmenter | null {
  if (!segmenters.has(granularity)) {
    segmenters.set(granularity, typeof Intl.Segmenter === "function" ? new Intl.Segmenter("th", { granularity }) : null);
  }
  return segmenters.get(granularity) ?? null;
}

// A token cut where a line may break inside it: around each CJK character,
// and between Thai words.
function breakableParts(token: string): string[] {
  const parts = token.split(CJK_PART).filter(Boolean);
  const words = THAI.test(token) ? segmenter("word") : null;
  if (!words) return parts;
  return parts.flatMap((part) => (THAI.test(part) ? [...words.segment(part)].map((piece) => piece.segment) : [part]));
}

// A word's letters as the reader sees them: a Thai vowel or tone mark, or an
// accent, stays with the letter it sits on.
function lettersOf(text: string): string[] {
  const graphemes = segmenter("grapheme");
  return graphemes ? [...graphemes.segment(text)].map((piece) => piece.segment) : [...text];
}

type Word = { pieces: Piece[]; width: number; spaceBefore: number; spaceSpan: Span | null };

function measure(faces: Faces, span: Span): Piece[] {
  return splitByCoverage(faces, span).map((part) => ({ ...part, width: faces[part.font]!.widthOf(part.text, part.size) }));
}

// The spans as words: what a line may not break inside, each with the space
// that came before it.
function wordsOf(faces: Faces, spans: Span[]): Word[] {
  const words: Word[] = [];
  let current: Word | null = null;
  let pendingSpace: Span | null = null;
  const flush = () => {
    if (current && current.pieces.length) words.push(current);
    current = null;
  };
  for (const span of spans) {
    for (const token of span.text.split(/(\s+)/u)) {
      if (!token) continue;
      if (/^\s+$/u.test(token)) {
        flush();
        pendingSpace = { ...span, text: " " };
        continue;
      }
      // Each CJK character, and each Thai word, is its own word, with no
      // space between.
      const parts = breakableParts(token);
      for (const [index, part] of parts.entries()) {
        const lastChar = current?.pieces[current.pieces.length - 1]?.text.slice(-1) ?? "";
        if (CJK.test(part) || CJK.test(lastChar) || (index > 0 && THAI.test(part) && THAI.test(parts[index - 1]))) flush();
        if (!current) {
          const space: Span | null = pendingSpace;
          current = { pieces: [], width: 0, spaceBefore: space ? faces[BASE_FONTS.has(space.font) ? space.font : "serif"]!.widthOf(" ", space.size) : 0, spaceSpan: space };
          pendingSpace = null;
        }
        for (const piece of measure(faces, { ...span, text: part })) {
          current.pieces.push(piece);
          current.width += piece.width;
        }
      }
    }
  }
  flush();
  return words;
}

// A word wider than the line is cut between characters.
function cutWord(faces: Faces, word: Word, width: number): Word[] {
  const out: Word[] = [];
  let current: Word = { pieces: [], width: 0, spaceBefore: word.spaceBefore, spaceSpan: word.spaceSpan };
  for (const piece of word.pieces) {
    for (const char of lettersOf(piece.text)) {
      const charWidth = faces[piece.font]!.widthOf(char, piece.size);
      if (current.width + charWidth > width && current.pieces.length) {
        out.push(current);
        current = { pieces: [], width: 0, spaceBefore: 0, spaceSpan: null };
      }
      const last = current.pieces[current.pieces.length - 1];
      if (last && last.font === piece.font && last.size === piece.size && last.color === piece.color) {
        last.text += char;
        last.width += charWidth;
      } else {
        current.pieces.push({ ...piece, text: char, width: charWidth });
      }
      current.width += charWidth;
    }
  }
  if (current.pieces.length) out.push(current);
  return out;
}

// A line's words left to right as they are seen: each stretch of
// right-to-left words (with the numbers and marks between them) turned
// round, and inside each such word its pieces too, so a full stop set in
// the serif after a Hebrew word lands at its left. The gap before each word
// moves with the word it followed.
function visualOrder(words: Word[]): Word[] {
  const rtl = (word: Word) => word.pieces.some((piece) => RTL.test(piece.text));
  const neutral = (word: Word) => !word.pieces.some((piece) => LETTER.test(piece.text));
  if (!words.some(rtl)) return words;
  const out: Word[] = [];
  let index = 0;
  while (index < words.length) {
    if (!rtl(words[index])) {
      out.push(words[index]);
      index += 1;
      continue;
    }
    let end = index + 1;
    for (let next = index + 1; next < words.length && (rtl(words[next]) || neutral(words[next])); next += 1) {
      if (rtl(words[next])) end = next + 1;
    }
    const run = words.slice(index, end);
    run.forEach((_, at) => {
      const word = run[run.length - 1 - at];
      const gap = at === 0 ? run[0].spaceBefore : run[run.length - at].spaceBefore;
      out.push({ ...word, pieces: rtl(word) ? [...word.pieces].reverse() : word.pieces, spaceBefore: gap });
    });
    index = end;
  }
  return out;
}

export type BreakOptions = {
  width: number;
  // The first line's indent (a drop cap's room, a paragraph's indent).
  firstIndent?: number;
  // The width of the first `count` lines when something stands beside them.
  narrow?: { count: number; width: number };
  align?: "left" | "justify" | "center" | "right";
};

// Greedy line breaking: as many words as fit, then the next line. A
// justified line spreads its spaces, unless that would open gaps wider than
// three spaces, when it is set ragged instead.
export function breakLines(faces: Faces, spans: Span[], options: BreakOptions): Line[] {
  const words = wordsOf(faces, spans).flatMap((word) => (word.width > options.width ? cutWord(faces, word, options.width) : [word]));
  const size = spans.reduce((most, span) => Math.max(most, span.size), 0);
  const lines: Array<{ words: Word[]; width: number; room: number; indent: number }> = [];
  let current: Word[] = [];
  let used = 0;
  const roomOf = (index: number) => {
    const base = options.narrow && index < options.narrow.count ? options.narrow.width : options.width;
    return base - (index === 0 ? (options.firstIndent ?? 0) : 0);
  };
  for (const word of words) {
    const room = roomOf(lines.length);
    const gap = current.length ? word.spaceBefore : 0;
    if (current.length && used + gap + word.width > room) {
      lines.push({ words: current, width: used, room, indent: lines.length === 0 ? (options.firstIndent ?? 0) : 0 });
      current = [];
      used = 0;
    }
    used += (current.length ? word.spaceBefore : 0) + word.width;
    current.push(word);
  }
  if (current.length) {
    lines.push({ words: current, width: used, room: roomOf(lines.length), indent: lines.length === 0 ? (options.firstIndent ?? 0) : 0 });
  }
  return lines.map((line, index) => {
    const last = index === lines.length - 1;
    const gaps = line.words.length - 1;
    const slack = line.room - line.width;
    const spaceWidth = line.words.slice(1).reduce((sum, word) => sum + word.spaceBefore, 0);
    const justify = options.align === "justify" && !last && gaps > 0 && slack < spaceWidth * 3;
    const extra = justify ? slack / gaps : 0;
    let x = line.indent + (options.align === "center" ? slack / 2 : options.align === "right" ? slack : 0);
    const pieces: PlacedPiece[] = [];
    visualOrder(line.words).forEach((word, wordIndex) => {
      if (wordIndex > 0) x += word.spaceBefore + extra;
      word.pieces.forEach((piece, pieceIndex) => {
        const previous = pieces[pieces.length - 1];
        const joiner = pieceIndex === 0 && wordIndex > 0 && word.spaceBefore > 0 ? " " : "";
        // Neighbours in one face on a ragged line are drawn as one run, so
        // the text copies and reads back as words. Not across a space in a
        // fallback face: its space is not the width the line measured with
        // (the book's own), and a right-to-left run would turn round whole.
        const joins = joiner === "" || BASE_FONTS.has(piece.font);
        if (!justify && joins && previous && previous.font === piece.font && previous.size === piece.size && previous.color === piece.color) {
          previous.text += joiner + piece.text;
          previous.width = x + piece.width - previous.x;
        } else {
          pieces.push({ ...piece, x });
        }
        x += piece.width;
      });
    });
    return { pieces, width: justify ? line.room : line.width, size };
  });
}

// Inline marks in prose: **bold** and *italic* (or _italic_).
export type Mark = { text: string; bold: boolean; italic: boolean };

export function inlineMarks(text: string): Mark[] {
  const out: Mark[] = [];
  // "***Gills.***" is how the SRD's traits are written: bold, its slant left.
  const pattern = /(\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|__[^_]+__|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) out.push({ text: text.slice(last, match.index), bold: false, italic: false });
    const token = match[0];
    const strong = token.startsWith("**") || token.startsWith("__");
    const wide = token.startsWith("***") ? 3 : strong ? 2 : 1;
    out.push({ text: token.slice(wide, -wide), bold: strong, italic: !strong });
    last = match.index + token.length;
  }
  if (last < text.length) out.push({ text: text.slice(last), bold: false, italic: false });
  return out.filter((mark) => mark.text);
}

export type ProseBlock = { kind: "p" | "li" | "h"; marks: Mark[]; bullet: string };

// The prose the workshop's fields hold, as blocks: a line is a paragraph,
// "- " or "1. " starts a list item, "# " a small heading.
export function proseBlocks(text: string): ProseBlock[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line): ProseBlock => {
      const heading = /^#{1,6}\s+(.+)$/.exec(line);
      if (heading) return { kind: "h", marks: inlineMarks(heading[1]), bullet: "" };
      const bullet = /^([-*•])\s+(.+)$/.exec(line);
      if (bullet) return { kind: "li", marks: inlineMarks(bullet[2]), bullet: "•" };
      const numbered = /^(\d{1,3}[.)])\s+(.+)$/.exec(line);
      if (numbered) return { kind: "li", marks: inlineMarks(numbered[2]), bullet: numbered[1] };
      return { kind: "p", marks: inlineMarks(line), bullet: "" };
    });
}
