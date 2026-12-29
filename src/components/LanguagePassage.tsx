"use client";

import { BookOpen, Languages, ScrollText } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useLanguageBooks } from "@/components/language-books";
import { trainingLanguageLabel } from "@/lib/content/names";
import { useLocale, useT } from "@/lib/locale";

// A passage written in a language (issue #1609) on a lore page or a handout.
// `words` is null where the server kept them back; `original` is the page's
// own writing, there when the language has a dictionary to write it with. A
// seat that reads the language turns between the two. Drawn in the page's own
// ink, so it reads on parchment and a notice as on the plain page.
const DOOR = "motion-press -my-1 inline-flex min-h-10 items-center gap-1 rounded-sm text-[11px] font-semibold underline decoration-dotted underline-offset-2 opacity-85 hover:opacity-100 aria-pressed:opacity-100 aria-pressed:decoration-solid aria-pressed:decoration-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-current";

export function LanguagePassage({ language, words, original, dmView }: { language: string; words: ReactNode | null; original: ReactNode | null; dmView: boolean }) {
  const t = useT();
  const locale = useLocale();
  const { book, open } = useLanguageBooks();
  const [asWritten, setAsWritten] = useState(false);
  const sealed = words === null;
  const showOriginal = original !== null && (sealed || asWritten);
  return (
    <div className="reveal rounded-md border border-dashed border-current/40 px-2.5 py-1.5" data-testid={sealed ? "sealed-writing" : "language-writing"}>
      <div className="flex flex-wrap items-center gap-x-3">
        <p className="mr-auto flex items-center gap-1.5 text-[11px] font-semibold opacity-85">
          <Languages className="size-3.5 shrink-0" aria-hidden="true" />
          {language ? t("Written in {language}", { language: trainingLanguageLabel(language, locale) }) : t("Written in an unknown language")}
        </p>
        {!sealed && original !== null ? (
          <button type="button" aria-pressed={asWritten} onClick={() => setAsWritten((current) => !current)} className={DOOR}>
            <ScrollText className="size-3.5" aria-hidden="true" /> {t("As it is written")}
          </button>
        ) : null}
        {book(language) ? (
          <button type="button" onClick={() => open(language)} aria-haspopup="dialog" className={DOOR}>
            <BookOpen className="size-3.5" aria-hidden="true" /> {t("Dictionary")}
          </button>
        ) : null}
      </div>
      {showOriginal ? (
        // "art" is the language code of made languages: a browser neither
        // spells it nor offers to translate it.
        <div key="original" lang="art" translate="no" className="reveal mt-1 space-y-1.5 italic" data-testid="as-written">{original}</div>
      ) : words !== null ? (
        <div key="words" className="reveal mt-1 space-y-1.5">{words}</div>
      ) : null}
      {sealed && !dmView ? <p className={original === null ? "italic opacity-85" : "mt-1 text-[11px] opacity-85"}>{t("Only someone who reads it knows what it says.")}</p> : null}
    </div>
  );
}
