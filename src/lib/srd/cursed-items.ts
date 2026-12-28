// SRD 5.1's cursed magic items (Berserker Axe, Armor of Vulnerability, Demon
// Armor, Shield of Missile Attraction; magic-gear.ts GearDef.cursed): attuning
// curses the bearer, and the curse holds until remove curse or similar magic
// breaks the attunement. Berserker Axe: "As long as you remain cursed, you are
// unwilling to part with the axe". Remove Curse: "If the object is a cursed
// magic item, its curse remains, but the spell breaks its owner's attunement
// to the object so it can be removed or discarded."
//
// The sheet's attune switch refused to end the attunement (usage-rules.ts),
// but every door that takes a row out of a pack ended it with the row: the
// axe handed to a friend, dropped, sold or traded came away unattuned, and
// Remove Curse broke nothing, so the switch's refusal never lifted.
//
// Demon Armor holds on by itself, attuned or not: "Once you don this cursed
// armor, you can't doff it unless you are targeted by the remove curse spell
// or similar magic." The spell leaves `curseLifted` on the row it frees, which
// stays until the armor comes off (usage-rules.ts gearPatch).
import { gearDefOfRow } from "@/lib/srd/magic-gear";
import type { RowItem } from "@/lib/srd/item-row";
import { countsAsWorn } from "@/lib/srd/wear-slots";

type WornRow = Parameters<typeof countsAsWorn>[0];
type Held = RowItem & { attuned?: boolean; equipped?: boolean; curseLifted?: boolean; gear?: unknown };

// Whether a worn suit's curse keeps it on its wearer.
export function cannotDoff(row: Held, equipment: readonly Held[]): boolean {
  return !row.curseLifted && gearDefOfRow(row)?.armor?.cannotDoff === true && countsAsWorn(row as WornRow, equipment as readonly WornRow[]);
}

export function cannotDoffText(name: string, item: string): string {
  return `${item} is cursed: ${name} cannot take it off until remove curse or similar magic is cast on them. Nothing changed.`;
}

// Why this row cannot leave its bearer's pack, or null: an attuned cursed
// item, or a cursed suit on their body. The dead hold on to nothing.
export function cursedHold(bearer: { name: string; equipment: readonly Held[]; deathSaves?: { dead?: boolean } | null }, row: Held | undefined): string | null {
  if (!row || bearer.deathSaves?.dead) {
    return null;
  }
  if (cannotDoff(row, bearer.equipment)) {
    return cannotDoffText(bearer.name, row.name);
  }
  if (!row.attuned || !gearDefOfRow(row)?.cursed) {
    return null;
  }
  return `${row.name} is cursed, and ${bearer.name}, attuned to it, will not part with it until remove curse (or greater restoration) breaks the attunement. Nothing changed.`;
}

// The pack with every attunement to a cursed item broken (the item stays,
// its curse with it), the names of the items it was broken from, and those of
// the suits that can come off now.
export function breakCursedAttunements<T extends Held>(equipment: readonly T[]): { equipment: T[]; broken: string[]; freed: string[] } {
  const broken: string[] = [];
  const freed: string[] = [];
  const next = equipment.map((worn) => {
    const stuck = cannotDoff(worn, equipment);
    if (stuck) {
      freed.push(worn.name);
    }
    const row = stuck ? { ...worn, curseLifted: true as const } : worn;
    if (!row.attuned || !gearDefOfRow(row)?.cursed) {
      return row;
    }
    broken.push(row.name);
    const { attuned: _attuned, ...rest } = row;
    void _attuned;
    return rest as T;
  });
  return { equipment: next, broken, freed };
}
