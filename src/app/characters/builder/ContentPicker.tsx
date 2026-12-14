"use client";

import { spellDisplayData } from "@/lib/i18n/spell-display-logic";

import { Loader2, Plus } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { cn } from "@/lib/cn";
import { BookLine } from "@/components/ui/BookLine";
import { InfoButton } from "@/components/ui/InfoDialog";
import { describeContentEntry, describeSpellDisplayEntry, spellSummary } from "@/lib/help";
import { useContentSearch, type PickerEntry } from "./useContentSearch";
import { useLocale, useT, useTp } from "@/lib/locale";
import { contentName } from "@/lib/content/names";
import { displayText } from "@/lib/i18n/display";
import { LocalizedText } from "@/components/ui/LocalizedText";


export type { PickerEntry } from "./useContentSearch";

// Debounced search-and-add against /api/content/[kind]. Used for spells,
// items, and feats in the character builder.
//
// The results render inline rather than absolutely positioned. Every caller
// now sits inside a pane that scrolls on its own (a wizard step, a dialog),
// and an absolute list is clipped by that pane's overflow: the rows arrive,
// draw below the fold and never appear, which reads as "no results" for a
// search that in fact found ninety. MultiContentPicker learned this first.
export default function ContentPicker({
  kind,
  extraParams = {},
  placeholder,
  onPick,
  renderMeta,
  hide,
  judge,
}: {
  kind: "spells" | "items" | "feats";
  extraParams?: Record<string, string>;
  placeholder: string;
  onPick: (entry: PickerEntry) => void;
  renderMeta?: (entry: PickerEntry) => string;
  // Rows the caller does not offer here, left out of the list.
  hide?: (entry: PickerEntry) => boolean;
  // A feat's prerequisite as judged (featPrereqs.ts): the note is written
  // under the row and read as its description, and a blocked row cannot
  // be picked.
  judge?: (entry: PickerEntry) => { blocked: boolean; note: string } | null;
}) {
  const t = useT();
  const tp = useTp();
  const locale = useLocale();
  // A feat's row name reads in the reader's language (the official maps; a
  // homebrew row stays its author's words) while the pick itself stores the
  // row's own English name.
  const rowName = (entry: PickerEntry) => (locale === "ru" || kind === "feats" ? contentName(kind, entry, locale) : entry.name);
  const { query, setQuery, results: found, setResults, open, setOpen, loading, unavailable, failed, unadmitted } =
    useContentSearch(kind, extraParams);
  const results = hide ? found.filter((entry) => !hide(entry)) : found;
  const container = useRef<HTMLDivElement>(null);
  const noteId = useId();

  useEffect(() => {
    function onClickOutside(event: MouseEvent) {
      if (container.current && !container.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [setOpen]);

  return (
    <div ref={container}>
      <div className="relative">
        <input
          value={query}
          onChange={(event) => {
            const next = event.target.value;
            setQuery(next);
            if (!next.trim()) {
              setResults([]);
              setOpen(false);
            }
          }}
          onFocus={() => results.length && setOpen(true)}
          placeholder={placeholder}
          className="w-full rounded-lg border border-stone-800 bg-stone-950 px-3 py-2 text-sm text-stone-200 outline-none focus:border-amber-300"
        />
        {loading ? (
          <Loader2 className="absolute right-3 top-2.5 size-4 animate-spin text-stone-500" />
        ) : null}
      </div>
      {failed ? (
        // A refused request or a dropped connection is not a missing pack.
        <p role="alert" className="mt-1 rounded-lg border border-amber-900/50 bg-amber-950/20 px-3 py-2 text-xs text-amber-200/80"><LocalizedText>{"Could not reach the server to search. Type again to retry."}</LocalizedText></p>
      ) : unavailable ? (
        <p className="mt-1 rounded-lg border border-amber-900/50 bg-amber-950/20 px-3 py-2 text-xs text-amber-200/80"><LocalizedText>{"The content pack is not installed on this server, so there is nothing to search or browse. Whoever runs it can install it with: node scripts/import-open5e.mjs"}</LocalizedText></p>
      ) : open && !results.length && query.trim() && !loading ? (
        <p className="mt-1 rounded-lg border border-stone-800 bg-stone-950/60 px-3 py-2 text-xs text-stone-500">
          {t("Nothing matched “{query}”. Try fewer letters, or pick from the full list.", { query: query.trim() })}
        </p>
      ) : null}
      {unadmitted.length ? (
        <p className="mt-1 text-sm text-stone-500">
          {tp("Your own {list} is not offered at this table: whoever runs it (the owner, the GM or the assistant GM) keeps a copy in their workshop to admit one.", "Your own {list} are not offered at this table: whoever runs it (the owner, the GM or the assistant GM) keeps a copy in their workshop to admit one.", { count: unadmitted.length, list: unadmitted.join(", ") })}
        </p>
      ) : null}
      {open && results.length ? (
        <ul className="mt-1 max-h-64 w-full overflow-y-auto panel panel-smoke rounded-lg">
          {results.map((entry, index) => {
            const verdict = judge?.(entry) ?? null;
            return (
            <li key={entry.slug} className="flex items-center gap-1 pr-2 hover:bg-stone-800">
              <button
                type="button"
                aria-disabled={verdict?.blocked || undefined}
                aria-describedby={verdict ? `${noteId}-${index}` : undefined}
                onClick={() => {
                  if (verdict?.blocked) {
                    return;
                  }
                  onPick(entry);
                  setQuery("");
                  setOpen(false);
                }}
                className={cn(
                  "flex min-w-0 grow items-center justify-between gap-2 px-3 py-2 text-left",
                  verdict?.blocked && "cursor-not-allowed opacity-70",
                )}
              >
                <span className="flex min-w-0 flex-col">
                  <span className="flex items-center gap-1.5">
                    <Plus className={cn("size-3.5 shrink-0", verdict?.blocked ? "text-stone-600" : "text-amber-200")} />
                    <span
                      className={cn(entry.source === "homebrew" && "text-amber-300")}
                    >
                      {rowName(entry)}
                    </span>
                  </span>
                  {/* A homebrew row already says so on its right. */}
                  {entry.source === "homebrew" ? null : <BookLine entry={entry} className="truncate pl-5 text-[0.875rem]" />}
                  {verdict ? <PrerequisiteLine id={`${noteId}-${index}`} {...verdict} /> : null}
                </span>
                <span className="shrink-0 text-xs text-stone-500">
                  {entry.source === "homebrew"
                    ? t("homebrew")
                    : displayText(t.locale, renderMeta?.(entry) ?? "")}
                </span>
              </button>
              {/* The row already carries the full entry, so reading a spell
                  before adding it costs no extra request. */}
              <InfoButton
                label={rowName(entry)}
                meta={kind === "spells" ? spellSummary(spellDisplayData(entry), t.locale) : undefined}
                localizedMeta={kind === "spells"}
                text={kind === "spells" ? describeSpellDisplayEntry(entry, t.locale) : describeContentEntry(entry.data)}
                preserveText={entry.source === "homebrew"}
                reference={
                  entry.source === "homebrew" ? undefined : { kind, slug: entry.slug }
                }
              />
            </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

// A feat's prerequisite under its row, in words. It sits inside the row's
// button for layout, and is hidden from the name and read once as the
// button's description.
export function PrerequisiteLine({ id, blocked, note }: { id: string; blocked: boolean; note: string }) {
  return (
    <span id={id} aria-hidden="true" className={cn("pl-5 text-sm", blocked ? "text-red-300" : "text-stone-500")}>
      {note}
    </span>
  );
}
