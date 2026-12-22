import type { Block } from "../pdf-import/layout-logic.ts";
import { findStatBlocks, isTypeLine, readStatBlock, type PrintedMonster } from "../pdf-import/statblock-text-logic.ts";
import { detectSystem, findForeignStatBlocks, readBxLine, readPathfinder, type BookSystem } from "../pdf-import/foreign-statblock-logic.ts";
import { textToBlocks, type TextBlocks } from "../text-import/text-blocks-logic.ts";
import { readItemBlocks, readSpellBlocks, type PastedItem, type PastedSpell } from "./spell-item-text-logic.ts";

// "Paste a stat block": plain text for one creature, spell or magic item,
// from wherever the author found it (text copied out of a PDF, a forum post,
// a Homebrewery block, a web page), read into the fields the workshop's
// editors hold. The creature reader is the PDF import's
// (src/lib/pdf-import/statblock-text-logic.ts, foreign-statblock-logic.ts),
// fed the same blocks the PDF layout makes (src/lib/text-import), so a
// block reads the same pasted as printed. No model: this works on every
// server.
//
// What it read is told line by line, so the screen can show which lines it
// used, which became the description, and which it could not read for the
// author to fix. Pure.

export const PASTE_KINDS = ["monster", "spell", "item"] as const;
export type PasteKind = (typeof PASTE_KINDS)[number];

// The longest paste read: a long legendary creature with lair actions is
// about 6,000 characters.
export const PASTE_MAX = 20_000;

export type LineState = "read" | "desc" | "unread";
export type PasteLine = { n: number; text: string; state: LineState };

export type PasteRead = {
  kind: PasteKind;
  // What the text looked like, before any choice of the author's.
  guessed: PasteKind;
  name: string;
  lines: PasteLine[];
  // Creatures: the system its numbers are written for (a B/X or a
  // Pathfinder block is converted).
  system: BookSystem;
  monster: PrintedMonster | null;
  spell: PastedSpell | null;
  item: PastedItem | null;
};

// How much the text looks like each kind: the lines only one of them
// prints. A creature wins a tie (a creature's block can quote a spell).
export function guessKind(text: string): PasteKind {
  const score = { monster: 0, spell: 0, item: 0 };
  const lines = text.split("\n").map((line) => line.replace(/^[\s>*_#|-]+/, "").replace(/\*+/g, "").trim());
  for (const line of lines) {
    if (/^(armou?r class|hit points|challenge|saving throws|condition immunities|damage (?:resistances|immunities|vulnerabilities))\b/i.test(line)) score.monster += 2;
    if (/^(ac|hp)\s+\d/i.test(line) || /^cr\s+[\d/]+/i.test(line)) score.monster += 2;
    if (/^(str|dex|con|int|wis|cha)\b/i.test(line) || /\b\d{1,2}\s*\([+\-−–]\d+\)\s+\d{1,2}\s*\([+\-−–]\d+\)/.test(line)) score.monster += 1;
    if (/^(tiny|small|medium|large|huge|gargantuan)\b[^,]*,/i.test(line)) score.monster += 2;
    if (/^(legendary actions|reactions|actions)$/i.test(line)) score.monster += 1;
    if (/\bTHAC0\b|\bHD\s*\d|\bFort\s*[+-]\d/.test(line)) score.monster += 2;
    if (/^(casting time|components?|duration)\s*[:.]?/i.test(line)) score.spell += 2;
    if (/^range\s*[:.]/i.test(line)) score.spell += 1;
    if (/^\d(st|nd|rd|th)[- ]level\s+[a-z]+/i.test(line) || /^[a-z]+\s+cantrip\b/i.test(line) || /^level\s+\d\s+[a-z]+/i.test(line)) score.spell += 3;
    if (/^at higher levels\b/i.test(line)) score.spell += 2;
    if (/^(wondrous item|weapon|armou?r|ring|rod|staff|wand|potion|scroll|shield)\b[^,]*,\s*(common|uncommon|rare|very rare|legendary|artifact|rarity varies)/i.test(line)) score.item += 4;
    if (/\brequires attunement\b/i.test(line)) score.item += 2;
    if (/^(rarity|attunement)\s*:/i.test(line)) score.item += 2;
  }
  if (score.spell > score.monster && score.spell >= score.item) return "spell";
  if (score.item > score.monster && score.item > score.spell) return "item";
  return "monster";
}

const plain = (text: string) => text.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();

// A label line whose number could not be read is a line the author should
// look at, though the reader took it.
function failedLabel(text: string): boolean {
  const bare = plain(text);
  if (/^(armou?r class|ac)\b/i.test(bare)) return !/\d/.test(bare);
  if (/^(hit points|hp)\b/i.test(bare)) return !/\d/.test(bare);
  if (/^(challenge|cr)\b/i.test(bare)) return !/\d/.test(bare);
  if (/^speed\b/i.test(bare)) return !/\d+\s*(ft|feet)/i.test(bare);
  return false;
}

// What a line inside a creature's block may be: a label the reader takes, a
// list's title, the scores, a named trait or action (bold, as the text
// reader writes a run-in title), or the newer printing's lines it reads
// past. Anything else before the challenge is a line it took and did not
// understand ("Hit Dice 8", a garbled scan line): the author should look.
const READ_LABELS =
  /^(armou?r class|ac|hit points|hp|speed|saving throws|saves|skills|damage (vulnerabilities|resistances|immunities)|vulnerabilities|resistances|immunities|condition immunities|senses|languages|challenge|cr|proficiency bonus|initiative|gear)\b/i;
function understood(block: Block, typed: boolean): boolean {
  const bare = plain(block.text);
  if (READ_LABELS.test(bare)) return true;
  if (/^(actions|bonus actions|reactions|legendary actions|lair actions|regional effects|mythic actions)$/i.test(bare)) return true;
  if (/^(str|dex|con|int|wis|cha)\b/i.test(bare) || (bare.match(/\d{1,2}\s*\([+\-−–]?\s*\d+\s*\)/g) ?? []).length >= 3) return true;
  if (/^\*\*/.test(block.text.trim())) return true;
  if (typed && block.kind === "heading") return true;
  return false;
}

// Prose (a sentence of a few words) left beside a block is its
// description; a fragment left over ("8 (-1)", "XP 200") is a line the
// reader could not place.
const isProse = (text: string) => plain(text).split(/\s+/).length >= 6 && /[a-z]{3}/.test(plain(text));

type Found = { monster: PrintedMonster; blocks: Block[] } | null;

function readMonster(blocks: Block[]): { found: Found; system: BookSystem } {
  const system = detectSystem(blocks);
  // A block with its size and type line, as a book prints it.
  const printed = findStatBlocks(blocks)[0];
  if (printed && system !== "bx" && system !== "pathfinder") return { found: printed, system };
  // Another system's, converted the way the PDF import converts it.
  if (system === "bx" || system === "pathfinder") {
    const foreign = findForeignStatBlocks(blocks, system)[0];
    if (foreign) return { found: foreign, system };
    const head = blocks.find((block) => block.kind === "heading" || block.bold);
    if (head) {
      const rest = blocks.slice(blocks.indexOf(head) + 1);
      const monster = system === "bx" ? readBxLine(plain(head.text), rest.map((block) => plain(block.text)).join(" ")) : readPathfinder(plain(head.text), rest.map((block) => block.text));
      if (monster) return { found: { monster, blocks: [head, ...rest] }, system };
    }
  }
  if (printed) return { found: printed, system };
  // No size-and-type line: a name, then the labels.
  const start = blocks.findIndex((block) => block.kind === "heading" || block.bold);
  if (start >= 0 && blocks.slice(start + 1, start + 6).some((block) => /^\*?\*?(armou?r class|ac\b|hit points|hp\b)/i.test(block.text))) {
    const typed = Boolean(blocks[start + 1] && isTypeLine(blocks[start + 1].text));
    return { found: readStatBlock(blocks, start, { typed }), system: system === "unknown" ? "5e" : system };
  }
  return { found: null, system };
}

function linesOf(read: TextBlocks, used: Set<Block>, desc: Set<Block>, failed: Set<Block>): PasteLine[] {
  const state = new Map<number, LineState>();
  for (const index of read.decoration) state.set(index, "read");
  for (const block of read.blocks) {
    const lines = read.lines.get(block) ?? [];
    const value: LineState = failed.has(block) ? "unread" : desc.has(block) ? "desc" : used.has(block) ? "read" : isProse(block.text) ? "desc" : "unread";
    for (const line of lines) if (state.get(line) !== "unread") state.set(line, value);
  }
  return read.source
    .map((text, n) => ({ n: n + 1, text: text.replace(/\s+$/, ""), state: state.get(n) ?? "read" }))
    .filter((line) => line.text.trim());
}

export function readPaste(input: string, kind?: PasteKind): PasteRead {
  const text = input.slice(0, PASTE_MAX);
  const guessed = guessKind(text);
  const chosen = kind ?? guessed;
  const read = textToBlocks(text);
  const empty: PasteRead = { kind: chosen, guessed, name: "", lines: [], system: "5e", monster: null, spell: null, item: null };
  if (!read.blocks.length) return empty;

  if (chosen === "spell") {
    const spell = readSpellBlocks(read.blocks);
    return { ...empty, name: spell.name, spell: spell.value, lines: linesOf(read, spell.used, spell.desc, new Set()) };
  }
  if (chosen === "item") {
    const item = readItemBlocks(read.blocks);
    return { ...empty, name: item.name, item: item.value, lines: linesOf(read, item.used, item.desc, new Set()) };
  }
  const { found, system } = readMonster(read.blocks);
  if (!found) {
    const head = read.blocks.find((block) => block.kind === "heading" || block.bold);
    return { ...empty, system, name: head ? plain(head.text).slice(0, 80) : "", lines: linesOf(read, new Set(head ? [head] : []), new Set(), new Set()) };
  }
  const used = new Set(found.blocks);
  // A 5e block's lines before its challenge, each one a thing the reader
  // knows; another system's block is read whole by its own reader.
  const head = found.blocks[0];
  const typeBlock = found.blocks[1] && isTypeLine(found.blocks[1].text) ? found.blocks[1] : null;
  const challengeAt = found.blocks.findIndex((block) => /^(challenge|cr)\b/i.test(plain(block.text)));
  const strange = system === "bx" || system === "pathfinder" ? [] : found.blocks.slice(0, challengeAt < 0 ? found.blocks.length : challengeAt).filter((block) => block !== head && block !== typeBlock && !understood(block, true));
  const failed = new Set([...found.blocks.filter((block) => failedLabel(block.text)), ...strange]);
  // Prose around the block is what the creature is like.
  const desc = new Set(read.blocks.filter((block) => !used.has(block) && isProse(block.text)));
  const monster = { ...found.monster };
  const extra = [...desc].map((block) => plain(block.text)).join("\n\n");
  if (extra) monster.desc = [monster.desc, extra].filter(Boolean).join("\n\n").slice(0, 8_000);
  return { ...empty, system, name: monster.name, monster, lines: linesOf(read, used, desc, failed) };
}
