"use client";

import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Download, Eye, Loader2 } from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { useLocale, useT, useTp } from "@/lib/locale";
import { missingOf, pickKey, pickOf, storiesOf, storyPick, untiedOf, type BookItem } from "@/lib/book/book-pick-logic";
import { BookContents, itemName } from "./BookContents";
import type { PreparedBook } from "@/lib/book/book-download";
import { BookLookField, useBookLook } from "./BookLook";
import { useBookNotes } from "./book-notes";

const PdfPreviewDialog = lazy(() => import("@/components/pdf/PdfPreviewDialog").then((module) => ({ default: module.PdfPreviewDialog })));

// "Download a PDF book": what goes in it, then the book. A workshop may hold
// the prep of several campaigns, so beside "Everything" each story on the
// board is one press away, with the people, places, fights and maps it uses,
// and any of it can be ticked by hand. What a choice leaves out is said, so
// nothing goes missing in silence.

type Said = { text: string; error: boolean; n: number };

const NAMED = 4;

export function BookDialog({
  campaignId,
  manifest,
  onOpenChange,
}: {
  campaignId: string;
  // The Share form's name, line and credits: the book's cover.
  manifest: Record<string, unknown> & { name: string };
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const tp = useTp();
  const locale = useLocale();
  const [items, setItems] = useState<BookItem[] | null>(null);
  const [theme, setTheme] = useState("");
  const look = useBookLook(theme ? { workshopId: campaignId, theme } : null);
  const [refusal, setRefusal] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const response = await fetch(`/api/campaigns/${campaignId}/dm/bundle/book`).catch(() => null);
      const data = (await response?.json().catch(() => null)) as { items?: BookItem[]; theme?: string; error?: string } | null;
      if (cancelled) return;
      if (!response?.ok || !data?.items) {
        setRefusal(data?.error ?? t("What this workshop holds could not be read. Try again."));
        return;
      }
      setItems(data.items);
      setTheme(data.theme ?? "");
      setTicked(new Set(data.items.map((item) => pickKey(item.kind, item.id))));
    })();
    return () => {
      cancelled = true;
    };
  }, [campaignId, attempt, t]);

  const byKey = useMemo(() => new Map((items ?? []).map((item) => [pickKey(item.kind, item.id), item])), [items]);
  const choices = useMemo(() => {
    const list = items ?? [];
    return storiesOf(list).map((story) => ({ story, keys: storyPick(list, story) }));
  }, [items]);
  const untied = useMemo(() => untiedOf(items ?? [], choices.map((choice) => choice.story)), [items, choices]);
  const missing = useMemo(() => missingOf(items ?? [], ticked), [items, ticked]);

  const everything = byKey.size > 0 && ticked.size === byKey.size;
  const isOnly = (keys: ReadonlySet<string>) => keys.size === ticked.size && [...keys].every((key) => ticked.has(key));
  const story = everything ? undefined : choices.find((choice) => isOnly(choice.keys));
  // With one story that uses everything here, there is nothing to choose.
  const offersStories = choices.some((choice) => choice.keys.size < byKey.size);

  const tick = (keys: Iterable<string>, on: boolean) =>
    setTicked((current) => {
      const next = new Set(current);
      for (const key of keys) {
        if (on) next.add(key);
        else next.delete(key);
      }
      return next;
    });

  // "The premise, Tide, Who rang it and 3 more"
  const listed = (keys: string[]) => {
    const names = keys.slice(0, NAMED).map((key) => itemName(t, byKey.get(key)!)).join(", ");
    return keys.length > NAMED ? t("{names} and {count} more", { names, count: keys.length - NAMED }) : names;
  };

  const failed = (error: unknown) => (error instanceof Error ? error.message : t("That could not be built.", { context: "share.error.build" }));

  async function prepare(list: BookItem[]): Promise<PreparedBook> {
    // The book's setter and the map painters load only when asked for.
    const [{ prepareAdventureBook }, { paintBookMap }] = await Promise.all([import("@/lib/book/book-download"), import("./paint-book-map")]);
    return prepareAdventureBook({
      campaignId,
      manifest,
      only: pickOf(list, ticked),
      paint: paintBookMap,
      t,
      locale,
      fallbackError: t("That could not be built.", { context: "share.error.build" }),
    });
  }

  async function save() {
    if (!items) return;
    setBusy(true);
    setSaid(null);
    const say = (text: string, error: boolean) => setSaid((before) => ({ text, error, n: (before?.n ?? 0) + 1 }));
    try {
      const book = await prepare(items);
      const { savePdf } = await import("@/lib/book/book-download");
      savePdf(await book.pdf(look.worn));
      say(
        [
          book.skippedImages
            ? t("Your book is downloading. {count} pictures stayed out: missing on disk or over the size caps.", { count: book.skippedImages })
            : t("Your book is downloading."),
          book.unpaintedMaps ? tp("{count} map could not be drawn here and stayed out.", "{count} maps could not be drawn here and stayed out.", { count: book.unpaintedMaps }) : "",
        ]
          .filter(Boolean)
          .join(" "),
        false,
      );
    } catch (error) {
      say(failed(error), true);
    } finally {
      setBusy(false);
    }
  }

  // The book as it will be saved, its theme still open to change. What the
  // host sends and the painted maps are kept, so another theme only sets the
  // pages again. Closed and opened anew, an answer to the old choice is not
  // shown for the new one.
  const [preview, setPreview] = useState<{ book: PreparedBook | null; refusal: string } | null>(null);
  const asked = useRef(0);
  async function openPreview() {
    if (!items) return;
    const turn = ++asked.current;
    setSaid(null);
    setPreview({ book: null, refusal: "" });
    const next = await prepare(items).then(
      (book) => ({ book, refusal: "" }),
      (error) => ({ book: null, refusal: failed(error) }),
    );
    if (asked.current === turn) setPreview(next);
  }
  function closePreview() {
    asked.current += 1;
    setPreview(null);
  }
  const prepared = preview?.book ?? null;
  const notes = useBookNotes(prepared);
  const { ready, worn } = look;
  const make = useMemo(() => (prepared && ready ? () => prepared.pdf(worn) : null), [prepared, ready, worn]);

  const choice = (on: boolean) =>
    cn(
      "motion-press flex min-h-10 w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors",
      on ? "border-amber-400/60 bg-amber-400/10 text-amber-50" : "border-stone-700 bg-stone-900/50 text-stone-300 hover:border-stone-500",
    );
  const note = "reveal flex flex-wrap items-center gap-2 rounded-md border border-stone-800 bg-stone-900/40 px-3 py-2 text-xs text-stone-300";

  return (
    <Dialog open onOpenChange={onOpenChange} title={t("Make a PDF book")} icon={<BookOpen className="size-4" aria-hidden="true" />} width="w-[min(94vw,40rem)]">
      <div className="flex flex-col gap-4" data-testid="book-dialog">
        <p className="text-sm text-stone-400">
          {t("“{name}”, laid out like a published adventure to read or print. Its cover and credits are what you wrote on the Share page.", { name: manifest.name })}
        </p>
        {refusal ? (
          <div role="alert" className="motion-shake flex flex-wrap items-center gap-2 text-sm text-red-300">
            {refusal}
            <button type="button" onClick={() => {
                setRefusal("");
                setAttempt((count) => count + 1);
              }}
              className={cn(ui.btnSmall, "min-h-10 sm:min-h-0")}
            >
              {t("Try again")}
            </button>
          </div>
        ) : items === null ? (
          <p className="flex items-center gap-2 text-sm text-stone-400">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {t("Reading the workshop...")}
          </p>
        ) : !items.length ? (
          <p className="text-sm text-stone-400">{t("There is nothing in this workshop to put in a book yet.")}</p>
        ) : (
          <>
            {offersStories ? (
              <section role="group" aria-label={t("What is this book?")} className="flex flex-col gap-1.5">
                <h3 className="text-xs uppercase tracking-wider text-stone-400">{t("What is this book?")}</h3>
                <ul className="stagger grid gap-1.5 sm:grid-cols-2">
                  <li>
                    <button type="button" aria-pressed={everything} onClick={() => setTicked(new Set(byKey.keys()))} className={choice(everything)} data-testid="book-everything">
                      <span className="min-w-0 flex-1">{t("Everything in the workshop")}</span>
                    </button>
                  </li>
                  {choices.map(({ story: entry, keys }) => (
                    <li key={entry.cards[0]}>
                      <button type="button" aria-pressed={!everything && isOnly(keys)} onClick={() => setTicked(keys)} className={choice(!everything && isOnly(keys))} data-testid="book-story">
                        <span className="min-w-0 flex-1 break-words">{t("Only “{story}”", { story: entry.name || t("Untitled") })}</span>
                        <span className="shrink-0 text-xs text-stone-400">{tp("{count} card", "{count} cards", { count: entry.cards.length })}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                {story && untied.length ? (
                  <p className={note} data-testid="book-untied">
                    <span className="min-w-0 flex-1 basis-56">{tp("{count} thing here belongs to no story and stays out: {names}.", "{count} things here belong to no story and stay out: {names}.", { count: untied.length, names: listed(untied) })}</span>
                    <button type="button" onClick={() => tick(untied, true)} className={cn(ui.btnSmall, "motion-press min-h-10 sm:min-h-0")}>
                      {t("Put them in")}
                    </button>
                  </p>
                ) : null}
              </section>
            ) : null}

            <section className="flex flex-col gap-1.5">
              <h3 className="text-xs uppercase tracking-wider text-stone-400">{t("What goes in")}</h3>
              <BookContents items={items} ticked={ticked} onTick={tick} />
              <p className="text-xs text-stone-400">{t("Creatures and homebrew come along with whatever uses them.")}</p>
              {missing.length ? (
                <p className={note} data-testid="book-missing">
                  <span className="min-w-0 flex-1 basis-56">{t("What you ticked uses these, and they stay out: {names}.", { names: listed(missing) })}</span>
                  <button type="button" onClick={() => tick(missing, true)} className={cn(ui.btnSmall, "motion-press min-h-10 sm:min-h-0")}>
                    {t("Put them in")}
                  </button>
                </p>
              ) : null}
            </section>

            <BookLookField choice={look} />

            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => void save()} disabled={busy || !ticked.size} aria-busy={busy} className={cn(ui.btnPrimary, "min-h-10")} data-testid="book-download">
                {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />}
                {busy ? t("Making your book...") : t("Download the book")}
              </button>
              <button type="button" onClick={() => void openPreview()} disabled={busy || !ticked.size} className={cn(ui.btnSecondary, "min-h-10")} data-testid="book-preview">
                <Eye className="size-4" aria-hidden="true" />
                {t("Preview")}
              </button>
              {said ? (
                <p key={said.n} role={said.error ? "alert" : "status"} className={cn("min-w-0 flex-1 basis-56 text-sm", said.error ? "motion-shake text-red-300" : "live-in text-emerald-300")} data-testid="book-said">
                  {said.text}
                </p>
              ) : null}
            </div>
          </>
        )}
      </div>
      {preview ? (
        <Suspense fallback={null}>
          <PdfPreviewDialog title={t("Preview")} make={make} notes={notes} refusal={preview.refusal} onOpenChange={(open) => (open ? undefined : closePreview())}>
            <BookLookField choice={look} />
          </PdfPreviewDialog>
        </Suspense>
      ) : null}
    </Dialog>
  );
}
