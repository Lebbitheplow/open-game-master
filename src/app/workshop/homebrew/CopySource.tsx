"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowRight, BookOpen, ChevronDown, RotateCcw, SlidersHorizontal } from "lucide-react";
import { ui } from "@/lib/ui";
import { cn } from "@/lib/cn";
import { RulebookDialog } from "@/components/rulebook/RulebookDialog";
import { CONTENT_KIND } from "@/app/workshop/homebrew/CatalogStart";
import { draftFromCatalog, type CopiedFrom, type HomebrewDraft } from "@/app/workshop/homebrew/draft";
import type { PickerEntry } from "@/app/characters/builder/useContentSearch";
import type { EditorKind } from "@/app/workshop/homebrew/types";
import { EntryAdjustPanel } from "@/app/workshop/homebrew/EntryAdjustPanel";
import { addChip } from "@/app/workshop/kit";
import { useT } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { scopeQuery, useContentScope } from "@/lib/content-scope";
import { ADJUST_KEYS, isAdjustKind } from "@/lib/workshop/adjust-recipe-logic";
import { sameValue } from "@/lib/workshop/merge-logic";

// Where a copy came from, kept on the entry (draft.ts copiedFromOf): the
// entry it started as and its book, the rulebook page it is printed on
// (opened over the editor, so the draft stays where it is), and what the
// copy has changed since, worked out against the source as the catalog
// serves it now, each change with its old value and a way to put it back.
// An item and a spell have their Adjust here too, copied or not.

// The words a changed field is called by, as the dictionary keys that carry
// them.
const FIELD_KEYS: Record<string, string> = {
  desc: "description",
  higher_level: "at higher levels",
  level: "level",
  school: "school",
  classes: "classes",
  ritual: "ritual",
  concentration: "concentration",
  casting_time: "casting time",
  range: "range",
  components: "components",
  duration: "duration",
  material: "material",
  materialCostGp: "material cost",
  materialConsumed: "material consumed",
  mech: "mechanics block",
  runsAs: "runs as",
  itemKind: "kind",
  rarity: "rarity",
  cost: "cost",
  weight: "weight",
  weapon: "weapon",
  armor: "armour",
  effects: "effects",
  weaponRiders: "weapon riders",
  armorRiders: "armour riders",
  charges: "charges",
  checks: "check bonuses",
  spells: "spells it casts",
  requiresAttunement: "attunement",
  attunedBy: "who may attune",
  cursed: "curse",
  prerequisite: "prerequisite",
  grants: "grants",
  feature: "feature",
  feature_desc: "feature text",
  traits: "traits",
  size: "size",
  speed: "speed",
  asi: "ability scores",
  languages: "languages",
  levels: "features by level",
  classSlug: "class",
};

// The fields a draft holds that differ from the draft its source would make.
export function changedFields(draft: HomebrewDraft, source: HomebrewDraft): string[] {
  const keys = new Set([...Object.keys(draft.data), ...Object.keys(source.data)]);
  for (const key of ["copiedFrom", "pictures", ...ADJUST_KEYS]) keys.delete(key);
  return [...keys].filter((key) => !sameValue(draft.data[key], source.data[key]) && !(draft.data[key] === "" && source.data[key] === undefined));
}

const SHOWN_MAX = 80;

// A value short enough to read in a line, or null for a block or a page of
// prose, which is only said to have changed.
function shortValue(value: unknown, t: (key: string) => string): string | null {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value === "boolean") return value ? t("yes") : t("no");
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return value.length <= SHOWN_MAX ? value : null;
  if (Array.isArray(value) && value.every((entry) => typeof entry === "string" || typeof entry === "number")) {
    const text = value.join(", ");
    return text.length <= SHOWN_MAX ? text : null;
  }
  return null;
}

export function CopySource({ kind, draft, campaignId, onDraft }: { kind: EditorKind; draft: HomebrewDraft; campaignId?: string; onDraft: (draft: HomebrewDraft) => void }) {
  const t = useT();
  const from = draft.data.copiedFrom as CopiedFrom | undefined;
  const [reading, setReading] = useState(false);
  const [source, setSource] = useState<PickerEntry | null>(null);
  const [lookedUp, setLookedUp] = useState(false);
  const [open, setOpen] = useState<"adjust" | "changes" | null>(null);
  const toggle = (which: "adjust" | "changes") => setOpen((current) => (current === which ? null : which));
  // An older host keeps no adjustments, so there they could not be taken off.
  const adjusts = hostOffers(useCapabilities(), "homebrewAdjust") && isAdjustKind(kind);
  // A homebrew source is looked up on the shelf it was copied from: inside a
  // shared workshop, the workshop's (src/lib/content-scope.tsx).
  const scope = useContentScope();

  useEffect(() => {
    if (!from?.name) return;
    let live = true;
    const url = from.slug?.startsWith("homebrew:")
      ? `/api/content/${CONTENT_KIND[kind]}/${encodeURIComponent(from.slug)}${scopeQuery(scope)}`
      : `/api/content/${CONTENT_KIND[kind]}?${new URLSearchParams({ q: from.name, mechanics: "1", limit: "20", ...(kind === "archetype" && draft.data.classSlug ? { class: String(draft.data.classSlug) } : {}) })}${scopeQuery(scope, "&")}`;
    fetch(url)
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { results?: PickerEntry[]; entry?: PickerEntry } | null) => {
        if (!live) return;
        const rows = body?.results ?? (body?.entry ? [body.entry] : []);
        setSource(rows.find((row) => (from.slug && row.slug === from.slug) || row.name === from.name) ?? null);
        setLookedUp(true);
      })
      .catch(() => live && setLookedUp(true));
    return () => {
      live = false;
    };
    // The source is looked up once per copy.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from?.name, from?.slug, kind]);

  const original = useMemo(
    () => (source ? draftFromCatalog(kind, source, { classSlug: String(draft.data.classSlug ?? "") || undefined }) : null),
    // A subclass is read under its own class; nothing else of the draft counts.
    [source, kind, draft.data.classSlug],
  );
  const changes = useMemo(() => (original ? changedFields(draft, original) : null), [original, draft]);

  if (!from?.name && !adjusts) return null;
  // Where it came from: the table's own shelf, the bundled book, or the
  // book a pack row is printed in.
  const where = !from ? "" : from.source === "homebrew" ? t("your homebrew") : from.source === "bundled" ? t("the bundled SRD 5.1") : from.document || t("the published books");
  const putBack = (key: string) => {
    if (!original) return;
    const data = { ...draft.data };
    if (original.data[key] === undefined) delete data[key];
    else data[key] = original.data[key];
    onDraft({ ...draft, data });
  };

  return (
    <div className="flex flex-col gap-2" data-testid="copy-source">
      <div className="panel flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-xs text-stone-400">
        <span className="min-w-0 flex-1 basis-48">
          {from?.name ? (
            <>
              {t("Copied from")} <span className="text-amber-200/80">{from.name}</span> {t("({where}).", { where })}{" "}
              {changes === null ? (
                lookedUp ? <span className="text-stone-500">{t("The source is not in the catalog any more, so what changed cannot be shown.")}</span> : null
              ) : changes.length ? null : (
                <span className="text-stone-500">{t("Nothing changed from it yet.")}</span>
              )}
            </>
          ) : kind === "item" ? (
            t("Add a magic bonus or a property, and the rules and the rarity follow.")
          ) : (
            t("Change its damage type, its level or its shape.")
          )}
        </span>
        {from?.rulebook ? (
          <button type="button" onClick={() => setReading(true)} className={cn(ui.btnSmall, addChip, "gap-1")}>
            <BookOpen className="size-3.5" aria-hidden="true" /> {t("Read it in the rulebook", { context: "workshop.homebrew.copy.readRulebook" })}
          </button>
        ) : null}
        {changes?.length ? (
          <button type="button" onClick={() => toggle("changes")} aria-expanded={open === "changes"} className={cn(ui.btnSmall, addChip, "gap-1")} data-testid="changes-open">
            {t("What changed ({count})", { count: changes.length })}
            <ChevronDown className={cn("size-3.5 transition-transform duration-200", open === "changes" && "rotate-180")} aria-hidden="true" />
          </button>
        ) : null}
        {adjusts ? (
          <button type="button" onClick={() => toggle("adjust")} aria-expanded={open === "adjust"} className={cn(ui.btnSmall, addChip, "gap-1 border-amber-500/40 text-amber-100")} data-testid="adjust-open">
            <SlidersHorizontal className="size-3.5" aria-hidden="true" /> {t("Adjust")}
          </button>
        ) : null}
      </div>

      {open === "adjust" && isAdjustKind(kind) ? (
        <EntryAdjustPanel
          kind={kind}
          draft={draft}
          campaignId={campaignId}
          onApply={(next) => {
            onDraft(next);
            setOpen(null);
          }}
          onClose={() => setOpen(null)}
        />
      ) : null}

      {open === "changes" && changes?.length && original ? (
        <section aria-label={t("What changed")} className="reveal panel rounded-lg px-3 py-2" data-testid="changes-list">
          <ul className="stagger divide-y divide-stone-800/70 text-xs">
            {changes.map((key) => {
              const label = t(FIELD_KEYS[key] ?? key);
              const before = shortValue(original.data[key], t);
              const after = shortValue(draft.data[key], t);
              return (
                <li key={key} className="flex items-start gap-2 py-1.5" data-change={key}>
                  <span className="min-w-0 flex-1 leading-relaxed">
                    <span className="font-display tracking-wide text-amber-100">{label}</span>{" "}
                    {before === null || after === null ? (
                      <span className="text-stone-400">{t("changed")}</span>
                    ) : before === "" ? (
                      <span className="text-stone-300"><span className="text-emerald-300/90">{t("added")}</span> {after}</span>
                    ) : after === "" ? (
                      <span className="text-stone-500"><span className="text-red-300/90">{t("removed")}</span> {before}</span>
                    ) : (
                      <>
                        <span className="text-stone-500">{before}</span>
                        <ArrowRight className="mx-1 inline size-3 text-stone-600" aria-label={t("now")} role="img" />
                        <span className="text-stone-200">{after}</span>
                      </>
                    )}
                  </span>
                  <button type="button" onClick={() => putBack(key)} aria-label={t("Put {name} back", { name: label })} className={cn(ui.btnSmall, addChip, "shrink-0 gap-1")}>
                    <RotateCcw className="size-3" aria-hidden="true" /> {t("Put back")}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      {from?.rulebook ? <RulebookDialog open={reading} onOpenChange={setReading} startAt={from.rulebook} /> : null}
    </div>
  );
}
