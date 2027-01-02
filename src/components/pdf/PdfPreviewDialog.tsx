"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Download, Eye, Loader2 } from "lucide-react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { Dialog } from "@/components/ui/Dialog";
import type { MadePdf } from "@/lib/book/book-download";
import { cn } from "@/lib/cn";
import { downloadBlob } from "@/lib/download";
import { useT } from "@/lib/locale";
import { ui } from "@/lib/ui";
import { PdfPages } from "./PdfPages";

// Every PDF the app exports, looked at before it is saved: the pages as they
// will print, and the download of that same file. `make` sets the PDF, and
// a new one (another theme) sets it again while the last stays in view; null
// while what it needs is still being fetched.

type Shown = { made: MadePdf; task: PDFDocumentLoadingTask | null; doc: PDFDocumentProxy | null };
type Making = (() => Promise<MadePdf>) | null;

export function PdfPreviewDialog({
  title,
  make,
  notes = [],
  refusal = "",
  children,
  onOpenChange,
}: {
  title: string;
  make: Making;
  // What the reader should know about the file: a picture that stayed out.
  notes?: string[];
  // Why there is nothing to set.
  refusal?: string;
  // What can still be changed from here, above the download.
  children?: ReactNode;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const [attempt, setAttempt] = useState(0);
  const [shown, setShown] = useState<Shown | null>(null);
  const [done, setDone] = useState<{ make: Making; attempt: number; error: string } | null>(null);
  const [saved, setSaved] = useState<MadePdf | null>(null);

  useEffect(() => {
    if (!make) return;
    let live = true;
    void (async () => {
      let made: MadePdf;
      try {
        made = await make();
      } catch (error) {
        if (live) setDone({ make, attempt, error: error instanceof Error && error.message ? error.message : t("That could not be built.", { context: "share.error.build" }) });
        return;
      }
      if (!live) return;
      let task: PDFDocumentLoadingTask | null = null;
      let doc: PDFDocumentProxy | null = null;
      try {
        const { openMadePdf } = await import("@/lib/pdf-import/read-pdf");
        task = await openMadePdf(made.bytes);
        doc = await task.promise;
      } catch {
        // The file is made all the same: it is offered without its pages.
      }
      if (!live) {
        void task?.destroy();
        return;
      }
      setShown({ made, task, doc });
      setDone({ make, attempt, error: "" });
    })();
    return () => {
      live = false;
    };
  }, [make, attempt, t]);
  // The last file is let go once another is in view, or the dialog closes.
  useEffect(() => () => void shown?.task?.destroy(), [shown]);

  const settled = make !== null && done?.make === make && done.attempt === attempt;
  const error = refusal || (settled ? done.error : "");
  const busy = !settled && !refusal;
  const ready = settled && !error ? shown : null;
  // Said where the pages would be, or beside the last ones still in view.
  const problem = error ? (
    <div role="alert" className="motion-shake flex flex-wrap items-center justify-center gap-2 text-center text-sm text-red-300">
      {error}
      {refusal ? null : (
        <button type="button" onClick={() => setAttempt((count) => count + 1)} className={cn(ui.btnSmall, "min-h-10 sm:min-h-0")}>
          {t("Try again")}
        </button>
      )}
    </div>
  ) : null;
  return (
    <Dialog open onOpenChange={onOpenChange} title={title} icon={<Eye className="size-4" aria-hidden="true" />} width="w-[min(96vw,62rem)]">
      <div className="flex flex-col gap-4 md:flex-row" data-testid="pdf-preview" aria-busy={busy}>
        <div className="relative min-w-0 flex-1">
          {shown?.doc ? (
            <div className={cn("transition-opacity", busy && "opacity-40")}>
              <PdfPages doc={shown.doc} />
            </div>
          ) : ready ? (
            <p className="live-in grid h-40 place-items-center text-center text-sm text-stone-400">{t("The pages could not be drawn here. The file is ready all the same.")}</p>
          ) : (
            <div className={cn("grid place-items-center rounded-md bg-stone-900/60 p-4", error ? "min-h-40" : "h-[46vh] md:h-[62vh]")}>{problem}</div>
          )}
          {busy ? (
            <p role="status" className="live-in absolute inset-x-0 top-[20vh] mx-auto flex w-fit items-center gap-2 rounded-full border border-stone-700 bg-stone-950 px-4 py-2 text-sm text-stone-200 shadow-elev-2" data-testid="pdf-busy">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {t("Setting the pages...")}
            </p>
          ) : null}
        </div>
        <div className="flex flex-col gap-4 md:w-72 md:shrink-0">
          {children}
          {shown?.doc ? problem : null}
          {notes.map((note) => (
            <p key={note} className="reveal text-xs text-amber-200" data-testid="pdf-note">
              {note}
            </p>
          ))}
          {/* On a phone it stays in reach at the foot, like the title at the head. */}
          <div className="sticky -bottom-6 -mx-6 -mb-6 flex flex-wrap items-center gap-2 bg-stone-950 px-6 pb-6 pt-2 shadow-[0_2px_0_0_var(--color-stone-950)] md:static md:m-0 md:p-0 md:shadow-none">
            <button
              type="button"
              disabled={!ready}
              onClick={() => {
                if (!ready) return;
                downloadBlob(ready.made.name, new Blob([ready.made.bytes.slice()], { type: "application/pdf" }));
                setSaved(ready.made);
              }}
              className={cn(ui.btnPrimary, "min-h-10")}
              data-testid="pdf-download"
            >
              <Download className="size-4" aria-hidden="true" />
              {t("Download")}
            </button>
            {saved && saved === ready?.made ? (
              <p role="status" className="live-in min-w-0 break-words text-sm text-emerald-300">
                {t("Saved {name}.", { name: saved.name })}
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
