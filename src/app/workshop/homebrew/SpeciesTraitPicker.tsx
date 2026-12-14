"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { InfoButton } from "@/components/ui/InfoDialog";
import { FieldLabel } from "@/app/workshop/kit";
import { heldTraitNames, publishedTraits, withTrait, type PublishedTrait } from "@/lib/workshop/species-traits";
import { searchNamed, textKey } from "@/lib/language/text-logic";
import { useT } from "@/lib/locale";
import { contentName, speciesTraitName } from "@/lib/content/names";
import { displayRulesText } from "@/lib/i18n/rules-display-logic";

// "Add a published trait": a search over every trait the catalog's species
// print (the content pack's, or with none the bundled SRD's, and the DM's
// own). A pick lands in the Traits text in the book's words, where it stays
// editable; named as published, the engine runs it at the table.

type Row = { slug?: string; name?: string; source?: string; document?: string; data?: { traits?: unknown }; table?: { traits?: unknown } };
type CatalogTrait = PublishedTrait & { origin: Row };

export function SpeciesTraitPicker({ traits, onChange }: { traits: string; onChange: (traits: string) => void }) {
  const [catalog, setCatalog] = useState<CatalogTrait[] | null>(null);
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
    fetch("/api/content/races?mechanics=1&limit=500")
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((data: { results?: Row[] }) =>
        setCatalog(
          // Keep the originating species and definition. Different books
          // can publish different rules under the same trait name.
          (data.results ?? []).flatMap((row) => publishedTraits([{
              name: String(row.name ?? ""),
              traits: String(row.table?.traits ?? row.data?.traits ?? ""),
            }]).map(trait => ({ ...trait, origin: row }))),
        ),
      )
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  }

  const held = new Set(heldTraitNames(traits).map(textKey));
  const t = useT();
  const nameOf = (trait: CatalogTrait) => trait.origin.source === "homebrew" ? trait.name : speciesTraitName(trait.origin.slug ?? "", trait.name, t.locale);
  const fromOf = (trait: CatalogTrait) => contentName("species", { name: trait.from[0], slug: trait.origin.slug, source: trait.origin.source }, t.locale);
  const shown = searchNamed(catalog ?? [], query, (trait) => [trait.name, nameOf(trait), fromOf(trait), ...trait.from]);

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
            const has = held.has(textKey(trait.name));
            return (
              <li key={`${trait.origin.slug ?? trait.from[0]}:${trait.name}`} className="flex items-center gap-1 pr-2 hover:bg-stone-800">
                <button
                  type="button"
                  disabled={has}
                  onClick={() => onChange(withTrait(traits, trait))}
                  className={cn(ui.btnSmall, "min-h-10 grow justify-between gap-2 border-transparent bg-transparent text-left shadow-none disabled:opacity-60")}
                >
                  <span className="min-w-0 break-words">{nameOf(trait)}</span>
                  <span className="shrink-0 text-[11px] text-stone-500">
                    {has ? t("Already here") : fromOf(trait)}
                  </span>
                </button>
                <InfoButton label={nameOf(trait)} text={trait.text ? trait.origin.source === "homebrew" ? trait.text : displayRulesText(t.locale, trait.text) : t("{name}, as {from} has it.", { name: nameOf(trait), from: fromOf(trait) })} preserveText={trait.origin.source === "homebrew"} />
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
