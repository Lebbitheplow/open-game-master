// Who would swing at a character walking these squares, asked before the
// walk and changing nothing: the enemies whose reach the walk leaves, by the
// same tests the walk itself applies (opportunity.ts
// resolveOpportunityAttacks), short of the ones only the swing can settle (a
// ward that turns it, a reaction answering an earlier hit). Read by the
// GM's move for a player's hero (provoking-move-logic.ts).
import type { Campaign } from "@/lib/db/campaigns";
import { getBattleMapForEncounter, getTokenByRef } from "@/lib/db/battle-maps";
import { getActiveEncounter, listEnemies } from "@/lib/db/encounters";
import { getSheetById } from "@/lib/db/sheets";
import { enemyFootprint } from "@/lib/battlemap/footprint";
import { enemySenses } from "@/lib/dm/attack-light";
import { reachWalled } from "@/lib/dm/attack-spatial";
import { shownName } from "@/lib/dm/board-hidden";
import { characterFootprint } from "@/lib/dm/board-reach";
import { canEnemyAct } from "@/lib/dm/can-act";
import { nerveBroken, sideOf } from "@/lib/dm/combatant";
import { charmedBy, opportunityWeapon } from "@/lib/dm/enemy-profile";
import { goadBarsOpportunity } from "@/lib/dm/goaded";
import { fliesBy, unseenBy } from "@/lib/dm/opportunity";
import { leavesReachAt } from "@/lib/dm/opportunity-reach-logic";
import { opportunitySight } from "@/lib/dm/opportunity-strike";
import { budgetFor } from "@/lib/dm/turn-budget";
import { conditionBlocksReactions } from "@/lib/srd/condition-effects";
import { MOBILE_ATTACKED } from "@/lib/srd/feat-combat";

type XY = { x: number; y: number };

// `carried`: the creatures the walk drags along (drag-move.ts). They are set
// down beside the walker before anyone swings, so the walk leaves no reach
// of theirs: asked about, a hero dragging a grappled goblin was refused for
// the goblin they were holding.
export function opportunityThreats(campaign: Campaign, characterId: string, from: XY, path: readonly XY[], carried: ReadonlySet<string> = new Set()): Array<{ id: string; name: string; attack: string }> {
  const encounter = getActiveEncounter(campaign.id);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  const sheet = getSheetById(characterId);
  if (!encounter || !map || !sheet || sheet.currentHp <= 0 || !path.length || fliesBy(map.id, characterId)) {
    return [];
  }
  const steps = [from, ...path];
  const moverSide = sideOf(encounter, "sheet", characterId);
  const mobile = budgetFor(encounter, characterId, 1)?.oncePerTurn ?? [];
  const threats: Array<{ id: string; name: string; attack: string }> = [];
  for (const enemy of listEnemies(encounter.id)) {
    if (
      enemy.status !== "alive" ||
      enemy.ledBy ||
      carried.has(enemy.id) ||
      sideOf(encounter, "enemy", enemy.id, enemy) === moverSide ||
      nerveBroken(encounter, enemy) ||
      !canEnemyAct({ enemy, encounter, kind: "reaction" }).ok ||
      conditionBlocksReactions(enemy.conditions) ||
      encounter.reactionsUsed.includes(enemy.id) ||
      goadBarsOpportunity(enemy, characterId) ||
      charmedBy(enemy.conditions, enemy.conditionMeta, characterId) ||
      mobile.includes(`${MOBILE_ATTACKED}${enemy.id}`)
    ) {
      continue;
    }
    const token = getTokenByRef(map.id, enemy.id);
    const weapon = opportunityWeapon(enemy.stats);
    if (!token || !weapon) {
      continue;
    }
    const leftFrom = leavesReachAt(steps, token, weapon.reachTiles, enemyFootprint(enemy), characterFootprint(characterId));
    if (!leftFrom || reachWalled(encounter.id, enemy.id, characterId, leftFrom)) {
      continue;
    }
    if (unseenBy(encounter.id, { ...enemy, senses: enemySenses(enemy) }, sheet, leftFrom)) {
      continue;
    }
    const sight = opportunitySight({ campaignId: campaign.id, encounterId: encounter.id, enemy, sheet, enemyReacts: true, moverAt: leftFrom });
    if (sight && !sight.attackerSees) {
      continue;
    }
    threats.push({ id: enemy.id, name: shownName(encounter.id, enemy.id, enemy.displayName), attack: weapon.attack.name });
  }
  return threats;
}
