"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { InfoButton } from "@/components/ui/InfoDialog";
import { FieldLabel } from "@/app/workshop/kit";
import { heldTraitNames, publishedTraits, traitParagraphs, withTrait, type PublishedTrait } from "@/lib/workshop/species-traits";
import { searchNamed, textKey } from "@/lib/language/text-logic";
import { contentName } from "@/lib/content/names";
import type { ContentReading } from "@/lib/content/published-reading-logic";
import { useT } from "@/lib/locale";
import { scopeQuery, useContentScope } from "@/lib/content-scope";

// "Add a published trait": a search over every trait the catalog's species
// print (the content pack's, or with none the bundled SRD's, and the DM's
// own). A pick lands in the Traits text in the book's words, where it stays
// editable; named as published, the engine runs it at the table.

type Row = { name?: string; slug?: string; source?: string; reading?: ContentReading; data?: { traits?: unknown }; table?: { traits?: unknown } };

export function SpeciesTraitPicker({ traits, onChange }: { traits: string; onChange: (traits: string) => void }) {
  const t = useT();
  return <TraitPicker key={t.locale} traits={traits} onChange={onChange} />;
}

function TraitPicker({ traits, onChange }: { traits: string; onChange: (traits: string) => void }) {
  const t = useT();
  // The species a shared workshop holds are its owner's (src/lib/content-scope.tsx).
  const scope = useContentScope();
  const [rows, setRows] = useState<Row[]>([]);
  const [catalog, setCatalog] = useState<PublishedTrait[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClickOutside(event: MouseEvent) {
      if (container.current && !container.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  // Read once, the first time the search is used.
  function load() {
    setOpen(true);
    if (catalog || loading) return;
    setLoading(true);
    setFailed(false);
    fetch(`/api/content/races?mechanics=1&reading=1&limit=500${scopeQuery(scope, "&")}`, { headers: { "X-Odm-Locale": t.locale } })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((data: { results?: Row[] }) => {
        setRows(data.results ?? []);
        setCatalog(
          publishedTraits(
            (data.results ?? []).map((row) => ({
              name: String(row.name ?? ""),
              traits: String(row.table?.traits ?? row.data?.traits ?? ""),
            })),
          ),
        );
      })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  }

  const held = new Set(heldTraitNames(traits).map(textKey));
  // By the trait's name or a species that has it, the nearest find first.
  // Worked out once per load: finding each trait's row by re-reading every
  // row's paragraphs ran for every listed trait on every keystroke, in every
  // language. The first row that prints a trait still decides its reading.
  const lookup = useMemo(() => {
    const readings = new Map<string, { name: string; text: string } | null>();
    const byName = new Map<string, Row>();
    for (const row of rows) {
      if (row.name !== undefined && !byName.has(row.name)) byName.set(row.name, row);
      for (const [name, text] of traitParagraphs(String(row.table?.traits ?? row.data?.traits ?? ""))) {
        const key = `${name}\0${text}`;
        if (readings.has(key)) continue;
        const pair = row.reading?.traits?.find(pair => pair.name === name && pair.text === text);
        readings.set(key, pair ? { name: pair.translatedName, text: pair.translatedText } : null);
      }
    }
    return { readings, byName };
  }, [rows]);
  const translated = (trait: PublishedTrait) => {
    const pair = lookup.readings.get(`${trait.name}\0${trait.text}`);
    return { name: pair?.name ?? trait.name, text: pair?.text ?? trait.text, from: trait.from.map(name => { const row = lookup.byName.get(name); return row ? contentName("species", { name, source: row.source, slug: row.slug }, t.locale) : name; }) };
  };
  const shown = searchNamed(catalog ?? [], query, (trait) => [trait.name, translated(trait).name, ...trait.from]);

  return (
    <div ref={container} className="space-y-1" data-species-trait-picker>
      <FieldLabel>{t("Published traits")}</FieldLabel>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-500" />
        <input
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            load();
          }}
          onFocus={load}
          placeholder={t("Add a published trait: Draconic Ancestry, Darkvision, Lucky...")}
          aria-label={t("Search the published species traits")}
          className={cn(ui.input, "pl-9")}
        />
        {loading ? <Loader2 className="absolute right-3 top-1/2 size-3.5 -translate-y-1/2 animate-spin text-stone-500" /> : null}
      </div>
      {failed ? (
        <p className="live-in text-xs text-amber-300">{t("The published traits could not be read just now. Click the search again to retry.")}</p>
      ) : open && catalog && !shown.length ? (
        <p className="live-in text-xs text-stone-500">{t("No published trait matched \"{query}\".", { query: query.trim() })}</p>
      ) : null}
      {/* In the flow, like "Start from": the editor scrolls, and an overlay
          would cover the Traits text it writes into. */}
      {open && shown.length ? (
        <ul className="reveal max-h-64 overflow-y-auto panel panel-smoke rounded-lg text-sm">
          {shown.slice(0, 60).map((trait) => {
            const words = translated(trait);
            const has = held.has(textKey(trait.name));
            return (
              <li key={trait.name} className="flex items-center gap-1 pr-2 hover:bg-stone-800">
                <button
                  type="button"
                  disabled={has}
                  onClick={() => onChange(withTrait(traits, trait))}
                  className={cn(ui.btnSmall, "min-h-10 grow justify-between gap-2 border-transparent bg-transparent text-left shadow-none disabled:opacity-60")}
                >
                  <span className="truncate">{words.name}</span>
                  <span className="shrink-0 text-[11px] text-stone-500">
                    {has ? t("Already here") : `${words.from.slice(0, 2).join(", ")}${trait.from.length > 2 ? ` +${trait.from.length - 2}` : ""}`}
                  </span>
                </button>
                <InfoButton label={words.name} text={words.text || t("{name}, as {from} has it.", { name: trait.name, from: trait.from[0] })} />
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
