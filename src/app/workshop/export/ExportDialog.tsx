"use client";

import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { ChevronDown, Download, Eye, FileOutput, Loader2 } from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { useLocale, useT, useTp } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { downloadBlob } from "@/lib/download";
import { readLoad } from "@/lib/load-state";
import { EXPORT_FORMAT_HINTS, EXPORT_FORMAT_INFO, EXPORT_FORMATS, type ExportEntry, type ExportFormat } from "@/lib/entry-export/export-entry-logic";
import { downloadOf, runExport, type ExportResult } from "@/lib/entry-export/export-run-logic";
import { entryStatus, exportEntriesOf, type ShelfRow } from "@/lib/entry-export/shelf-entries-logic";
import { KIND_GLYPHS } from "@/app/workshop/homebrew/HomebrewIcon";
import { BookLookField, useBookLook } from "@/app/workshop/book/BookLook";
import { GameIcon } from "@/components/ui/GameIcon";

const PdfPreviewDialog = lazy(() => import("@/components/pdf/PdfPreviewDialog").then((module) => ({ default: module.PdfPreviewDialog })));

// "Export": the author's creatures and homebrew set as a PDF to read and
// print (src/lib/book), or written in another tool's files
// (src/lib/entry-export). Opened from one
// entry (that entry ticked), from a shelf (its kind ticked) or from the
// workshop's Share panel (everything ticked); the list is always the whole
// shelf, so a selection is a few more ticks away. Each format says what it
// holds, an entry with no known licence says why it stays, and what a
// format has no place for is listed before anything is saved.

const KIND_WORDS: Record<ExportEntry["kind"], string> = { monster: "Creature", spell: "Spell", item: "Item", feat: "Feat", option_pool: "Option list", race: "Species", class: "Class", archetype: "Subclass", background: "Background", enhancement: "Enhancement", language: "Language", hazard: "Hazard" };

export function ExportDialog({
  open,
  onOpenChange,
  preselect,
  title = "",
  author = "",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Which entries start ticked.
  preselect: (entry: ExportEntry) => boolean;
  // The collection's name and its author, for the formats that credit them.
  title?: string;
  author?: string;
}) {
  const t = useT();
  const tp = useTp();
  const locale = useLocale();
  // The PDF is set with the book's typefaces, which an older host has not got.
  const offersPdf = hostOffers(useCapabilities(), "adventureBook");
  const formats = EXPORT_FORMATS.filter((value) => value !== "pdf" || offersPdf);
  const [entries, setEntries] = useState<ExportEntry[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [format, setFormat] = useState<ExportFormat>("5etools");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [name, setName] = useState(title);
  const [credit, setCredit] = useState(author);
  const look = useBookLook(null, open && format === "pdf");
  const [previewing, setPreviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; error: boolean; n: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoadError("");
    void readLoad<{ entries?: ShelfRow[] }>(t, fetch("/api/homebrew"), t("Your shelf")).then((outcome) => {
      if (cancelled) return;
      if (outcome.error !== null) {
        setLoadError(outcome.error);
        return;
      }
      const list = exportEntriesOf(outcome.payload.entries ?? []);
      setEntries(list);
      const start = list.filter(preselect);
      setPicked(new Set(start.map((entry) => entry.id)));
      // A class or a background goes in no other tool's file, so a shelf of
      // them opens on the one format that holds it.
      if (offersPdf && start.length && !start.some((entry) => EXPORT_FORMAT_INFO["5etools"].kinds.includes(entry.kind))) setFormat("pdf");
    });
    return () => {
      cancelled = true;
    };
    // The ticks are set once per opening, not on every parent render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, attempt]);

  const context = useMemo(() => ({ title: name.trim() || t("My homebrew"), author: credit.trim(), now: new Date() }), [name, credit, t]);
  const chosen = useMemo(() => (entries ?? []).filter((entry) => picked.has(entry.id)), [entries, picked]);
  const result: ExportResult | null = useMemo(() => (chosen.length ? runExport(format, chosen, context) : null), [chosen, format, context]);
  const info = EXPORT_FORMAT_INFO[format];

  function toggle(id: string) {
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function save() {
    if (!result) return;
    setBusy(true);
    try {
      if (format === "pdf") {
        const [{ collectionPdf }, { savePdf }] = await Promise.all([import("@/lib/book/collection-download"), import("@/lib/book/book-download")]);
        const file = savePdf(await collectionPdf(chosen, context, { t, locale, worn: look.worn }));
        setSaid((before) => ({ text: t("Saved {name}.", { name: file }), error: false, n: (before?.n ?? 0) + 1 }));
        return;
      }
      const file = downloadOf(result, context);
      if (!file) {
        setSaid((before) => ({ text: t("Nothing ticked can go in this format."), error: true, n: (before?.n ?? 0) + 1 }));
        return;
      }
      downloadBlob(file.name, new Blob([file.bytes.slice()], { type: file.mime }));
      setSaid((before) => ({ text: t("Saved {name}.", { name: file.name }), error: false, n: (before?.n ?? 0) + 1 }));
    } catch (error) {
      setSaid((before) => ({ text: error instanceof Error ? error.message : t("The export could not be made. Try again."), error: true, n: (before?.n ?? 0) + 1 }));
    } finally {
      setBusy(false);
    }
  }

  // The collection as the preview shows it, set again when its theme changes.
  const { worn, ready: themesRead } = look;
  const make = useMemo(
    () => (previewing && themesRead ? async () => (await import("@/lib/book/collection-download")).collectionPdf(chosen, context, { t, locale, worn }) : null),
    [previewing, themesRead, chosen, context, t, locale, worn],
  );
  const ready = result?.included.length ?? 0;
  const lost = result?.lost ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t("Export creatures and homebrew")} icon={<FileOutput className="size-4" aria-hidden="true" />} width="w-[min(94vw,42rem)]">
      <div className="flex flex-col gap-4" data-testid="export-dialog">
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1 text-xs uppercase tracking-wider text-stone-400">{t("Format")}</legend>
          <div role="radiogroup" aria-label={t("Format")} className="stagger grid gap-1.5 sm:grid-cols-2">
            {formats.map((value) => (
              <label
                key={value}
                className={cn(
                  "motion-press flex min-h-10 cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm transition-colors focus-within:ring-2 focus-within:ring-amber-400/50",
                  format === value ? "border-amber-400/60 bg-amber-400/10 text-amber-50" : "border-stone-700 bg-stone-900/50 text-stone-300 hover:border-stone-500",
                )}
              >
                <input type="radio" name="export-format" value={value} checked={format === value} onChange={() => setFormat(value)} className="mt-1 accent-amber-400" data-testid={`export-format-${value}`} />
                <span className="flex flex-col">
                  <span className="font-medium">{EXPORT_FORMAT_INFO[value].label}</span>
                  <span className="text-xs text-stone-400">{t(EXPORT_FORMAT_HINTS[value])}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {format === "5etools" || format === "pdf" ? (
          // Only these name a collection and its authors: in the file's
          // sources, or on the cover.
          <div className="reveal grid gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs text-stone-400">
              {t("Collection name")}
              <input value={name} onChange={(event) => setName(event.target.value.slice(0, 80))} placeholder={t("My homebrew")} className={cn(ui.input, "min-h-10")} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-stone-400">
              {t("Author, as credited (optional)")}
              <input value={credit} onChange={(event) => setCredit(event.target.value.slice(0, 80))} className={cn(ui.input, "min-h-10")} />
            </label>
          </div>
        ) : null}

        {format === "pdf" ? (
          <div className="reveal">
            <BookLookField choice={look} />
          </div>
        ) : null}

        <section className="flex flex-col gap-1.5" aria-label={t("What to export")}>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xs uppercase tracking-wider text-stone-400">{t("What to export")}</h3>
            {entries?.length ? (
              <>
                <button type="button" onClick={() => setPicked(new Set(entries.map((entry) => entry.id)))} className={cn(ui.btnSmall, "motion-press min-h-10 sm:min-h-0")}>
                  {t("All", { context: "export.pick" })}
                </button>
                <button type="button" onClick={() => setPicked(new Set())} className={cn(ui.btnSmall, "motion-press min-h-10 sm:min-h-0")}>
                  {t("None", { context: "export.pick" })}
                </button>
              </>
            ) : null}
          </div>
          {loadError ? (
            <div role="alert" className="motion-shake flex flex-wrap items-center gap-2 text-sm text-red-300">
              {loadError}
              <button type="button" onClick={() => setAttempt((count) => count + 1)} className={ui.btnSmall}>
                {t("Try again")}
              </button>
            </div>
          ) : entries === null ? (
            <p className="flex items-center gap-2 text-sm text-stone-400">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {t("Opening your shelf...")}
            </p>
          ) : !entries.length ? (
            <p className="text-sm text-stone-400">{t("Nothing on your shelf to export yet. Build a creature in the Bestiary, or a spell, item or feat in Homebrew, and it is listed here.")}</p>
          ) : (
            <ul className="stagger max-h-64 space-y-1 overflow-y-auto pr-1">
              {entries.map((entry) => {
                const status = entryStatus(entry, format);
                return (
                  <li key={entry.id}>
                    <label className={cn("flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-stone-800/60", status.state !== "ready" && "opacity-70")}>
                      <input type="checkbox" checked={picked.has(entry.id)} onChange={() => toggle(entry.id)} className="size-4 accent-amber-400" data-testid="export-entry" />
                      <GameIcon icon={{ kind: "glyph", key: entry.kind === "monster" ? "system-bestiary" : KIND_GLYPHS[entry.kind] }} size="size-5" />
                      <span className="min-w-0 flex-1 truncate text-stone-100">{entry.name}</span>
                      <span className="text-[11px] text-stone-500">{t(KIND_WORDS[entry.kind])}</span>
                      {status.state === "ready" && status.ai ? <span className="rounded-full bg-violet-950/60 px-1.5 text-[10px] uppercase tracking-wider text-violet-300">{t("AI-drafted")}</span> : null}
                      {status.state === "ready" && status.srd ? <span className="rounded-full bg-sky-950/60 px-1.5 text-[10px] uppercase tracking-wider text-sky-300">{t("SRD 5.1")}</span> : null}
                      {status.state === "refused" ? <span className="rounded-full bg-amber-950/60 px-1.5 text-[10px] uppercase tracking-wider text-amber-300">{t("Stays yours")}</span> : null}
                      {status.state === "elsewhere" ? <span className="text-[11px] text-stone-500">{t("not in this format")}</span> : null}
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {result ? (
          <div className="reveal flex flex-col gap-2 text-sm" data-testid="export-summary">
            <p className="text-stone-300">
              {ready
                ? result.files.length > 1
                  ? tp("{count} entry, as a zip of {files} files.", "{count} entries, as a zip of {files} files.", { count: ready, files: result.files.length })
                  : tp("{count} entry, as one {format} file.", "{count} entries, as one {format} file.", { count: ready, format: info.label })
                : t("Nothing ticked can go in this format.")}
            </p>
            {result.refused.length ? (
              <ul className="space-y-1 text-xs text-amber-300" data-testid="export-refused">
                {result.refused.map((entry) => (
                  <li key={entry.name}>{t(entry.reason)}</li>
                ))}
              </ul>
            ) : null}
            {result.skipped.length ? (
              <p className="text-xs text-stone-500">
                {tp("{count} ticked entry is not in this format: {names}.", "{count} ticked entries are not in this format: {names}.", { count: result.skipped.length, names: result.skipped.map((entry) => entry.name).join(", ") })}
              </p>
            ) : null}
            {lost.length ? (
              <details className="group rounded-md border border-stone-800 px-2 py-1 text-xs text-stone-400" data-testid="export-lost">
                <summary className="flex min-h-10 cursor-pointer list-none items-center gap-1 sm:min-h-0">
                  <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden="true" />
                  {tp("What this format has no place for, in {count} entry", "What this format has no place for, in {count} entries", { count: lost.length })}
                </summary>
                <ul className="reveal mt-1 space-y-1 pl-4">
                  {lost.map((entry) => (
                    <li key={entry.name}>
                      <span className="text-stone-300">{entry.name}:</span> {entry.what.map((line) => t(line)).join(" ")}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void save()} disabled={busy || !ready} className={cn(ui.btnPrimary, "min-h-10")} data-testid="export-download">
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />}
            {t("Download")}
          </button>
          {format === "pdf" ? (
            <button type="button" onClick={() => setPreviewing(true)} disabled={busy || !ready} className={cn(ui.btnSecondary, "min-h-10")} data-testid="export-preview">
              <Eye className="size-4" aria-hidden="true" />
              {t("Preview")}
            </button>
          ) : null}
          {said ? (
            <p key={said.n} role={said.error ? "alert" : "status"} className={cn("text-xs", said.error ? "motion-shake text-red-400" : "live-in text-emerald-400")} data-testid="export-said">
              {said.text}
            </p>
          ) : null}
        </div>
      </div>
      {previewing ? (
        <Suspense fallback={null}>
          <PdfPreviewDialog title={t("Preview")} make={make} onOpenChange={setPreviewing}>
            <BookLookField choice={look} />
          </PdfPreviewDialog>
        </Suspense>
      ) : null}
    </Dialog>
  );
}
