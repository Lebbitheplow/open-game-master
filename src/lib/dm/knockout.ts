// Knocking a creature out instead of killing it (SRD 5.1, Knocking a
// Creature Out): a melee attacker that drops a creature to 0 hit points may
// leave it unconscious and stable. The enemy row keeps status "alive" at 0
// hit points with the unconscious condition, sourced "knocked out"; that
// pair is what every reader asks. Pure, database-free.

import { healthState } from "@/lib/bestiary/health";
import type { ConditionMetaMap } from "@/lib/dm/condition-logic";

export const KNOCKED_OUT = "knocked out";

type EnemyShape = {
  status: string;
  currentHp: number;
  conditions: string[];
  conditionMeta?: ConditionMetaMap | Record<string, { source?: string } | undefined>;
};

// A creature knocked out: alive, at 0, unconscious by the knockout.
export function isKnockedOut(enemy: EnemyShape): boolean {
  if (enemy.status !== "alive" || enemy.currentHp > 0) {
    return false;
  }
  const meta = (enemy.conditionMeta ?? {}) as Record<string, { source?: string } | undefined>;
  return enemy.conditions.some(
    (entry) => entry.trim().toLowerCase() === "unconscious" && meta[entry]?.source === KNOCKED_OUT,
  );
}

// How a creature stands, for the storyteller: the health word (health.ts)
// reads 0 hit points as "dead", and an answer said that beside "knockedOut:
// true" for a priest the party had spared, who was then told as slain (arc
// run 2026-12-28, #28). Alive at 0 is knocked out, or down (a troll that will
// rise, a character on the foes' side dying).
export function foeHealth(enemy: EnemyShape & { maxHp: number }): string {
  if (isKnockedOut(enemy)) {
    return KNOCKED_OUT;
  }
  return enemy.status === "alive" && enemy.currentHp <= 0 ? "down" : healthState(enemy.currentHp, enemy.maxHp);
}

// Out of the fight: dead, fled, or knocked out. What victory counts.
export function isDefeated(enemy: EnemyShape): boolean {
  return enemy.status !== "alive" || isKnockedOut(enemy);
}

// Whether a blow reduced a creature to 0 hit points: killed it, knocked it
// out, left a troll down to regenerate, or a character on the foes' side
// dying (issue 1548: "reduces a creature to 0 hit points" was read as a death
// alone). `before` is the creature as the blow found it: one already lying at
// 0 is finished off, not reduced again.
export function reducedToZero(before: { currentHp: number }, applied: Record<string, unknown>): boolean {
  return before.currentHp > 0 && (applied.dead === true || applied.down === true || applied.knockedOut === true);
}

// The conditions and meta a knockout leaves: unconscious (which is prone as
// well) and nothing else of what it held on to. `wakeAfterHours` is the 1d4
// the blow rolled for the hours until it comes to with 1 hit point, kept so
// a later fight finds it as the clock left it (issue #667).
export function knockedOutConditions(enemy: EnemyShape, wakeAfterHours?: number): {
  conditions: string[];
  meta: ConditionMetaMap;
} {
  const conditions = [
    ...enemy.conditions.filter((entry) => !["unconscious", "prone"].includes(entry.trim().toLowerCase())),
    "unconscious",
    "prone",
  ];
  const meta = { ...((enemy.conditionMeta ?? {}) as ConditionMetaMap) };
  meta.unconscious = { source: KNOCKED_OUT, ...(wakeAfterHours ? { wakeAfterHours } : {}) };
  delete meta.prone;
  return { conditions, meta };
}
