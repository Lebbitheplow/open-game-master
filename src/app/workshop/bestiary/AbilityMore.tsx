"use client";

import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { CONDITIONS } from "@/lib/bestiary/kit";
import type { MonsterAbility } from "@/lib/dm/monster-abilities";
import { useT } from "@/lib/locale";
import { workshopOptionLabel } from "@/lib/i18n/workshop-display-logic";
import { ChipList } from "@/app/workshop/plugin/fields";
import { Field, FieldLabel, OptionalStepper } from "@/app/workshop/kit";

// The rest of what the engine runs for an ability (src/lib/dm/enemy-casting.ts,
// save-effect.ts), behind one "More" so a breath weapon's row stays three
// fields deep: a once-a-turn limit, a recharge shared with another ability
// (a dragon's two breaths), a second save the same use forces, conditions
// laid beside the first, a worse one for a save failed by a margin, the
// immunity a success earns, and a condition that ends on damage. Every one
// was saved from a pack block and run at the table, and none could be set
// by hand. Each shows only once the row has what it modifies.

const IMMUNITY = [
  { value: "", label: "No immunity" },
  { value: "10", label: "For 1 minute" },
  { value: "600", label: "For 1 hour" },
  { value: "14400", label: "For 24 hours" },
];

export function AbilityMore({
  ability,
  others,
  sharing,
  set,
}: {
  ability: MonsterAbility;
  // The block's other abilities, by name: what this one can ride on.
  others: string[];
  // The labels it can share a limit under (src/lib/bestiary/shared-uses-logic.ts),
  // the one it shares under now, and the write that labels both abilities.
  sharing: { value: string; options: Array<{ value: string; label: string }>; onChange: (choice: string) => void };
  set: (patch: Partial<MonsterAbility>) => void;
}) {
  const t = useT();
  const siblings = [{ value: "", label: t("None", { context: "workshop.bestiary.ability.none" }) }, ...others.map((name) => ({ value: name, label: name }))];
  const conditionOptions = CONDITIONS.map((condition) => ({ value: condition, label: workshopOptionLabel(condition, t.locale) }));
  return (
    <details className="group rounded-md border border-stone-800/80 bg-stone-950/40 px-2">
      <summary className="min-h-10 cursor-pointer py-2 text-[11px] text-stone-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400">
        {t("More: limits, follow-ups and immunity")}
      </summary>
      <div className="reveal flex flex-wrap items-end gap-2 pb-2">
        <Field label={t("Limit")}>
          <span className="block w-36">
            <Select
              label={t("How often it can be used")}
              size="sm"
              value={ability.oncePer ?? ""}
              onChange={(next) => set({ oncePer: (next || undefined) as MonsterAbility["oncePer"] })}
              options={[
                { value: "", label: t("No limit") },
                { value: "turn", label: t("Once a turn") },
                { value: "round", label: t("Once a round") },
              ]}
            />
          </span>
        </Field>
        {sharing.options.length ? (
          <Field label={t("Shares its uses with")}>
            <span className="block w-40">
              <Select
                label={t("An ability whose recharge or uses this one shares")}
                size="sm"
                value={sharing.value}
                onChange={sharing.onChange}
                options={[{ value: "", label: t("None", { context: "workshop.bestiary.ability.none" }) }, ...sharing.options]}
              />
            </span>
          </Field>
        ) : null}
        {others.length && ability.save ? (
          <Field label={t("A second save of")}>
            <span className="block w-40">
              <Select label={t("The ability this save comes with, on the same use")} size="sm" value={ability.partOf ?? ""} onChange={(partOf) => set({ partOf: partOf || undefined })} options={siblings} />
            </span>
          </Field>
        ) : null}
        {ability.save ? (
          <>
            <Field label={t("Immune after a success")}>
              <span className="block w-36">
                <Select
                  label={t("How long a creature that saves is immune")}
                  size="sm"
                  value={ability.immuneAfter ? String(ability.immuneAfter.rounds) : ""}
                  onChange={(rounds) => set({ immuneAfter: rounds ? { rounds: Number(rounds), onEnd: ability.immuneAfter?.onEnd ?? false } : undefined })}
                  options={IMMUNITY.map((option) => ({ ...option, label: t(option.label) }))}
                />
              </span>
            </Field>
            <Field label={t("Fails by")}>
              <OptionalStepper
                label={t("A save failed by this much or more lays a worse condition")}
                min={1}
                max={20}
                fallback={5}
                value={ability.failBy?.margin}
                onChange={(margin) => set({ failBy: margin === "" ? undefined : { margin, condition: ability.failBy?.condition ?? "unconscious" } })}
              />
            </Field>
            {ability.failBy ? (
              <Field label={t("Then also")}>
                <span className="block w-36">
                  <Select label={t("The condition a save failed by that much lays")} size="sm" value={ability.failBy.condition} onChange={(condition) => set({ failBy: { margin: ability.failBy?.margin ?? 5, condition } })} options={conditionOptions} />
                </span>
              </Field>
            ) : null}
          </>
        ) : null}
        {ability.condition ? (
          <>
            <div className="min-w-48 flex-1 space-y-1">
              <FieldLabel>{t("Also lays")}</FieldLabel>
              <ChipList items={ability.also ?? []} onChange={(also) => set({ also: also.length ? also : undefined })} options={conditionOptions} labelFor={(value) => workshopOptionLabel(value, t.locale)} prompt={t("Add a condition")} max={4} />
            </div>
            <Field label={t("Damage ends it")}>
              <Switch label={t("The condition ends when the target takes damage")} on={ability.endsOnDamage === true} onChange={(on) => set({ endsOnDamage: on || undefined })} />
            </Field>
          </>
        ) : null}
      </div>
    </details>
  );
}
