"use client";

import { Plus, X } from "lucide-react";
import { EFFECT_KINDS, GEAR_LIMITS, describeEffect } from "@/lib/homebrew/gear";
import type { MagicItemEffect } from "@/lib/srd/magic-items";
import { ToggleChips } from "@/app/workshop/homebrew/fields";
import { DAMAGE_TYPES } from "@/app/workshop/homebrew/types";
import { EffectStepper, MORE_EFFECT_LABELS, MoreEffectFields, startingEffect } from "@/app/workshop/homebrew/ItemEffectFields";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { Select } from "@/components/ui/Select";
import { SectionHead } from "@/components/ui/SectionHead";
import { FieldLabel, addChip, rowIcon } from "@/app/workshop/kit";
import { useT } from "@/lib/locale";
import { MechGroup } from "@/app/workshop/homebrew/MechGroup";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { FEATURE_EFFECT_KINDS } from "@/lib/srd/workshop-effects";

// A list of standing effects in the MagicItemEffect words
// (src/lib/srd/magic-items.ts): a magic item's, and a workshop feature's or
// feat's (src/lib/srd/workshop-effects.ts), which the engine adds to the
// same sums. Each row picks a kind and its numbers; `kinds` is what the
// list may hold, so a feature is offered no ability score to set.

const EFFECT_LABELS: Record<MagicItemEffect["kind"], string> = {
  ac_bonus: "AC bonus",
  ac_unarmored: "AC bonus while unarmoured",
  save_bonus: "Saving throw bonus",
  set_ability: "Sets an ability score",
  resistance: "Resistance",
  ...MORE_EFFECT_LABELS,
};

// What one row's picker holds: the kinds its list may carry, less the one an
// older host would drop as it saves (capabilities.ts itemBaseAc), and always
// the kind the row already is.
export function effectChoices(kinds: readonly MagicItemEffect["kind"][], own: MagicItemEffect["kind"], baseAc: boolean): MagicItemEffect["kind"][] {
  const offered = kinds.filter((kind) => kind !== "ac_base" || baseAc);
  return offered.includes(own) ? offered : [...offered, own];
}

export function EffectListFields({
  effects,
  onChange,
  kinds = EFFECT_KINDS,
}: {
  effects: MagicItemEffect[];
  onChange: (next: MagicItemEffect[]) => void;
  kinds?: readonly MagicItemEffect["kind"][];
}) {
  const t = useT();
  const baseAc = hostOffers(useCapabilities(), "itemBaseAc");
  const update = (index: number, next: MagicItemEffect) =>
    onChange(effects.map((effect, at) => (at === index ? next : effect)));
  return (
    <>
      {effects.map((effect, index) => (
        <div key={index} className="flex flex-wrap items-center gap-1.5">
          <span className="w-56">
            <Select<MagicItemEffect["kind"]>
              value={effect.kind}
              label={t("Effect kind")}
              options={effectChoices(kinds, effect.kind, baseAc).map((kind) => ({ value: kind, label: t(EFFECT_LABELS[kind]) }))}
              onChange={(kind) => update(index, startingEffect(kind))}
            />
          </span>
          {"amount" in effect && typeof effect.amount === "number" && effect.kind !== "increase_ability" && effect.kind !== "situational" ? (
            <EffectStepper
              label={t("Amount")}
              value={effect.amount}
              min={-GEAR_LIMITS.bonusMax}
              max={GEAR_LIMITS.bonusMax}
              onChange={(amount) => update(index, { ...effect, amount })}
            />
          ) : null}
          {effect.kind === "set_ability" ? (
            <>
              <span className="w-32">
                <Select
                  value={effect.ability}
                  label={t("Ability")}
                  options={(["str", "dex", "con", "int", "wis", "cha"] as const).map((ability) => ({
                    value: ability,
                    label: ability.toUpperCase(),
                    icon: { kind: "glyph" as const, key: `ability-${ability}` },
                  }))}
                  onChange={(ability) => update(index, { ...effect, ability })}
                />
              </span>
              <EffectStepper label={t("Score")} value={effect.score} min={3} max={30} onChange={(score) => update(index, { ...effect, score })} />
            </>
          ) : null}
          {effect.kind === "resistance" ? (
            <ToggleChips
              options={DAMAGE_TYPES}
              selected={effect.types}
              onChange={(types) => update(index, { ...effect, types })}
            />
          ) : null}
          <MoreEffectFields effect={effect} update={(next) => update(index, next)} />
          <span className="text-[11px] text-stone-500">{describeEffect(effect)}</span>
          <button
            type="button"
            aria-label={t("Remove effect")}
            onClick={() => onChange(effects.filter((_, at) => at !== index))}
            className={cn(ui.iconAction, rowIcon, "hover:text-red-300")}
          >
            <X className="size-3.5" />
          </button>
        </div>
      ))}
      {effects.length < GEAR_LIMITS.effectsMax ? (
        <button
          type="button"
          onClick={() => onChange([...effects, { kind: "ac_bonus", amount: 1 }])}
          className={cn(ui.btnSmall, addChip, "text-xs")}
        >
          <Plus className="size-3" /> {t("Add an effect")}
        </button>
      ) : null}
    </>
  );
}

// The item form's block: the list under its heading and the rule it keeps.
export function ItemEffectsBlock({ effects, onChange, kinds }: { effects: MagicItemEffect[]; onChange: (next: MagicItemEffect[]) => void; kinds?: readonly MagicItemEffect["kind"][] }) {
  const t = useT();
  return (
    <div className="space-y-1.5 text-sm">
      <SectionHead title={t("Standing effects")} glyph="cue-arcane" className="mb-1" />
      <FieldLabel>{t("The engine applies these while the item is worn, and attuned if it needs it")}</FieldLabel>
      <EffectListFields effects={effects} kinds={kinds} onChange={onChange} />
    </div>
  );
}

// A workshop feature's or feat's standing effects (src/lib/srd/workshop-effects.ts),
// for every editor that writes one (a class's or a subclass's row, a feat,
// a background's feature, a species' trait). Closed until opened and empty
// until an effect is added: most features are words for the GM. Shown only
// where the host keeps the field, since an older one drops it on save.
export function FeatureEffectsFields({ value, onChange }: { value: unknown; onChange: (effects: MagicItemEffect[] | undefined) => void }) {
  const t = useT();
  const offered = hostOffers(useCapabilities(), "featureEffects");
  if (!offered) return null;
  const effects = Array.isArray(value) ? (value as MagicItemEffect[]) : [];
  return (
    <MechGroup
      title={t("Always on")}
      summary={effects.length ? effects.map((effect) => describeEffect(effect)).join(", ") : t("none: words for the GM")}
      open={false}
    >
      <div className="col-span-2 space-y-1.5 text-sm sm:col-span-4">
        <FieldLabel>{t("The engine applies these while the character has this feature, from the level it is gained. No attunement.")}</FieldLabel>
        <EffectListFields effects={effects} kinds={FEATURE_EFFECT_KINDS} onChange={(next) => onChange(next.length ? next : undefined)} />
      </div>
    </MechGroup>
  );
}
