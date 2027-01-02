// Magic items on enemies, the engine's half (issue 1500, step 1; the rule
// is src/lib/dm/carried-logic.ts): the items a prepared fight places are put
// on its creatures once, as the fight is made, and a badly hurt creature the
// engine plays drinks the healing potion it carries.
//
// Imports the turn's ledger (enemy-approach.ts) and publishes, so
// enemy-damage.ts and the views may not import this; the fight's end reads
// carried-logic.ts alone.

import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getBattleMapForEncounter, renameTokenByRef } from "@/lib/db/battle-maps";
import { getActiveEncounter, getEncounter, getEnemy, patchEnemyHp, saveEncounter, type EncounterEnemy } from "@/lib/db/encounters";
import { setEnemyKit } from "@/lib/db/enemy-form";
import { hydrateHomebrewGear } from "@/lib/db/homebrew";
import { drinkLine, potionToDrink, withCarried, withoutCarried } from "@/lib/dm/carried-logic";
import { unnumbered } from "@/lib/dm/encounter-logic";
import { spendEnemyAction } from "@/lib/dm/enemy-approach";
import { publishEncounter } from "@/lib/dm/enemy-damage";
import { kitName } from "@/lib/dm/kit-logic";
import { enemyHpCap } from "@/lib/dm/monster-abilities";
import type { PlacedItem } from "@/lib/dm/placed-items-logic";
import { wordedDmRoll } from "@/lib/dm/roll-card";
import { regainBlockedBy } from "@/lib/dm/vitals-logic";
import { foeTarget, itemUsed, ownDieParts } from "@/lib/roll-parts";

// One creature of a fight is given what its author placed on it: its block
// written with a weapon it can hold, the rest noted as carried. A workshop
// item is read as the table's own entry, as a hero's line of that name is.
// A copy named for the weapon its kit gave it ("Goblin 3, spear") is named
// for the one it holds now, in the order and on the board alike; a plan
// that names the creature itself does so after this (template-apply.ts).
// Returns whether anything was placed.
export function placeCarried(campaign: Campaign, stale: EncounterEnemy, items: readonly PlacedItem[]): boolean {
  const enemy = getEnemy(stale.id) ?? stale;
  if (!items.length) {
    return false;
  }
  const rows = hydrateHomebrewGear(campaign.ownerUserId, items.map((item) => ({ name: item.name, qty: 1, ...(item.slug ? { slug: item.slug } : {}) })), { campaignId: campaign.id });
  const placed = withCarried(
    enemy.stats,
    rows.map((row) => ({ name: row.name, ...(row.slug ? { slug: row.slug } : {}), ...(row.gear ? { gear: row.gear } : {}) })),
  );
  const { base, number } = unnumbered(enemy.displayName);
  const name = placed.armed && enemy.stats.kit ? kitName(number === null ? base : `${base} ${number}`, { name: placed.armed }) : enemy.displayName;
  setEnemyKit(enemy.id, placed.stats, name);
  if (name !== enemy.displayName) {
    const encounter = getEncounter(enemy.encounterId);
    if (encounter) {
      for (const entry of encounter.order) {
        if (entry.kind === "enemy" && entry.enemyId === enemy.id) {
          entry.name = name;
        }
      }
      saveEncounter(encounter);
    }
    const map = getBattleMapForEncounter(enemy.encounterId);
    if (map) {
      renameTokenByRef(map.id, enemy.id, name);
    }
  }
  return true;
}

// The turn of a badly hurt creature that carries a healing potion, when
// nobody plays it: "a healing potion is the engine's fallback for an enemy
// that is badly hurt". The backstop for a turn the storyteller skipped
// (encounter-tools.ts) and the console's "run the monsters" helper
// (delegate.ts) both come here once they know it is neither running nor
// broken, before they would swing for it. Drinking is its action (SRD 5.1,
// Potion of Healing; Use an Object), so it makes no attack this turn.
//
// The line for the table, or null for a creature with nothing to drink, or
// no need of it, or that cannot regain hit points now. `name` is the one
// the table knows it by ("Someone unseen" for one kept off its board).
export function potionTurn(campaign: Campaign, turn: DmTurn, stale: EncounterEnemy, name: string = stale.displayName): string | null {
  const enemy = getEnemy(stale.id) ?? stale;
  const encounter = getActiveEncounter(campaign.id);
  const cap = enemyHpCap(enemy);
  const potion = enemy.status === "alive" ? potionToDrink(enemy, cap) : null;
  if (!encounter || !potion?.heals || regainBlockedBy(enemy)) {
    return null;
  }
  // The GM's own record, as a creature's other healing is (legendary-steps.ts).
  const rolled = wordedDmRoll(campaign.id, turn, "custom", ownDieParts(itemUsed({ name: potion.name }), foeTarget(enemy)), potion.heals).total;
  const healed = Math.min(cap, enemy.currentHp + Math.max(0, rolled));
  // The potion first: a block written after the hit points would be the one
  // read before them.
  setEnemyKit(enemy.id, withoutCarried(enemy.stats, potion), enemy.displayName);
  patchEnemyHp(enemy.id, healed, "alive");
  // An owed turn's drink closes it as an attack would (enemy-approach.ts).
  spendEnemyAction(encounter, enemy.id);
  saveEncounter(encounter);
  publishEncounter(campaign.id);
  return drinkLine(name, potion, healed - enemy.currentHp);
}
