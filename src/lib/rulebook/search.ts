// Searching the rulebook. Every page is cut at its headings into passages
// (the same cut markdown.ts makes, so a hit's anchor is one the reader drew),
// and a query matches a passage when every word in it appears in the page
// title, the passage heading or the passage text. The last word may be half
// typed. Titles and headings outrank body text, so "grapple" lands on
// Grappling in Combat before the monsters that grapple.
//
// Words are compared by Snowball's stem and stop list for the book's own
// language (src/lib/language): the index is built for one book (the English
// SRD, or the French Document de Référence du Système 5.1) and carries that
// language, so a French book's passages stem as French and a query against it
// stems as French too. Each hit carries the page's words that matched, which
// the reader marks as written: the browser never stems anything.
import { blockText, parseBook, stripInline, type BookBlock } from "./markdown";
import type { RulebookKind, RulebookPage, SearchHit } from "./types";
import { stemmerWords, stemWord, stopWordsFor } from "../language/language";
import type { TableLanguage } from "../schemas/game-settings-options.ts";
import { compareNames, splitWords, textKey, words as textWords } from "../language/text-logic";

export function stem(word: string, language: TableLanguage = "english"): string {
  return stemWord(word, language);
}

export function words(text: string, language: TableLanguage = "english"): string[] {
  return stemmerWords(text, language);
}

// The query as the stems it will be matched by, stop words dropped unless
// they are all there is.
export function queryTerms(query: string, language: TableLanguage = "english"): string[] {
  const all = words(query, language);
  const stop = stopWordsFor(language);
  const kept = all.filter((word) => !stop.has(word));
  return [...new Set((kept.length ? kept : all).map((word) => stem(word, language)))];
}

type Passage = {
  page: RulebookPage;
  heading?: string;
  at?: string;
  text: string;
  lower: string;
  counts: Map<string, number>;
  headingStems: Set<string>;
};

type PageEntry = {
  page: RulebookPage;
  // Every word on the page, as written (lower case), with its stem: what a
  // hit hands the reader to mark.
  wordStems: Map<string, string>;
  titleStems: Set<string>;
  titleLower: string;
  passages: Passage[];
};

export type RulebookIndex = {
  pages: PageEntry[];
  chapters: Map<string, { numeral: string; title: string }>;
  // The book's own language: the stems this index and its queries compare by.
  language: TableLanguage;
};

function countStems(text: string, language: TableLanguage): Map<string, number> {
  const counts = new Map<string, number>();
  for (const word of words(text, language)) {
    const key = stem(word, language);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function passage(page: RulebookPage, heading: string | undefined, at: string | undefined, parts: string[], language: TableLanguage): Passage {
  const text = parts.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  return {
    page,
    heading,
    at,
    text,
    lower: textKey(text),
    counts: countStems(`${heading ?? ""} ${text}`, language),
    headingStems: new Set(words(heading ?? "", language).map((word) => stem(word, language))),
  };
}

// A page's passages: its opening text, then one per heading (and one per
// titled sidebar, which is where the SRD keeps rules like Combat Step by Step).
function passagesOf(page: RulebookPage, blocks: BookBlock[], language: TableLanguage): Passage[] {
  const out: Passage[] = [];
  let heading: string | undefined;
  let at: string | undefined;
  let parts: string[] = [];
  const close = () => {
    if (heading || parts.length) out.push(passage(page, heading, at, parts, language));
  };
  for (const block of blocks) {
    if (block.kind === "heading") {
      close();
      heading = stripInline(block.text);
      at = block.anchor;
      parts = [];
      continue;
    }
    if (block.kind === "sidebar" && block.title && block.anchor) {
      out.push(passage(page, stripInline(block.title), block.anchor, block.blocks.map(blockText), language));
      continue;
    }
    parts.push(blockText(block));
  }
  close();
  return out;
}

function indexPage(page: RulebookPage, language: TableLanguage) {
  const passages = passagesOf(page, parseBook(page.md), language);
  const wordStems = new Map<string, string>();
  for (const text of [page.title, ...passages.flatMap((item) => [item.heading ?? "", item.text])]) {
    for (const word of words(text, language)) {
      if (!wordStems.has(word)) wordStems.set(word, stem(word, language));
    }
  }
  return {
    page,
    wordStems,
    titleStems: new Set(words(page.title, language).map((word) => stem(word, language))),
    titleLower: textKey(page.title),
    passages,
  };
}

function chapterMap(chapters: Array<{ id: string; numeral: string; title: string }>) {
  return new Map(chapters.map((chapter) => [chapter.id, { numeral: chapter.numeral, title: chapter.title }]));
}

export function buildIndex(
  pages: RulebookPage[],
  chapters: Array<{ id: string; numeral: string; title: string }>,
  language: TableLanguage = "english",
): RulebookIndex {
  return { pages: pages.map((page) => indexPage(page, language)), chapters: chapterMap(chapters), language };
}

// The same index, built a slice of pages at a time with the event loop
// handed back between slices. Parsing every page of the book takes about a
// third of a second; done in one go, the first search after a start held
// every other request and live stream on the server for all of it.
export async function buildIndexInSlices(
  pages: RulebookPage[],
  chapters: Array<{ id: string; numeral: string; title: string }>,
  slice = 24,
  language: TableLanguage = "english",
): Promise<RulebookIndex> {
  const indexed: RulebookIndex["pages"] = [];
  for (let start = 0; start < pages.length; start += slice) {
    for (const page of pages.slice(start, start + slice)) indexed.push(indexPage(page, language));
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  return { pages: indexed, chapters: chapterMap(chapters), language };
}

// Rules text outranks an entry that merely mentions a word, all else equal.
const KIND_WEIGHT: Record<RulebookKind, number> = { rules: 14, class: 8, race: 8, spell: 4, item: 2, monster: 0 };

function hasTerm(stems: Map<string, number> | Set<string>, term: string, prefix: boolean): boolean {
  if (stems.has(term)) return true;
  if (!prefix || term.length < 2) return false;
  for (const key of stems.keys()) if (key.startsWith(term)) return true;
  return false;
}

function countTerm(counts: Map<string, number>, term: string, prefix: boolean): number {
  const exact = counts.get(term) ?? 0;
  if (exact || !prefix) return exact;
  let total = 0;
  for (const [key, count] of counts) if (key.startsWith(term)) total += count;
  return total;
}

// About 200 characters around the first matching word, cut at word edges.
export function snippetFor(text: string, terms: string[], width = 200, language: TableLanguage = "english"): string {
  let first = -1;
  let at = 0;
  for (const [index, part] of splitWords(text).entries()) {
    const keys = index % 2 ? [part, ...textKey(part).split(" ")].map((word) => stem(word, language)) : [];
    if (keys.some((key) => terms.some((term) => key === term || key.startsWith(term)))) {
      first = at;
      break;
    }
    at += part.length;
  }
  if (text.length <= width) return text;
  if (first < 0) first = 0;
  let start = Math.max(0, first - Math.floor(width / 3));
  if (start > 0) {
    const space = text.indexOf(" ", start);
    start = space === -1 ? start : space + 1;
  }
  let end = Math.min(text.length, start + width);
  if (end < text.length) {
    const space = text.lastIndexOf(" ", end);
    end = space > start ? space : end;
  }
  return `${start > 0 ? "… " : ""}${text.slice(start, end).trim()}${end < text.length ? " …" : ""}`;
}

export function searchRulebook(index: RulebookIndex, query: string, limit = 40): SearchHit[] {
  const terms = queryTerms(query, index.language);
  if (!terms.length) return [];
  const phrase = textKey(query);
  // The last word may still be being typed.
  const typed = textWords([...query.trim()].at(-1) ?? "").length > 0;
  const isPrefix = (position: number) => typed && position === terms.length - 1;
  const matching = (key: string) =>
    terms.some((term, position) => key === term || (isPrefix(position) && term.length >= 2 && key.startsWith(term)));
  // A passage that matched, with what its hit is made from. The snippet and
  // the page's marked words are worked out only for the hits that are
  // returned: a common word matches hundreds of passages, forty are shown,
  // and cutting a snippet stems the passage word by word.
  type Found = { entry: PageEntry; item: Passage; score: number; pageWords: () => string[] };
  const found: Found[] = [];

  for (const entry of index.pages) {
    const { page } = entry;
    const pageFound: Found[] = [];
    let marked: string[] | null = null;
    const pageWords = () => (marked ??= [...entry.wordStems].filter(([, key]) => matching(key)).map(([word]) => textKey(word)));
    const titleAll = terms.every((term, position) => hasTerm(entry.titleStems, term, isPrefix(position)));
    entry.passages.forEach((item, passageIndex) => {
      const matches = terms.every(
        (term, position) =>
          hasTerm(entry.titleStems, term, isPrefix(position)) || hasTerm(item.counts, term, isPrefix(position)),
      );
      if (!matches) return;
      let score = KIND_WEIGHT[page.kind];
      const opening = passageIndex === 0 && !item.heading;
      if (opening || (passageIndex === 0 && titleAll)) {
        if (entry.titleLower === phrase) score += 1000;
        else if (titleAll) score += 220;
      }
      terms.forEach((term, position) => {
        if (hasTerm(entry.titleStems, term, isPrefix(position))) score += opening ? 40 : 6;
        if (hasTerm(item.headingStems, term, isPrefix(position))) score += 30;
        score += Math.min(countTerm(item.counts, term, isPrefix(position)), 6) * 2;
      });
      const headingLower = item.heading ? textKey(item.heading) : undefined;
      if (headingLower === phrase) score += 600;
      else if (item.heading && terms.every((term, position) => hasTerm(item.headingStems, term, isPrefix(position)))) score += 160;
      if (phrase.length > 3 && item.lower.includes(phrase)) score += 40;
      pageFound.push({ entry, item, score, pageWords });
    });
    pageFound.sort((a, b) => b.score - a.score);
    found.push(...pageFound.slice(0, 3));
  }
  found.sort((a, b) => b.score - a.score || compareNames(a.entry.page.title, b.entry.page.title));
  return found.slice(0, limit).map(({ entry, item, score, pageWords }) => {
    const chapter = index.chapters.get(entry.page.chapter);
    return {
      page: entry.page.id,
      title: entry.page.title,
      kind: entry.page.kind,
      chapter: chapter?.title ?? "",
      numeral: chapter?.numeral ?? "",
      heading: item.heading,
      at: item.at,
      snippet: snippetFor(item.text, terms, undefined, index.language),
      words: pageWords(),
      score,
    };
  });
}
