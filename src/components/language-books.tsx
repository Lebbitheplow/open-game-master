"use client";

import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { markWords, wordFinder, type DictionaryWord, type WordFinder } from "@/lib/language/dictionary-logic";
import { textKey } from "@/lib/language/text-logic";
import { useT } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";

// The dictionaries this seat may open at a table (issue #1609): the ones of
// the table's own languages a hero of theirs reads, or all of them for whoever
// steers the story. Provided once for the lobby and the table (page.tsx).
// Every text drawn through LanguageText marks the words of those languages it
// holds, and a tap says what one means. The marking is a lookup in the page:
// nothing is asked of a model, and a seat with no dictionary marks nothing.

export type LanguageBook = { name: string; words: DictionaryWord[]; guide: string };
export type BookWord = DictionaryWord & { language: string };
// What the dialog has open: a whole dictionary, or the words a tap found.
export type BookPage = { language: string; found: BookWord[] };

type Books = {
  finder: WordFinder<BookWord> | null;
  book: (language: string) => LanguageBook | null;
  open: (language: string, found?: BookWord[]) => void;
};

const NONE: LanguageBook[] = [];
const BooksContext = createContext<Books>({ finder: null, book: () => null, open: () => {} });

const LanguageBookDialog = lazy(() => import("@/components/LanguageBookDialog").then((module) => ({ default: module.LanguageBookDialog })));

export function LanguageBooksProvider({
  campaignId,
  reading,
  children,
}: {
  campaignId: string;
  // What this seat's heroes read (readingKey): learning a language, or
  // Comprehend Languages, opens a dictionary and its end closes it.
  reading: string;
  children: ReactNode;
}) {
  const offered = hostOffers(useCapabilities(), "languageDictionary");
  const [books, setBooks] = useState<LanguageBook[]>(NONE);
  const [page, setPage] = useState<BookPage | null>(null);
  // Read again as one is opened, for the words its author added since.
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!offered) return;
    let stopped = false;
    fetch(`/api/campaigns/${campaignId}/languages`)
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { languages?: LanguageBook[] } | null) => {
        if (!stopped && Array.isArray(body?.languages)) setBooks(body.languages.length ? body.languages : NONE);
      })
      // What was read before stays; the next change asks again.
      .catch(() => undefined);
    return () => {
      stopped = true;
    };
  }, [offered, campaignId, reading, round]);

  const book = useCallback((language: string) => books.find((entry) => textKey(entry.name) === textKey(language)) ?? null, [books]);
  const open = useCallback((language: string, found: BookWord[] = []) => {
    setPage({ language, found });
    setRound((current) => current + 1);
  }, []);
  const finder = useMemo(() => {
    const words = books.flatMap((entry) => entry.words.map((word) => ({ ...word, language: entry.name })));
    return words.length ? wordFinder(words) : null;
  }, [books]);
  const value = useMemo(() => ({ finder, book, open }), [finder, book, open]);
  return (
    <BooksContext.Provider value={value}>
      {children}
      {page ? (
        <Suspense fallback={null}>
          <LanguageBookDialog page={page} book={book(page.language)} onPage={setPage} onClose={() => setPage(null)} />
        </Suspense>
      ) : null}
    </BooksContext.Provider>
  );
}

export function useLanguageBooks(): Books {
  return useContext(BooksContext);
}

export function LanguageText({ text }: { text: string }) {
  const { finder, open } = useContext(BooksContext);
  const t = useT();
  const pieces = useMemo(() => (finder ? markWords(text, finder) : null), [finder, text]);
  if (!pieces || pieces.every((piece) => typeof piece === "string")) return <>{text}</>;
  return (
    <>
      {pieces.map((piece, at) =>
        typeof piece === "string" ? (
          piece
        ) : (
          <button
            key={at}
            type="button"
            title={t("Look it up in the dictionary")}
            aria-haspopup="dialog"
            data-testid="language-word"
            onClick={(event) => {
              event.stopPropagation();
              open(piece.entries[0].language, piece.entries);
            }}
            className="cursor-help rounded-sm underline decoration-current/60 decoration-dotted underline-offset-2 hover:decoration-solid focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            {piece.text}
          </button>
        ),
      )}
    </>
  );
}
