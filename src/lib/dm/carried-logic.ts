// Magic items on enemies, step 1 (issue 1500, as ruled there): "Placed by
// the author only, as a picked catalog item. A +1 weapon is written into the
// attack line like the kit swaps. A healing potion is the engine's fallback
// for an enemy that is badly hurt. Anything with attunement, charges or
// spells is carried but never used, and drops when the enemy falls."
//
// So an item an author places on a creature is one of three things, decided
// once, as the fight is made, and written into that copy's own stored block:
//
//   a weapon   a plain +N weapon the creature can hold: its attack line is
//              written again with the bonus on the roll and the damage
//              (kit-logic.ts withWeaponWritten, the kit's own writer), so
//              nothing that reads attacks knows an item was placed;
//   a potion   a healing potion: the engine drinks it for a creature it
//              plays that is badly hurt (carried.ts potionTurn), once;
//   carried    everything else: on the creature, used by nobody.
//
// All three are in the block's `carried` list until they are used up, and
// the ones a beaten creature still has are one line of the fight's end
// (carriedLine below), which the storyteller grants the usual way. Nothing
// is told to the storyteller before that: no tool, no field, no state line.
//
// Pure: no database, no dice. src/lib/dm/carried.ts reads the table's
// workshop and rolls the potion, and scripts/test-carried-logic.mjs drives
// this directly.
import { attackNameBonus, plainAttackName } from "@/lib/bestiary/attack-text";
import type { EnemyAttack, EnemyStats } from "@/lib/bestiary/statblock";
import { unnumbered } from "@/lib/dm/encounter-logic";
import { attackReplaced, bareName, flatModifier, nameBonus, weaponDie, withWeaponWritten } from "@/lib/dm/kit-logic";
import { BADLY_HURT } from "@/lib/dm/morale-logic";
import type { PlacedItem } from "@/lib/dm/placed-items-logic";
import { textKey } from "@/lib/language/text-logic";
import { chargeRuleOf } from "@/lib/srd/item-charge-rules";
import { magicItemBonus } from "@/lib/srd/item-row";
import { itemSpellsOfRow } from "@/lib/srd/item-spells";
import { healsOf } from "@/lib/srd/item-tags";
import { gearDefOfRow } from "@/lib/srd/magic-gear";
import { matchMagicItem } from "@/lib/srd/magic-items";
import { matchWeapon, weaponNamed, type SrdWeapon } from "@/lib/srd/weapons";

// One thing a creature carries, on its block. `use` is what the engine does
// with it, absent for a thing it only carries; `heals` the dice a potion
// restores, kept here so a drink needs no catalog.
export type Carried = PlacedItem & { use?: "weapon" | "potion"; heals?: string };

// A picked item as the catalog reads it: its line, with a workshop entry's
// own mechanics on it when it is one (src/lib/db/homebrew.ts
// hydrateHomebrewGear).
export type CatalogRow = PlacedItem & { gear?: Record<string, unknown> };

export type ItemRole = { role: "weapon"; weapon: SrdWeapon; bonus: number } | { role: "potion"; heals: string } | { role: "carried" };

// What an item is to a creature that carries it. The ruling's own order:
// attunement, charges or spells first, which nobody but a hero uses; then a
// healing potion; then a weapon whose magic is a bonus. Anything else (a
// suit of armour, a cloak, a weapon whose magic is not a number) is carried.
export function itemRole(row: CatalogRow): ItemRole {
  const item = { name: row.name, ...(row.slug ? { slug: row.slug } : {}), ...(row.gear ? { gear: row.gear } : {}) };
  const def = gearDefOfRow(item);
  if (def?.requiresAttunement || matchMagicItem(item)?.requiresAttunement || chargeRuleOf(item) || itemSpellsOfRow(item).length) {
    return { role: "carried" };
  }
  const heals = healsOf(item);
  if (heals) {
    return { role: "potion", heals };
  }
  // A row that lists its bonuses ("Weapon, +1, +2, or +3") is the catalog's
  // family of them, and names no weapon to put in a hand.
  if ((row.name.match(/\+[123](?![0-9])/g) ?? []).length > 1) {
    return { role: "carried" };
  }
  const weapon = matchWeapon(item) ?? (def?.base?.kind === "weapon" ? weaponNamed(def.base.name) : null);
  const bonus = Math.max(magicItemBonus(row.name), def?.weapon?.bonus ?? 0);
  return weapon && weaponDie(weapon) && bonus > 0 ? { role: "weapon", weapon, bonus } : { role: "carried" };
}

// The attack a placed weapon is written over: the creature's own attack
// with that very weapon when it has one (a captain's Longsword becomes a
// Longsword +1), else the one the kit's rule would hand a weapon of that
// kind (kit-logic.ts attackReplaced). Null when it has neither, or the
// attack does more than its die: a wolf carries the sword in its pack. Nor is
// it written over a weapon as good or better: a Vila keeps its own +1 sword.
function attackFor(all: readonly EnemyAttack[], weapon: SrdWeapon, bonus: number): EnemyAttack | null {
  const attacks = all.filter((attack) => nameBonus(attack.name) < bonus);
  const own = attacks.filter((attack) => weaponNamed(bareName(attack.name))?.name === weapon.name && flatModifier(attack.damage) !== null);
  return attackReplaced(own, weapon) ?? attackReplaced(attacks, weapon);
}

// A block with the picked items on it. A weapon is put in hand, the first
// that can be; a second one, and any the creature cannot hold, is carried.
// A copy that drew its weapon from a kit (kit-logic.ts) and is handed
// another now shows the new one, and holds its group's prize no longer: the
// prize is the best of the kit, and this is not of the kit.
// `armed`: whether the block's weapon changed, for the caller that keeps a
// kit copy's name in step with it.
export function withCarried(stats: EnemyStats, rows: readonly CatalogRow[]): { stats: EnemyStats; armed: string | null } {
  let block = stats;
  let armed: string | null = null;
  const carried: Carried[] = [...(stats.carried ?? [])];
  for (const row of rows) {
    const role = itemRole(row);
    const item: PlacedItem = row.slug ? { name: row.name, slug: row.slug } : { name: row.name };
    if (role.role === "potion") {
      carried.push({ ...item, use: "potion", heals: role.heals });
      continue;
    }
    const written: ReturnType<typeof withWeaponWritten> =
      role.role === "weapon" && armed === null ? withWeaponWritten(block, role.weapon, role.bonus, attackFor(block.attacks, role.weapon, role.bonus)) : null;
    if (!written) {
      carried.push(item);
      continue;
    }
    armed = written.attack.name;
    block = block.kit ? { ...written.stats, kit: { weapon: written.attack.name } } : written.stats;
    carried.push({ ...item, use: "weapon" });
  }
  return { stats: carried.length ? { ...block, carried } : block, armed };
}

// The potion a creature drinks now, or null: it has one, and it is badly
// hurt, by the number its nerve is tested at (morale-logic.ts BADLY_HURT: a
// quarter of its hit points or under). One at full health for its state (a
// cap an exhaustion or a wound sets) gains nothing by it and keeps it.
export function potionToDrink(enemy: { currentHp: number; maxHp: number; stats: Pick<EnemyStats, "carried"> }, cap: number = enemy.maxHp): Carried | null {
  if (enemy.currentHp <= 0 || enemy.currentHp >= cap || enemy.currentHp > enemy.maxHp * BADLY_HURT) {
    return null;
  }
  return enemy.stats.carried?.find((item) => item.use === "potion" && item.heals) ?? null;
}

// The block once a thing it carried is used up: that one entry gone.
export function withoutCarried(stats: EnemyStats, used: Carried): EnemyStats {
  const rest = (stats.carried ?? []).filter((item) => item !== used);
  const { carried: _carried, ...block } = stats;
  void _carried;
  return rest.length ? { ...block, carried: rest } : block;
}

// A creature lets go of a thing it carries (a disarmed blade, a wand knocked
// away): what falls, and the block without it, a magic weapon's bonus gone
// with it. A weapon answers to its plain name too. Null for anything else.
export function withoutDropped(stats: EnemyStats, name: string): { item: Carried; stats: EnemyStats } | null {
  const wanted = textKey(name);
  const item =
    stats.carried?.find((entry) => textKey(entry.name) === wanted) ?? stats.carried?.find((entry) => entry.use === "weapon" && textKey(plainAttackName(entry.name)) === textKey(plainAttackName(name)));
  if (!item) {
    return null;
  }
  const rest = withoutCarried(stats, item);
  return { item, stats: item.use === "weapon" ? { ...searchedBlock({ ...stats, carried: [item] }), ...(rest.carried ? { carried: rest.carried } : {}) } : rest };
}

// The table's line for a drink. Said only when it happens.
export function drinkLine(name: string, potion: Pick<Carried, "name">, regained: number): string {
  return `${name} drinks its ${potion.name} and regains ${regained} hit points.`;
}

// What the beaten carried, when the fight is won: one line of the end's
// result beside the prize's (kit-logic.ts prizeLine), and the storyteller
// grants what a hero takes the usual way. Null when none of them carried
// anything; one that got away took its things along, and a potion drunk is
// gone. `beaten` are the foes killed or knocked out; a block a spell had
// changed still remembers what its own form carried.
export function carriedLine(beaten: ReadonlyArray<{ displayName: string; stats: Pick<EnemyStats, "carried" | "polymorphedFrom"> }>): string | null {
  const left = beaten.flatMap(({ displayName, stats }) => {
    const carried = stats.carried ?? stats.polymorphedFrom?.stats.carried ?? [];
    const { base, number } = unnumbered(displayName);
    return carried.length ? [`${number === null ? base : `${base} ${number}`} carried ${carried.map((item) => item.name).join(", ")}`] : [];
  });
  return left.length ? `Among the fallen: ${left.join("; ")}. On no sheet: grant_item what a hero takes.` : null;
}

// The names of what a beaten foe had on it: the prize of a scavenged kit and
// what it carried, as prizeLine and carriedLine tell them.
export function foundOn(stats: Pick<EnemyStats, "kit" | "carried" | "polymorphedFrom">): string[] {
  const kit = stats.kit ?? stats.polymorphedFrom?.stats.kit;
  const carried = stats.carried ?? stats.polymorphedFrom?.stats.carried ?? [];
  return [...(kit?.prize ? [kit.weapon] : []), ...carried.map((item) => item.name)];
}

// What of that nobody has been granted since, for GAME STATE in the scenes
// after the fight. `granted`: the names of the items granted since it began;
// each stands for one thing, and "+1 Longsword" for the "Longsword +1".
export function untakenLine(beaten: ReadonlyArray<{ displayName: string; stats: Pick<EnemyStats, "kit" | "carried" | "polymorphedFrom"> }>, granted: readonly string[]): string {
  const key = (name: string) => `${textKey(plainAttackName(name))} ${attackNameBonus(name)}`;
  const taken = granted.map(key);
  const left = beaten.flatMap(({ displayName, stats }) => {
    const names = foundOn(stats).filter((name) => {
      const at = taken.indexOf(key(name));
      return at < 0 || !taken.splice(at, 1);
    });
    return names.length ? [`${displayName}: ${names.join(", ")}`] : [];
  });
  return left.length ? `Left on the beaten of the last fight (GM only), granted to nobody yet: ${left.join("; ")}. If a hero takes one, grant_item it.` : "";
}

// A foe left lying knocked out, once the end of the fight has told what it
// carried (carriedLine) and that it held the prize (kit-logic.ts prizeLine):
// those are the party's to take, once. The block it may come back into a
// later fight with (foe-return.ts) holds neither, and swings a plain weapon
// of the kind it had. The same block when nothing was told of it.
export function searchedBlock(stats: EnemyStats): EnemyStats {
  const own = stats.polymorphedFrom;
  if (own) {
    const before = searchedBlock(own.stats);
    return before === own.stats ? stats : { ...stats, polymorphedFrom: { ...own, stats: before } };
  }
  if (!stats.carried?.length && !stats.kit?.prize) {
    return stats;
  }
  const { carried, kit, ...rest } = stats;
  const magic = carried?.some((item) => item.use === "weapon") ? stats.attacks.find((attack) => attack.magical && nameBonus(attack.name) > 0) : undefined;
  const weapon = magic ? weaponNamed(bareName(magic.name)) : null;
  const plain = (magic && weapon ? withWeaponWritten(rest, weapon, 0, magic)?.stats : null) ?? rest;
  return kit ? { ...plain, kit: { weapon: bareName(kit.weapon) } } : plain;
}
