import type { Block } from "../pdf-import/layout-logic.ts";

// Text that did not come from a PDF's layout, read into the same blocks the
// PDF reader makes (src/lib/pdf-import/layout-logic.ts), so the readers
// built for books (stat blocks, roll tables, keyed areas, chapters) read it
// unchanged. Three kinds of text arrive here:
//
//   - text copied out of a PDF or a web page: one line per printed line, a
//     stat block's labels and run-in titles with no bold left, sentences
//     broken mid-way by the column;
//   - Markdown, from a notes app or a forum: # headings, **bold**, tables,
//     lists, > quotes;
//   - Homebrewery-style stat blocks: Markdown with every line quoted, ___
//     rules between parts, ***Name.*** traits and a table of scores.
//
// Bold comes back as **...** (what the layout writes and the stat block
// reader looks for), headings as heading blocks, quotes as boxed text (a
// book's read-aloud box), tables as table blocks with their cells. Every
// block remembers the source lines it was read from, so a reader can say
// which lines it used and which it could not read. Pure.

export type TextBlocks = {
  blocks: Block[];
  // The source lines (0-based) each block holds.
  lines: Map<Block, number[]>;
  // The source split into lines, as the line numbers count them.
  source: string[];
  // Lines that are only decoration (a ___ rule, a Homebrewery frame
  // marker, an image): read, with nothing in them to keep.
  decoration: Set<number>;
};

export type TextBlockOptions = {
  // The page number every block carries (a file's number in a notes
  // archive), 1 by default.
  page?: number;
  // The first line, when it is short, is a title (a pasted stat block's
  // name, a note's own title). On by default.
  firstLineTitle?: boolean;
};

// The most lines read from one text: a long adventure as Markdown is a few
// thousand; past this the rest is one paragraph rather than more work.
export const MAX_TEXT_LINES = 60_000;

const STAT_LABELS =
  /^(Armor Class|Armour Class|AC|Hit Points|HP|Speed|Saving Throws|Saves|Skills|Damage Vulnerabilities|Damage Resistances|Damage Immunities|Vulnerabilities|Resistances|Immunities|Condition Immunities|Senses|Languages|Challenge|CR|Proficiency Bonus|Initiative|Gear|Hit Dice)\b/;
const SPELL_LABELS = /^(Casting Time|Range|Components?|Duration|Classes|School|Target|Area|Attack\/Save|Damage\/Effect|At Higher Levels|Using a Higher-Level Spell Slot|Level)\b\s*[:.]?/;
const ITEM_LABELS = /^(Cost|Weight|Price|Rarity|Type|Attunement|Charges|Properties)\s*:/;
const LIST_TITLES = /^(Actions|Bonus Actions|Reactions|Legendary Actions|Lair Actions|Regional Effects|Mythic Actions|Traits|Villain Actions)$/i;
const ABILITY_LINE = /^(STR|DEX|CON|INT|WIS|CHA)\b|^(Str|Dex|Con|Int|Wis|Cha)\s+\d/;
const SCORE_VALUE = /^\d{1,2}\s*\(\s*[+\-−–]?\s*\d+\s*\)/;
const SIZE_LINE = /^(Tiny|Small|Medium|Large|Huge|Gargantuan)\b[^,]*,/i;
const ITEM_TYPE_LINE = /^(Wondrous item|Weapon|Armou?r|Ring|Rod|Staff|Wand|Potion|Scroll|Shield|Ammunition)\b[^,]*,\s*(common|uncommon|rare|very rare|legendary|artifact|rarity varies)/i;
const SPELL_LEVEL_LINE = /^(\d)(st|nd|rd|th)[- ]level\b|^[A-Za-z]+ cantrip\b|^Cantrip\b|^Level \d\b/i;
// "Nimble Escape. The goblin...", "Fire Breath (Recharge 5-6). The...",
// "Scimitar: Melee Weapon Attack": a trait's or an action's name run in at
// the start of its paragraph, which a PDF prints bold and a copy loses.
// Every word capitalised but the small ones, as names are printed: a
// sentence broken at the column ("Constitution saving throw. On a failed
// save") is not a title.
const RUN_IN = /^([A-Z][A-Za-z'’-]*(?:\s+(?:[A-Z][A-Za-z'’-]*|of|and|the|in|on|with|or|to|a|an|\d+(?:\/\w+)?|\([^)]{1,40}\))){0,7})\s*([.:])\s+(?=[A-Z(“"0-9+])/;
// What an attack's own sentence opens with, never a title.
const NOT_TITLES = /^(Hit|Miss|Melee|Ranged|Melee or Ranged|Trigger|Response|Failure|Success|Failure or Success|First Failed Save|Second Failed Save|Note|DC|Each|If|On|The|This|When|While|As|At|In|It|Its|A|An)\b/;
const runIn = (text: string) => {
  const match = RUN_IN.exec(text);
  return match && !NOT_TITLES.test(match[1]) ? match : null;
};

// Labels a flattened line prints one after another ("Armor Class 15 Hit
// Points 7 (2d6) Speed 30 ft."), split back into their own lines.
const SPLIT_LABELS = ["Armor Class", "Hit Points", "Speed", "Saving Throws", "Skills", "Damage Vulnerabilities", "Damage Resistances", "Damage Immunities", "Condition Immunities", "Senses", "Languages", "Challenge", "Proficiency Bonus", "STR"];
const SPLIT_AT = new RegExp(`\\s+(?=(?:${SPLIT_LABELS.join("|")})\\b(?!\\s*[a-z]))`, "g");

const DECORATION = /^\s*(?:_{3,}|-{3,}|\*{3,}|={3,}|\{\{.*|\}\}|:|\\page|\\column|\\pagebreakNum|<\/?div[^>]*>|!\[[^\]]*\]\([^)]*\)|!\[\[[^\]]*\]\])\s*$/i;

function normalize(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, "    ")
    .replace(/[\u00a0\u2007\u202f]/g, " ")
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .replace(/\ufb01/g, "fi")
    .replace(/\ufb02/g, "fl")
    .replace(/\ufb00/g, "ff")
    .replace(/\ufb03/g, "ffi")
    .replace(/\ufb04/g, "ffl");
}

// Markdown's inline marks, down to what the layout writes: bold as **...**,
// everything else as plain words.
export function inlineText(text: string): string {
  return (
    text
      // Obsidian links and embeds: [[Page|shown]], [[Page]].
      .replace(/!\[\[[^\]]*\]\]/g, "")
      .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
      .replace(/\[\[([^\]]+)\]\]/g, "$1")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<[^>]{1,80}>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/~~([^~]+)~~/g, "$1")
      // ***Name.*** (Homebrewery's traits) and __bold__ are bold.
      .replace(/\*{3}([^*]+?)\*{3}/g, "**$1**")
      .replace(/(^|[^\w])__([^_]+?)__(?=[^\w]|$)/g, "$1**$2**")
      // Single * or _ emphasis is only emphasis.
      .replace(/(?<!\*)\*(?!\*)([^*\n]+?)(?<!\*)\*(?!\*)/g, "$1")
      .replace(/(^|[^\w])_([^_\n]+?)_(?=[^\w]|$)/g, "$1$2")
      // A bold run with nothing in it, left where a mark was split.
      .replace(/\*\*\s*\*\*/g, "")
      .replace(/\s+/g, " ")
      .trim()
  );
}

const plain = (text: string) => text.replace(/\*\*/g, "").trim();

function tableCells(line: string): string[] | null {
  const trimmed = line.trim();
  if (!/^\|.*\|$/.test(trimmed) && !(trimmed.includes("|") && trimmed.split("|").length >= 3)) return null;
  const inner = trimmed.replace(/^\|/, "").replace(/\|$/, "");
  return inner.split("|").map((cell) => inlineText(cell).replace(/\*\*/g, "").trim());
}

const isTableRule = (cells: string[]) => cells.length > 0 && cells.every((cell) => /^:?-{2,}:?$/.test(cell.replace(/\s+/g, "")));

// A line that opens a block of its own in text with no blank lines or bold
// to say so: a label, a list's title, the scores, a type line, a run-in
// title.
function opensBlock(text: string): boolean {
  const bare = plain(text);
  return (
    /^\*\*/.test(text) ||
    STAT_LABELS.test(bare) ||
    SPELL_LABELS.test(bare) ||
    ITEM_LABELS.test(bare) ||
    LIST_TITLES.test(bare) ||
    ABILITY_LINE.test(bare) ||
    SCORE_VALUE.test(bare) ||
    SIZE_LINE.test(bare) ||
    ITEM_TYPE_LINE.test(bare) ||
    SPELL_LEVEL_LINE.test(bare) ||
    runIn(bare) !== null
  );
}

const isAbilityText = (text: string) => ABILITY_LINE.test(plain(text)) || SCORE_VALUE.test(plain(text));
const scoreCount = (text: string) => [...text.matchAll(/\d{1,2}\s*\(\s*[+\-−–]?\s*\d+\s*\)/g)].length + [...text.matchAll(/\b(?:Str|Dex|Con|Int|Wis|Cha)\s+\d{1,2}\s+[+\-−–]\d+/gi)].length;

// A run-in title written bold, as a PDF prints it: "**Nimble Escape.** The".
function boldRunIn(text: string): string {
  if (/^\*\*/.test(text)) return text;
  const bare = plain(text);
  if (STAT_LABELS.test(bare) || SPELL_LABELS.test(bare) || ITEM_LABELS.test(bare)) return text;
  const match = runIn(text);
  if (!match || match[1].length > 60) return text;
  // A label-like word with a colon starts a sentence in prose ("Note: the
  // door..."); only a name of a few words is a title.
  if (match[2] === ":" && match[1].split(/\s+/).length > 5) return text;
  return `**${match[1]}.** ${text.slice(match[0].length)}`;
}

// A short line on its own that reads as a title: capitals, or a few
// capitalised words with no sentence's end.
function titleLike(text: string): boolean {
  const bare = plain(text);
  if (!bare || bare.length > 80 || /[.,;:!?]$/.test(bare)) return false;
  if (opensBlock(text) && !LIST_TITLES.test(bare)) return false;
  const words = bare.split(/\s+/);
  if (words.length > 10) return false;
  const letters = bare.replace(/[^A-Za-z]/g, "");
  if (letters.length >= 3 && letters === letters.toUpperCase()) return true;
  const capitalised = words.filter((word) => /^[A-Z0-9("'’]/.test(word) || /^(of|the|a|an|and|in|on|at|to|for|from|with|by)$/.test(word));
  return capitalised.length === words.length;
}

type Draft = { kind: Block["kind"]; level: number; text: string; rows?: string[][]; bold: boolean; lines: number[]; box?: number; ability?: boolean; single?: boolean };

// Lines that are whole on one line: a type line, a spell's or an item's
// label. The line after one opens a block of its own unless it plainly
// goes on with it ("(a sprig of mistletoe and a / pinch of salt)").
const singleLine = (text: string) => {
  const bare = plain(text);
  return SIZE_LINE.test(bare) || ITEM_TYPE_LINE.test(bare) || SPELL_LEVEL_LINE.test(bare) || SPELL_LABELS.test(bare) || ITEM_LABELS.test(bare);
};

export function textToBlocks(input: string, options: TextBlockOptions = {}): TextBlocks {
  const page = options.page ?? 1;
  const source = normalize(input).split("\n");
  const lines = source.slice(0, MAX_TEXT_LINES);
  const drafts: Draft[] = [];
  const decoration = new Set<number>();
  let current: Draft | null = null;
  let boxCount = 0;
  let inQuote = false;
  let sawFirst = false;
  // Markdown says where paragraphs end; copied text does not, so a line
  // there joins the one above unless it opens a block.
  const markdown = lines.some((line) => /^\s*(#{1,6}\s|>|\*\*|[-*+]\s|\|)/.test(line));
  let table: Draft | null = null;

  const close = () => {
    current = null;
    table = null;
  };
  const open = (draft: Draft) => {
    drafts.push(draft);
    current = draft;
  };

  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index];
    const quoted = /^\s*>/.test(raw);
    const unquoted = raw.replace(/^\s*(?:>\s?)+/, "");
    if (quoted && !inQuote) boxCount += 1;
    if (!quoted && inQuote && unquoted.trim()) close();
    inQuote = quoted;
    const trimmed = unquoted.trim();
    if (!trimmed) {
      close();
      continue;
    }
    // A setext heading: "Title" over "=====" or "-----".
    const above = drafts[drafts.length - 1];
    if (/^(=+|-+)$/.test(trimmed) && above && above.lines.length === 1 && above.lines[0] === index - 1 && !above.rows && (above.kind === "heading" || titleLike(above.text))) {
      const draft = above;
      draft.kind = "heading";
      draft.level = trimmed.startsWith("=") ? 1 : 2;
      draft.bold = true;
      draft.lines.push(index);
      close();
      continue;
    }
    if (DECORATION.test(trimmed)) {
      decoration.add(index);
      close();
      continue;
    }
    // Tables, cell by cell; the rule under a header row is decoration.
    const cells = tableCells(trimmed);
    if (cells && cells.length >= 2) {
      if (isTableRule(cells)) {
        decoration.add(index);
        continue;
      }
      if (!table) {
        table = { kind: "table", level: 0, text: "", rows: [], bold: false, lines: [] };
        drafts.push(table);
        current = null;
      }
      const into = table as Draft;
      into.rows!.push(cells);
      into.lines.push(index);
      continue;
    }
    table = null;
    const heading = /^(#{1,6})\s+(.*?)\s*#*$/.exec(trimmed);
    if (heading) {
      const text = inlineText(heading[2]);
      close();
      if (!text) {
        decoration.add(index);
        continue;
      }
      // A stat block's list titles are part of it, not chapters.
      if (LIST_TITLES.test(plain(text))) open({ kind: quoted ? "boxed" : "text", level: 0, text: plain(text), bold: true, lines: [index], ...(quoted ? { box: boxCount } : {}) });
      else open({ kind: "heading", level: Math.min(4, heading[1].length), text: plain(text), bold: true, lines: [index] });
      close();
      sawFirst = true;
      continue;
    }
    // A list item. A numbered one only in Markdown: in copied text "2)
    // slashing damage" is the end of a line the column broke.
    const bullet = (/^\s*[-*+]\s+/.test(unquoted) || (markdown && /^\s*\d+\.\s+/.test(unquoted))) && !/^\s*\*\*/.test(unquoted);
    const body = inlineText(bullet ? unquoted.replace(/^\s*(?:[-*+])\s+/, "") : trimmed);
    if (!body) {
      decoration.add(index);
      continue;
    }
    // One printed line holding several labels is several lines.
    const pieces = STAT_LABELS.test(plain(body)) ? body.split(SPLIT_AT).filter(Boolean) : [body];
    for (const piece of pieces) {
      const bare = plain(piece);
      // The first line of the text, short and on its own, is its title.
      if (!sawFirst && options.firstLineTitle !== false) {
        sawFirst = true;
        if (bare.length <= 80 && !/[.;!?]$/.test(bare) && !opensBlock(piece.replace(/^\*\*(.+)\*\*$/, "$1"))) {
          close();
          open({ kind: "heading", level: 2, text: bare, bold: true, lines: [index], ...(quoted ? { box: boxCount } : {}) });
          close();
          continue;
        }
      }
      sawFirst = true;
      const now = current as Draft | null;
      // The scores, however the copy broke them: one block until all six.
      if (isAbilityText(piece)) {
        if (now?.ability && scoreCount(now.text) < 6) {
          now.text = `${now.text} ${bare}`;
          if (!now.lines.includes(index)) now.lines.push(index);
          continue;
        }
        close();
        open({ kind: quoted ? "boxed" : "text", level: 0, text: bare, bold: false, lines: [index], ability: true, ...(quoted ? { box: boxCount } : {}) });
        continue;
      }
      const titled = !markdown && titleLike(piece) && (index + 1 >= lines.length || !lines[index + 1].trim()) && (!now || !now.text);
      const starts = !now || bullet || opensBlock(piece) || now.ability || now.kind === "heading" || (!markdown && titled) || (now.single === true && !/^[a-z(0-9]/.test(bare));
      if (starts) {
        close();
        if (titled && !opensBlock(piece)) {
          open({ kind: "heading", level: 3, text: bare, bold: true, lines: [index] });
          close();
          continue;
        }
        const text = markdown ? piece : boldRunIn(piece);
        open({ kind: quoted ? "boxed" : "text", level: 0, text, bold: /^\*\*[^*]+\*\*$/.test(text), lines: [index], ...(quoted ? { box: boxCount } : {}), ...(singleLine(text) ? { single: true } : {}) });
        continue;
      }
      // The line goes on with the one above: a word broken at the column's
      // edge is joined whole.
      now.text = /[a-z]-$/.test(now.text) && /^[a-z]/.test(piece) ? `${now.text.slice(0, -1)}${piece}` : `${now.text} ${piece}`;
      now.bold = false;
      if (!now.lines.includes(index)) now.lines.push(index);
    }
  }
  // Past the line cap, the rest is one paragraph.
  if (source.length > lines.length) {
    drafts.push({ kind: "text", level: 0, text: source.slice(lines.length).join(" ").replace(/\s+/g, " ").slice(0, 20_000), bold: false, lines: [lines.length] });
  }

  const blocks: Block[] = [];
  const map = new Map<Block, number[]>();
  drafts.forEach((draft, at) => {
    const text = draft.rows ? draft.rows.map((row) => row.join(" | ")).join("\n") : draft.text;
    const block: Block = {
      page,
      kind: draft.kind,
      level: draft.kind === "heading" ? draft.level : 0,
      text,
      ...(draft.rows ? { rows: draft.rows } : {}),
      ...(draft.box !== undefined ? { box: draft.box } : {}),
      size: draft.kind === "heading" ? 22 - draft.level * 3 : 10,
      bold: draft.bold,
      italic: false,
      x: 0,
      y: at * 14,
      w: 500,
      h: 12,
    };
    blocks.push(block);
    map.set(block, draft.lines);
  });
  return { blocks, lines: map, source, decoration };
}
