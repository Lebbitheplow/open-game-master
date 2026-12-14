"use client";

import { CheckField, NumberField, SelectField } from "@/app/workshop/homebrew/fields";
import { MechGroup } from "@/app/workshop/homebrew/MechGroup";
import { useLocale, useT } from "@/lib/locale";
import { damageTypeWord } from "@/lib/dm/damage-logic";
import { contentName } from "@/lib/content/names";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import {
  DEFAULT_WORKSHOP_USE,
  USE_CONDITIONS,
  USE_DAMAGE_TYPES,
  USE_MAX_COUNT,
  USE_SAVES,
  checkWorkshopUse,
  type WorkshopUse,
  type WorkshopUseEffect,
} from "@/lib/srd/workshop-uses";

// A feature's limited uses, for every workshop editor that writes a feature
// (a class's or a subclass's row, a feat, a background's feature, a species'
// trait): how many, the rest they come back on, the turn it takes and what it
// does, among the effects the Hand already deals and use_resource already
// resolves (src/lib/srd/workshop-uses.ts). Closed until opened, and off until
// switched on: most features are words for the GM, and a feature that is
// only words needs no counter. Shown only where the host keeps the field.

type Props = { value: unknown; onChange: (uses: WorkshopUse | undefined) => void };

const DICE_COUNT_MAX = 10;
const DIE_SIZES = ["4", "6", "8", "10", "12"] as const;

// "2d6+1" as its parts, for the pickers; a flat number reads as no die.
function diceParts(dice: string): { count: number; die: string; plus: number } {
  const found = /^(\d+)d(\d+)(?:\+(\d+))?$/.exec(dice);
  return found ? { count: Number(found[1]), die: found[2], plus: Number(found[3] ?? 0) } : { count: 1, die: "6", plus: 0 };
}

const dice = (parts: { count: number; die: string; plus: number }) => `${parts.count}d${parts.die}${parts.plus ? `+${parts.plus}` : ""}`;

export function FeatureUsesFields({ value, onChange }: Props) {
  const t = useT();
  const locale = useLocale();
  const offered = hostOffers(useCapabilities(), "workshopUses");
  const uses = checkWorkshopUse(value);
  if (!offered) return null;
  const put = (patch: Partial<WorkshopUse>) => onChange({ ...(uses ?? DEFAULT_WORKSHOP_USE), ...patch });
  const effect = uses?.effect ?? DEFAULT_WORKSHOP_USE.effect;
  const putEffect = (next: WorkshopUseEffect) => put({ effect: next });
  const recharges = [
    { value: "short", label: t("A short or long rest") },
    { value: "long", label: t("A long rest") },
  ] as const;
  const actions = [
    { value: "action", label: t("An action") },
    { value: "bonus", label: t("A bonus action") },
    { value: "reaction", label: t("A reaction") },
    { value: "none", label: t("No action") },
  ] as const;
  const effects = [
    { value: "none", label: t("The GM reads its words") },
    { value: "heal", label: t("Heals its user") },
    { value: "heal_touch", label: t("Heals a creature it touches") },
    { value: "temp_hp", label: t("Temporary hit points") },
    { value: "damage", label: t("Damage, a save for half") },
    { value: "condition", label: t("A condition on a failed save") },
  ] as const;
  const saves = USE_SAVES.map((save) => ({
    value: save,
    label: { str: t("Strength"), dex: t("Dexterity"), con: t("Constitution"), int: t("Intelligence"), wis: t("Wisdom"), cha: t("Charisma") }[save],
  }));
  const summary = uses
    ? t(uses.recharge === "short" ? "Uses: {count}; recharges after a short or long rest" : "Uses: {count}; recharges after a long rest", { count: uses.count })
    : t("none: words for the GM");
  const parts = "dice" in effect ? diceParts(effect.dice) : { count: 1, die: "6", plus: 0 };
  const withDice = (next: Partial<typeof parts>) => ({ dice: dice({ ...parts, ...next }) });
  return (
    <MechGroup title={t("Limited use")} summary={summary} open={false}>
      <div className="col-span-2 sm:col-span-4">
        <CheckField
          label={t("Has limited uses")}
          checked={Boolean(uses)}
          onChange={(on) => onChange(on ? DEFAULT_WORKSHOP_USE : undefined)}
          hint={t("A card in a fight, its uses counted and given back on a rest.")}
        />
      </div>
      {uses ? (
        <>
          <NumberField label={t("Uses")} value={uses.count} min={1} max={USE_MAX_COUNT} onChange={(count) => put({ count: count === "" ? 1 : count })} />
          <SelectField label={t("Comes back after")} value={uses.recharge} options={recharges} onChange={(recharge) => put({ recharge })} />
          <SelectField label={t("Takes")} value={uses.action} options={actions} onChange={(action) => put({ action })} />
          {/* Not "What it does": that names the feature's words beside it in a
              class or subclass row, and two controls of one name are one to
              a screen reader. */}
          <SelectField
            label={t("Effect when used")}
            value={effect.kind}
            options={effects}
            onChange={(kind) =>
              putEffect(
                kind === "none"
                  ? { kind }
                  : kind === "damage"
                    ? { kind, dice: dice(parts), type: "fire", save: "dex" }
                    : kind === "condition"
                      ? { kind, condition: "frightened", save: "wis" }
                      : { kind, dice: dice(parts) },
              )
            }
            hint={effect.kind === "none" ? t("Counted and dealt as a card; the GM resolves it from the feature's words.") : undefined}
          />
          {"dice" in effect ? (
            <>
              <NumberField label={t("Dice")} value={parts.count} min={1} max={DICE_COUNT_MAX} onChange={(count) => putEffect({ ...effect, ...withDice({ count: count === "" ? 1 : count }) })} />
              <SelectField label={t("Die")} value={parts.die as (typeof DIE_SIZES)[number]} options={DIE_SIZES.map((die) => ({ value: die, label: `d${die}` }))} onChange={(die) => putEffect({ ...effect, ...withDice({ die }) })} />
              <NumberField label={t("Plus")} value={parts.plus} min={0} max={20} onChange={(plus) => putEffect({ ...effect, ...withDice({ plus: plus === "" ? 0 : plus }) })} />
            </>
          ) : null}
          {effect.kind === "damage" ? (
            <SelectField
              label={t("Damage type")}
              value={effect.type}
              options={USE_DAMAGE_TYPES.map((type) => ({ value: type, label: damageTypeWord(type, locale) }))}
              onChange={(type) => putEffect({ ...effect, type })}
            />
          ) : null}
          {effect.kind === "condition" ? (
            <SelectField
              label={t("Condition")}
              value={effect.condition}
              options={USE_CONDITIONS.map((condition) => ({ value: condition, label: contentName("conditions", condition, locale) }))}
              onChange={(condition) => putEffect({ ...effect, condition })}
              hint={t("For a minute.")}
            />
          ) : null}
          {effect.kind === "damage" || effect.kind === "condition" ? (
            <SelectField label={t("Save", { context: "workshop.bestiary.attack.save" })} value={effect.save} options={saves} onChange={(save) => putEffect({ ...effect, save })} />
          ) : null}
        </>
      ) : null}
    </MechGroup>
  );
}
