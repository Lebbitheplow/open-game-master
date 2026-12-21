// Dice written into prose: "[[1d6]] goblins", "a purse of [[2d8+3]] gold".
// During prep they read as rolls the author can tap; at the table the dice
// engine rolls them and the number takes their place wherever the entry is
// shown, so the storyteller reads "4 goblins" and never an expression it
// would have to roll itself (and might not).
//
// Pure and client-safe: the workshop's chips and the server's lore reader
// share it. The dice come from src/lib/dice.ts, whose grammar is the one
// every other roll uses, so a token that grammar refuses stays as written.

import { rollExpression, type DieRng } from "../dice.ts";

const TOKEN = /\[\[\s*([^[\]\n]{1,40}?)\s*\]\]/g;

// Inline dice are small rolls in a sentence: a handful of dice of a size
// the tray can draw, and a modifier.
const INLINE_FORM = /^(\d{0,2})d(\d{1,3})(?:\s*([+-])\s*(\d{1,3}))?$/i;
const INLINE_DICE_MAX = 20;

export type InlineDie = {
  // Which [[...]] in the text, counting from 0.
  index: number;
  start: number;
  end: number;
  // As the engine reads it: "1d6", "2d8+3".
  expression: string;
};

export type InlinePiece = { kind: "text"; text: string } | ({ kind: "dice" } & InlineDie);

// The expression the engine rolls for what an author wrote, or null when it
// is not a roll ("[[the Duke]]" is somebody's wiki link, left alone).
export function inlineExpression(raw: string): string | null {
  const match = INLINE_FORM.exec(raw.replace(/\s+/g, ""));
  if (!match) return null;
  const count = match[1] ? Number(match[1]) : 1;
  const sides = Number(match[2]);
  if (count < 1 || count > INLINE_DICE_MAX || sides < 2 || sides > 100) return null;
  const expression = `${count}d${sides}${match[3] ? `${match[3]}${Number(match[4])}` : ""}`;
  try {
    rollExpression(expression, () => 1);
    return expression;
  } catch {
    return null;
  }
}

export function inlineDice(text: string): InlineDie[] {
  const found: InlineDie[] = [];
  for (const match of String(text ?? "").matchAll(TOKEN)) {
    const expression = inlineExpression(match[1]);
    if (expression) {
      found.push({ index: found.length, start: match.index ?? 0, end: (match.index ?? 0) + match[0].length, expression });
    }
  }
  return found;
}

export function hasInlineDice(text: string): boolean {
  return inlineDice(text).length > 0;
}

// The text cut into words and rolls, for a renderer that draws each roll as
// a chip.
export function inlinePieces(text: string): InlinePiece[] {
  const source = String(text ?? "");
  const pieces: InlinePiece[] = [];
  let at = 0;
  for (const die of inlineDice(source)) {
    if (die.start > at) pieces.push({ kind: "text", text: source.slice(at, die.start) });
    pieces.push({ kind: "dice", ...die });
    at = die.end;
  }
  if (at < source.length) pieces.push({ kind: "text", text: source.slice(at) });
  return pieces;
}

// The text with each roll replaced by its total. A roll with no total yet
// keeps its brackets, which only a reader that never rolled would see.
export function withInlineTotals(text: string, totals: Record<number, number>): string {
  return inlinePieces(text)
    .map((piece) => (piece.kind === "text" ? piece.text : totals[piece.index] !== undefined ? String(totals[piece.index]) : `[[${piece.expression}]]`))
    .join("");
}

// Rolls every die in the text on the engine's dice.
export function rollInlineDice(text: string, rng?: DieRng): Record<number, number> {
  const totals: Record<number, number> = {};
  for (const die of inlineDice(text)) {
    totals[die.index] = rollExpression(die.expression, rng).total;
  }
  return totals;
}

// A short fingerprint of a text, so totals rolled for one wording are not
// shown against another after an edit. Not a security hash: a collision
// costs a stale number until the next edit.
export function textPrint(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${text.length.toString(36)}-${hash.toString(36)}`;
}
