"use client";

import { X } from "lucide-react";
import { ContentPick } from "@/components/ui/ContentPick";
import { Select, type SelectOption } from "@/components/ui/Select";
import { KitButton } from "@/app/campaigns/[campaignId]/PanelKit";
import type { PickerEntry } from "@/app/characters/builder/useContentSearch";
import { PLACED_BONUSES, PLACED_ITEMS_MAX, placedBonus, withPlacedBonus, type PlacedItem } from "@/lib/dm/placed-items-logic";
import { useT } from "@/lib/locale";

// What one creature of a prepared fight carries, as its author places it
// (issue 1500, magic items on enemies, step 1: "Placed by the author only,
// as a picked catalog item"). Picked from the item catalog, never typed, so
// what is stored is a thing the rules know.
//
// The game decides by itself what the creature does with each thing
// (src/lib/dm/carried-logic.ts), so there is nothing to choose here but the
// thing, and for a weapon its bonus: the catalog lists a magic weapon as
// one row that names no weapon ("Weapon, +1, +2, or +3"), so a weapon is
// picked as the weapon it is and starts at +1.

const BONUSES: SelectOption<string>[] = PLACED_BONUSES.map((bonus) => ({ value: String(bonus), label: `+${bonus}` }));

// A weapon from the catalog's own table, with no bonus in its name yet.
const plainWeapon = (entry: PickerEntry) => entry.kind === "weapon" && entry.source !== "homebrew" && !/\+[123]/.test(entry.name);

function placedOf(entry: PickerEntry): PlacedItem {
  const name = plainWeapon(entry) ? withPlacedBonus(entry.name, 1) : entry.name;
  return entry.source === "homebrew" && entry.slug ? { name, slug: entry.slug } : { name };
}

export function CarriedItems({
  campaignId,
  label,
  items,
  picking,
  onChange,
}: {
  campaignId: string;
  // The creature's line in the roster ("Goblin 2"), for the controls' names.
  label: string;
  items: PlacedItem[];
  // Whether the picker is open: the row's own button opens it.
  picking: boolean;
  onChange: (next: PlacedItem[]) => void;
}) {
  const t = useT();
  const full = items.length >= PLACED_ITEMS_MAX;
  if (!items.length && !picking) {
    return null;
  }
  return (
    <div role="group" aria-label={t("What {label} carries", { label })} data-carried className="flex basis-full flex-col gap-1.5 pl-1">
      {items.length ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {items.map((item) => (
            <span key={item.name} data-carried-item className="reveal inline-flex items-center gap-1 rounded-full border border-stone-700 bg-stone-900/70 py-0.5 pl-2 pr-0.5 text-xs text-stone-200">
              {placedBonus(item.name) ? withPlacedBonus(item.name, 0) : item.name}
              {placedBonus(item.name) ? (
                <Select
                  size="sm"
                  label={t("{name}: its bonus", { name: withPlacedBonus(item.name, 0) })}
                  value={String(placedBonus(item.name))}
                  options={BONUSES}
                  onChange={(next) => onChange(items.map((entry) => (entry === item ? { ...entry, name: withPlacedBonus(entry.name, Number(next)) } : entry)))}
                />
              ) : null}
              <KitButton tone="icon" always aria-label={t("Take out {name}", { name: item.name })} onClick={() => onChange(items.filter((entry) => entry !== item))}>
                <X className="size-3" />
              </KitButton>
            </span>
          ))}
        </div>
      ) : null}
      {picking && !full ? (
        <ContentPick
          kind="items"
          label={t("Pick what {label} carries from the catalog", { label })}
          placeholder={t("Add from the catalog: a blade, a potion...")}
          extraParams={{ campaign: campaignId, mechanics: "1" }}
          onPick={(entry) => {
            const placed = placedOf(entry);
            if (!items.some((item) => item.name === placed.name)) {
              onChange([...items, placed]);
            }
          }}
        />
      ) : null}
      {picking ? (
        <p className="text-[11px] leading-snug text-stone-500">
          {full
            ? t("A creature carries {max} things at most. Take one out to add another.", { max: PLACED_ITEMS_MAX })
            : t("A magic weapon it can hold is the one it fights with, and a healing potion is drunk when it is badly hurt. Anything else is only carried. The party finds what it still has when it falls.")}
        </p>
      ) : null}
    </div>
  );
}
