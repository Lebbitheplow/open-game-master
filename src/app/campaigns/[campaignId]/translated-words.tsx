"use client";

import { Languages, Loader2 } from "lucide-react";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import type { CampaignMessage } from "@/lib/db/messages";
import { odmLocaleHeaders, useT } from "@/lib/locale";
import { hear } from "@/lib/language/spoken-logic";
import { isStoryText, shownWords, translatedLines, type ShownWords } from "@/lib/story-language-logic";
import { useStorySeat, useTranslationStage } from "@/app/campaigns/[campaignId]/story-language";

// Which words a transcript row shows this seat, and the line under them that
// says so and turns back to the original.

export type Shown = {
  text: string;
  // Who speaks the quoted lines of `text`.
  lines: CampaignMessage["speech"];
  // `text` is the table's own words: what the GM's memory, a lore check and
  // an edit go by.
  isTable: boolean;
  // What may be read by the whole table of `text`: the same, but for a line
  // said in a language only some of the heroes follow
  // (src/lib/language/spoken-logic.ts). What is shared goes by it.
  open: string;
  words: ShownWords;
  turned: boolean;
  turn: () => void;
};

// The words a row shows, and the turn to its other version.
export function useShownWords(message: CampaignMessage): Shown {
  const { locale, userId } = useStorySeat();
  const [turned, setTurned] = useState(false);
  const words = shownWords(message, { locale, userId });
  const now = turned && words.other ? words.other : words;
  const text = hear(now.text, message.heard);
  const isTable = now.version === "table" && text === now.text;
  return {
    text,
    open: now.text,
    lines: isTable ? message.speech : translatedLines(message.content, text, message.speech ?? []),
    isTable,
    words,
    turned: turned && Boolean(words.other),
    turn: () => setTurned((value) => !value),
  };
}

// The transcript as this seat reads it, for a view that draws every line
// itself (the tabletop chronicle).
export function useShownMessages(messages: CampaignMessage[]): CampaignMessage[] {
  const { locale, userId } = useStorySeat();
  return useMemo(
    () =>
      messages.map((message) => {
        const text = hear(shownWords(message, { locale, userId }).text, message.heard);
        return text === message.content ? message : { ...message, content: text, speech: translatedLines(message.content, text, message.speech ?? []) };
      }),
    [messages, locale, userId],
  );
}

// Drops the reader's selection. What is pinned to the GM's memory, checked
// against the record or saved as a fact is the table's own words; text
// selected in a translation is not, so the whole message is taken instead.
export function dropSelection(): void {
  window.getSelection()?.removeAllRanges();
}

const button = "pk-tap motion-press inline-flex items-center rounded-md px-1.5 py-0.5 underline decoration-stone-600 underline-offset-2 hover:text-stone-200 disabled:opacity-60";

// Under a message: that it is a translation and the way to its original, or
// that one is on its way, or the way to ask for one. Nothing at all at a
// table that reads one language.
export function TranslationNote({ message, shown, className }: { message: CampaignMessage; shown: Shown; className?: string }) {
  const t = useT();
  const { campaignId, userId, locale, active } = useStorySeat();
  const stage = useTranslationStage(message.id);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  const { words, turned } = shown;

  if (words.other) {
    // The author's own words come first for them, and the table's version of
    // them is the translation.
    const toOriginal = (words.version !== "original") !== turned;
    return (
      <p className={cn("mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-stone-500", className)}>
        <Languages className="size-3.5 shrink-0" aria-hidden="true" />
        <span>{toOriginal ? t("Translated") : t("As written")}</span>
        <button type="button" onClick={shown.turn} className={button}>
          {toOriginal ? t("Show original") : t("Show translation")}
        </button>
      </p>
    );
  }
  const owed = locale && active && !message.translation && isStoryText(message) && message.original?.locale !== locale && message.userId !== userId;
  if (!owed) {
    return null;
  }
  if (asking || stage === "working") {
    return (
      <p role="status" className={cn("mt-1 flex items-center gap-1.5 text-xs text-stone-500", className)}>
        <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
        {t("Translating…")}
      </p>
    );
  }
  const ask = async () => {
    setAsking(true);
    setError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/messages/${message.id}/translate`, { method: "POST", headers: odmLocaleHeaders() });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data.error || t("This message could not be translated. Try again in a moment."));
      }
    } catch {
      setError(t("This message could not be translated. Try again in a moment."));
    } finally {
      // The words themselves arrive over the stream, for every seat that
      // reads this language.
      setAsking(false);
    }
  };
  return (
    <p className={cn("mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-stone-500", className)}>
      <Languages className="size-3.5 shrink-0" aria-hidden="true" />
      {error || stage === "failed" ? <span role="status">{error || t("This message could not be translated.")}</span> : null}
      <button type="button" onClick={() => void ask()} className={button}>
        {error || stage === "failed" ? t("Try again") : t("Translate")}
      </button>
    </p>
  );
}
