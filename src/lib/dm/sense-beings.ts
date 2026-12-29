// The celestials, fiends, undead and the rest near a character, from the
// board and the record: what Divine Sense (resource-tools.ts) and Detect Evil
// and Good (finding-spells.ts) answer with, and a ranger's Primeval Awareness. The words are sense-beings-logic.ts.
import { hasLineOfSight } from "@/lib/battlemap/los";
import { resolveMonster } from "@/lib/bestiary";
import { creatureTypeOf, type CreatureType } from "@/lib/bestiary/creature-type";
import type { EnemyStats } from "@/lib/bestiary/statblock";
import { getBattleMapForEncounter, getTokenByRef } from "@/lib/db/battle-maps";
import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter, listEnemies } from "@/lib/db/encounters";
import { peopleHere } from "@/lib/dm/people-here";
import { beingsLine, kindsLine, PRIMEVAL_AWARENESS, type SensedBeing } from "@/lib/dm/sense-beings-logic";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import type { CharacterSheet } from "@/lib/schemas/sheet";

type Sense = { feet: number; types: readonly CreatureType[]; throughWalls?: true };

export function sensedBeings(campaign: Campaign, sheet: CharacterSheet, sense: Sense): string {
  const { found, onBoard } = beingsAbout(campaign, sheet, sense);
  return beingsLine(sheet.name, sense, found, onBoard);
}

// Primeval Awareness: which kinds are about, and no more than that.
export function sensedKinds(campaign: Campaign, sheet: CharacterSheet): string {
  return kindsLine(sheet.name, beingsAbout(campaign, sheet, { ...PRIMEVAL_AWARENESS, throughWalls: true }).found);
}

function beingsAbout(campaign: Campaign, sheet: CharacterSheet, sense: Sense): { found: SensedBeing[]; onBoard: boolean } {
  const encounter = getActiveEncounter(campaign.id);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  const own = map ? getTokenByRef(map.id, sheet.id) : null;
  const found: SensedBeing[] = [];
  const wanted = (stats: EnemyStats) => {
    const type = creatureTypeOf(stats);
    return type && sense.types.includes(type) ? type : null;
  };
  for (const enemy of encounter ? listEnemies(encounter.id) : []) {
    const type = enemy.status === "alive" ? wanted(enemy.stats) : null;
    if (!type) {
      continue;
    }
    const token = map ? getTokenByRef(map.id, enemy.id) : null;
    if (map && own && token) {
      const feet = Math.max(Math.abs(own.x - token.x), Math.abs(own.y - token.y)) * 5;
      if (feet > sense.feet || (!sense.throughWalls && !hasLineOfSight(map.terrain, map.width, own.x, own.y, token.x, token.y))) {
        continue;
      }
      found.push({ type, name: enemy.displayName, at: { x: token.x, y: token.y, feet } });
      continue;
    }
    found.push({ type, name: enemy.displayName, at: null });
  }
  // The people of the story in the same place, by the block that is theirs: a
  // fiend in a merchant's shape is a fiend.
  const fighting = new Set((encounter ? listEnemies(encounter.id) : []).map((enemy) => enemy.npcId).filter(Boolean));
  for (const { npc, near } of peopleHere(campaign.id)) {
    if (!npc.statBlock || fighting.has(npc.id)) {
      continue;
    }
    const block = resolveMonster(npc.statBlock, campaign.gameSettings, { userIds: spellAuthorsFor(campaign) });
    const type = block ? wanted(block.stats) : null;
    if (type) {
      found.push({ type, name: npc.name, at: null, ...(near ? {} : { somewhere: true as const }) });
    }
  }
  return { found, onBoard: Boolean(map && own) };
}
