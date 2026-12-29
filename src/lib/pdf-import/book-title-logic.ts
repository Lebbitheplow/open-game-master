import type { Block } from "./layout-logic.ts";
import type { Reading } from "./reading.ts";
import { ABOUT, CONTENTS, fold } from "./title-words-logic.ts";

// What a book is called, and how its titles are written down. Pure.

const plain = (text: string) => text.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();

// A file's name without the kind it is ("Lost Mine.pdf", "notes.zip").
export const withoutExtension = (fileName: string) => fileName.replace(/\.(pdf|docx|md|markdown|mdown|txt|zip)$/i, "");

// A title printed in capitals ("8. PRESSURE PLATE") in the case a record
// is named in ("8. Pressure Plate"); anything already in mixed case is left.
const SMALL_WORDS = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "from", "in", "into", "of", "on", "or", "the", "to", "with"]);
export function titleCase(text: string): string {
  const letters = text.replace(/[^\p{L}]/gu, "");
  if (letters.length < 3 || letters !== letters.toUpperCase() || letters === letters.toLowerCase()) return text;
  return text
    .toLowerCase()
    .split(/(\s+)/)
    .map((word, index) => (index > 0 && SMALL_WORDS.has(word) ? word : word.replace(/^([("'\[]?)(\p{Ll})/u, (_, lead: string, first: string) => lead + first.toUpperCase())))
    .join("");
}

function readsAsWords(text: string): boolean {
  const words = text.split(/\s+/).filter(Boolean);
  return words.length > 0 && words.every((word) => word.length <= 14 && !/[\ufb00-\ufb06]|[a-z][A-Z]{2}/.test(word));
}

// The site or the program a title was saved from, and a draft's number.
const TRAILING = [/\s*[|\u2013\u2014-]\s*(?:gm ?binder|the homebrewery|homebrewery|google docs|notion|canva|dms? ?guild|drivethrurpg|itch\.io)\s*$/i, /\.(?:docx?|odt|rtf|pdf|indd|pptx?|pages|pub|md|html?)$/i, /[\s_-]+(?:hi[- ]?res|low[- ]?res|print(?:er)?[- ]friendly|web|digital|spreads|singles|final)$/i, /[\s_-]+(?:v|ver\.?|version)\s?\d+(?:[.-]\d+)*$/i];
// What a program calls a document nobody named.
const UNNAMED = /^(?:untitled|sans titre|ohne titel|sin t[ií]tulo|microsoft word|powerpoint|document|presentation|slide|layout|print|adobe|scan|page)\b[\s\d_-]*(?:presentation|document|\d+)?$/i;

const tidied = (text: string): string => {
  let out = plain(text).replace(/^microsoft (?:word|powerpoint) - /i, "");
  for (let round = 0; round < 2; round += 1) for (const pattern of TRAILING) out = out.replace(pattern, "").trim();
  return out;
};

// The headings of the first three pages, the biggest first.
function coverTitles(blocks: Block[]): Block[] {
  return blocks
    .filter((block) => block.page <= 3 && block.kind === "heading" && plain(block.text).length >= 3 && plain(block.text).length <= 80 && readsAsWords(plain(block.text)) && !/^(?:map|carte|mapa|karte|plan)(?!\p{L})/iu.test(plain(block.text)))
    .sort((a, b) => b.size - a.size || a.page - b.page || a.y - b.y);
}

// Whether the cover sets a heading as the book's title: on the first page,
// well above the size of its body.
function setAsTitle(block: Block, blocks: Block[]): boolean {
  const letters = new Map<number, number>();
  for (const each of blocks) if (each.kind !== "heading") letters.set(each.size, (letters.get(each.size) ?? 0) + each.text.length);
  const body = [...letters].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10;
  const words = fold(block.text);
  return block.page === 1 && (block.size >= body * 1.5 || (block === blocks[0] && block.size >= body * 1.18)) && (words.match(/\p{L}/gu) ?? []).length >= 5 && !ABOUT.test(words) && !CONTENTS.test(words);
}

// A file's name is often all in small letters; a title is not.
const named = (text: string) => (/\p{Lu}/u.test(text) ? text : text.replace(/(?<![\p{L}\p{N}'\u2019])\p{Ll}/gu, (letter) => letter.toUpperCase()));

const wordsOf = (text: string) => new Set(fold(text).split(" ").filter((word) => word.length > 3 && !/^(?:\d+|book|adventure|module|scan|download|untitled|final|print|version|hires|level|issue|volume|winter|spring|summer|autumn)$/.test(word)));

// The book's name: its own metadata, else the cover's title when it reads
// as words (a scanned cover's text layer can spell "TALES FROM
// THEYAWfflffGPORTAL"), else the file's name.
export function bookTitle(reading: Pick<Reading, "fileName" | "title">, blocks: Block[]): string {
  const fromFile = tidied(
    withoutExtension(reading.fileName)
      .replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")
      .replace(/[_-]+/g, " ")
      .replace(/\s+/g, " "),
  )
    .replace(/\s+v?\d+(\.\d+)+$/i, "")
    .trim();
  const covers = coverTitles(blocks);
  const meta = tidied(reading.title);
  if (meta && readsAsWords(meta) && !UNNAMED.test(meta)) {
    // Metadata cut short ("Trouble at") gives way to the cover's whole
    // title, and so does one with a publisher's code before it.
    const metaKey = fold(meta);
    const cover = covers.find((block) => fold(block.text).startsWith(`${metaKey} `) || (block.page === 1 && metaKey.endsWith(` ${fold(block.text)}`) && fold(block.text).split(" ").length >= 3));
    return titleCase(cover ? plain(cover.text) : named(meta));
  }
  // The heading that shares the most words with the file's name is the
  // book's; a series or a publisher may be set larger over it.
  const fileWords = wordsOf(fromFile);
  const shared = covers
    .map((block) => {
      const words = [...wordsOf(block.text)];
      const count = words.filter((word) => fileWords.has(word)).length;
      return { block, count, score: count - (words.length - count) * 0.1, enough: count >= 2 || count * 2 >= Math.min(words.length, fileWords.size) };
    })
    .filter((each) => each.count > 0 && each.enough)
    .sort((a, b) => b.score - a.score)[0];
  if (shared) return titleCase(plain(shared.block.text));
  // None does, but the book speaks of what the file is called: its name.
  if (fileWords.size >= 2) {
    const text = fold(blocks.slice(0, 400).map((block) => block.text).join(" "));
    if ([...fileWords].filter((word) => text.includes(word)).length >= 2) return named(fromFile);
  }
  const first = covers.find((block) => block.page <= 2);
  if (first && (fileWords.size === 0 || setAsTitle(first, blocks))) return titleCase(plain(first.text));
  return named(fromFile) || (first ? titleCase(plain(first.text)) : "") || "Imported adventure";
}
