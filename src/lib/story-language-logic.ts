// Which language each player reads the story in, and which words of a
// message that player is shown.
//
// A table plays in one language: the engine, the story's memory and the GM
// read and write only that (gameSettings.tableLanguage). A player whose menus
// are in another language reads the story in theirs: a translation made for
// the languages at the table (src/lib/dm/story-translation.ts), a view of the
// message and never the message.
//
// Pure and client-safe: the transcript's rows read shownWords, and
// scripts/test-story-language.mjs loads it under plain Node.

import { QUOTE, quotedText } from "./dm/quote-logic.ts";
import { cardAlone } from "./dm/typed-words-logic.ts";
import { languageFromLocale } from "./language/server-language.ts";
import { isLocale, type Locale } from "./i18n/translate.ts";
import type { TableLanguage } from "./schemas/game-settings-options.ts";

// What a member's requests say about the language they read. `chosen`: they
// picked it for their menus, rather than getting the browser's or English.
// `browser`: the language codes their browser asks for, first choice first.
export type StoryReader = { locale: Locale; chosen: boolean; browser: string[] };

const LANGUAGE_OF_LOCALE: Record<Locale, TableLanguage | null> = {
  en: "english",
  fr: "french",
  es: "spanish",
  de: "german",
  tr: "turkish",
  ru: "russian",
  // The menus read Chinese; no table plays in it (TABLE_LANGUAGES).
  zh: null,
};

// The menus' language that is a table's own, or null at a table whose
// language the menus do not have (Danish, Italian).
export function menuLocaleOf(tableLanguage: TableLanguage): Locale | null {
  const found = (Object.keys(LANGUAGE_OF_LOCALE) as Locale[]).find((locale) => LANGUAGE_OF_LOCALE[locale] === tableLanguage);
  return found ?? null;
}

// The language codes of an Accept-Language header, by its own order. A "*"
// says nothing, so a connected agent's request reads as no answer at all.
export function browserLanguages(header: string | null | undefined): string[] {
  const codes = (header ?? "")
    .split(",")
    .map((part, at) => {
      const [tag, ...params] = part.split(";");
      const quality = params.map((param) => /^\s*q\s*=\s*([0-9.]+)\s*$/i.exec(param)?.[1]).find((value) => value !== undefined);
      return { code: tag.trim().toLowerCase().split(/[-_]/)[0], weight: quality === undefined ? 1 : Number(quality), at };
    })
    .filter(({ code, weight }) => /^[a-z]{2,3}$/.test(code) && weight > 0)
    .sort((a, b) => b.weight - a.weight || a.at - b.at)
    .map(({ code }) => code);
  return [...new Set(codes)].slice(0, 8);
}

// The reader a request shows, or null when it shows none: a request with no
// choice and no browser language (an agent, a script) must not overwrite
// what the person's own screen said.
export function readerFrom(input: { chosen: string | null; resolved: Locale; acceptLanguage: string | null }): StoryReader | null {
  const browser = browserLanguages(input.acceptLanguage);
  if (isLocale(input.chosen)) {
    return { locale: input.chosen, chosen: true, browser };
  }
  return browser.length ? { locale: input.resolved, chosen: false, browser } : null;
}

export function parseReader(value: unknown): StoryReader | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const { locale, chosen, browser } = value as Record<string, unknown>;
  if (typeof locale !== "string" || !isLocale(locale)) {
    return null;
  }
  return {
    locale,
    chosen: chosen === true,
    browser: Array.isArray(browser) ? browser.filter((code): code is string => typeof code === "string").slice(0, 8) : [],
  };
}

export function sameReader(a: StoryReader | null, b: StoryReader | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

// The language this member reads the story in when it is not the table's, or
// null when they read the table's own words.
//
// Their menus' language decides, so there is nothing to set. Menus nobody
// chose are often only English by default, so without a choice a browser that
// asks for the table's language is a reader of it, and a menu language the
// browser never asked for says nothing. At a table whose language the menus
// do not have, English menus are the only ones a Danish player can pick:
// their browser's Danish still says they read the table's words.
export function storyLocaleFor(reader: StoryReader | null, tableLanguage: TableLanguage): Locale | null {
  if (!reader) {
    return null;
  }
  const own = menuLocaleOf(tableLanguage);
  if (reader.locale === own) {
    return null;
  }
  const readsTable = reader.browser.some((code) => languageFromLocale(code) === tableLanguage);
  if (reader.chosen) {
    return own === null && readsTable ? null : reader.locale;
  }
  return !readsTable && own !== null && reader.browser.includes(reader.locale) ? reader.locale : null;
}

// ---- what a row shows ----

// A translation of a message's words into one reader's language.
export type MessageTranslation = { locale: Locale; content: string };

type Worded = {
  authorType: "player" | "dm" | "system";
  userId: string | null;
  content: string;
  // A player's own words, when they wrote in another language than the
  // table's; `content` then holds them in the table's.
  original?: { content: string; locale: Locale };
  translation?: MessageTranslation;
  intent?: { card: string; feature?: string; spell?: string; attached?: string };
};

export type ShownWords = {
  text: string;
  // Which of the message's versions `text` is.
  version: "table" | "original" | "translation";
  // The version one tap away, when there is another one.
  other: { text: string; version: "table" | "original" } | null;
};

// The words this reader is shown, and what their "Show original" turns to.
// The author always reads their own words back.
export function shownWords(message: Worded, seat: { locale: Locale | null; userId: string }): ShownWords {
  const { original } = message;
  const table = { text: message.content, version: "table" as const };
  if (!original && message.authorType === "player" && message.userId === seat.userId) {
    return { ...table, other: null };
  }
  if (original && (message.userId === seat.userId || original.locale === seat.locale)) {
    return { text: original.content, version: "original", other: table };
  }
  const source = original ? { text: original.content, version: "original" as const } : table;
  if (seat.locale && message.translation?.locale === seat.locale) {
    // Words the translator left as they were (a name, a cry) have no other
    // version worth a tap.
    const other = message.translation.content.trim() === source.text.trim() ? null : source;
    return { text: message.translation.content, version: "translation", other };
  }
  return { ...table, other: original ? source : null };
}

// Whether a message is story a reader of another language is owed a
// translation of: what the GM says and what players say. The table's own
// notices are the server's sentences, which the menus already translate, and
// so is the sentence a Hand card writes when the card is the whole line.
export function isStoryText(message: Pick<Worded, "authorType" | "content" | "intent">): boolean {
  if (message.authorType === "system" || !/[\p{L}]/u.test(message.content.replace(ROLL_MARKERS, "").replace(OOC_PREFIX, ""))) {
    return false;
  }
  // The words typed beside an attached card are the player's (discussion 1762).
  const card = cardAlone(message.intent);
  return !card || (card.card === "reaction" && !card.feature && !card.spell);
}

export const ROLL_MARKERS = /\[roll:[0-9a-f-]{36}\]/g;
export const OOC_PREFIX = /^\(ooc\)\s*/i;

// ---- who speaks a translated line ----

const quotes = (text: string) => [...text.matchAll(QUOTE)].map(quotedText);

// The stored lines of a message, in its translation's words: the nth
// quotation of one is the nth of the other. Only when both hold as many: a
// face on the wrong line is worse than none.
export function translatedLines<S>(content: string, translation: string, lines: ReadonlyArray<{ line: string; speaker: S }>): Array<{ line: string; speaker: S }> {
  if (!lines.length) {
    return [];
  }
  const from = quotes(content);
  const to = quotes(translation);
  if (from.length !== to.length) {
    return [];
  }
  return from.flatMap((quote, at) => {
    const spoken = lines.find(({ line }) => line === quote);
    return spoken ? [{ line: to[at], speaker: spoken.speaker }] : [];
  });
}
