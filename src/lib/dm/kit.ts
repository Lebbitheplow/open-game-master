// Mixed and scavenged kit, the engine's half (issue 1500, part 3): the lots
// thrown and the leader found, for the rule in kit-logic.ts. Done once, as
// a fight's creatures are made, and written into each copy's own block and
// name, so nothing after it knows a weapon was drawn.
import type { EnemyStats } from "@/lib/bestiary/statblock";
import { rollExpression } from "@/lib/dice";
import { getBattleMapForEncounter, renameTokenByRef } from "@/lib/db/battle-maps";
import { getEncounter, listEnemies, saveEncounter, type EncounterEnemy } from "@/lib/db/encounters";
import { setEnemyKit } from "@/lib/db/enemy-form";
import { unnumbered } from "@/lib/dm/encounter-logic";
import { drawKit, kitName, prizeHandedOver, withKitWeapon } from "@/lib/dm/kit-logic";
import { leaderOf } from "@/lib/dm/morale-logic";
import { textKey } from "@/lib/language/text-logic";

// A creature about to be fielded, as the two places that make a fight's
// creatures have it (start_encounter and add_enemies): the block it would
// fight with, the name it was numbered under, the kind it is a copy of, and
// whether it may be handed kit at all.
export type Fielded = { stats: EnemyStats; name: string; group: string; fresh: boolean };

// Rolled silently, as a copy's hit points are (encounter-spawn.ts
// fieldedStats): which goblin picked up the spear is no roll the table
// makes. A lot of one throws nothing, so a creature whose block names no
// weapon leaves the dice exactly as they were.
const lot = (sides: number) => (sides > 1 ? rollExpression(`1d${sides}`).total - 1 : 0);

// Each creature's block and name with its kit drawn. The leader is the
// side's as the fight opens (morale-logic.ts leaderOf): the one creature
// rated above the rest. A prepared fight that names its own leader does so
// once its creatures exist, and hands the prize on then (passPrize below).
export function fieldKit(fielded: readonly Fielded[]): Array<{ stats: EnemyStats; name: string }> {
  const leaderId = leaderOf(fielded.map((entry, index) => ({ id: String(index), cr: entry.stats.cr })));
  const drawn = drawKit(
    fielded,
    leaderId === null ? null : Number(leaderId),
    lot,
  );
  return fielded.map((entry, index) => {
    const draw = drawn[index];
    const stats = draw ? withKitWeapon(entry.stats, draw.weapon, draw.prize) : entry.stats;
    return stats.kit && draw ? { stats, name: kitName(entry.name, draw.weapon) } : { stats: entry.stats, name: entry.name };
  });
}

// A copy's name with another weapon shown in it.
const rearmed = (name: string, weapon: string) => {
  const { base, number } = unnumbered(name);
  return kitName(number === null ? base : `${base} ${number}`, { name: weapon });
};

// The leader a prepared fight names takes its kind's prize from whichever
// copy the lot gave it to (kit-logic.ts prizeHandedOver), on its block, its
// name, the order and the board alike. Nothing when the leader is of a kind
// with no kit, or holds the prize already.
export function passPrize(encounterId: string, leader: EncounterEnemy) {
  const kind = textKey(unnumbered(leader.displayName).base);
  const holder = listEnemies(encounterId).find(
    (enemy) => enemy.id !== leader.id && enemy.slug === leader.slug && enemy.stats.kit?.prize && textKey(unnumbered(enemy.displayName).base) === kind,
  );
  const swapped = holder ? prizeHandedOver(leader.stats, holder.stats) : null;
  if (!holder || !swapped?.leader.kit || !swapped.holder.kit) {
    return;
  }
  const names = new Map([
    [leader.id, rearmed(leader.displayName, swapped.leader.kit.weapon)],
    [holder.id, rearmed(holder.displayName, swapped.holder.kit.weapon)],
  ]);
  setEnemyKit(leader.id, swapped.leader, names.get(leader.id) ?? leader.displayName);
  setEnemyKit(holder.id, swapped.holder, names.get(holder.id) ?? holder.displayName);
  const encounter = getEncounter(encounterId);
  if (encounter) {
    for (const entry of encounter.order) {
      const name = entry.kind === "enemy" ? names.get(entry.enemyId) : undefined;
      if (name) {
        entry.name = name;
      }
    }
    saveEncounter(encounter);
  }
  const map = getBattleMapForEncounter(encounterId);
  if (map) {
    for (const [id, name] of names) {
      renameTokenByRef(map.id, id, name);
    }
  }
}
