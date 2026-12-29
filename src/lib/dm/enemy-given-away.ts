// A creature's own attack or spell gives it away, as a character's does
// (pc-attack.ts, attack-marks.ts): one that struck or cast from hiding is no
// longer hidden (SRD 5.1, Unseen Attackers and Targets; Hiding: "if you make
// noise ... you give away your position"), and one under Invisibility is seen
// ("The spell ends for a target that attacks or casts a spell"). A foe's
// attack at a character ended its hiding and nothing else did: a mage threw
// its Fireball from hiding and stayed off the players' board, and one turned
// invisible stayed so through every swing.

import { getEnemy, patchEnemyConditions } from "@/lib/db/encounters";
import { withoutActionInvisibility } from "@/lib/dm/attack-marks";
import { removeConditions, type ConditionMetaMap } from "@/lib/dm/condition-logic";
import { isConditionNamed } from "@/lib/srd/feature-names";

// `loud`: it can be heard or seen from hiding (every attack, a breath, a spell
// with a spoken part). `ends`: an attack or a spell, which ends Invisibility.
export type GivenAwayBy = { did: string; loud: boolean; ends: boolean };

export const BY_ATTACK: GivenAwayBy = { did: "attacked", loud: true, ends: true };

// A creature invisible by nature (an invisible stalker, a faerie dragon's
// Superior Invisibility) stays so: its block says it is, and names no attack
// that ends it.
function invisibleByNature(stats: { traits?: string[]; fullTraits?: string[] } | undefined): boolean {
  return [...(stats?.fullTraits ?? []), ...(stats?.traits ?? [])].some((line) => /\b(?:is|are|turns?|becomes?) invisible\b/i.test(line) && !/\buntil\b[^.]*\b(?:attacks?|casts?)\b/i.test(line));
}

// Ends the hiding and the invisibility this ends. Returns the line for the GM,
// or null when it was in plain sight.
export function givenAway(enemyId: string, by: GivenAwayBy): string | null {
  const enemy = getEnemy(enemyId);
  if (!enemy) {
    return null;
  }
  const hidden = by.loud ? enemy.conditions.filter((entry) => isConditionNamed(entry, "hidden")) : [];
  const shown = removeConditions(enemy.conditions, enemy.conditionMeta as ConditionMetaMap, hidden);
  const seen = by.ends && !invisibleByNature(enemy.stats) ? withoutActionInvisibility(shown.conditions, shown.meta) : { ...shown, removed: 0 };
  if (!hidden.length && !seen.removed) {
    return null;
  }
  patchEnemyConditions(enemy.id, seen.conditions, seen.meta);
  const was = [...(hidden.length ? ["from hiding"] : []), ...(seen.removed ? ["while invisible"] : [])].join(" and ");
  const now = [...(hidden.length ? ["hidden"] : []), ...(seen.removed ? ["invisible"] : [])].join(" or ");
  return `${enemy.displayName} ${by.did} ${was}: no longer ${now}${hidden.length ? ", and on the players' board now" : ""}.`;
}
