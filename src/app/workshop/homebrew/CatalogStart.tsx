"use client";

import { itemRarityLabel } from "@/lib/i18n/item-display-logic";

import { spellDisplayData } from "@/lib/i18n/spell-display-logic";

import { useEffect, useRef, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { BookLine } from "@/components/ui/BookLine";
import { GameIcon } from "@/components/ui/GameIcon";
import { Select } from "@/components/ui/Select";
import { homebrewIcon } from "@/app/workshop/homebrew/HomebrewIcon";
import { InfoButton } from "@/components/ui/InfoDialog";
import { describeContentEntry, describeSpellDisplayEntry, spellSummary } from "@/lib/help";
import { useContentSearch, type PickerEntry } from "@/app/characters/builder/useContentSearch";
import { CLASS_IDS, type EditorKind } from "@/app/workshop/homebrew/types";
import { useT } from "@/lib/locale";
import { contentName, subclassName, type FrNamesTable } from "@/lib/content/names";
import { displayText } from "@/lib/i18n/display";
import { publishedClassRules } from "@/lib/i18n/published-class-display-logic";

// "Start from": a search over the content pack that hands back a row to
// copy into the draft. Pick, do not type: a DM changing one number on an
// SRD spell should not have to retype the other nine fields.

export const CONTENT_KIND: Record<EditorKind, string> = {
  item: "items",
  spell: "spells",
  feat: "feats",
  background: "backgrounds",
  race: "races",
  class: "classes",
  archetype: "archetypes",
  hazard: "hazards",
};

export function CatalogStart({
  kind,
  onPick,
  scope = {},
}: {
  kind: EditorKind;
  onPick: (entry: PickerEntry, extra: { classSlug?: string }) => void;
  // Narrows the search to what the draft already says (a spell's classes),
  // so a wizard spell starts from wizard spells rather than the whole book.
  scope?: Record<string, string>;
}) {
  const [classSlug, setClassSlug] = useState<string>(kind === "archetype" && scope.class ? scope.class : "fighter");
  // mechanics=1: the row comes with what the engine runs for it, so the copy
  // starts with that and not only the words (catalog-mechanics.ts).
  // anyClass=1: the class chosen here is the list to browse; words typed
  // find a subclass of any class, and its row says whose it is. An older
  // host reads no such word and answers for the chosen class, as before.
  const extra: Record<string, string> = kind === "archetype" ? { class: classSlug, mechanics: "1", anyClass: "1" } : { ...scope, mechanics: "1" };
  const { query, setQuery, results, open, setOpen, loading, packMissing, failed } = useContentSearch(
    CONTENT_KIND[kind],
    extra,
  );
  const container = useRef<HTMLDivElement>(null);
  const t = useT();
  const rowName = (entry: PickerEntry) => {
    if (t.locale !== "ru" || entry.source === "homebrew") return entry.name;
    if (kind === "archetype") return subclassName(entry.classSlug ?? classSlug, entry.name, t.locale);
    const table: FrNamesTable | "items" | null = kind === "race" ? "species" : kind === "hazard" ? null : kind === "item" ? "items" : kind === "background" ? "backgrounds" : kind === "class" ? "classes" : kind === "spell" ? "spells" : "feats";
    return table ? contentName(table, entry, t.locale) : displayText(t.locale, entry.name);
  };

  useEffect(() => {
    function onClickOutside(event: MouseEvent) {
      if (container.current && !container.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [setOpen]);

  // Never hidden: without the content pack the table's own homebrew, ODM's
  // own feats and backgrounds and the bundled book's spells, magic items,
  // races and subclasses still answer (src/app/api/content/[kind]/route.ts).
  return (
    <div ref={container} className="flex flex-wrap items-center gap-1.5">
      {kind === "archetype" ? (
        <span className="w-44">
          <Select
            value={classSlug}
            label={t("Class to browse")}
            onChange={setClassSlug}
            options={CLASS_IDS.map((id) => ({ value: id as string, label: t.locale === "ru" ? contentName("classes", id, t.locale) : id, icon: { kind: "family" as const, key: `class-${id}` } }))}
          />
        </span>
      ) : null}
      <div className="relative min-w-48 flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-500" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onFocus={() => results.length && setOpen(true)}
          placeholder={t("Start from something in the books...")}
          aria-label={t("Search the content pack to start from")}
          className={cn(ui.input, "pl-9")}
        />
        {loading ? <Loader2 className="absolute right-3 top-1/2 size-3.5 -translate-y-1/2 animate-spin text-stone-500" /> : null}
      </div>
      {failed ? (
        <p className="live-in basis-full text-xs text-amber-300">
          {t("The books could not be searched just now. Type again to retry.")}
        </p>
      ) : open && !results.length && query.trim() && !loading ? (
        <p className="live-in basis-full text-xs text-stone-500">
          {t("Nothing in the books matched \"{query}\".", { query: query.trim() })}
        </p>
      ) : null}
      {packMissing && !failed ? (
        <p className="basis-full text-[11px] text-stone-500">
          {t("No content pack on this server: your own homebrew, ODM's feats and backgrounds, and the bundled SRD's spells, magic items, species and subclasses are what you can start from.")}
        </p>
      ) : null}
      {/* In the flow, not absolutely positioned: the editor sits in a sheet
          that scrolls, and an absolute list overlaid the Name field and was
          clipped near the bottom. Every row carries a ⓘ so a DM can read
          the entry before copying it. */}
      {open && results.length ? (
        <ul className="reveal mt-1 max-h-64 w-full basis-full overflow-y-auto panel panel-smoke rounded-lg text-sm">
          {results.slice(0, 40).map((entry) => (
            <li key={entry.slug} className="flex items-center gap-1 pr-2 hover:bg-stone-800">
              <button
                type="button"
                onClick={() => {
                  // A subclass found under another class is copied under
                  // that class, and the list to browse follows it.
                  const picked = entry.classSlug ?? classSlug;
                  onPick(entry, { classSlug: picked });
                  if ((CLASS_IDS as readonly string[]).includes(picked)) {
                    setClassSlug(picked);
                  }
                  setQuery("");
                  setOpen(false);
                }}
                className={cn(ui.btnSmall, "min-h-10 grow justify-between gap-2 border-transparent bg-transparent text-left shadow-none")}
              >
                <span className={cn("flex min-w-0 items-center gap-2", entry.source === "homebrew" && "text-amber-300")}>
                  {(() => {
                    const icon = homebrewIcon(kind, entry.name, entry.data as Record<string, unknown>);
                    return icon ? <GameIcon icon={icon} size="size-6" /> : null;
                  })()}
                  <span className="truncate">{rowName(entry)}</span>
                  {entry.className ? <span data-row-class className="shrink-0 text-[11px] text-stone-500">{contentName("classes", entry.className, t.locale)}</span> : null}
                </span>
                <span className="flex shrink-0 flex-col items-end text-[11px] text-stone-500">
                  <span>{entry.level !== undefined ? t("level {level}", { level: entry.level }) : entry.rarity ? itemRarityLabel(entry.rarity, t.locale) : displayText(t.locale, entry.kind || "")}</span>
                  {/* Where the row is from, so a pack's version and the SRD's are told apart. */}
                  <BookLine entry={entry} className="text-[10px] text-stone-600" />
                </span>
              </button>
              <InfoButton
                label={rowName(entry)}
                meta={kind === "spell" ? spellSummary(spellDisplayData(entry), t.locale) : undefined}
                localizedMeta={kind === "spell"}
                text={kind === "spell" ? describeSpellDisplayEntry(entry, t.locale) : (kind === "class" ? publishedClassRules(entry, t.locale) : null) ?? describeContentEntry(entry.data)}
                preserveText={entry.source === "homebrew"}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
