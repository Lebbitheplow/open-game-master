"use client";

import { spellDisplayData } from "@/lib/i18n/spell-display-logic";
import { useEffect, useRef, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { Loader2, Search } from "lucide-react";
import { BookLine } from "@/components/ui/BookLine";
import { InfoButton } from "@/components/ui/InfoDialog";
import { cn } from "@/lib/cn";
import { describeContentEntry, describeSpellDisplayEntry, spellSummary } from "@/lib/help";
import { useContentSearch, type PickerEntry } from "@/app/characters/builder/useContentSearch";
import { LocalizedText } from "@/components/ui/LocalizedText";
import { useT } from "@/lib/locale";
import { contentName } from "@/lib/content/names";
import { displayText } from "@/lib/i18n/display";


// Search-and-pick over the content pack (/api/content/<kind>): spells,
// items, monsters, conditions. The list opens on focus with a browsable
// default and narrows as the person types; a pick hands the entry back and
// clears the box. Renders nothing when the pack is not installed, so the
// typed field beside it is all a bare server shows.
//
// Every row carries a ⓘ, reading the description off the row it already has,
// so a DM never has to add a spell to a stat block to find out what it does.
// The list is in the flow rather than absolutely positioned: these fields sit
// inside editor sheets that scroll, and an absolute list opening near the
// bottom of one is clipped away entirely.

// Compact under a mouse; a finger gets 40 px (audit WA-08).
const input =
  "rounded-md border border-stone-700 bg-stone-950 px-2 py-1 text-xs text-stone-200 focus:border-amber-500/50 focus:outline-none pointer-coarse:min-h-10";

export function ContentPick({
  kind,
  placeholder,
  label,
  onPick,
  className,
  extraParams,
  field,
}: {
  kind: "spells" | "items" | "monsters" | "conditions" | "feats";
  placeholder: string;
  label: string;
  onPick: (entry: PickerEntry) => void;
  className?: string;
  extraParams?: Record<string, string>;
  // Sized as a form's text field rather than a compact add-row search, where
  // it stands among a form's fields (an item's "Runs as").
  field?: boolean;
}) {
  const t = useT();
  const rowName = (entry: PickerEntry) => t.locale === "ru" ? contentName(kind, entry, t.locale) : entry.name;
  const { query, setQuery, results, open, setOpen, loading, unavailable, failed } = useContentSearch(
    kind,
    extraParams ?? {},
  );
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClickOutside(event: MouseEvent) {
      if (container.current && !container.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [setOpen]);

  // The list opens on focus so a picker can be browsed without typing, but
  // Tab then walked every row and its info button (65 presses past an
  // item's "Runs as"). A list nobody has typed into closes on Tab, before the
  // browser moves focus, so Tab goes on to the next field; once letters are
  // typed, Tab goes to the first match as it always has. The arrow keys walk
  // the rows either way.
  const onInputKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Tab" && open && !query.trim()) {
      flushSync(() => setOpen(false));
    } else if (event.key === "ArrowDown" && open) {
      event.preventDefault();
      container.current?.querySelector<HTMLButtonElement>("li > button")?.focus();
    } else if (event.key === "Escape" && open) {
      setOpen(false);
    }
  };
  const onRowKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Escape") return;
    event.preventDefault();
    const rows = [...(container.current?.querySelectorAll<HTMLButtonElement>("li > button:first-child") ?? [])];
    const at = rows.findIndex((row) => row.parentElement?.contains(document.activeElement));
    const input = container.current?.querySelector<HTMLInputElement>("input");
    if (event.key === "Escape" || (event.key === "ArrowUp" && at <= 0)) {
      if (event.key === "Escape") setOpen(false);
      input?.focus();
      return;
    }
    rows[Math.max(0, Math.min(rows.length - 1, at + (event.key === "ArrowDown" ? 1 : -1)))]?.focus();
  };

  // No content pack: there is no catalog to pick from, and the field beside
  // this takes the name typed. A failed request is not that: the box stays,
  // says so, and a new letter asks again.
  if (unavailable && !failed) return null;

  return (
    <div ref={container} className={className}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-stone-500" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onFocus={() => results.length && setOpen(true)}
          onKeyDown={onInputKey}
          placeholder={displayText(t.locale, placeholder)}
          aria-label={displayText(t.locale, label)}
          className={cn(input, "w-full pl-7", field && "rounded-lg py-2 text-sm")}
        />
        {loading ? (
          <Loader2 className="absolute right-2 top-1/2 size-3.5 -translate-y-1/2 animate-spin text-stone-500" />
        ) : null}
      </div>
      {failed ? (
        <p role="alert" className="reveal mt-1 rounded-lg border border-amber-900/50 bg-amber-950/20 px-3 py-1.5 text-[11px] text-amber-200/80"><LocalizedText>
          Could not reach the server to search. Type again to retry.
        </LocalizedText></p>
      ) : open && !results.length && query.trim() && !loading ? (
        <p className="reveal mt-1 rounded-lg border border-stone-800 bg-stone-950/60 px-3 py-1.5 text-[11px] text-stone-500"><LocalizedText>{"Nothing matched &quot;"}</LocalizedText>{query.trim()}<LocalizedText>{"&quot;. Try fewer letters."}</LocalizedText></p>
      ) : null}
      {open && results.length ? (
        <ul className="reveal panel panel-smoke mt-1 max-h-56 w-full overflow-y-auto rounded-lg">
          {results.slice(0, 40).map((entry) => (
            <li key={entry.slug} className="flex items-center gap-1 pr-2 hover:bg-stone-800">
              <button
                type="button"
                onKeyDown={onRowKey}
                onClick={() => {
                  onPick(entry);
                  setQuery("");
                  setOpen(false);
                }}
                className="flex min-w-0 grow items-center justify-between gap-2 px-3 py-1.5 text-left text-sm"
              >
                <span className="flex min-w-0 flex-col">
                  <span className={cn(entry.source === "homebrew" && "text-amber-300")}>{rowName(entry)}</span>
                  <BookLine entry={entry} className="truncate text-[11px]" />
                </span>
                <span className="shrink-0 text-[11px] text-stone-500">
                  {entry.level !== undefined ? `level ${entry.level}` : entry.rarity || entry.kind || ""}
                </span>
              </button>
              <InfoButton
                label={rowName(entry)}
                meta={kind === "spells" ? spellSummary(spellDisplayData(entry), t.locale) : undefined}
                localizedMeta={kind === "spells"}
                text={kind === "spells" ? describeSpellDisplayEntry(entry, t.locale) : describeContentEntry(entry.data)}
                preserveText={entry.source === "homebrew"}
                reference={
                  entry.source === "homebrew" ? undefined : { kind, slug: entry.slug, name: entry.name }
                }
              />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
