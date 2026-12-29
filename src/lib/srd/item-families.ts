// The SRD heads several magic items with one name and lets the item in hand
// say which it is: "There are six varieties of this belt, corresponding with
// and having rarity according to the six kinds of true giants" (Belt of Giant
// Strength), a ring's or an armor's damage type (Resistance), a dragon's color,
// an ioun stone, a figurine. The kind sets every number, so a row that carries
// the family's name alone gives nothing, and nothing said so.
//
// Pure: ai-gate.ts asks for the kind when one is granted, and the GM's summary
// of a pack (item-summary.ts) says it of one a sheet already carries.
import magicItemsJson from "@/lib/classes/magic-items.json";
import { textKey } from "@/lib/language/text-logic";
import { isWorkshopRow, magicItemBonus, rowName, type RowItem } from "@/lib/srd/item-row";

const NAMES = (magicItemsJson as { items: Array<{ name: string }> }).items.map((row) => row.name);
const listed = (pattern: RegExp) => NAMES.filter((name) => pattern.test(name));
const BELTS = listed(/^Belt of \w+ Giant Strength$/);
const RINGS = listed(/^Ring of \w+ Resistance$/);

const FAMILIES: Record<string, string[]> = {
  "belt of giant strength": BELTS,
  "potion of giant strength": BELTS.map((name) => name.replace("Belt", "Potion")),
  "ring of resistance": RINGS,
  "potion of resistance": RINGS.map((name) => name.replace("Ring", "Potion")),
  "armor of resistance": listed(/^Armor of \w+ Resistance$/),
  "dragon scale mail": listed(/^\w+ Dragon Scale Mail$/),
  "ioun stone": listed(/^Ioun Stone of /),
  "figurine of wondrous power": listed(/^Figurine of Wondrous Power \(/),
  "wand of the war mage": ["Wand of the War Mage +1", "Wand of the War Mage +2", "Wand of the War Mage +3"],
};

// The kinds this row may be, when its name says only the family; null for a
// row that says its kind, any other item, and a workshop's own.
export function unsaidKinds(item: RowItem): readonly string[] | null {
  if (isWorkshopRow(item) || magicItemBonus(item.name)) {
    return null;
  }
  return FAMILIES[textKey(rowName(item))] ?? null;
}
