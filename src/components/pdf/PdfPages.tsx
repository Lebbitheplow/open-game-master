"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { ScrollStrip } from "@/components/ui/ScrollStrip";
import { cn } from "@/lib/cn";
import { prefersReducedMotion } from "@/lib/effects-mode";
import { useT } from "@/lib/locale";
import { ui } from "@/lib/ui";

// A finished PDF to leaf through: one page large, the others small below it.
// The pages are the file's own, drawn by the reader the adventure import
// ships (/pdfjs), so what is seen is what is saved.

// About 145 dots to the inch: sharp fitted to the window and still readable
// once enlarged.
const PAGE_HEIGHT = 1600;
const THUMB_HEIGHT = 180;

// One page, drawn beside the one it replaces, which stays until the new one
// is ready: nothing blinks white between two pages or two themes.
function PageDrawing({ doc, page, height, className, onFail }: { doc: PDFDocumentProxy; page: number; height: number; className: string; onFail?: () => void }) {
  const host = useRef<HTMLSpanElement>(null);
  const failed = useRef(onFail);
  useEffect(() => {
    failed.current = onFail;
  }, [onFail]);
  useEffect(() => {
    let live = true;
    let stop: (() => void) | null = null;
    void (async () => {
      const sheet = await doc.getPage(page);
      if (!live) return;
      const viewport = sheet.getViewport({ scale: height / sheet.getViewport({ scale: 1 }).height });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("no canvas");
      const drawing = sheet.render({ canvas, canvasContext: context, viewport });
      stop = () => drawing.cancel();
      await drawing.promise;
      if (!live) return;
      const last = Number((host.current?.firstElementChild as HTMLElement | null)?.dataset.page ?? 0);
      canvas.className = cn(className, !last && "live-in");
      canvas.dataset.page = String(page);
      host.current?.replaceChildren(canvas);
      // A turned page slides in from its side. It never fades: that would
      // show the empty window behind it at every turn.
      if (last && last !== page && !prefersReducedMotion()) {
        canvas.animate([{ transform: `translateX(${last < page ? 18 : -18}px)` }, { transform: "none" }], { duration: 180, easing: "ease-out" });
      }
    })().catch(() => {
      if (live) failed.current?.();
    });
    return () => {
      live = false;
      stop?.();
    };
  }, [doc, page, height, className]);
  return <span ref={host} aria-hidden="true" className="contents" />;
}

// A small page, drawn once it comes near: a long book has hundreds.
function Thumb({ doc, page, current, onPick }: { doc: PDFDocumentProxy; page: number; current: boolean; onPick: () => void }) {
  const t = useT();
  const button = useRef<HTMLButtonElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const element = button.current;
    if (!element) return;
    const watch = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && setNear(true), { rootMargin: "200px" });
    watch.observe(element);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (current) button.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [current]);
  return (
    <button
      ref={button}
      type="button"
      onClick={onPick}
      aria-label={t("Page {page}", { page })}
      aria-current={current ? "page" : undefined}
      className={cn("motion-press h-20 w-16 shrink-0 overflow-hidden rounded border-2 bg-stone-900 transition-colors", current ? "border-amber-400" : "border-stone-700 hover:border-stone-500")}
    >
      {near ? <PageDrawing doc={doc} page={page} height={THUMB_HEIGHT} className="size-full object-contain" /> : null}
    </button>
  );
}

const FITTED = "max-h-full max-w-full rounded-sm shadow-elev-2";
const ENLARGED = "h-auto w-[56rem] max-w-none rounded-sm shadow-elev-2";

export function PdfPages({ doc }: { doc: PDFDocumentProxy }) {
  const t = useT();
  const [asked, setPage] = useState(1);
  const [large, setLarge] = useState(false);
  const [failed, setFailed] = useState<string>("");
  const touch = useRef<{ x: number; y: number } | null>(null);
  const pages = doc.numPages;
  // A shorter file after another choice stays on its last page.
  const page = Math.min(asked, pages);
  const key = `${doc.fingerprints[0]}:${page}`;
  const go = (next: number) => setPage(Math.max(1, Math.min(pages, next)));

  // The arrow keys turn the page wherever the focus is, but for a list or a
  // field, which have their own use for them, and a page being panned.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || large || pages < 2) return;
      if (!(event.target instanceof Element) || event.target.closest('[role="menu"], input, textarea, select, [role="radiogroup"]')) return;
      const step = event.key === "ArrowRight" || event.key === "PageDown" ? 1 : event.key === "ArrowLeft" || event.key === "PageUp" ? -1 : 0;
      if (!step) return;
      event.preventDefault();
      setPage((now) => Math.max(1, Math.min(pages, Math.min(now, pages) + step)));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [large, pages]);

  const step = cn(ui.iconAction, "motion-press grid size-10 shrink-0 place-items-center text-stone-200 opacity-100 disabled:opacity-30");
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="pdf-pages">
      <div
        role="img"
        aria-label={t("Page {page} of {pages}", { page, pages })}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- an enlarged page scrolls inside its own box, so keyboard users need a Tab stop to scroll it
        tabIndex={large ? 0 : undefined}
        onTouchStart={(event) => {
          touch.current = !large && event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
        }}
        onTouchEnd={(event) => {
          const from = touch.current;
          touch.current = null;
          if (!from) return;
          const [dx, dy] = [event.changedTouches[0].clientX - from.x, event.changedTouches[0].clientY - from.y];
          if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) go(page + (dx < 0 ? 1 : -1));
        }}
        className={cn("h-[46vh] rounded-md bg-stone-900/60 p-2 md:h-[62vh]", large ? "overflow-auto" : "flex items-center justify-center overflow-hidden")}
      >
        <PageDrawing doc={doc} page={page} height={PAGE_HEIGHT} className={large ? ENLARGED : FITTED} onFail={() => setFailed(key)} />
      </div>
      {failed === key ? (
        <p role="alert" className="motion-shake text-sm text-red-300">
          {t("This page could not be drawn here. The download still holds it.")}
        </p>
      ) : null}
      <div className="flex items-center justify-center gap-2">
        <button type="button" onClick={() => go(page - 1)} disabled={page <= 1} aria-label={t("Previous page")} className={step}>
          <ChevronLeft className="size-5" aria-hidden="true" />
        </button>
        <span className="min-w-28 text-center text-sm tabular-nums text-stone-300" aria-live="polite" data-testid="pdf-page">
          {t("Page {page} of {pages}", { page, pages })}
        </span>
        <button type="button" onClick={() => go(page + 1)} disabled={page >= pages} aria-label={t("Next page")} className={step}>
          <ChevronRight className="size-5" aria-hidden="true" />
        </button>
        <button type="button" onClick={() => setLarge((now) => !now)} aria-label={large ? t("Zoom out") : t("Zoom in")} className={step} data-testid="pdf-zoom">
          {large ? <ZoomOut className="size-5" aria-hidden="true" /> : <ZoomIn className="size-5" aria-hidden="true" />}
        </button>
      </div>
      {pages > 1 ? (
        <ScrollStrip className="flex gap-1.5 pb-1">
          {Array.from({ length: pages }, (_, index) => (
            <Thumb key={index} doc={doc} page={index + 1} current={page === index + 1} onPick={() => setPage(index + 1)} />
          ))}
        </ScrollStrip>
      ) : null}
    </div>
  );
}
