"use client";

import { useState, useSyncExternalStore } from "react";
import { Eye, ImageDown, Loader2, Printer } from "lucide-react";
import { usePdfPreview } from "@/components/pdf/usePdfPreview";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { useLocale, useT } from "@/lib/locale";
import { readStored, writeStored } from "@/lib/safe-storage";
import type { CardSize, PrintCard } from "@/lib/book/card-logic";

// "Print card" and "Save as picture" for one entry: a one-page PDF in the
// adventure book's type, and the same page as a PNG. The page's size is
// picked here once and kept on this device for the next card, the way the
// app keeps its other per-device choices (hints, motion), so it is no
// setting anywhere else.

const KEY = "odm:card-size";
const EVENT = "odm-card-size";

function readSize(): CardSize {
  return readStored(KEY) === "half" ? "half" : "page";
}

function subscribe(listener: () => void) {
  window.addEventListener(EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}

function useCardSize(): [CardSize, (size: CardSize) => void] {
  const size = useSyncExternalStore(subscribe, readSize, () => "page" as CardSize);
  return [
    size,
    (next) => {
      // A full page is the default, so it stores nothing.
      writeStored(KEY, next === "page" ? null : next);
      window.dispatchEvent(new Event(EVENT));
    },
  ];
}

export function PrintCardControls({ card, testId = "print-card", printLabel }: { card: () => PrintCard; testId?: string; printLabel?: string }) {
  const t = useT();
  const locale = useLocale();
  const [size, setSize] = useCardSize();
  const { preview, dialog: pdfDialog } = usePdfPreview();
  const [busy, setBusy] = useState<"pdf" | "png" | null>(null);
  const [said, setSaid] = useState<{ text: string; error: boolean; n: number } | null>(null);

  async function make(kind: "pdf" | "png") {
    setBusy(kind);
    setSaid(null);
    try {
      const download = await import("@/lib/book/card-download");
      const name = kind === "pdf" ? await download.downloadCardPdf(card(), { t, locale, size }) : await download.downloadCardPng(card(), { t, locale, size });
      setSaid((before) => ({ text: t("Saved {name}.", { name }), error: false, n: (before?.n ?? 0) + 1 }));
    } catch (error) {
      setSaid((before) => ({ text: error instanceof Error && error.message ? error.message : t("The card could not be made. Try again."), error: true, n: (before?.n ?? 0) + 1 }));
    } finally {
      setBusy(null);
    }
  }

  function look() {
    const shown = card();
    preview(t("Preview"), async () => {
      const { cardPdf } = await import("@/lib/book/card-download");
      return cardPdf(shown, { t, locale, size });
    });
  }

  return (
    <div className="flex flex-col gap-2" data-testid={testId}>
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl<CardSize>
          label={t("Card size")}
          size="sm"
          value={size}
          onChange={setSize}
          optionClassName="min-h-10 sm:min-h-0"
          options={[
            { value: "page", label: t("Full page") },
            { value: "half", label: t("Half page") },
          ]}
        />
        <button type="button" onClick={look} className={cn(ui.btnSmall, "motion-press min-h-10 gap-1.5")} data-testid={`${testId}-preview`}>
          <Eye className="size-3.5" aria-hidden="true" />
          {t("Preview")}
        </button>
        <button type="button" disabled={busy !== null} onClick={() => void make("pdf")} className={cn(ui.btnSmall, "motion-press min-h-10 gap-1.5")} data-testid={`${testId}-pdf`}>
          {busy === "pdf" ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Printer className="size-3.5" aria-hidden="true" />}
          {printLabel ?? t("Print card")}
        </button>
        <button type="button" disabled={busy !== null} onClick={() => void make("png")} className={cn(ui.btnSmall, "motion-press min-h-10 gap-1.5")} data-testid={`${testId}-png`}>
          {busy === "png" ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <ImageDown className="size-3.5" aria-hidden="true" />}
          {t("Save as picture")}
        </button>
      </div>
      <p className="text-[11px] text-stone-500">{t("A one-page PDF to print, or the same page as a picture. Half page fits a half sheet or a 5 by 8 inch card.")}</p>
      {said ? (
        <p key={said.n} role={said.error ? "alert" : "status"} className={cn("text-xs", said.error ? "motion-shake text-red-400" : "live-in text-emerald-400")}>
          {said.text}
        </p>
      ) : null}
      {pdfDialog}
    </div>
  );
}
