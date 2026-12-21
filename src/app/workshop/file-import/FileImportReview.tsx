"use client";

import { AlertTriangle, Check, ChevronDown, ExternalLink, Loader2, Lock, Minus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { textKey } from "@/lib/language/text-logic";
import { ui } from "@/lib/ui";
import { useT, useTp } from "@/lib/locale";
import { Select } from "@/components/ui/Select";
import { SectionHead } from "@/components/ui/SectionHead";
import { Field } from "@/app/workshop/kit";
import { licenceLabel } from "@/app/workshop/ProvenanceLine";
import { LICENCES, PRIVATE_LINE, type Licence } from "@/lib/provenance/provenance-logic";
import { FILE_FORMAT_LABELS, type EntryKind, type FileRead, type ForeignEntry } from "@/lib/format-import/format-logic";
import { bundleFromReviews, IMPORT_CEILINGS, KIND_LABELS, KIND_ORDER, REVIEW_BATCH, reviewRequest, type EntryReview } from "@/lib/format-import/review-logic";

// "Import from a file", the second step: what a 5etools, Improved
// Initiative, Fight Club 5e or Fantasy Statblocks file holds, entry by
// entry, grouped by kind, each ticked unless the books already have it,
// with what could not be read said under it and a creature's Match to SRD
// 5.1 beside it. The server checks the entries a batch at a time
// (/api/workshops/import-file), so a file of hundreds stays responsive and
// the list fills as it goes. Nothing is written here: the ticks become a
// workshop bundle, which the bundle import's own preview shows next.

// Rows a group shows before "Show all", so a file of hundreds draws fast.
const SHOWN = 30;

type Props = {
  read: FileRead;
  fileName: string;
  busy: boolean;
  onReady: (bundleText: string, notes: string[]) => void;
  onCancel: () => void;
};

async function postReviews(entries: ReturnType<typeof reviewRequest>[], srd: Record<string, string | null>, failed: string): Promise<EntryReview[]> {
  const response = await fetch("/api/workshops/import-file", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ entries, srd }),
  }).catch(() => null);
  if (!response) throw new Error(failed);
  const data = (await response.json().catch(() => ({}))) as { reviews?: EntryReview[]; error?: string };
  if (!response.ok || !data.reviews) throw new Error(data.error || failed);
  return data.reviews;
}

const safeUrl = (url: string) => (/^https?:\/\//i.test(url) ? url : "");

export function FileImportReview({ read, fileName, busy, onReady, onCancel }: Props) {
  const t = useT();
  const tp = useTp();
  const [reviews, setReviews] = useState<Map<string, EntryReview>>(new Map());
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [licence, setLicence] = useState<Licence>("unknown");
  const [shownAll, setShownAll] = useState<Set<EntryKind>>(new Set());
  const [matching, setMatching] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const cancelled = useRef(false);

  const fileSpells = useMemo(() => new Set(read.entries.filter((entry) => entry.kind === "spell").map((entry) => textKey(entry.name))), [read]);

  // The server checks the file a batch at a time; each batch lands in the
  // list as it comes, its entries ticked as the review says.
  useEffect(() => {
    cancelled.current = false;
    const missing = read.entries.filter((entry) => !reviews.has(entry.id));
    if (!missing.length) return;
    void (async () => {
      for (let at = 0; at < missing.length; at += REVIEW_BATCH) {
        if (cancelled.current) return;
        const batch = missing.slice(at, at + REVIEW_BATCH);
        try {
          const answered = await postReviews(batch.map((entry) => reviewRequest(entry, fileSpells)), {}, t("Could not reach the server. Nothing was imported; try again."));
          if (cancelled.current) return;
          setReviews((current) => {
            const next = new Map(current);
            for (const review of answered) next.set(review.id, review);
            return next;
          });
          setTicked((current) => {
            const next = new Set(current);
            for (const review of answered) if (review.ok && review.ticked) next.add(review.id);
            return next;
          });
        } catch (thrown) {
          setError(thrown instanceof Error ? thrown.message : t("Could not reach the server. Nothing was imported; try again."));
          return;
        }
      }
    })();
    return () => {
      cancelled.current = true;
    };
    // `attempt` reruns the check after an error; the reviews already in
    // are kept.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [read, attempt]);

  const groups = KIND_ORDER.map((kind) => ({ kind, entries: read.entries.filter((entry) => entry.kind === kind) })).filter((group) => group.entries.length);
  const tickable = (entry: ForeignEntry) => reviews.get(entry.id)?.ok === true;
  const tickedCount = read.entries.filter((entry) => ticked.has(entry.id) && tickable(entry)).length;
  const checked = read.entries.filter((entry) => reviews.has(entry.id)).length;
  // Still checking while entries wait for the server, unless it failed.
  const checking = checked < read.entries.length && !error;

  const toggle = (ids: string[], on: boolean) =>
    setTicked((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  async function match(entry: ForeignEntry, srd: string | null) {
    setMatching(entry.id);
    try {
      const [review] = await postReviews([reviewRequest(entry, fileSpells)], { [entry.id]: srd }, t("Could not reach the server. Nothing was imported; try again."));
      if (review) setReviews((current) => new Map(current).set(review.id, review));
    } catch (thrown) {
      setError(thrown instanceof Error ? thrown.message : String(thrown));
    } finally {
      setMatching(null);
    }
  }

  function confirm() {
    const built = bundleFromReviews({ fileName, format: read.format, title: read.title, credits: read.credits }, read.entries, reviews, ticked, licence, new Date().toISOString());
    const notes = built.over.length
      ? [t("A workshop import takes up to {monsters} creatures and {homebrew} other entries; these wait for a second import: {list}.", { monsters: IMPORT_CEILINGS.monsters, homebrew: IMPORT_CEILINGS.homebrew, list: built.over.slice(0, 8).join(", ") })]
      : [];
    onReady(JSON.stringify(built.bundle), notes);
  }

  const credit = read.credits.length === 1 ? read.credits[0] : null;
  const creditLine = credit
    ? [
        credit.authors.length ? t("by {names}", { names: credit.authors.join(", ") }) : "",
        credit.convertedBy.length ? t("converted by {names}", { names: credit.convertedBy.join(", ") }) : "",
        credit.version ? t("version {version}", { version: credit.version }) : "",
        credit.released ? t("released {date}", { date: credit.released }) : "",
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  return (
    <div className={`${ui.card} reveal mt-3 w-full p-4`} data-testid="file-import-review">
      <SectionHead title={read.title} glyph="system-share" />
      <p className="text-sm text-stone-400">
        {t("Read from {file}, a {format} file.", { file: fileName, format: FILE_FORMAT_LABELS[read.format] })}
      </p>
      {creditLine ? (
        <p className="reveal mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-stone-500">
          <span>{creditLine}</span>
          {credit && safeUrl(credit.url) ? (
            <a href={safeUrl(credit.url)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-amber-300/90 underline-offset-2 hover:underline focus-visible:underline">
              {t("Where it comes from")}
              <ExternalLink className="size-3" aria-hidden="true" />
            </a>
          ) : null}
        </p>
      ) : null}

      {read.notes.length ? (
        <ul className="stagger mt-2 space-y-1">
          {read.notes.map((note) => (
            <li key={note} className="reveal text-xs text-stone-400">
              {t(note)}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-3 max-w-md">
        <Field label={t("Licence")} hint={t("What others may do with these entries. Most files say nothing; with an unknown licence they stay yours.")}>
          <Select label={t("Licence")} value={licence} onChange={(value) => setLicence(value as Licence)} options={LICENCES.map((value) => ({ value, label: licenceLabel(t, value) }))} />
        </Field>
        {licence === "unknown" ? (
          <p className="reveal mt-1.5 flex items-start gap-1.5 text-xs text-amber-200/90">
            <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {t(PRIVATE_LINE)}
          </p>
        ) : null}
      </div>

      <div className="mt-3" role="status" aria-live="polite">
        {checking ? (
          <div className="reveal">
            <p className="flex items-center gap-1.5 text-xs text-stone-400">
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              {t("Checking the entries: {done} of {total}", { done: checked, total: read.entries.length })}
            </p>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-stone-800">
              <div className="h-full rounded-full bg-amber-400/70 transition-[width] duration-300 ease-out" style={{ width: `${Math.round((checked / Math.max(1, read.entries.length)) * 100)}%` }} />
            </div>
          </div>
        ) : null}
      </div>

      {error ? (
        <div className="motion-shake mt-2 flex flex-wrap items-center gap-2 text-sm text-red-300">
          <span>{error}</span>
          <button type="button" className={ui.btnSmall} onClick={() => {
              setError("");
              setAttempt((value) => value + 1);
            }}>
            {t("Try again")}
          </button>
        </div>
      ) : null}

      <div className="stagger mt-3 space-y-3">
        {groups.map(({ kind, entries }) => {
          const ready = entries.filter(tickable);
          const on = ready.filter((entry) => ticked.has(entry.id)).length;
          const state = on === 0 ? false : on === ready.length ? true : "mixed";
          // Said once the server has answered: one still being checked is not yet something to check.
          const toCheck = entries.filter((entry) => reviews.has(entry.id) && (entry.unread.length || !reviews.get(entry.id)?.ok)).length;
          const all = shownAll.has(kind) || entries.length <= SHOWN;
          const visible = all ? entries : entries.slice(0, SHOWN);
          return (
            <section key={kind} className="reveal rounded-lg border border-stone-800/80 p-2" data-testid={`file-import-group-${kind}`}>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={state}
                  disabled={!ready.length}
                  onClick={() => toggle(ready.map((entry) => entry.id), state !== true)}
                  className={cn(ui.btnSmall, "motion-press min-h-10 gap-1.5 normal-case sm:min-h-8", state === true && "border-amber-500/60 text-amber-100")}
                >
                  {state === "mixed" ? <Minus className="size-3.5 text-amber-300" aria-hidden="true" /> : <Check className={cn("size-3.5 transition-opacity duration-200", state ? "text-amber-300" : "opacity-20")} aria-hidden="true" />}
                  {t("{kind}: {on} of {total} ticked", { kind: t(KIND_LABELS[kind].many), on, total: entries.length })}
                </button>
                {toCheck ? (
                  <span className="flex items-center gap-1 text-xs text-amber-200/80">
                    <AlertTriangle className="size-3.5" aria-hidden="true" />
                    {tp("{count} to check", "{count} to check", { count: toCheck })}
                  </span>
                ) : null}
              </div>
              <ul className="stagger-up mt-2 space-y-1.5">
                {visible.map((entry) => (
                  <EntryRow
                    key={entry.id}
                    entry={entry}
                    review={reviews.get(entry.id) ?? null}
                    on={ticked.has(entry.id)}
                    onToggle={(value) => toggle([entry.id], value)}
                    matching={matching === entry.id}
                    onMatch={(srd) => void match(entry, srd)}
                  />
                ))}
              </ul>
              {!all ? (
                <button type="button" className={cn(ui.btnSmall, "motion-press mt-2 min-h-10 sm:min-h-8")} onClick={() => setShownAll((current) => new Set(current).add(kind))}>
                  {t("Show all {count}", { count: entries.length })}
                  <ChevronDown className="size-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </section>
          );
        })}
      </div>

      <p className="mt-3 text-xs text-stone-500">{t("Next you see the import as a workshop bundle, and nothing is written until you import it.")}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={confirm} disabled={busy || checking || tickedCount === 0} className={ui.btnPrimary} data-testid="file-import-continue">
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
          {tickedCount === 0 ? t("Tick something to import") : tp("Review {count} entry", "Review {count} entries", { count: tickedCount })}
        </button>
        <button type="button" onClick={onCancel} className={ui.btnSecondary}>
          {t("Cancel")}
        </button>
      </div>
    </div>
  );
}

function EntryRow({
  entry,
  review,
  on,
  onToggle,
  matching,
  onMatch,
}: {
  entry: ForeignEntry;
  review: EntryReview | null;
  on: boolean;
  onToggle: (on: boolean) => void;
  matching: boolean;
  onMatch: (srd: string | null) => void;
}) {
  const t = useT();
  const ok = review?.ok === true;
  const name = review?.name ?? entry.name;
  const lines = [...entry.notes, ...(review?.notes ?? [])];
  const options = review?.match?.options ?? [];
  return (
    <li className={cn("reveal rounded-md px-2 py-1.5", on && ok ? "bg-amber-400/5" : "")} data-testid="file-import-entry">
      <div className="flex flex-wrap items-start gap-2">
        <button
          type="button"
          role="checkbox"
          aria-checked={ok && on}
          aria-label={t("Import {name}", { name })}
          disabled={!ok}
          onClick={() => onToggle(!on)}
          className={cn("motion-press mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-md border border-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60 sm:size-7", ok && on ? "border-amber-500/70 bg-amber-400/15" : "", !ok && "opacity-50")}
        >
          {review ? <Check className={cn("size-4 transition-opacity duration-200", ok && on ? "text-amber-300" : "opacity-0")} aria-hidden="true" /> : <Loader2 className="size-3.5 animate-spin text-stone-500" aria-hidden="true" />}
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-stone-200">
            {name}
            {entry.edition === "2024" ? <span className="ml-2 rounded border border-sky-400/40 px-1 text-[11px] text-sky-200/90">{t("2024 printing")}</span> : null}
            {review?.summary ? <span className="ml-2 text-xs text-stone-500">{review.summary}</span> : null}
          </p>
          {review && !review.ok && review.problem ? <p className="text-xs text-red-300/90">{t("Cannot be imported: {problem}", { problem: review.problem })}</p> : null}
          {entry.unread.length ? (
            <ul className="mt-0.5 space-y-0.5">
              {entry.unread.map((line) => (
                <li key={line} className="flex items-start gap-1 text-xs text-amber-200/85">
                  <AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
                  {t(line)}
                </li>
              ))}
            </ul>
          ) : null}
          {lines.length ? (
            <ul className="mt-0.5 space-y-0.5">
              {lines.map((line) => (
                <li key={line} className="text-xs text-stone-400">
                  {t(line)}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        {review?.kind === "monster" && options.length ? (
          <div className="w-full sm:w-56">
            <Select
              size="sm"
              label={t("Match to SRD 5.1 for {name}", { name })}
              value={review.match?.current ?? ""}
              disabled={matching}
              onChange={(value) => onMatch(value === "__own" ? null : value)}
              options={[
                { value: "__own", label: t("Keep its own numbers") },
                ...options.map((option) => ({
                  value: option.name,
                  label: t("Plays as the SRD 5.1 {name}", { name: option.name }),
                  hint: [option.detail, option.name === review.match?.suggested ? (review.match.how === "name" ? t("same name") : review.match.how === "based" ? t("built on it") : t("closest")) : ""].filter(Boolean).join(" · "),
                })),
              ]}
              placeholder={t("Keep its own numbers")}
            />
          </div>
        ) : null}
      </div>
    </li>
  );
}
