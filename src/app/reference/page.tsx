"use client";

import { contentReadingData } from "@/lib/content/published-reading-logic";
import Link from "next/link";
import { Calculator, Columns3, Loader2, MessageCircleQuestion, Search } from "lucide-react";
import type { IconKind } from "@/lib/icons";
import { GameIcon } from "@/components/ui/GameIcon";
import { abilityIcon } from "@/lib/battlemap/ability-glyphs";
import { spellGlyphIcon } from "@/lib/battlemap/spell-glyph-table";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { PageSection, PageShell } from "@/components/PageShell";
import { EmptyState } from "@/components/EmptyState";
import { monsterBlockText } from "@/lib/help/monster-block-text";
import { InfoDialog } from "@/components/ui/InfoDialog";
import { MakeItYours } from "@/components/MakeItYours";
import { ScrollStrip } from "@/components/ui/ScrollStrip";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import {
  describeContentEntry,
  glossaryTerms,
  spellSummary,
  type GlossaryTerm,
} from "@/lib/help";
import { CalculatorsPanel } from "@/app/reference/CalculatorsPanel";
import { ComparePanel, type CompareSelection } from "@/app/reference/ComparePanel";
import { DeskPanel } from "@/app/reference/DeskPanel";
import { CategoryRail } from "@/app/reference/CategoryRail";
import { ResultBadges, type BadgeRow } from "@/app/reference/ResultBadges";
import { needsNote } from "@/lib/content/levelup-logic";
import { MAX_COMPARE, type CompareKind } from "@/lib/reference/compare";
import { nameSearch } from "@/lib/language/text-logic";
import { useLocale, useT } from "@/lib/locale";
import { hasMessage } from "@/lib/i18n/translate";
import { contentName } from "@/lib/content/names";
import type { MessageKey } from "@/lib/messages-logic";

// Which painted icon set a reference category draws from (src/lib/icons.ts).
// A spell is not here: it wears its glyph (ResultIcon).
const REFERENCE_ICON_KIND: Record<string, IconKind | undefined> = {
  feats: "feat",
  items: "item",
  conditions: "condition",
};

// The research desk: what used to be a player's rules lookup, grown into the
// thing a DM actually uses between sessions.
//
// Browse is the original page and still answers "what does this spell do".
// The three modes beside it are the DM half: several things side by side, the
// calculations that otherwise happen on paper, and a grounded answer with
// citations. Nothing here is campaign-scoped, because none of these questions
// are: they are about the system and about this user's own rules.

// The badge fields (school, rarity, cost and the rest) arrive on the same
// rows the API has always sent; BadgeRow only names them.
type Row = BadgeRow & {
  slug: string;
  name: string;
};

// One page of results. The pack rows are paged by offset; the user's own
// homebrew rides along on every page, so it is left out of the offset and
// dropped from the pages after the first.
const PAGE = 60;
const packRows = (rows: Row[]) => rows.filter((row) => row.source !== "homebrew").length;

type Ruling = {
  ref: string;
  kind: "ruling" | "variant";
  name: string;
  text: string;
  origin: string;
};

// The category rail's labels are the dictionaries' docs.ref.tab.* lines, by
// kind; the kinds stay the stable union the routes search.
const TAB_KEYS: Record<(typeof TABS)[number]["kind"], MessageKey> = {
  glossary: "Basics",
  spells: "Spells",
  feats: "Feats",
  items: "Items",
  conditions: "Conditions",
  races: "Lineages",
  backgrounds: "Backgrounds",
  monsters: "Monsters",
  rulings: "House rules",
};

const TABS = [
  { kind: "glossary", glyph: "system-lore" },
  { kind: "spells", glyph: "cue-arcane" },
  { kind: "feats", glyph: "rest-proficiency" },
  { kind: "items", glyph: "tab-loot" },
  { kind: "conditions", glyph: "rest-concentration-break" },
  { kind: "races", glyph: "tab-characters" },
  { kind: "backgrounds", glyph: "tab-journal" },
  { kind: "monsters", glyph: "system-bestiary" },
  { kind: "rulings", glyph: "system-rules" },
] as const;

type Kind = (typeof TABS)[number]["kind"];

type Mode = "browse" | "compare" | "calculators" | "ask";

// Result rows: one plate each (src/app/styles/account.css), the same for
// glossary terms, house rules and content entries. Every row leads with a
// painted icon: the thing's own where the set has one, its category's glyph
// where it does not.
const ROW = "plate-row motion-press min-h-11 flex-nowrap py-2";

function categoryGlyph(kind: Kind): string {
  return TABS.find((tab) => tab.kind === kind)?.glyph ?? "tab-reference";
}

// The two kinds compare.ts knows how to put side by side.
function comparableKind(kind: Kind): CompareKind | null {
  return kind === "spells" || kind === "monsters" ? kind : null;
}

// A tab's table in the official-name maps, for the row titles: the races'
// tab reads the species' names, items the carried gear's. Glossary terms and
// house rules are not rows and carry their own French where they have it.
function kindTable(kind: Kind): "spells" | "monsters" | "species" | "backgrounds" | "conditions" | "items" {
  switch (kind) {
    case "spells":
      return "spells";
    case "monsters":
      return "monsters";
    case "races":
      return "species";
    case "backgrounds":
      return "backgrounds";
    case "conditions":
      return "conditions";
    default:
      return "items";
  }
}

// The plate at the head of a result. GameIcon draws nothing when a thing has
// no painting (a homebrew spell), so the category's glyph sits underneath and
// the row never loses its lead.
function ResultIcon({ kind, name, data }: { kind: Kind; name: string; data?: Record<string, unknown> }) {
  // A spell wears the glyph its Hand card wears (issue 845), as in the
  // spellbook and the workshop; a glyph always ships, so nothing sits under it.
  if (kind === "spells") {
    return (
      <span className="relative inline-flex size-8 shrink-0">
        <GameIcon icon={spellGlyphIcon(name, typeof data?.runsAs === "string" ? data.runsAs : null, data?.mech)} size="size-8" />
      </span>
    );
  }
  const own = REFERENCE_ICON_KIND[kind];
  if (own === "feat") return <GameIcon icon={abilityIcon(own, name, data?.actions)} size="size-8" />;
  return (
    <span className="relative inline-flex size-8 shrink-0">
      <GameIcon icon={{ kind: "glyph", key: categoryGlyph(kind) }} size="size-8" />
      {own ? <GameIcon icon={{ kind: own, key: name }} size="size-8" className="absolute inset-0" /> : null}
    </span>
  );
}

export default function ReferencePage() {
  const t = useT();
  const locale = useLocale();
  // Keep the book's French wording where available. Other fields use the active catalog.
  const french = locale === "fr";
  const [mode, setMode] = useState<Mode>("browse");
  const [kind, setKind] = useState<Kind>("glossary");
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  // The category the rows on screen came from. It trails `kind` while the next
  // category loads, so old rows never wear the new category's icons and chips.
  const [rowsKind, setRowsKind] = useState<Kind>("glossary");
  const [rulings, setRulings] = useState<Ruling[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  // Which search is current, so a page that comes back late for an older one
  // is dropped instead of being added under the new results.
  const searchKey = useRef("");
  const [unavailable, setUnavailable] = useState(false);
  const [open, setOpen] = useState<{ title: string; meta?: string; text: string; entry?: { kind: string; slug: string; name: string } } | null>(null);
  const [selection, setSelection] = useState<CompareSelection | null>(null);

  // Search both the printed spelling and the label the reader sees.
  const filteredTerms = useMemo(() => {
    const terms = glossaryTerms();
    const found = nameSearch(query);
    const sourceMatches = query.trim()
      ? new Set(terms.filter((term) => found(term.term, term.fr ?? "", term.short) !== null))
      : null;
    return terms.flatMap((entry) => {
      // A term reads in the catalog's words only beside its explanation: the
      // terms alone sit in every catalog, and Spanish or German put a
      // translated name over an English paragraph.
      const reads = hasMessage(t.locale, entry.short);
      const term = french && entry.fr ? entry.fr : reads ? t(entry.term, t.locale === "zh" ? { context: "rulebook.quick" } : undefined) : entry.term;
      const short = french && entry.shortFr ? entry.shortFr : reads ? t(entry.short) : entry.short;
      if (sourceMatches && !sourceMatches.has(entry) && found(term, short) === null) return [];
      const long = french && entry.longFr ? entry.longFr : reads && entry.long ? t(entry.long) : entry.long;
      return [{ ...entry, term, short, long }];
    });
  }, [french, query, t]);

  useEffect(() => {
    searchKey.current = `${locale}|${kind}|${query}`;
    if (kind === "glossary") {
      return;
    }
    let cancelled = false;
    // setLoading lives inside the timeout, not the effect body: the lint rule
    // bans a synchronous setState there, and useContentSearch already debounces
    // this way.
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        if (kind === "rulings") {
          const response = await fetch(
            `/api/reference/rulings?q=${encodeURIComponent(query.trim())}`,
          );
          if (cancelled) {
            return;
          }
          const data = await response.json();
          setRulings(response.ok ? (data.rulings ?? []) : []);
          return;
        }
        setHasMore(false);
        // all=1: the reference browses every entry, the ones a 5.1 table is
        // not offered for play included, labeled with what they need.
        const params = new URLSearchParams({ limit: String(PAGE), all: "1" });
        if (query.trim()) {
          params.set("q", query.trim());
        }
        const response = await fetch(`/api/content/${kind}?${params}`, { headers: { "X-Odm-Locale": locale } });
        if (cancelled) {
          return;
        }
        if (!response.ok) {
          setUnavailable(true);
          setRows([]);
          return;
        }
        const data = await response.json();
        setUnavailable(!data.packInstalled);
        const results: Row[] = data.results ?? [];
        setRows(results);
        setRowsKind(kind);
        setHasMore(packRows(results) >= PAGE);
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [kind, query, locale]);

  // The next page of the same search, added under what is already shown.
  async function loadMore() {
    if (kind === "glossary" || kind === "rulings" || loadingMore) {
      return;
    }
    const asked = `${locale}|${kind}|${query}`;
    setLoadingMore(true);
    try {
      const params = new URLSearchParams({ limit: String(PAGE), offset: String(packRows(rows)), all: "1" });
      if (query.trim()) {
        params.set("q", query.trim());
      }
      const response = await fetch(`/api/content/${kind}?${params}`, { headers: { "X-Odm-Locale": locale } });
      if (!response.ok) {
        return;
      }
      const data = await response.json();
      const next: Row[] = (data.results ?? []).filter((row: Row) => row.source !== "homebrew");
      // A search typed while this was on the wire has its own first page.
      if (searchKey.current !== asked) {
        return;
      }
      setRows((current) => {
        const seen = new Set(current.map((row) => row.slug));
        return [...current, ...next.filter((row) => !seen.has(row.slug))];
      });
      setHasMore(next.length >= PAGE);
    } finally {
      setLoadingMore(false);
    }
  }

  function openTerm(term: GlossaryTerm) {
    setOpen({ title: term.term, text: [term.short, term.long].filter(Boolean).join("\n\n") });
  }

  function openRow(row: Row) {
    // What an entry built on rules this game does not play means at the
    // table comes first (issue #570).
    const notes = [needsNote(row.needs ?? []), row.bestEffort ? t("Best effort: the app read this entry's rules from its text, and nobody has checked that reading yet. If it plays differently from what the text says, the text and the GM win, and a workshop copy can fix it for your table.") : null].filter(Boolean);
    const data = contentReadingData(row);
    const text = describeContentEntry(data, undefined, t) ?? (kind === "monsters" ? monsterBlockText(data, t) : null) ?? t("No description available for this entry.");
    setOpen({
      title: contentName(kindTable(kind), row, locale),
      meta: kind === "spells" ? spellSummary(row.data, t) : undefined,
      text: notes.length ? `${notes.join("\n\n")}\n\n${text}` : text,
      entry: { kind, slug: row.slug, name: row.name },
    });
  }

  // Picking things to compare happens here, in the tab that can already
  // search for them. Switching to a different comparable kind starts a new
  // selection rather than mixing spells and monsters into one table.
  function toggleCompare(row: Row) {
    const comparable = comparableKind(kind);
    if (!comparable) {
      return;
    }
    setSelection((previous) => {
      const current =
        previous && previous.kind === comparable ? previous : { kind: comparable, entries: [] };
      const already = current.entries.some((entry) => entry.slug === row.slug);
      if (already) {
        return {
          kind: comparable,
          entries: current.entries.filter((entry) => entry.slug !== row.slug),
        };
      }
      if (current.entries.length >= MAX_COMPARE) {
        return current;
      }
      return { kind: comparable, entries: [...current.entries, { slug: row.slug, name: row.name }] };
    });
  }

  const picked = new Set(
    selection && selection.kind === comparableKind(kind)
      ? selection.entries.map((entry) => entry.slug)
      : [],
  );

  const compareCount = selection?.entries.length ?? 0;
  const modes = [
    { value: "browse" as const, label: t("Browse"), icon: Search },
    {
      value: "compare" as const,
      label: compareCount ? t("Compare ({count})", { count: compareCount }) : t("Compare"),
      icon: Columns3,
    },
    { value: "calculators" as const, label: t("Calculators"), icon: Calculator },
    { value: "ask" as const, label: t("Ask"), icon: MessageCircleQuestion },
  ];

  return (
    <PageShell
      glyph="tab-reference"
      title={t("Rules reference")}
      blurb={t("Look something up, line things up side by side, run the numbers, or ask.")}
      actions={
        <Link href="/rulebook" className={cn(ui.btnSmall, "gap-1.5")}>
          <GameIcon icon={{ kind: "glyph", key: "system-rules" }} size="size-5" /> {t(" Read the rulebook")}
        </Link>
      }
    >
      {/* Four long labels do not fit 360 px: the row scrolls rather than clipping the last mode. */}
      <ScrollStrip className="-mx-1 px-1 pb-1">
        <SegmentedControl
          options={modes}
          value={mode}
          onChange={setMode}
          label={t("Reference mode")}
          size="sm"
          className="w-max"
        />
      </ScrollStrip>

      {/* Keyed by mode so the incoming desk rises in instead of cutting. */}
      <div key={mode} className="motion-tab space-y-4">
        {mode === "calculators" ? (
          <PageSection heading={t("Calculators")} glyph="tab-dice">
            <CalculatorsPanel />
          </PageSection>
        ) : null}
        {mode === "ask" ? (
          <PageSection heading={t("Ask the desk")} glyph="tab-lead">
            <DeskPanel />
          </PageSection>
        ) : null}
        {mode === "compare" ? (
          <PageSection heading={t("Compare")} glyph="system-tables">
          <ComparePanel
            selection={selection ?? { kind: "spells", entries: [] }}
            onRemove={(slug) =>
              setSelection((previous) =>
                previous
                  ? { ...previous, entries: previous.entries.filter((entry) => entry.slug !== slug) }
                  : previous,
              )
            }
            onClear={() => setSelection(null)}
          />
          </PageSection>
        ) : null}

        {mode === "browse" ? (
          <PageSection
            heading={t("Browse")}
            glyph={categoryGlyph(kind)}
            intro={t("New to this? Start with Basics, which explains the terms the game leans on constantly. The other tabs search everything the app knows about, including your own homebrew and the house rules on your rulesets.")}
          >
            <CategoryRail tabs={TABS.map((tab) => ({ ...tab, label: t(TAB_KEYS[tab.kind]) }))} value={kind} onChange={setKind} label={t("Category")} className="mb-3" />

            <div className="relative mb-4">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-amber-300/70" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={
                  kind === "glossary"
                    ? t("Search the basics")
                    : kind === "rulings"
                      ? t("Search your house rules")
                      : t("Search {kind}", { kind: t(TAB_KEYS[kind]) })
                }
                aria-label={t("Search", { context: "docs.ref.searchAria" })}
                className={cn(ui.input, "h-11 pl-9 pr-9")}
              />
              {loading ? (
                <Loader2 className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-amber-300/80" />
              ) : null}
            </div>

            {comparableKind(kind) ? (
              <p className="reveal mb-3 text-xs text-stone-500">
                {t("Tick up to {max} to line them up side by side in Compare.", { max: MAX_COMPARE })}
              </p>
            ) : null}

            {kind === "glossary" ? (
              <ul className="stagger space-y-1.5">
                {filteredTerms.map((term) => (
                  <li key={term.id}>
                    <button type="button" onClick={() => openTerm(term)} className={ROW}>
                      <GameIcon icon={{ kind: "glyph", key: "system-lore" }} size="size-8" />
                      <span className="min-w-0 flex-1">
                        <span className="block font-display text-sm tracking-wide text-amber-100">{term.term}</span>
                        <span className="block text-xs text-stone-400">
                          {term.short}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
                {!filteredTerms.length ? (
                  <li>
                    <EmptyState art="scrolls" size="sm" title={t("Nothing matches that.")} />
                  </li>
                ) : null}
              </ul>
            ) : kind === "rulings" ? (
              <ul className="stagger space-y-1.5">
                {rulings.map((ruling) => (
                  <li key={ruling.ref} className="plate-row flex-nowrap items-start">
                    <GameIcon icon={{ kind: "glyph", key: "system-rules" }} size="size-8" />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-display text-sm tracking-wide text-amber-200">{ruling.name}</span>
                        <span className="ref-badge" data-tone="neutral">{ruling.origin}</span>
                      </span>
                      <span className="mt-1 block whitespace-pre-wrap text-xs leading-5 text-stone-400">
                        {ruling.text}
                      </span>
                    </span>
                  </li>
                ))}
                {!rulings.length && !loading ? (
                  <li>
                    <EmptyState
                      art="scrolls"
                      size="sm"
                      title={
                        query.trim()
                          ? t("None of your house rules mention that.")
                          : t("No house rules yet. Rulesets in your library are where they live.")
                      }
                    />
                  </li>
                ) : null}
              </ul>
            ) : (
              <ul key={rowsKind} className="stagger space-y-1.5">
                {rows.map((row) => (
                  <li key={row.slug} className="flex items-stretch gap-1.5">
                    {comparableKind(rowsKind) ? (
                      <button
                        type="button"
                        onClick={() => toggleCompare(row)}
                        aria-label={t("Compare {name}", { name: contentName(kindTable(rowsKind), row, locale) })}
                        aria-pressed={picked.has(row.slug)}
                        title={picked.has(row.slug) ? t("Take out of Compare") : t("Add to Compare")}
                        className={cn(
                          "motion-press min-w-10 shrink-0 rounded-xl border px-2.5 text-xs transition-colors",
                          picked.has(row.slug)
                            ? "border-amber-400/60 bg-amber-400/15 text-amber-200 shadow-glow-gold"
                            : "border-stone-700/60 text-stone-500 hover:border-amber-500/40 hover:text-stone-300",
                        )}
                      >
                        <Columns3 className="size-3.5" />
                      </button>
                    ) : null}
                    <button type="button" onClick={() => openRow(row)} className={cn(ROW, "min-w-0 flex-1")}>
                      <ResultIcon kind={rowsKind} name={row.name} data={row.data} />
                      <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2 gap-y-1">
                        <span
                          className={cn(
                            "min-w-0 truncate text-sm",
                            row.source === "homebrew" ? "text-amber-300" : "text-stone-100",
                          )}
                        >
                          {contentName(kindTable(rowsKind), row, locale)}
                        </span>
                        {/* The spell level that sat here is the first chip now. */}
                        <ResultBadges category={rowsKind} row={row} />
                      </span>
                    </button>
                  </li>
                ))}
                {!rows.length && !loading ? (
                  <li>
                    <EmptyState
                      art={unavailable ? "chest" : "scrolls"}
                      size="sm"
                      title={
                        unavailable
                          ? t("The content pack is not installed, so there is nothing to browse here yet.")
                          : t("Nothing matches that.")
                      }
                    />
                  </li>
                ) : null}
                {rows.length ? (
                  <li className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-stone-500">
                    <span aria-live="polite">
                      {t("Showing {count}", { count: rows.length })}
                      {hasMore ? t(", and there are more") : ""}
                    </span>
                    {hasMore ? (
                      <button type="button" onClick={() => void loadMore()} disabled={loadingMore} className={ui.btnSmall}>
                        {loadingMore ? <Loader2 className="size-3.5 animate-spin" /> : null} {t(" Load more")}
                      </button>
                    ) : null}
                  </li>
                ) : null}
              </ul>
            )}
          </PageSection>
        ) : null}
      </div>

      <InfoDialog
        open={open !== null}
        onOpenChange={(next) => !next && setOpen(null)}
        title={open?.title ?? ""}
        meta={open?.meta}
        text={open?.text}
      >
        {open?.entry ? <MakeItYours key={open.entry.slug} entry={open.entry} /> : null}
      </InfoDialog>
    </PageShell>
  );
}
