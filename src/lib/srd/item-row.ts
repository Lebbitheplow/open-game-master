// Which row an inventory item is, as every engine looks it up: the SRD or
// pack row the DM named it by (srdName, #408) when its own name is in the
// table's language ("Mantello di protezione" is the Cloak of Protection),
// else its own name without the bonus it declares, since no row is named
// with one ("Arrows +1" are arrows). A pack item is also known by its slug,
// which the finders that index slugs read first.
//
// The finders that serve inventory items (matchWeapon, matchArmor,
// matchMagicItem, gearDefFor, checkRidersOf) take the item rather than a
// string, so none can be handed the name the player sees instead of this
// one. A "+1" stays in the item's own name, where magicItemBonus reads it;
// srdName never carries one (src/lib/dm/item-logic.ts srdNameFor).
//
// An item named by its official French SRD name ("Épée longue", "Cotte de
// mailles") is its row without a srdName: the French names of the item
// tables only (item-names-fr.ts, generated with no imports of its own), since
// the table page loads this module.
//
// Imports only text-logic and that map, by relative paths, so the armor and
// magic-gear tables, the sheet and the scripts that load the item math
// without the path alias read it without a cycle.
import { textKey } from "../language/text-logic.ts";
import { ITEM_EN_BY_FR } from "./item-names-fr.ts";
import type { InfusionMark } from "./infusions.ts";

// `infusion`: an artificer's infusion laid in the row (src/lib/srd/infusions.ts),
// which the magic item finders read before the row's name.
// `gear`: a workshop entry's snapshot (src/lib/homebrew/item-data.ts), whose
// `runsAs` names the published row a copy is used up as (usedAsName).
export type RowItem = { name: string; slug?: string | null; srdName?: string; infusion?: InfusionMark | null; identified?: boolean; gear?: unknown };

// The published row a workshop item runs as: the item it was copied from, or
// the one its author picked ("Runs as"). A copy renamed "Ember Flask" is
// thrown, drunk or coated as the Alchemist's Fire it started from, as a
// renamed spell runs as its own. Null for none, and for an unidentified
// line, whose row is the party's secret.
export function itemRunsAs(item: RowItem): string | null {
  const runs = item.identified === false ? null : (item.gear as { runsAs?: unknown } | null | undefined)?.runsAs;
  return typeof runs === "string" && runs ? runs : null;
}

// A name without its trailing size or note: "Rope, hempen (50 feet)" is
// "Rope, hempen", "Rations (1 day)" "Rations". A tool sends a row's name
// that way (live), and the name picks the row out when it is the only one
// so written.
export function baseName(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*$/, "");
}

export function rowName(item: RowItem): string {
  if (item.srdName) return item.srdName;
  const bare = withoutBonus(item.name);
  return ITEM_EN_BY_FR[textKey(bare)] ?? bare;
}

// English display aliases for heavy armor, including common metal variants.
// Keep named artifacts (Dwarven Plate), Half Plate and free text intact.
export function armorDisplayLabel(item: RowItem): string {
  if (item.identified === false || item.gear || isWorkshopRow(item)) return item.name;
  const bare = withoutBonus(item.name);
  if (!/^(?:(?:mithr[ai]l|adamantine) )?(?:plate|splint)(?: armou?r)?$/i.test(bare)
    && !/^(?:plate|splint) of (?:acid|cold|fire|force|lightning|necrotic|poison|psychic|radiant|thunder) resistance$/i.test(bare)
    && !/^armor of resistance \((?:plate|splint)\)$/i.test(bare)) return item.name;
  if (item.srdName && textKey(item.srdName) !== textKey(bare)) return item.name;
  return item.name.replace(/\bplate\b/i, "Full Plate").replace(/\bsplint(?: armou?r)?\b/i, "Splint Mail");
}

// The row a screen's armor label names: a player reads "Full Plate", says
// it, and the pack prices Plate. Null for any other name.
const LABELLED_ARMOR = new Map(
  [["Full Plate", "Plate"], ["Splint Mail", "Splint"]].flatMap(([label, row]) => [label, `${label} armor`, `${label} armour`].map((name) => [textKey(name), row])),
);
export function armorRowOfLabel(name: string): string | null {
  return LABELLED_ARMOR.get(textKey(name)) ?? null;
}

// Whether the line is a workshop entry's: its slug names the entry
// ("homebrew:<id>", how src/lib/db/homebrew.ts hydrateHomebrewGear finds it),
// so its mechanics are the snapshot it carries in `gear` and never a
// published row it shares a name with. A GM's own "Prayer Mat", made before
// the pack's item of that name came into the magic item table, stays the
// GM's rug rather than turning into an item that asks for attunement.
//
// A line that runs as a published item (itemRunsAs) is a workshop entry's
// too, carried by name or by slug: its magic is still its own block, so a
// copy whose author took the published riders off is not given them back.
export function isWorkshopRow(item: RowItem): boolean {
  return Boolean(item.slug?.startsWith("homebrew:")) || itemRunsAs(item) !== null;
}

// The row an item is used up as: the published item a workshop copy runs as
// (itemRunsAs), else its own row. Only what using an item up does reads it
// (a potion's draught, an antitoxin, eyebright, a thrown flask, kindling, a
// Pearl of Power). rowName never does: a copy's spells, checks, tags, weapon
// and magic are its entry's, so a Wand of Magic Missiles copy whose author
// took its spells off does not cast them through the published row.
export function usedAsName(item: RowItem): string {
  return itemRunsAs(item) ?? rowName(item);
}

// The bonus a magic item's name declares: "+1 Longsword", "Plate +2",
// "Shield, +3". Shared with the weapon engine (attack-logic.ts) because
// both sides read the same naming convention off the same equipment list.
export function magicItemBonus(name: string): number {
  const match = /(?:^|[\s,(])\+([123])(?![0-9])/.exec(name);
  return match ? Number(match[1]) : 0;
}

// A name without the one bonus it declares, in front, behind or in brackets of
// its own: "+1 Longsword", "Longsword, +1" and "Longsword (+1)" are a
// Longsword. A name listing several
// ("Weapon, +1, +2, or +3") is a family's own row and stays whole, as does a
// bonus inside a note ("Rations (+1 day)").
export function withoutBonus(name: string): string {
  if ((name.match(/\+[123](?![0-9])/g) ?? []).length !== 1) {
    return name;
  }
  // "Longsword (+1)": the bonus alone in its brackets goes with them.
  return name.replace(/\s*\(\s*\+[123]\s*\)\s*|(?:^|,?\s+)\+[123](?![0-9])\s*/, " ").trim();
}

// The item's srdName with the bonus its own name declares ("Spada lunga +1"
// is a "Longsword +1"), else its own name: the name the item lists would
// give it. A name a tool is sent is in that convention, so a carried item
// answers to it, and the pack prices by it.
export function srdNameWithBonus(item: RowItem): string {
  const bonus = item.srdName ? magicItemBonus(item.name) : 0;
  return bonus ? `${item.srdName} +${bonus}` : (item.srdName ?? item.name);
}

// The lines a tool's item name picks out, by the first of its names that
// any line answers to: its very own name, which names one line on the
// sheet, else its srdNameWithBonus, else its row, else its row without
// its trailing size (baseName), when one row is so written. A starting-kit
// "Longsword" is the one "Longsword" takes beside the "Spada lunga" the DM
// granted later, and with only a "Longsword +1" carried, "Longsword" is
// that one. A word of a name picks out nothing.
function namedLines<T extends RowItem>(items: readonly T[], name: string): { tier: number; lines: T[] } {
  const wanted = textKey(name);
  if (wanted) {
    const names = [(item: RowItem) => item.name, srdNameWithBonus, rowName, (item: RowItem) => baseName(rowName(item))];
    if (wanted.includes("full plate") || wanted.includes("splint mail")) {
      names.push(armorDisplayLabel, (item) => withoutBonus(armorDisplayLabel(item)));
    }
    for (const [tier, nameOf] of names.entries()) {
      const lines = items.filter((item) => textKey(nameOf(item)) === wanted);
      if (lines.length) {
        return { tier, lines };
      }
    }
  }
  return { tier: 0, lines: [] };
}

export function linesNamed<T extends RowItem>(items: readonly T[], name: string): T[] {
  return namedLines(items, name).lines;
}

// The one line linesNamed picks out, as an index, or -1. A row two lines of
// their own names answer to (a "Spada lunga" and a silvered "Spada
// d'argento", both longswords) picks out none: the tool names the one it
// means.
export function lineNamed(items: readonly RowItem[], name: string): number {
  const { tier, lines } = namedLines(items, name);
  if (!lines.length || (tier > 0 && new Set(lines.map((line) => textKey(line.name))).size > 1)) {
    return -1;
  }
  return items.indexOf(lines[0]);
}
