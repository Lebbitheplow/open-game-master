// A translated print's styled blocks (srd-pdf.mjs) as the rulebook's
// markdown, in the forms the English book already uses and the reader parses
// (src/lib/rulebook/markdown.ts): `**Table- Caption**` over a table, `># Title`
// for a sidebar, `###### Acciones` inside a stat block, `***Name.***` for a
// trait's lead-in. The words are the print's own; only the marks are added.
import { kindOf, mainStyle, piecesOf } from "./srd-pdf.mjs";

export const squeeze = (text) => text.replace(/[\s\u00a0]+/g, " ").replace(/\u00ad/g, "").trim();

// What the prints' languages set differently, by the language's code.
//   hyphenated  every hyphen between two lowercase letters is a line break
//               that stayed in the text when the line was set again
//               («pun-tuaciones», «Kamp-frausch»), but in these words, which
//               are spelled with one;
//   stops       what a sentence can end on;
//   capitals    whether the language sets its nouns in capitals, so that a
//               paragraph carried over may go on in upper case;
//   abilities   a stat block's six score names, set over the scores.
const PRINTS = {
  es: {
    hyphenated: /^(?:histórico-fantásticos|amarillo-verdosa|yuan-tis?|humanoide-\p{L}+|systems-reference|Urb-luu)$/u,
    stops: /[.:;!?\u2026\u201d»)\]*|]$/,
    capitals: false,
    abilities: "FUE DES CON INT SAB CAR",
  },
  de: {
    hyphenated: /^(?:Fantasy-historische|Fantastisch-historische|blau-weißen|gelb-grünen|nicht-rechtschaffene|Flamme-schleudern|Yuan-ti|systems-reference|Urb-luu)$/u,
    // German closes a quote with „…“, the English opening mark.
    stops: /[.:;!?\u2026\u201c\u201d»)\]*|]$/,
    capitals: true,
    abilities: "STR GES KON INT WEI CHA",
  },
};
const printOf = (language) => {
  if (!PRINTS[language]) throw new Error(`no print in «${language}»`);
  return PRINTS[language];
};

const mend = (text, print) => text.replace(/\p{L}*\p{Ll}-\p{Ll}\p{L}*/gu, (word) => (print.hyphenated.test(word) ? word : word.replace("-", "")));

// A paragraph the print carries over a column or a page comes as two: the
// first stops in the middle of its sentence and the second goes on in lower
// case. Joined again.
function carriesOn(before, after, print) {
  if (before.split(" ").length < 8 || print.stops.test(before)) return false;
  if (/^\p{Ll}/u.test(after)) return true;
  return /^[\d(]/.test(after) && /[\p{Ll},]$/u.test(before);
}

// Where nouns are capitals, the second piece may go on in upper case («…mit
// einer» / «Lupe benötigst du…»). It is the same paragraph when nothing
// stands between the two pieces, the second is not indented (the print opens
// a new paragraph on a space) or led in in bold, it is set in the type the
// first ended in, and the first is not a field line («Wirkungsdauer: Bis der
// Zauber gebannt oder ausgelöst wird»), which ends with no stop.
function carriesOnInCapitals(before, after, print) {
  const text = squeeze(before.raw);
  if (text.split(" ").length < 8 || print.stops.test(text) || /^\s/.test(after.raw)) return false;
  const solid = (block) => (block.runs ?? []).filter((run) => run.text.trim());
  const [opens] = solid(before);
  const ends = solid(before).at(-1);
  const [goes] = solid(after);
  if (!opens || !ends || !goes || goes.bold || (opens.bold && !opens.italic)) return false;
  return goes.family === ends.family && goes.size === ends.size && goes.italic === ends.italic;
}

// A piece's words with its bold and italic runs marked. `plain` leaves the
// marks out (a heading, a table's header cell: the type is the heading's own).
export function inline(piece, print, plain = false) {
  const parts = [];
  for (const run of piece.runs ?? [{ text: piece.raw }]) {
    const last = parts[parts.length - 1];
    // Spaces and punctuation between two runs ride with the run before them,
    // so a mark never opens or closes on a space.
    if (last && !/[\p{L}\p{N}]/u.test(run.text)) {
      last.text += run.text;
      continue;
    }
    const bold = !plain && Boolean(run.bold);
    const italic = !plain && Boolean(run.italic);
    if (last && last.bold === bold && last.italic === italic) last.text += run.text;
    else parts.push({ text: run.text, bold, italic });
  }
  let out = "";
  for (const part of parts) {
    const text = part.text.replace(/[\s\u00a0]+/g, " ").replace(/\u00ad/g, "");
    const mark = part.bold && part.italic ? "***" : part.bold ? "**" : part.italic ? "*" : "";
    const lead = /^\s*/.exec(text)[0];
    const core = text.trim();
    const tail = core ? /\s*$/.exec(text)[0] : "";
    out += mark && core ? `${lead}${mark}${core}${mark}${tail}` : text;
  }
  return mend(squeeze(out), print);
}

const SCORES = /^(?:\d+ \([+\u2212\u2013-]\d+\) ?){6}$/;

function abilityTable(scores, print) {
  const cells = scores.match(/\d+ \([+\u2212\u2013-]\d+\)/g);
  return [`| ${print.abilities.split(" ").join(" | ")} |`, "|:---:|:---:|:---:|:---:|:---:|:---:|", `| ${cells.join(" | ")} |`].join("\n");
}

// A table the print breaks over a column or a page comes as two: the second
// part repeats the header row, or starts straight on a body row. Either way
// its rows go on under the first part's header.
function continues(first, second) {
  if (!first || first.rows[0].length !== second.rows[0].length) return 0;
  const header = (row) => row.map((cell) => squeeze(cell.raw)).join("|");
  if (header(first.rows[0]) === header(second.rows[0])) return 1;
  return second.rows[0].some((cell) => cell.header) && second.rows[0].every((cell, at) => cell.header === (at === 0 || first.rows[0].every((each) => each.header) === false)) ? 0 : second.rows[0].every((cell) => !cell.header) && first.rows[0].every((cell) => cell.header) ? 0.5 : 0;
}

// A word a header cell breaks over two lines with a hyphen («Übungs- /
// bonus») is one word again. Not before «und» or «oder», where the hyphen
// stands for a word's shared ending («Angriffs- und Schadenswürfe»). Such a
// cell is read from its words alone: its runs still hold the break, and a
// header cell's type is the header's own.
const BROKEN_IN_CELL = /(\p{Ll})-[^\S\n]*\n\s*(?!(?:und|oder)\b)(\p{Ll})/gu;
function brokenInCell(cell) {
  const raw = cell.header ? cell.raw.replace(BROKEN_IN_CELL, "$1$2") : cell.raw;
  return raw === cell.raw ? cell : { raw, header: true };
}

function table(block, print) {
  let rows = block.rows.map((row) => row.map((cell) => inline(brokenInCell(cell), print, cell.header).replace(/\|/g, "\\|")));
  const width = Math.max(...rows.map((row) => row.length));
  // A class table's header is two rows in print: the columns' names with one
  // cell spanning the spell levels («Espacios de conjuro por cada nivel de
  // conjuro»), then the levels under it. Drawn as one row, as the English
  // book has it: the names, then the levels.
  const levels = rows[1]?.filter(Boolean) ?? [];
  if (rows.length > 2 && /^\u2014.*\u2014$/.test(rows[0][rows[0].length - 1]) && rows[0].length - 1 + levels.length === width) {
    rows = [[...rows[0].slice(0, -1), ...levels.map((level) => level.replace(/\*/g, ""))], ...rows.slice(2)];
  } else if (rows.length > 2 && rows[0].length < width && rows[1].length === width && block.rows[1][0]?.header) {
    // The German print sets the other columns' names over both rows too
    // («Bekannte» / «Zaubertricks», «Übungs-» / «bonus»): each column's two
    // words are its name, and the spanning cell («Zauberplätze pro
    // Zaubergrad») gives way to the levels under it. The second row's cells
    // are not tagged as a header's, so their bold is dropped here, as a
    // header cell's is.
    const named = rows[0].length - 1;
    const plain = (cell) => cell.replace(/\*/g, "");
    const join = (top, under) => (top.endsWith("-") ? `${top}${under}` : [top, under].filter(Boolean).join(" "));
    rows = [[...rows[1].slice(0, named).map((under, at) => mend(join(plain(rows[0][at]), plain(under)), print)), ...rows[1].slice(named).map(plain)], ...rows.slice(2)];
  }
  const line = (row) => `| ${Array.from({ length: width }, (_, at) => row[at] ?? "").join(" | ")} |`;
  return [line(rows[0]), `|${"---|".repeat(width)}`, ...rows.slice(1).map(line)].join("\n");
}

// A list item's bullet is the list's to draw. Where the print sets it in the
// bold of the item's first words, the bold stays.
const BULLET = /^(\*{1,3})?[\u2022\u00b7\u25aa\u25e6\uf0b7]\s*/;

function list(block, print) {
  return block.items
    .map((item) => inline(item, print).replace(BULLET, (_, marks) => marks ?? ""))
    .filter(Boolean)
    .map((text) => (/^\d+\.\s/.test(text) ? text : `- ${text}`))
    .join("\n");
}

// A sidebar's own type: Calibri at the smaller size, where the page around
// it is Cambria, or Calibri a size larger in a stat block.
function inSidebar(block) {
  const piece = piecesOf(block)[0];
  const style = piece && mainStyle(piece);
  return Boolean(style) && /Calibri/.test(style.family) && style.size === 14;
}

// The blocks of one page as chunks: `{ heading, kind, text }` for a heading
// (its level is the binder's to give) and `{ md }` for everything else.
// `language` names the print's language («es», «de»).
export function chunksOf(blocks, language) {
  const print = printOf(language);
  const chunks = [];
  const nextSolid = (from) => {
    let at = from;
    while (at < blocks.length && kindOf(blocks[at]) === "blank") at += 1;
    return at;
  };
  for (let at = 0; at < blocks.length; at += 1) {
    const block = blocks[at];
    const kind = kindOf(block);
    if (kind === "blank") continue;
    if (kind === "table") {
      // Parts of one table are joined before it is drawn.
      const whole = { rows: [...block.rows] };
      for (let next = nextSolid(at + 1); next < blocks.length && kindOf(blocks[next]) === "table"; next = nextSolid(at + 1)) {
        const how = continues(whole, blocks[next]);
        if (!how) break;
        whole.rows.push(...blocks[next].rows.slice(how === 1 ? 1 : 0));
        at = next;
      }
      chunks.push({ md: table(whole, print) });
    } else if (kind === "list") {
      const md = list(block, print);
      if (md) chunks.push({ md });
    } else if (kind === "SB") {
      const inner = [];
      let end = at + 1;
      for (let next = nextSolid(end); next < blocks.length && ["p", "list", "table"].includes(kindOf(blocks[next])) && inSidebar(blocks[next]); next = nextSolid(end)) {
        inner.push(blocks[next]);
        end = next + 1;
      }
      const body = chunksOf(inner, language).map((chunk) => chunk.md.split("\n").map((line) => `>${line}`).join("\n"));
      chunks.push({ md: [`># ${squeeze(block.raw)}`, ...body].join("\n>\n") });
      at = end - 1;
    } else if (kind === "CAP") {
      const next = nextSolid(at + 1);
      const captions = next < blocks.length && kindOf(blocks[next]) === "table";
      chunks.push({ md: captions ? `**Table- ${squeeze(block.raw)}**` : `**${squeeze(block.raw)}**` });
    } else if (kind === "p") {
      const text = squeeze(block.raw);
      const next = nextSolid(at + 1);
      if (text === print.abilities && next < blocks.length && SCORES.test(squeeze(blocks[next].raw ?? ""))) {
        chunks.push({ md: abilityTable(squeeze(blocks[next].raw), print) });
        at = next;
        continue;
      }
      const md = inline(block, print);
      const last = chunks[chunks.length - 1];
      const joins = md && last?.prose && (carriesOn(last.md, md, print) || (print.capitals && last.at === at - 1 && carriesOnInCapitals(last.block, block, print)));
      if (joins) Object.assign(last, { md: `${last.md} ${md}`, block, at });
      else if (md) chunks.push({ md, prose: true, block, at });
    } else {
      chunks.push({ heading: true, kind, text: mend(squeeze(block.raw), print) });
    }
  }
  return chunks;
}

// The levels the print's own hierarchy gives a page's headings when the
// English page does not have the same count to borrow from.
const OWN_LEVEL = { T0: 1, T1: 1, T2: 2, T3: 3, T3m: 4, SUB: 6 };

// The page's markdown. `levels` are the English page's heading levels in
// order: the two prints set the same headings in the same order on almost
// every page, so each translated heading takes the level the reader already
// draws its English twin at; where they do not, `own` says the levels.
// Returns the markdown and whether the levels were borrowed.
export function render(chunks, levels, own = OWN_LEVEL) {
  const headings = chunks.filter((chunk) => chunk.heading);
  const borrowed = headings.length === levels.length;
  let nth = 0;
  const parts = chunks.map((chunk) => {
    if (!chunk.heading) return chunk.md;
    const level = borrowed ? levels[nth] : (own[chunk.kind] ?? OWN_LEVEL[chunk.kind]);
    nth += 1;
    return `${"#".repeat(level)} ${chunk.text}`;
  });
  return { md: parts.join("\n\n").replace(/\n{3,}/g, "\n\n").trim(), borrowed, headings: headings.length };
}

// An English page's heading levels, sidebars' own titles left out.
export function headingLevels(md) {
  return [...md.matchAll(/^(#{1,6}) /gm)].map((match) => match[1].length);
}
