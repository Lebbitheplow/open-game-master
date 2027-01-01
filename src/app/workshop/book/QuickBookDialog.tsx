"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PdfPreviewDialog } from "@/components/pdf/PdfPreviewDialog";
import { prepareAdventureBook, type PreparedBook } from "@/lib/book/book-download";
import { useLocale, useT } from "@/lib/locale";
import { BookLookField, useBookLook } from "./BookLook";
import { paintBookMap } from "./paint-book-map";
import { useBookNotes } from "./book-notes";

export function QuickBookDialog({ workshopId, onOpenChange }: { workshopId: string; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const locale = useLocale();
  const [book, setBook] = useState<PreparedBook | null>(null);
  const [refusal, setRefusal] = useState("");
  const look = useBookLook(book ? { workshopId, theme: book.theme } : null);
  const notes = useBookNotes(book);

  useEffect(() => {
    let live = true;
    prepareAdventureBook({ campaignId: workshopId, manifest: null, paint: paintBookMap, t, locale, fallbackError: t("That could not be built.", { context: "share.error.build" }) }).then(
      (made) => {
        if (!live) return;
        if (made.empty) setRefusal(t("There is nothing in this workshop to put in a book yet."));
        else setBook(made);
      },
      (error) => live && setRefusal(error instanceof Error ? error.message : t("That could not be built.", { context: "share.error.build" })),
    );
    return () => {
      live = false;
    };
  }, [workshopId, locale, t]);

  // Set once the author's own themes are known too, so it is not set twice.
  const { ready, worn } = look;
  const make = useMemo(() => (book && ready ? () => book.pdf(worn) : null), [book, ready, worn]);
  return (
    <PdfPreviewDialog title={t("Quick PDF export")} make={make} notes={notes} refusal={refusal} onOpenChange={onOpenChange}>
      <p className="text-sm text-stone-400">
        {t("Everything in this workshop as a book, under the workshop's own title.")}{" "}
        <Link href={`/workshop/${workshopId}?system=share`} onClick={() => onOpenChange(false)} className="text-amber-200 underline underline-offset-2 hover:text-amber-100">
          {t("Choose what goes in, or add your name and credits")}
        </Link>
      </p>
      {book ? <BookLookField choice={look} /> : null}
    </PdfPreviewDialog>
  );
}
