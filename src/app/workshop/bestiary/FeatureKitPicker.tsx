"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { Select } from "@/components/ui/Select";
import { SectionHead } from "@/components/ui/SectionHead";
import { useT } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { Field, addChip } from "@/app/workshop/kit";
import type { MonsterDraft } from "@/lib/bestiary/monster-draft";
import type { HomebrewKind } from "@/lib/schemas/homebrew";
import { entryFeatureActions } from "@/lib/homebrew/feature-action-data";
import { type FeatureAction } from "@/lib/srd/feature-actions";
import { readFeatureActions } from "@/lib/srd/feature-actions-check";
import { featureKitRows, withFeatureKit } from "@/lib/bestiary/feature-kit";

// A workshop feature's actions given to this creature (src/lib/bestiary/
// feature-kit.ts): picked from the author's own shelf, previewed at the
// creature's numbers with what a stat block cannot hold named, and written
// into the block's attacks and actions above, where every number stays the
// author's to change. Shown only where the host keeps feature actions.

type Props = { draft: MonsterDraft; onChange: (draft: MonsterDraft) => void };
type Shelf = Array<{ key: string; label: string; actions: FeatureAction[] }>;

const FEATURE_KINDS: ReadonlySet<string> = new Set(["feat", "background", "race", "class", "archetype", "option_pool", "item"]);

// The shelf's features with actions, fetched once a page.
let shelf: Promise<Shelf> | null = null;
function useShelf(wanted: boolean): Shelf | null {
  const [list, setList] = useState<Shelf | null>(null);
  useEffect(() => {
    if (!wanted) return;
    shelf ??= fetch("/api/homebrew")
      .then((response) => (response.ok ? response.json() : { entries: [] }))
      .then((body: { entries?: Array<{ kind: string; name: string; data: Record<string, unknown> }> }) =>
        (body.entries ?? [])
          .filter((entry) => FEATURE_KINDS.has(entry.kind))
          .flatMap((entry) =>
            entryFeatureActions(entry.kind as HomebrewKind, entry.name, entry.data ?? {}).map(({ feature, actions }) => ({
              key: `${entry.kind}:${entry.name}:${feature}`,
              label: feature === entry.name ? feature : `${feature} (${entry.name})`,
              actions: readFeatureActions(actions),
            })),
          )
          .filter((entry) => entry.actions.length > 0),
      )
      .catch(() => []);
    let live = true;
    void shelf.then((found) => live && setList(found));
    return () => {
      live = false;
    };
  }, [wanted]);
  return list;
}

export function FeatureKitPicker({ draft, onChange }: Props) {
  const t = useT();
  const offered = hostOffers(useCapabilities(), "featureActions");
  const list = useShelf(offered);
  const [picked, setPicked] = useState("");
  const hint = useId();
  const chosen = list?.find((entry) => entry.key === picked) ?? null;
  const rows = useMemo(() => (chosen ? featureKitRows(draft.stats, chosen.actions) : null), [chosen, draft.stats]);
  if (!offered) return null;
  return (
    <div className="flex flex-col gap-1.5" data-feature-kit>
      <SectionHead title={t("Actions from a workshop feature")} glyph="system-homebrew" className="mb-0" />
      {list === null ? (
        <span className="text-[11px] text-stone-500" role="status">
          {t("Reading your shelf...")}
        </span>
      ) : list.length === 0 ? (
        <span className="live-in text-[11px] text-stone-400" role="status">
          {t("No feature on your shelf has actions yet. Give a feat, a trait or a class feature an action in the workshop, and it can be picked here.")}
        </span>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <Field label={t("Feature")} className="min-w-[12rem] flex-1">
              <span className="block w-full" aria-describedby={hint}>
                <Select
                  label={t("Feature")}
                  value={picked}
                  onChange={setPicked}
                  placeholder={t("Choose a feature with actions")}
                  options={list.map((entry) => ({ value: entry.key, label: entry.label }))}
                />
              </span>
            </Field>
            <button
              type="button"
              disabled={!rows || rows.taken.length === 0}
              onClick={() => {
                if (!rows) return;
                onChange({ ...draft, stats: withFeatureKit(draft.stats, rows) });
                setPicked("");
              }}
              className={cn(ui.btnSmall, addChip, "min-h-10")}
            >
              <Plus className="size-3" /> {t("Give it these actions")}
            </button>
          </div>
          <span id={hint} className="text-[11px] text-stone-500">
            {t("Each action becomes one of the creature's attacks or actions above, at its own scores and the proficiency of its challenge rating. Taking a feature again refreshes them.")}
          </span>
          {rows ? (
            <ul className="space-y-0.5 text-xs" aria-live="polite" data-feature-kit-preview>
              {rows.attacks.map((attack) => (
                <li key={`a:${attack.name}`} className="live-in text-stone-200">
                  {t("{name}: an attack, {bonus} to hit, {damage} {type}", { name: attack.name, bonus: `${attack.toHit >= 0 ? "+" : ""}${attack.toHit}`, damage: attack.damage, type: attack.type })}
                </li>
              ))}
              {rows.specials.map((special) => (
                <li key={`s:${special.name}`} className="live-in text-stone-200">
                  {t("{name}: DC {dc} save{damage}", { name: special.name, dc: special.dc ?? 10, damage: special.damage ? `, ${special.damage} ${special.damageType ?? ""}`.trimEnd() : "" })}
                </li>
              ))}
              {rows.left.map((left) => (
                <li key={`l:${left.action}:${left.why}`} className="live-in text-amber-300">
                  {t("{name} stays out: {why}.", { name: left.action, why: left.why })}
                </li>
              ))}
            </ul>
          ) : null}
        </>
      )}
    </div>
  );
}
