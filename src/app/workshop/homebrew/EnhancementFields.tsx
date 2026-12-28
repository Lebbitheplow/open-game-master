"use client";

import { useT } from "@/lib/locale";
import { ENHANCE_EFFECT_KINDS, ENHANCE_LIMITS, ENHANCE_TARGETS, ENHANCE_TARGET_WORDS, type EnhanceTarget } from "@/lib/homebrew/enhancement-data";
import type { MagicItemEffect } from "@/lib/srd/magic-items";
import { Field, TextField, ToggleChips } from "@/app/workshop/homebrew/fields";
import { ItemEffectsBlock } from "@/app/workshop/homebrew/EffectListFields";
import { WeaponRidersBlock } from "@/app/workshop/homebrew/ItemMagicFields";
import { FeatureActionsFields } from "@/app/workshop/homebrew/FeatureActionsFields";
import { CraftCostFields } from "@/app/workshop/homebrew/ItemGrowthFields";
import { SectionHead } from "@/components/ui/SectionHead";
import type { Data } from "@/app/workshop/homebrew/draft";

// An enhancement (src/lib/homebrew/enhancement-data.ts): what its author
// calls it, what it may be laid on (kinds of item, or the body), what laying
// it by downtime asks, and what it adds, from the blocks a magic item
// already has. Laid at the table by downtime or by the GM from the sheet.

const NOUNS = ["rune", "enchantment", "tattoo", "inscription", "sigil", "infusion"];

export function EnhancementFields({ data, onChange }: { data: Data; onChange: (next: Data) => void }) {
  const t = useT();
  const set = (patch: Data) => onChange({ ...data, ...patch });
  const appliesTo = (Array.isArray(data.appliesTo) ? data.appliesTo : []).map(String) as EnhanceTarget[];
  const body = appliesTo.includes("body");
  const effects = Array.isArray(data.effects) ? (data.effects as MagicItemEffect[]) : [];
  const weapon = !body && (appliesTo.includes("melee") || appliesTo.includes("ranged") || appliesTo.includes("any"));
  return (
    <div className="space-y-3">
      <SectionHead title={t("What it is")} glyph="cue-wonder" className="mb-1" />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <TextField
          label={t("You call it a")}
          value={String(data.noun ?? "")}
          onChange={(noun) => set({ noun: noun || undefined })}
          maxLength={ENHANCE_LIMITS.nounMax}
          placeholder="rune"
          suggestions={NOUNS}
          hint={t("How the table names it: a rune, an enchantment, a tattoo.")}
          className="col-span-2"
        />
      </div>
      <Field label={t("It can be laid on")} hint={body ? t("The body takes no slot and no item. A character bears {n} at most.", { n: ENHANCE_LIMITS.bodyMax }) : t("Each item holds one unless its own entry says more.")}>
        <ToggleChips
          options={ENHANCE_TARGETS}
          selected={appliesTo}
          // The body stands alone: a tattoo is never also on a sword.
          onChange={(next) => set({ appliesTo: next.includes("body") && !appliesTo.includes("body") ? ["body"] : next.filter((target) => target !== "body" || next.length === 1) })}
          labels={Object.fromEntries(ENHANCE_TARGETS.map((target) => [target, t(ENHANCE_TARGET_WORDS[target])]))}
        />
      </Field>
      {!appliesTo.length ? (
        <p role="status" className="live-in text-[11px] text-amber-300/90">
          {t("Pick at least one, or the body.")}
        </p>
      ) : null}
      <CraftCostFields value={data.craft} onChange={(craft) => set({ craft })} title={t("Laying it by downtime")} empty={t("free, a day's work")} />
      <div className="panel reveal space-y-3 rounded-xl p-3">
        <SectionHead title={t("What it adds")} glyph="cue-wonder" className="mb-1" />
        <ItemEffectsBlock effects={effects} kinds={[...ENHANCE_EFFECT_KINDS]} onChange={(next) => set({ effects: next.slice(0, ENHANCE_LIMITS.effectsMax) })} />
        {weapon ? <WeaponRidersBlock data={data} set={set} /> : null}
        <FeatureActionsFields value={data.actions} canSpendUses={false} onChange={(actions) => set({ actions })} />
      </div>
    </div>
  );
}
