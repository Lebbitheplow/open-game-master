"use client";

import { NumberField, SelectField } from "@/app/workshop/homebrew/fields";
import type { Mech } from "@/app/workshop/homebrew/MechGroup";
import { RESIST_TYPES, WHEN_USED_CONDITIONS, WHEN_USED_KINDS, normalizeWhenUsed, type WhenUsedKind } from "@/lib/homebrew/when-used";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { useT } from "@/lib/locale";

// What a workshop item does when it is drunk, eaten or used ("When used"):
// one picker of the effects the engine runs for the SRD's potions, then the
// one or two numbers the pick takes, each starting from the potion's own
// (an hour, a hill giant's 21). use_item lays it and uses the item up
// (src/lib/dm/consumables.ts potionPlan). Hidden on a host that would drop
// it unread.

const KIND_LABELS: Record<WhenUsedKind, string> = {
  condition: "A condition for a while (invisible, hasted, enlarged...)",
  resistance: "Resistance to a damage type",
  flying: "A flying speed equal to walking speed",
  giant: "Strength becomes a giant's",
  heroism: "10 temporary hit points and blessed for an hour",
  vitality: "Ends exhaustion, poison and disease",
  health: "Cures blindness, deafness, paralysis, poison and disease",
  antitoxin: "Advantage on saves against poison for an hour",
  poison: "It is poison (3d6 poison damage and poisoned)",
};

type Props = { data: Mech; set: (patch: Mech) => void };

export function WhenUsedField({ data, set }: Props) {
  const t = useT();
  if (!hostOffers(useCapabilities(), "itemWhenUsed")) {
    return null;
  }
  const own = normalizeWhenUsed(data.whenUsed);
  const put = (patch: Mech) => set({ whenUsed: normalizeWhenUsed({ ...(own ?? {}), ...patch }) ?? undefined });
  return (
    <>
      <SelectField
        label={t("When used")}
        value={own?.kind ?? ""}
        options={[{ value: "", label: t("Nothing the rules run") }, ...WHEN_USED_KINDS.map((value) => ({ value, label: t(KIND_LABELS[value]) }))]}
        onChange={(kind) => set({ whenUsed: kind ? (normalizeWhenUsed({ kind }) ?? undefined) : undefined })}
        hint={t("What drinking, eating or using it does, as the potions do. It is used up.")}
        className="col-span-2"
      />
      {own?.kind === "condition" ? (
        <SelectField
          label={t("Condition")}
          value={own.condition}
          options={WHEN_USED_CONDITIONS.map((value) => ({ value, label: value }))}
          onChange={(condition) => put({ condition })}
        />
      ) : null}
      {own?.kind === "resistance" ? (
        <SelectField
          label={t("Damage type")}
          value={own.type}
          options={RESIST_TYPES.map((value) => ({ value, label: value }))}
          onChange={(type) => put({ type })}
        />
      ) : null}
      {own && "minutes" in own ? (
        <NumberField label={t("Lasts (minutes)")} value={own.minutes} min={1} max={1440} onChange={(minutes) => put({ minutes: minutes === "" ? 60 : minutes })} />
      ) : null}
      {own?.kind === "giant" ? (
        <NumberField label={t("Strength score")} value={own.score} min={11} max={29} onChange={(score) => put({ score: score === "" ? 21 : score })} hint={t("A hill giant's is 21, a storm giant's 29.")} />
      ) : null}
    </>
  );
}
