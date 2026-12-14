"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Plus, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { addChip } from "@/app/workshop/kit";
import { scopedParams, useContentCampaign } from "@/lib/content-scope";
import { searchNamed, textKey } from "@/lib/language/text-logic";
import { classFeatureName, contentName, subclassName } from "@/lib/content/names";
import { displayRulesText } from "@/lib/i18n/rules-display-logic";
import { displayText } from "@/lib/i18n/display";
import { useT } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { classFeatureCatalog } from "@/lib/workshop/class-feature-catalog";
import { featuresMatching, type CatalogFeature } from "@/lib/workshop/feature-catalog";

// "Borrow a feature": the search under a workshop class's and a workshop
// subclass's features. One box for both forms, holding every class and
// subclass feature there is: the SRD's twelve classes and their subclasses
// from the browser's own tables (class-feature-catalog.ts, the names the
// engines run), and from the server the settings' classes, the subclasses
// only the content pack has and the table's own workshop classes and
// subclasses (src/lib/workshop/feature-rows.ts). Each form had a box of its
// own: the subclass form's held subclass features only, and neither held
// anything past the twelve classes' tables.
//
// Loaded when a class or a subclass is opened, not with the workshop
// (scripts/bundle-budget.json).

const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

// The rows the server finds for what is typed. An older host has no such
// search (capabilities.ts featureSearch) and the browser's tables answer
// alone, as they do while a request is on its way or the network is gone.
function useServedFeatures(query: string): CatalogFeature[] {
  const campaignId = useContentCampaign();
  const offered = hostOffers(useCapabilities(), "featureSearch");
  const [served, setServed] = useState<CatalogFeature[]>([]);
  const asked = query.trim();
  useEffect(() => {
    if (!offered || textKey(asked).length < 2) {
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const params = new URLSearchParams(scopedParams({ q: asked, limit: "200" }, campaignId));
      fetch(`/api/content/features?${params}`, { signal: controller.signal })
        .then((response) => (response.ok ? response.json() : null))
        .then((payload: { results?: unknown } | null) => {
          if (payload && Array.isArray(payload.results)) {
            setServed(
              (payload.results as CatalogFeature[]).filter(
                (row) => row && typeof row.name === "string" && typeof row.level === "number" && typeof row.classId === "string",
              ),
            );
          }
        })
        .catch(() => {
          // The browser's tables still answer; the next keystroke asks again.
        });
    }, 250);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [asked, campaignId, offered]);
  return served;
}

export function BorrowFeature({ onPick, taken, full }: { onPick: (feature: CatalogFeature) => void; taken: Set<string>; full: Set<number> }) {
  const t = useT();
  const [query, setQuery] = useState("");
  const own = classFeatureCatalog();
  const served = useServedFeatures(query);
  // Matched here against what is typed now, so the server's answer to what
  // was typed a moment ago never shows under it.
  const locale = t.locale;
  const canonicalResults = useMemo(() => featuresMatching([...own, ...served], query), [own, served, query]);
  const results = useMemo(() => {
    if (locale !== "ru" || textKey(query).length < 2) return canonicalResults;
    const localized = searchNamed([...own, ...served], query, (entry) => {
    const homebrew = entry.source === "homebrew";
    const name = homebrew ? entry.name : classFeatureName(entry.classId, entry.name, locale);
    const klass = homebrew ? entry.className ?? capital(entry.classId) : contentName("classes", entry.className ?? entry.classId, locale);
    const subclass = homebrew ? entry.subclass : subclassName(entry.classId, entry.subclass, locale);
    return [entry.name, entry.subclass, [entry.className ?? entry.classId, entry.subclass, entry.name].join(" "), name, subclass, [klass, subclass, name].join(" ")];
    });
    // Both searches return the canonical objects; choosing a translated
    // result must never write the display name into the feature definition.
    return [...new Set([...canonicalResults, ...localized])];
  }, [canonicalResults, own, served, query, locale]);
  return (
    <div className="reveal space-y-1.5">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-stone-500" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("Borrow a feature from any class: extra attack, sneak attack, wild shape...")}
          aria-label={t("Find a published class or subclass feature to borrow")}
          className={cn(ui.input, "w-full pl-7 text-sm")}
        />
      </div>
      {results.length ? (
        <ul data-borrow-list className="reveal stagger-up max-h-64 space-y-1 overflow-y-auto rounded-lg border border-stone-800 bg-stone-950/60 p-1.5">
          {results.map((entry) => {
            const done = taken.has(textKey(entry.name));
            const levelFull = !done && full.has(entry.level);
            const homebrew = entry.source === "homebrew";
            const shown = homebrew ? entry.name : classFeatureName(entry.classId, entry.name, locale);
            const prose = homebrew ? entry.text : displayRulesText(locale, entry.text);
            const from = homebrew
              ? [entry.className ?? capital(entry.classId), entry.subclass].filter(Boolean).join(", ")
              : [contentName("classes", entry.className ?? entry.classId, locale), subclassName(entry.classId, entry.subclass, locale)].filter(Boolean).join(", ");
            // Where a row the server found is from, so a pack's feature and
            // the table's own are told from the SRD's.
            const book = homebrew ? t("your homebrew") : displayText(locale, entry.document ?? "");
            return (
              <li key={entry.slug ?? `${entry.classId}/${entry.subclass}/${entry.level}/${entry.name}`} className="flex items-start gap-2">
                <button
                  type="button"
                  disabled={done || levelFull}
                  onClick={() => onPick(entry)}
                  className={cn(ui.btnSmall, addChip, "shrink-0", done && "border-emerald-500/40 text-emerald-200")}
                >
                  {done ? <Check className="size-3" /> : levelFull ? null : <Plus className="size-3" />} {t("Level {level}", { level: entry.level })}
                  {levelFull ? ` ${t("full")}` : ""}
                </button>
                <span className="min-w-0 text-[11px] leading-snug text-stone-400">
                  <span className="text-stone-200">{shown}</span> ({from}
                  {book ? <span data-borrow-book className={entry.source === "homebrew" ? "text-amber-300/90" : "text-stone-500"}>{` · ${book}`}</span> : null})
                  {prose ? ` ${prose.slice(0, 140)}${prose.length > 140 ? "..." : ""}` : ""}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
