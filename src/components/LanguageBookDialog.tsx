"use client";

import { BookOpen } from "lucide-react";
import { useState } from "react";
import type { BookPage, BookWord, LanguageBook } from "@/components/language-books";
import { Dialog } from "@/components/ui/Dialog";
import { SectionHead } from "@/components/ui/SectionHead";
import { searchNamed } from "@/lib/language/text-logic";
import { useT, useTp } from "@/lib/locale";
import type { DictionaryWord } from "@/lib/language/dictionary-logic";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";

// A language's dictionary, for the people who read it (language-books.tsx):
// the word a tap found, or the whole list to search by the word or by what it
// means, with its author's notes on speaking it.

const SEARCH_FROM = 8;
// A long list is searched, not scrolled: what is past this is said in a line.
const SHOWN_MAX = 200;

function WordLine({ entry, language }: { entry: DictionaryWord; language?: string }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 border-b border-stone-800/70 py-1.5 last:border-b-0">
      <span lang="art" translate="no" className="font-medium text-stone-100">{entry.word}</span>
      {entry.said ? <span className="text-xs text-stone-400">{entry.said}</span> : null}
      <span className="min-w-0 text-stone-300">{entry.meaning}</span>
      {language ? <span className="text-xs text-stone-500">{language}</span> : null}
    </li>
  );
}

export function LanguageBookDialog({ page, book, onPage, onClose }: { page: BookPage; book: LanguageBook | null; onPage: (page: BookPage) => void; onClose: () => void }) {
  const t = useT();
  const tp = useTp();
  const [query, setQuery] = useState("");
  const several = new Set(page.found.map((entry: BookWord) => entry.language)).size > 1;
  const found = book ? searchNamed(book.words, query, (entry) => [entry.word, entry.meaning]) : [];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title={page.found[0]?.word ?? page.language} icon={<BookOpen className="size-4 text-amber-300" aria-hidden="true" />}>
      <div className="space-y-3 text-sm" data-testid="language-book">
        {page.found.length ? (
          <>
            {several ? null : <p className="text-xs uppercase tracking-wide text-amber-200/70">{page.language}</p>}
            <ul>
              {page.found.map((entry, at) => <WordLine key={at} entry={entry} language={several ? entry.language : undefined} />)}
            </ul>
            {book ? (
              <button type="button" onClick={() => onPage({ language: page.language, found: [] })} className={cn(ui.btnSmall, "min-h-10")}>
                <BookOpen className="size-4" aria-hidden="true" /> {t("Open the dictionary")}
              </button>
            ) : null}
          </>
        ) : book ? (
          <>
            {book.guide ? (
              <section>
                <SectionHead title={t("Pronunciation and grammar")} level="h3" className="mb-1" />
                <p className="whitespace-pre-wrap leading-relaxed text-stone-300">{book.guide}</p>
              </section>
            ) : null}
            {book.words.length ? (
              <section className="space-y-2">
                <SectionHead title={tp("{count} word", "{count} words", { count: book.words.length })} level="h3" className="mb-0" />
                {book.words.length >= SEARCH_FROM ? (
                  <input
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    aria-label={t("Search the dictionary")}
                    placeholder={t("A word, or what it means")}
                    className={ui.input}
                  />
                ) : null}
                <ul>
                  {found.slice(0, SHOWN_MAX).map((entry, at) => <WordLine key={`${entry.word}-${at}`} entry={entry} />)}
                </ul>
                <p role="status" className="text-xs text-stone-500">
                  {!found.length ? t("No word like that is in it.") : found.length > SHOWN_MAX ? t("The first {shown} of {count}. Search for the rest.", { shown: SHOWN_MAX, count: found.length }) : ""}
                </p>
              </section>
            ) : null}
          </>
        ) : (
          <p role="status" className="text-stone-400">{t("No hero of yours reads this language now.")}</p>
        )}
      </div>
    </Dialog>
  );
}
