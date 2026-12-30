// Magic items on enemies, step 2 (issue 1500, as ruled there): "Random
// items, rolled at spawn and capped by the party's level and the creature's
// challenge rating, from the rarity the catalog already records. At levels
// 1 to 4: common items only, rarely, and only on leaders."
//
// So a creature new to a fight may be found carrying one thing nobody
// placed on it. What it does with the thing is step 1's rule, unchanged
// (carried-logic.ts): a plain magic weapon it can hold is the one it fights
// with, a healing potion is drunk when it is badly hurt, and the rest is
// carried and named when it falls.
//
// The two caps are the four bands treasure already goes by
// (src/lib/srd/treasure.ts treasureTierForCr; hoard-logic.ts partyTier reads
// the party's level through the same bands, and its first is levels 1 to
// 4). The party's band and the creature's own, by its challenge rating,
// each allow a rarity, and the lower of the two holds: a goblin beside a
// lich carries a goblin's things.
//
// The rarity is read where a shop's shelf and a sale's price read it
// (src/lib/srd/magic-item-value.ts): a catalog row's own, and the one a
// +1, +2 or +3 means on a weapon. The hoards' own list (hoard-logic.ts
// WONDERS) is ranked already and is read beside them. A row no rarity
// prices (a legendary thing, an artifact, a rarity that varies, a base left
// to choice) is never rolled: those are the story's to place.
//
// Pure: no database, no dice of its own. src/lib/dm/rolled-items.ts throws
// the lots and reads the table's catalog, and
// scripts/test-rolled-items-logic.mjs drives this directly.
import type { EnemyStats } from "@/lib/bestiary/statblock";
import { creatureTypeOf } from "@/lib/bestiary/creature-type";
import { carriesCoin, WONDERS } from "@/lib/dm/hoard-logic";
import { bareName, flatModifier, nameBonus, weaponDie } from "@/lib/dm/kit-logic";
import type { PlacedItem } from "@/lib/dm/placed-items-logic";
import { textKey } from "@/lib/language/text-logic";
import { bonusItemValue, magicItemValue, type PricedRarity } from "@/lib/srd/magic-item-value";
import { treasureTierForCr, type TreasureTier } from "@/lib/srd/treasure";
import { weaponNamed } from "@/lib/srd/weapons";

// The whole rule in one table, by the band (the party's level, and a
// creature's challenge rating, read the same way): the best rarity a band
// allows, and how often a creature is found with something, as one chance
// in so many. `others: null` is the ruling's own row: at levels 1 to 4 only
// a leader carries anything.
export const ROLLED_ITEM_CAPS: Record<TreasureTier, { rarity: PricedRarity; leader: number; others: number | null }> = {
  1: { rarity: "common", leader: 20, others: null },
  2: { rarity: "uncommon", leader: 6, others: 20 },
  3: { rarity: "rare", leader: 4, others: 12 },
  4: { rarity: "very rare", leader: 3, others: 10 },
};

// Least to most.
const RARITIES: readonly PricedRarity[] = ["common", "uncommon", "rare", "very rare"];

export type RolledCap = { rarity: PricedRarity; oneIn: number };

// A creature as the roll needs it: its block, whether it leads its side
// (morale-logic.ts leaderOf), and whether it is new to the story's fights.
// One come back from an earlier fight is as that fight left it, and a Cast
// NPC or a character fighting from a sheet has things of their own, as for
// kit and rolled hit points (encounter-spawn.ts).
export type RollCandidate = { stats: EnemyStats; leads: boolean; fresh: boolean };

// What this creature may be found with, or null for one that is never
// rolled for, which then throws no die at all. The author's word wins: a
// creature its prepared fight placed anything on is as its author left it.
// And a wolf, an ooze or a walking suit of armour has no pockets
// (hoard-logic.ts carriesCoin).
export function rolledCap(creature: RollCandidate, party: TreasureTier): RolledCap | null {
  if (!creature.fresh || creature.stats.carried?.length || !carriesCoin(creatureTypeOf(creature.stats))) {
    return null;
  }
  const row = ROLLED_ITEM_CAPS[party];
  const oneIn = creature.leads ? row.leader : row.others;
  if (oneIn === null) {
    return null;
  }
  // The creature's own band holds the rarity down, never the chance: how
  // often is the party's level's to say.
  const own = ROLLED_ITEM_CAPS[treasureTierForCr(creature.stats.cr)].rarity;
  return { rarity: RARITIES[Math.min(RARITIES.indexOf(row.rarity), RARITIES.indexOf(own))], oneIn };
}

// A catalog row as the roll reads it (src/lib/content searchItems).
export type CatalogItem = { name: string; slug?: string; rarity: string; category: string; source?: string };

// What a creature would use, at this rarity: a Potion of Healing, which is
// common and so within every cap, and each weapon it already fights with at
// the bonus this rarity means (SRD 5.1: +1 uncommon, +2 rare, +3 very
// rare). The same attacks a placed weapon may be written over
// (carried-logic.ts attackFor): one that does more than its die is left, and
// one that is as good already.
const POTION = "Potion of Healing";

export function inHand(stats: Pick<EnemyStats, "attacks">, rarity: PricedRarity): PlacedItem[] {
  const potion = magicItemValue({ name: POTION, rarity: "", category: "potion" })?.rarity === "common" ? [{ name: POTION }] : [];
  const bonus = [1, 2, 3].find((plus) => bonusItemValue("weapon", plus)?.rarity === rarity);
  const weapons = bonus
    ? stats.attacks.flatMap((attack) => {
        const weapon = weaponNamed(bareName(attack.name));
        return weapon && weaponDie(weapon) && flatModifier(attack.damage) !== null && nameBonus(attack.name) < bonus ? [weapon.name] : [];
      })
    : [];
  return [...potion, ...[...new Set(weapons)].map((name) => ({ name: `${name} +${bonus}` }))];
}

// What it would only carry, at this rarity: the catalog's rows that record
// it, and the hoards' own list. Where a rarity has nothing (no content pack
// has a common item but the potion), the next one down, so a cap is never
// passed. Each name once, a table's own entry before the pack's.
export function inPack(catalog: readonly CatalogItem[], rarity: PricedRarity): PlacedItem[] {
  for (let index = RARITIES.indexOf(rarity); index >= 0; index -= 1) {
    const wanted = RARITIES[index];
    const seen = new Set<string>([textKey(POTION)]);
    const found: PlacedItem[] = [];
    const add = (item: PlacedItem) => {
      const key = textKey(item.name);
      if (!seen.has(key)) {
        seen.add(key);
        found.push(item);
      }
    };
    for (const row of catalog) {
      if (magicItemValue(row)?.rarity === wanted) {
        add(row.source === "homebrew" && row.slug ? { name: row.name, slug: row.slug } : { name: row.name });
      }
    }
    for (const wonder of WONDERS) {
      if (wonder.rarity === wanted) {
        add({ name: wonder.name });
      }
    }
    if (found.length) {
      return found;
    }
  }
  return [];
}

// A lot: a number from 0 up to one under `sides`. One of a single thing
// throws nothing (kit.ts lot).
export type Lot = (sides: number) => number;

// Whether the creature is found with something: one chance in `oneIn`.
export function rollsAnItem(cap: RolledCap, lot: Lot): boolean {
  return lot(cap.oneIn) === 0;
}

// The one thing it is found with. Half the time something it uses, so a
// rolled item is as often a blade in a hand as a ring in a pocket; then any
// one of that half, each as likely as the next. Null when there is nothing
// of its rarity or under to find.
export function drawItem(hand: readonly PlacedItem[], pack: readonly PlacedItem[], lot: Lot): PlacedItem | null {
  const from = hand.length && pack.length ? (lot(2) === 0 ? hand : pack) : hand.length ? hand : pack;
  return from.length ? from[from.length > 1 ? lot(from.length) : 0] : null;
}
