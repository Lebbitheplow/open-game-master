"use client";

import { lazy, Suspense, useCallback, useState, type ReactNode } from "react";
import type { MadePdf } from "@/lib/book/book-download";

// A PDF with nothing left to choose (a character sheet, a card, the story),
// shown before it is saved. The preview loads when one is asked for.
const PdfPreviewDialog = lazy(() => import("./PdfPreviewDialog").then((module) => ({ default: module.PdfPreviewDialog })));

export function usePdfPreview(): { preview: (title: string, make: () => Promise<MadePdf>) => void; dialog: ReactNode } {
  const [asked, setAsked] = useState<{ title: string; make: () => Promise<MadePdf> } | null>(null);
  const preview = useCallback((title: string, make: () => Promise<MadePdf>) => setAsked({ title, make }), []);
  return {
    preview,
    dialog: asked ? (
      <Suspense fallback={null}>
        <PdfPreviewDialog title={asked.title} make={asked.make} onOpenChange={(open) => (open ? undefined : setAsked(null))} />
      </Suspense>
    ) : null,
  };
}
