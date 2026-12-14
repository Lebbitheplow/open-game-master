"use client";

import { SRD_WEAPONS } from "@/lib/srd/weapons";
import { Select } from "@/components/ui/Select";
import { useT } from "@/lib/locale";
import { contentName } from "@/lib/content/names";
import { workshopOptionLabel } from "@/lib/i18n/workshop-display-logic";

type Weapon = Record<string, unknown>;

// The weapon block after "Start from an SRD weapon" picks `name`: the SRD
// weapon's own numbers with it as the base, or, for "None" (an empty name),
// the block as it stands without a base, so a weapon its author no longer
// means as a dagger stops reading as one for training and worn riders
// (src/lib/srd/weapons.ts weaponBase).
export function pickWeaponBase(weapon: Weapon, name: string): Weapon {
  if (!name) {
    const rest = { ...weapon };
    delete rest.base;
    return rest;
  }
  const srd = SRD_WEAPONS.find((entry) => entry.name === name);
  if (!srd) {
    return weapon;
  }
  return {
    base: srd.name,
    category: srd.category,
    kind: srd.kind,
    damage: srd.damage,
    properties: srd.properties ?? [],
    ...(srd.rangeFt ? { rangeFt: srd.rangeFt } : {}),
    ...(srd.longRangeFt ? { longRangeFt: srd.longRangeFt } : {}),
  };
}

// The weapon picked stays its base: training with daggers covers a
// "Moonsilver Dagger", and Bracers of Archery a homebrew longbow. "None"
// is offered once a base is set, the only time there is one to clear.
export function WeaponBaseField({ weapon, onChange }: { weapon: Weapon; onChange: (next: Weapon) => void }) {
  const t = useT();
  const base = typeof weapon.base === "string" ? weapon.base : "";
  return (
    <Select
      value={base}
      label={t("Start from an SRD weapon")}
      placeholder={t("Start from an SRD weapon...")}
      options={[
        ...(base ? [{ value: "", label: t("None") }] : []),
        ...SRD_WEAPONS.map((entry) => ({
          value: entry.name,
          label: contentName("items", entry.name, t.locale),
          hint: workshopOptionLabel(entry.damage, t.locale),
          icon: { kind: "item" as const, key: entry.name, family: "item-weapon" },
        })),
      ]}
      onChange={(name) => onChange(pickWeaponBase(weapon, name))}
    />
  );
}
