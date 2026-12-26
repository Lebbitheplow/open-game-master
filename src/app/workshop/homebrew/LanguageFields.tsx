"use client";

import { useMemo } from "react";
import { useT, useTp } from "@/lib/locale";
import { LANGUAGE_LIMITS } from "@/lib/homebrew/language-data";
import { DICTIONARY_LIMITS, parseDictionary } from "@/lib/language/dictionary-logic";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { TextArea, TextField } from "@/app/workshop/homebrew/fields";
import type { Data } from "@/app/workshop/homebrew/draft";

// A language of the author's own (src/lib/homebrew/language-data.ts): who
// speaks it, how it sounds, and its dictionary. Its name and its description
// are the editor's, as every kind's are.

// A list pasted past what an entry keeps is held whole here and refused by
// name on the save (src/lib/homebrew/limits.ts): cut to fit by the box, it
// would lose its last words without a sign.
const ROOM = 10;
const UNREAD_SHOWN = 3;

export function LanguageFields({ data, onChange }: { data: Data; onChange: (next: Data) => void }) {
  const t = useT();
  const tp = useTp();
  const dictionaries = hostOffers(useCapabilities(), "languageDictionary");
  const set = (patch: Data) => onChange({ ...data, ...patch });
  const dictionary = String(data.dictionary ?? "");
  const { words, unread } = useMemo(() => parseDictionary(dictionary), [dictionary]);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <TextField
        label={t("Who speaks it")}
        value={String(data.speakers ?? "")}
        onChange={(speakers) => set({ speakers })}
        maxLength={LANGUAGE_LIMITS.speakers}
        placeholder={t("River traders, ferry folk")}
        hint={t("Shown beside the name where a language is picked.")}
      />
      <TextField
        label={t("How it sounds")}
        value={String(data.sound ?? "")}
        onChange={(sound) => set({ sound })}
        maxLength={LANGUAGE_LIMITS.sound}
        placeholder={t("Soft and rolling: \"sela\" (water), \"oru\" (friend)")}
        hint={t("Optional. A few words the GM can voice it with. The GM reads this only when the language comes up.")}
      />
      {dictionaries ? (
        <>
          <div className="space-y-1 sm:col-span-2">
            <TextArea
              label={t("Dictionary")}
              value={dictionary}
              onChange={(next) => set({ dictionary: next })}
              rows={6}
              maxLength={DICTIONARY_LIMITS.dictionary * ROOM}
              placeholder={t("sela = water, river (SEH-lah)\noru = friend (OH-roo)")}
              hint={t("Optional. One word to a line: the word, what it means, how it is said. Pages written in the language are put into it from this list, and players whose hero knows the language can look words up. An AI GM never reads it.")}
            />
            {dictionary.trim() ? (
              <p role="status" className="text-xs text-stone-400" data-testid="dictionary-read">
                {tp("{count} word", "{count} words", { count: words.length })}
                {unread.length ? (
                  <span className="text-amber-300">
                    {" · "}
                    {t("No meaning yet: {lines}", { lines: `${unread.slice(0, UNREAD_SHOWN).join(" · ")}${unread.length > UNREAD_SHOWN ? " ..." : ""}` })}
                  </span>
                ) : null}
              </p>
            ) : null}
          </div>
          <div className="sm:col-span-2">
            <TextArea
              label={t("Pronunciation and grammar")}
              value={String(data.guide ?? "")}
              onChange={(guide) => set({ guide })}
              rows={3}
              maxLength={DICTIONARY_LIMITS.guide}
              placeholder={t("The first syllable is always the strong one. The verb comes last.")}
              hint={t("Optional. Shown above the dictionary.")}
            />
          </div>
        </>
      ) : null}
    </div>
  );
}
