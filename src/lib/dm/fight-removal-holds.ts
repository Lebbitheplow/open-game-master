import { isConditionNamed } from "@/lib/srd/feature-names";
import type { Campaign } from "@/lib/db/campaigns";
import { getBattleMapForEncounter } from "@/lib/db/battle-maps";
import { endFoeEffects } from "@/lib/db/active-effects";
import { getEnemy, listEnemies, patchEnemyConditions, setEnemyConcentration, type EncounterEnemy } from "@/lib/db/encounters";
import { getSheetById, listSheets, patchSheet } from "@/lib/db/sheets";
import { publishPersisted } from "@/lib/events";
import { clearSpellConditionsByName } from "@/lib/dm/concentration";
import { removeConditionInstances, type ConditionMetaMap } from "@/lib/dm/condition-logic";
import { endConditionsHeldBy, endVowsOn } from "@/lib/dm/enemy-conditions";
import { releaseGearHeldBy } from "@/lib/dm/fallen-gear";
import { leftBehind } from "@/lib/dm/swallow";
import { saveZones } from "@/lib/dm/zone-store";

// What a creature taken out of the fight held on others, let go
// (src/lib/dm/fight-removal.ts). The same doors a death goes through (whom it
// had swallowed, gripped, charmed or frightened, its concentration, what it
// carried of somebody's), and past them everything else that names it as its
// source: a dead spider's poison runs its course, but one that was never
// there poisoned nobody.

type Source = Pick<EncounterEnemy, "id" | "encounterId">;

// An unconscious creature at 0 hit points stays down: the blow that put it
// there is not taken back.
const STAYS = "unconscious";

function withoutLaidBy(conditions: string[], meta: ConditionMetaMap | undefined, sourceId: string, down: boolean) {
  let state = { conditions, meta: meta ?? {} };
  const ended: string[] = [];
  let changed = false;
  for (const name of conditions) {
    if (down && isConditionNamed(name, STAYS)) {
      continue;
    }
    const cleared = removeConditionInstances(state.conditions, state.meta, name, (entry) => entry.source === sourceId);
    if (cleared.removed) {
      changed = true;
      state = { conditions: cleared.conditions, meta: cleared.meta };
      ended.push(...(cleared.ended ? [name] : []));
    }
  }
  return { ...state, ended, changed };
}

function endConditionsLaidBy(campaign: Campaign, enemy: Source) {
  for (const stale of listSheets(campaign.id)) {
    const sheet = getSheetById(stale.id) ?? stale;
    const cleared = withoutLaidBy(sheet.conditions, sheet.conditionMeta as ConditionMetaMap, enemy.id, sheet.currentHp <= 0);
    let petsChanged = false;
    const pets = sheet.pets.map((pet) => {
      const own = pet.conditions?.length ? withoutLaidBy(pet.conditions, (pet.conditionMeta ?? {}) as ConditionMetaMap, enemy.id, false) : null;
      petsChanged ||= Boolean(own?.changed);
      return own?.changed ? { ...pet, conditions: own.conditions, conditionMeta: own.meta } : pet;
    });
    if (!cleared.changed && !petsChanged) {
      continue;
    }
    const updated = patchSheet(sheet.id, {
      ...(cleared.changed ? { conditions: cleared.conditions, conditionMeta: cleared.meta } : {}),
      ...(petsChanged ? { pets } : {}),
      // A polymorphed character has their own body back with the condition.
      ...(cleared.ended.some((name) => isConditionNamed(name, "polymorphed")) && sheet.wildShape?.kind === "polymorph" ? { wildShape: null } : {}),
    });
    if (updated) {
      publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
    }
  }
  for (const other of listEnemies(enemy.encounterId)) {
    if (other.id === enemy.id || other.status !== "alive") {
      continue;
    }
    const cleared = withoutLaidBy(other.conditions, other.conditionMeta, enemy.id, other.currentHp <= 0);
    if (cleared.changed) {
      patchEnemyConditions(other.id, cleared.conditions, cleared.meta);
    }
  }
}

// The conditions and the ground it holds, by its id alone: a creature already
// gone, whose holds a reverted turn wrote back (fight-removal-revert.ts), has
// no row to read them from.
export function releaseHoldsOf(campaign: Campaign, enemy: Source) {
  endConditionsHeldBy(campaign, enemy.id);
  endVowsOn(campaign, enemy.id);
  endConditionsLaidBy(campaign, enemy);
  const map = getBattleMapForEncounter(enemy.encounterId);
  if (map?.spellZones.some((zone) => zone.casterId === enemy.id)) {
    saveZones(map.id, map.spellZones.filter((zone) => zone.casterId !== enemy.id));
  }
}

export function letGoOfEverything(campaign: Campaign, enemy: EncounterEnemy) {
  leftBehind(campaign, enemy.encounterId, enemy, "is taken out of the fight");
  releaseHoldsOf(campaign, enemy);
  const spell = getEnemy(enemy.id)?.concentration;
  if (spell) {
    // The creatures it called up go with the spell.
    setEnemyConcentration(enemy.id, null);
    clearSpellConditionsByName(campaign, spell, undefined, enemy.id);
  }
  endFoeEffects(campaign.id, [enemy.id]);
  releaseGearHeldBy(enemy);
}
