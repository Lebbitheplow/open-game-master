// The rulebook on the server: the SRD 5.1 pages (srd-5.1.json, built by
// scripts/import-srd-rulebook.mjs) and, for a request that reads French,
// Spanish or German, the same book as the official print in that language
// (srd-5.1-fr.json, built by scripts/import-srd-rulebook-fr.mjs from
// SRD_CC_v5.1_FR.pdf; srd-5.1-es.json and srd-5.1-de.json, built by
// scripts/import-srd-rulebook-es.mjs and import-srd-rulebook-de.mjs from
// SRD_CC_v5.1_ES.pdf and SRD_CC_v5.1_DE.pdf). The books bind the same pages
// under the same ids in the same order, so bookmarks, links and folios hold
// in all of them. Every English page has a French, a Spanish and a German
// print today; a page a translated book ever lacks falls back to the English
// page in the same binding position.
//
// The contents, one page with its neighbours, and search are answered per
// locale; the search index is built on the first search of that locale, in
// the book's own language (src/lib/rulebook/search.ts). Everything here is
// read once per process and never changes while it runs.
import data from "./srd-5.1.json";
import frData from "./srd-5.1-fr.json";
import esData from "./srd-5.1-es.json";
import deData from "./srd-5.1-de.json";
import ruData from "./srd-5.1-ru.json";
import zhData from "./srd-5.1-zh.json";
import trData from "./srd-5.1-tr.json";
import trNames from "../content/names-tr.json";
import { blockText, parseBook } from "./markdown";
import { isLocale, type Locale } from "../i18n/translate.ts";
import { localeOfTag } from "../i18n/locale.ts";
import { buildIndex, buildIndexInSlices, searchRulebook, type RulebookIndex } from "./search";
import type { TableLanguage } from "../schemas/game-settings-options.ts";
import type {
  ContentsChapter,
  QuickLink,
  RulebookContents,
  RulebookData,
  RulebookPage,
  RulebookPageResponse,
  SearchResponse,
} from "./types";

export type BookLocale = Locale;

// The book language an Accept-Language header asks for: the most preferred
// tag that names a language the book is printed in wins (by q, ties in the
// header's order); a tag weighted q=0 is one the reader refuses; a header
// that names none reads English.
export function localeFromAcceptLanguage(header: string | null): BookLocale {
  if (!header) return "en";
  const tags = header
    .split(",")
    .map((part, at) => {
      const [tag, ...params] = part.split(";");
      const q = params.map((param) => /^\s*q\s*=\s*([0-9.]+)\s*$/i.exec(param)?.[1]).find((value) => value !== undefined);
      const weight = q === undefined ? 1 : Number(q);
      return { tag: tag.trim().toLowerCase(), weight: Number.isFinite(weight) ? weight : 0, at };
    })
    .filter(({ weight }) => weight > 0)
    .sort((a, b) => b.weight - a.weight || a.at - b.at);
  for (const { tag } of tags) {
    const locale = localeOfTag(tag);
    if (locale) return locale;
  }
  return "en";
}

// Every request header bookLocaleOf reads. A response that depends on the
// book's language names all of them in Vary, so no browser or shared cache
// hands a French answer to an English request or the other way round.
export const BOOK_LOCALE_VARY = "Accept-Language, X-Odm-Locale";

// The reader's own choice (X-Odm-Locale, one of the interface's languages;
// anything else is ignored) wins over the browser's Accept-Language.
export function bookLocaleOf(request: Request): BookLocale {
  const own = request.headers.get("x-odm-locale");
  if (isLocale(own)) {
    return own;
  }
  return localeFromAcceptLanguage(request.headers.get("accept-language"));
}

const enBook = data as RulebookData;

// Turkish keeps the source binding while translations are added in place.
// The same term labels the rulebook entry and the object on a character sheet.
function turkishBook(): RulebookData {
  const localized = trData as {
    parts: Record<string, { title: string; blurb: string }>;
    chapters: Record<string, { title: string; blurb: string }>;
    pages: Record<string, Partial<Pick<RulebookPage, "title" | "md" | "meta">>>;
  };
  const names: Partial<Record<RulebookPage["kind"], Record<string, string>>> = {
    spell: trNames.spells,
    item: trNames.magicitems,
    class: trNames.classes,
    race: trNames.species,
    monster: trNames.monsters,
  };
  return {
    source: { ...enBook.source, title: "Sistem Başvuru Belgesi 5.1" },
    parts: enBook.parts.map((part) => ({ ...part, ...localized.parts[part.id] })),
    chapters: enBook.chapters.map((chapter) => ({ ...chapter, ...localized.chapters[chapter.id] })),
    pages: enBook.pages.map((page) => ({
      ...page,
      title: names[page.kind]?.[page.id] ?? page.title,
      ...localized.pages[page.id],
    })),
  };
}

// A translated book's pages, with the English page substituted where the
// print has none, so its folio count and page order match the English
// book's exactly.
function merged(book: RulebookData): RulebookData {
  const printed = new Map(book.pages.map((page) => [page.id, page]));
  return { ...book, pages: enBook.pages.map((page) => printed.get(page.id) ?? page) };
}

const books: Record<BookLocale, RulebookData> = { en: enBook, fr: merged(frData as RulebookData), es: merged(esData as RulebookData), de: merged(deData as RulebookData), ru: merged(ruData as RulebookData), zh: merged(zhData as RulebookData), tr: turkishBook() };

// A book's search stems as the language the book is written in.
const INDEX_LANGUAGE: Record<BookLocale, TableLanguage> = { en: "english", fr: "french", es: "spanish", de: "german", ru: "russian", zh: "english", tr: "turkish" };

// The rules a table reaches for in the middle of a session. Every anchor is
// asserted to exist by scripts/test-rulebook.mjs. The labels are the
// reader's to translate (RulebookContents keys them by this English label).
export const QUICK_LINKS: QuickLink[] = [
  { label: "Conditions", page: "conditions" },
  { label: "Actions in combat", page: "combat", at: "actions-in-combat" },
  { label: "Opportunity attacks", page: "combat", at: "opportunity-attacks" },
  { label: "Grappling", page: "combat", at: "grappling" },
  { label: "Cover", page: "combat", at: "cover" },
  { label: "Death saves", page: "combat", at: "death-saving-throws" },
  { label: "Advantage", page: "using-ability-scores", at: "advantage-and-disadvantage" },
  { label: "Hiding", page: "using-ability-scores", at: "hiding" },
  { label: "Concentration", page: "spellcasting", at: "concentration" },
  { label: "Resting", page: "adventuring", at: "resting" },
  { label: "Exhaustion", page: "conditions", at: "exhaustion" },
  { label: "Travel pace", page: "adventuring", at: "travel-pace" },
];

type LocaleState = {
  byId: Map<string, { page: RulebookPage; index: number }>;
  chapterById: Map<string, RulebookData["chapters"][number]>;
  contents: RulebookContents | null;
  index: RulebookIndex | null;
  building: Promise<RulebookIndex> | null;
};

const states = new Map<BookLocale, LocaleState>();

function stateFor(locale: BookLocale): LocaleState {
  let state = states.get(locale);
  if (!state) {
    const book = books[locale];
    state = {
      byId: new Map(book.pages.map((page, index) => [page.id, { page, index }])),
      chapterById: new Map(book.chapters.map((chapter) => [chapter.id, chapter])),
      contents: null,
      index: null,
      building: null,
    };
    states.set(locale, state);
  }
  return state;
}

export function rulebookContents(locale: BookLocale = "en"): RulebookContents {
  const state = stateFor(locale);
  if (state.contents) return state.contents;
  const book = books[locale];
  const chapters: ContentsChapter[] = book.chapters.map((chapter) => ({
    id: chapter.id,
    numeral: chapter.numeral,
    title: chapter.title,
    blurb: chapter.blurb,
    entries: chapter.pages.map((id) => {
      const { page, index: at } = state.byId.get(id)!;
      return {
        id: page.id,
        title: page.title,
        kind: page.kind,
        ...(page.meta ? { meta: page.meta } : {}),
        ...(page.group ? { group: page.group } : {}),
        ...(page.family ? { family: page.family } : {}),
        folio: at + 1,
      };
    }),
  }));
  state.contents = { source: book.source, parts: book.parts, chapters, quick: QUICK_LINKS, pageCount: book.pages.length };
  return state.contents;
}

export function rulebookPage(id: string, locale: BookLocale = "en"): RulebookPageResponse | null {
  const state = stateFor(locale);
  const book = books[locale];
  const found = state.byId.get(id);
  if (!found) return null;
  const { chapter: chapterId, ...page } = found.page;
  const chapter = state.chapterById.get(chapterId)!;
  const link = (at: number) => {
    const neighbour = book.pages[at];
    return neighbour ? { id: neighbour.id, title: neighbour.title } : null;
  };
  return {
    page: { ...page, folio: found.index + 1 },
    chapter: { id: chapter.id, numeral: chapter.numeral, title: chapter.title },
    prev: link(found.index - 1),
    next: link(found.index + 1),
  };
}

// Chinese writes no spaces between words, so the word index (search.ts) never
// finds a term inside a run of Han characters: a query holding one is matched
// as a substring of each page's text. Han has no case, so nothing is folded.
let chinesePassages: Array<{ page: RulebookPage; text: string }> | undefined;

function searchChinese(query: string, limit = 24): SearchResponse {
  const term = query.trim();
  const chapters = stateFor("zh").chapterById;
  chinesePassages ??= books.zh.pages.map((page) => ({
    page,
    text: parseBook(page.md).map(blockText).join(" ").replace(/\s+/g, " "),
  }));
  const hits = chinesePassages.flatMap(({ page, text }) => {
    const titleMatch = page.title.includes(term);
    const position = text.indexOf(term);
    if (!titleMatch && position < 0) return [];
    const chapter = chapters.get(page.chapter)!;
    const start = Math.max(0, position - 24);
    return [{
      page: page.id, title: page.title, kind: page.kind,
      chapter: chapter.title, numeral: chapter.numeral,
      snippet: text.slice(start, Math.max(0, position) + 75),
      words: [term], score: titleMatch ? 2 : 1,
    }];
  });
  return { hits: hits.sort((a, b) => b.score - a.score).slice(0, limit) };
}

export function rulebookSearch(query: string, limit?: number, locale: BookLocale = "en"): SearchResponse {
  if (locale === "zh" && /\p{Script=Han}/u.test(query)) return searchChinese(query, limit);
  const state = stateFor(locale);
  state.index ??= buildIndex(books[locale].pages, books[locale].chapters, INDEX_LANGUAGE[locale]);
  return { hits: searchRulebook(state.index, query, limit) };
}

// What the search route calls: the first search builds the index in slices
// (buildIndexInSlices) and every search that arrives meanwhile waits on the
// same build.
export async function rulebookSearchAsync(query: string, limit?: number, locale: BookLocale = "en"): Promise<SearchResponse> {
  if (locale === "zh" && /\p{Script=Han}/u.test(query)) return searchChinese(query, limit);
  const state = stateFor(locale);
  if (!state.index) {
    state.building ??= buildIndexInSlices(books[locale].pages, books[locale].chapters, 24, INDEX_LANGUAGE[locale]).finally(() => {
      state.building = null;
    });
    state.index = await state.building;
  }
  return { hits: searchRulebook(state.index, query, limit) };
}

// Every page of one locale's book (the crosswalk reads the English book's
// titles and kinds, which the catalogs and the workshop copy under).
export function rulebookPages(locale: BookLocale = "en"): RulebookPage[] {
  return books[locale].pages;
}
