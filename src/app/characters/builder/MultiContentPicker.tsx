"use client";

import { spellDisplayData } from "@/lib/i18n/spell-display-logic";

import { Check, Loader2, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { BookLine } from "@/components/ui/BookLine";
import { InfoButton } from "@/components/ui/InfoDialog";
import { describeContentEntry, describeSpellDisplayEntry, spellSummary } from "@/lib/help";
import { useContentSearch, type PickerEntry } from "./useContentSearch";
import { contentName } from "@/lib/content/names";
import { textKey } from "@/lib/language/text-logic";
import { useLocale, useT, useTp } from "@/lib/locale";
import { displayText } from "@/lib/i18n/display";

// `level` rides along for spells, so a cantrip picked here lands in the
// cantrip list rather than among the levelled spells.
export type MultiPick = { name: string; slug?: string; level?: number };

// Searchable multi-select against /api/content/[kind]: result rows toggle
// into a pending chip strip and one "Add" commits them all, so nobody has
// to know exact names in advance. A free-text row keeps homebrew possible
// and is the only path when the content pack is not installed. The results
// render inline (not absolutely positioned) so the picker works inside
// scrolling dialogs.
export default function MultiContentPicker({
  kind,
  extraParams = {},
  placeholder,
  selectedNames = [],
  onAdd,
  renderMeta,
}: {
  kind: "spells" | "items" | "feats";
  extraParams?: Record<string, string>;
  placeholder: string;
  // Names already on the sheet; shown checked and not re-addable.
  selectedNames?: string[];
  onAdd: (entries: MultiPick[]) => void;
  renderMeta?: (entry: PickerEntry) => string;
}) {
  const t = useT();
  const tp = useTp();
  const locale = useLocale();
  const { query, setQuery, results, setResults, open, setOpen, loading, unavailable, failed, unadmitted } =
    useContentSearch(kind, extraParams);
  const [pending, setPending] = useState<MultiPick[]>([]);
  const [pendingSources, setPendingSources] = useState<Record<string, PickerEntry["source"]>>({});
  const container = useRef<HTMLDivElement>(null);

  // The browse list opens on focus, so clicking elsewhere must collapse it
  // (pending chips stay put until added or removed).
  useEffect(() => {
    function onClickOutside(event: MouseEvent) {
      if (container.current && !container.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [setOpen]);

  const selectedLower = new Set(selectedNames.map((name) => textKey(name)));
  const pendingLower = new Set(pending.map((pick) => textKey(pick.name)));
  const trimmedQuery = query.trim();

  function togglePending(entry: PickerEntry) {
    const key = textKey(entry.name);
    setPendingSources((sources) => ({ ...sources, [entry.name]: entry.source }));
    setPending((picks) =>
      picks.some((pick) => textKey(pick.name) === key)
        ? picks.filter((pick) => textKey(pick.name) !== key)
        : [...picks, { name: entry.name, slug: entry.slug, level: entry.level }],
    );
  }

  function addCustom() {
    const key = textKey(trimmedQuery);
    if (!key || selectedLower.has(key) || pendingLower.has(key)) {
      return;
    }
    setPending((picks) => [...picks, { name: trimmedQuery }]);
    setPendingSources((sources) => ({ ...sources, [trimmedQuery]: "homebrew" }));
    setQuery("");
    setResults([]);
    setOpen(false);
  }

  function commit() {
    if (!pending.length) {
      return;
    }
    onAdd(pending);
    setPending([]);
    setPendingSources({});
    setQuery("");
    setResults([]);
    setOpen(false);
  }

  return (
    <div ref={container}>
      <div className="relative">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onFocus={() => setOpen(true)}
          placeholder={placeholder}
          className="w-full rounded-lg border border-stone-800 bg-stone-950 px-3 py-2 text-sm text-stone-200 outline-none focus:border-amber-300"
        />
        {loading ? (
          <Loader2 className="absolute right-3 top-2.5 size-4 animate-spin text-stone-500" />
        ) : null}
      </div>
      {open && (results.length || trimmedQuery || unavailable) ? (
        <ul className="mt-1 max-h-48 overflow-y-auto rounded-lg panel panel-smoke">
          {results.map((entry) => {
            const key = textKey(entry.name);
            const alreadyOn = selectedLower.has(key);
            const picked = pendingLower.has(key);
            const shown = entry.source === "homebrew" ? entry.name : contentName(kind, entry, locale);
            return (
              <li
                key={entry.slug}
                className={cn(
                  "flex items-center gap-1 pr-2 hover:bg-stone-800",
                  alreadyOn && "opacity-50",
                )}
              >
                <button
                  type="button"
                  disabled={alreadyOn}
                  onClick={() => togglePending(entry)}
                  className="flex min-w-0 grow items-center justify-between gap-2 px-3 py-1.5 text-left text-sm"
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="flex items-center gap-1.5">
                      {picked || alreadyOn ? (
                        <Check className="size-3.5 shrink-0 text-amber-200" />
                      ) : (
                        <Plus className="size-3.5 shrink-0 text-stone-600" />
                      )}
                      <span className={cn(entry.source === "homebrew" && "text-amber-300")}>
                        {shown}
                      </span>
                    </span>
                    {/* A homebrew row already says so on its right. */}
                    {entry.source === "homebrew" ? null : <BookLine entry={entry} className="truncate pl-5 text-[0.875rem]" />}
                  </span>
                  <span className="shrink-0 text-xs text-stone-500">
                    {alreadyOn
                      ? t("already added")
                      : entry.source === "homebrew"
                        ? t("homebrew")
                        : displayText(t.locale, renderMeta?.(entry) ?? "")}
                  </span>
                </button>
                <InfoButton
                  label={shown}
                  meta={kind === "spells" ? spellSummary(spellDisplayData(entry), t.locale) : undefined}
                  localizedMeta={kind === "spells"}
                  text={kind === "spells" ? describeSpellDisplayEntry(entry, t.locale) : describeContentEntry(entry.data)}
                  preserveText={entry.source === "homebrew"}
                  reference={entry.source === "homebrew" ? undefined : { kind, slug: entry.slug }}
                />
              </li>
            );
          })}
          {trimmedQuery &&
          !selectedLower.has(textKey(trimmedQuery)) &&
          !results.some((entry) => textKey(entry.name) === textKey(trimmedQuery)) ? (
            <li className="border-t border-stone-800">
              <button
                type="button"
                onClick={addCustom}
                className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-sm text-amber-300 hover:bg-stone-800"
              >
                <Plus className="size-3.5 shrink-0" /> {t('Add "{name}" as custom', { name: trimmedQuery })}
              </button>
            </li>
          ) : null}
          {failed ? (
            <li role="alert" className="px-3 py-1.5 text-xs text-amber-300/90">
              {t("Could not reach the server to search; type again to retry, or add entries by name.")}
            </li>
          ) : unavailable ? (
            <li className="px-3 py-1.5 text-xs text-stone-500">
              {t("Content pack not installed; add entries by name instead.")}
            </li>
          ) : null}
          {unadmitted.length ? (
            <li className="px-3 py-1.5 text-sm text-stone-500">
              {tp("Your own {list} is not offered at this table: whoever runs it (the owner, the GM or the assistant GM) keeps a copy to admit one.", "Your own {list} are not offered at this table: whoever runs it (the owner, the GM or the assistant GM) keeps a copy to admit one.", { count: unadmitted.length, list: unadmitted.join(", ") })}
            </li>
          ) : null}
        </ul>
      ) : null}
      {pending.length ? (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {pending.map((pick) => {
            const shown = contentName(kind, { ...pick, source: pendingSources[pick.name] ?? "homebrew" }, locale);
            return (
              <span
                key={pick.name}
                className="flex items-center gap-1 rounded-full bg-stone-800 px-2 py-0.5 text-xs text-stone-200"
              >
                {shown}
                <button
                  type="button"
                  onClick={() =>
                    setPending((picks) => picks.filter((entry) => entry.name !== pick.name))
                  }
                  aria-label={t("Remove {name}", { name: shown })}
                  className="text-stone-500 hover:text-red-400"
                >
                  <X className="size-3" />
                </button>
              </span>
            );
          })}
          <button
            type="button"
            onClick={commit}
            className="rounded-full bg-amber-300 px-2.5 py-0.5 text-xs font-medium text-stone-950 hover:bg-amber-200"
          >
            {t("Add {count}", { count: pending.length })}
          </button>
        </div>
      ) : null}
    </div>
  );
}
