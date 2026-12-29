// Whom an enemy goes for on a turn the server plays (issue 1501, step 4):
// the turn the storyteller skipped (encounter-tools.ts) and the console's
// "run the monsters" (delegate.ts) both ask here, and the board's badge asks
// the same ranking with the same reading (src/lib/dm/intent.ts rankAims,
// src/lib/dm/wits.ts), so the badge never names one hero while the server
// strikes another.
//
// Reads armour classes, which reach the board's view: the view must not
// import this.

import { getBattleMapForEncounter, getTokenByRef } from "@/lib/db/battle-maps";
import type { Campaign } from "@/lib/db/campaigns";
import type { Encounter, EncounterEnemy } from "@/lib/db/encounters";
import { acWithEffects, enemyAcWithEffects } from "@/lib/dm/ac-effects";
import { spotOf } from "@/lib/dm/board-reach";
import type { Combatant } from "@/lib/dm/combatant";
import { reachesThisTurn } from "@/lib/dm/enemy-approach";
import { enemyAttackProfile } from "@/lib/dm/enemy-profile";
import { rankAims, type RankedAim } from "@/lib/dm/intent";
import { keepsAside } from "@/lib/dm/legendary-logic";
import { aimHold, unseenAim, walkTiles, witsIn } from "@/lib/dm/wits";

// `foes`: who it may go for, already narrowed to those standing against it
// that its side has found (enemy-found.ts settleFinding), each read fresh.
export function rankFoes(campaign: Campaign, encounter: Encounter, enemy: EncounterEnemy, foes: readonly Combatant[]): RankedAim[] {
  const map = getBattleMapForEncounter(encounter.id);
  const own = map ? getTokenByRef(map.id, enemy.id) : null;
  return rankAims(
    { stats: enemy.stats, conditions: enemy.conditions, wits: witsIn(encounter, enemy), ...(own ? { moveTiles: walkTiles(encounter, enemy, own) } : {}) },
    own ? spotOf(own) : null,
    foes.map((foe) => {
      const token = map ? getTokenByRef(map.id, foe.id) : null;
      const sheet = foe.kind === "sheet";
      return {
        id: foe.id,
        at: token ? spotOf(token) : null,
        ...aimHold(enemy, foe.kind === "sheet" ? foe.sheet : foe.enemy),
        aside: keepsAside(encounter, foe.id),
        unseen: unseenAim(foe.kind, sheet ? foe.sheet.conditions : foe.enemy.conditions),
        hp: sheet ? foe.sheet.currentHp : foe.enemy.currentHp,
        maxHp: sheet ? foe.sheet.maxHp : foe.enemy.maxHp,
        ac: sheet ? acWithEffects(campaign.id, foe.sheet) : enemyAcWithEffects(campaign.id, foe.enemy),
      };
    }),
    // The walk its attack would make, asked and not taken.
    (id) =>
      enemy.stats.attacks.some(
        (attack) => !attack.bonusAction && reachesThisTurn(campaign, encounter.id, enemy, id, enemyAttackProfile(attack, enemy.stats.traits ?? [])),
      ),
  );
}
