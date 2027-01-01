// Effects that last "until the end of" a combatant's next turn (SRD 5.1:
// Stunning Strike, Guiding Bolt, Intimidating Presence, Chill Touch against
// an undead, Hurl Through Hell). The condition's meta names that combatant in
// `untilTurnEndOf`. The turn it waits for is the NEXT one to start after the
// effect was laid, so the pointer marks the entry `turnBegun` as that turn
// starts, and the turn's end then takes it: a monk's stun laid during the
// monk's own turn outlives that turn, holds through the monk's next one and
// ends with it.
//
// When a turn ends, in ODM's pointer: a character's ends when the pointer
// leaves them (advancePointer, src/lib/dm/encounter-tools.ts); a character the
// pointer walks past (down, or skipped) starts and ends theirs in the same
// move. The pointer never rests on an enemy: the enemies it walks past take
// their turns in the DM turn that follows, so their turns are over once the
// server's backstop has played them (autoActSkippedEnemies), and at the
// latest when the pointer moves again. Outside a fight the clock ends them
// with the untilTurnOf ones (tickConditions endTurnBound).

import type { Campaign } from "@/lib/db/campaigns";
import { getEnemy, listEnemies, patchEnemyConditions } from "@/lib/db/encounters";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { patchSheetAudited } from "@/lib/dm/audited-patch";
import { HURLED, hurlReturn } from "@/lib/dm/attack-onhit";
import { HOLDING_ON, downConditions } from "@/lib/dm/vitals-logic";
import { spellTurnEndHook } from "@/lib/dm/spell-turn-end";
import { getFoe } from "@/lib/dm/sheet-foe";
import { authoredTurnEnd } from "@/lib/dm/authored-turns";
import { zoneTurnEnd } from "@/lib/dm/zone-triggers";
import { blinkTurnEnd } from "@/lib/dm/spell-planes";
import { endLeashes } from "@/lib/dm/condition-leash";
import { duelTurnEnd } from "@/lib/dm/compelled-duel";
import { speciesTurnEnd } from "@/lib/dm/mt-species-turns";
import { endRageBound } from "@/lib/dm/rage-bound";
import { echoTurnEnd } from "@/lib/dm/mt-fb-echo";
import { projectionTurnEnd } from "@/lib/dm/spirit-projection";
import { mindTurnEnd } from "@/lib/dm/scribe-mind";
import { eagleBurstFalls } from "@/lib/dm/fall-landing";
import { endBrokenPerformances } from "@/lib/dm/mt-srd-bard";
import { endPresenceOutOfReach } from "@/lib/dm/mt-srd-barbarian";
import {
  instancesOf,
  packInstances,
  removeConditionInstances,
  type ConditionMeta,
  type ConditionMetaMap,
} from "@/lib/dm/condition-logic";

// ---- pure ----

// The meta with every entry waiting on one of these combatants marked as
// begun, or null when nothing changed.
export function beginTurnMarks(
  conditions: string[],
  meta: ConditionMetaMap | undefined,
  combatantIds: string[],
): ConditionMetaMap | null {
  const starting = new Set(combatantIds);
  let changed = false;
  const next: ConditionMetaMap = { ...(meta ?? {}) };
  for (const name of conditions) {
    if (!meta?.[name]) {
      continue;
    }
    // Every source's instance is marked on its own (condition-logic.ts).
    const marked = instancesOf(meta[name]).map((entry) => {
      if (entry.untilTurnEndOf && !entry.turnBegun && starting.has(entry.untilTurnEndOf)) {
        changed = true;
        return { ...entry, turnBegun: true };
      }
      return entry;
    });
    const packed = packInstances(marked);
    if (packed) {
      next[name] = packed;
    }
  }
  return changed ? next : null;
}

// Whether one instance ends because this turn is ending.
function endsWithTurn(entry: ConditionMeta, ending: Set<string>): boolean {
  return Boolean(entry.untilTurnEndOf && entry.turnBegun && ending.has(entry.untilTurnEndOf));
}

// The instances ending with these turns taken off: the names whose last
// instance went, the instances that went (for their end hooks), and whether
// anything changed. Another source's instance keeps its condition.
function withoutTurnEndInstances(
  conditions: string[],
  meta: ConditionMetaMap,
  ending: Set<string>,
): { conditions: string[]; meta: ConditionMetaMap; gone: Array<[string, ConditionMeta]>; changed: boolean } {
  let nextConditions = conditions;
  let nextMeta = meta;
  const gone: Array<[string, ConditionMeta]> = [];
  for (const name of conditions) {
    const leaving = instancesOf(meta[name]).filter((entry) => endsWithTurn(entry, ending));
    if (!leaving.length) {
      continue;
    }
    const result = removeConditionInstances(nextConditions, nextMeta, name, (entry) => endsWithTurn(entry, ending));
    nextConditions = result.conditions;
    nextMeta = result.meta;
    gone.push(...leaving.map((entry): [string, ConditionMeta] => [name, entry]));
  }
  return { conditions: nextConditions, meta: nextMeta, gone, changed: gone.length > 0 };
}

// The pets' instances that wait on these turns ("until the end of the mummy
// lord's next turn" on a familiar, a pet retching in a Stinking Cloud):
// marked as the turn begins and ended as it ends, as a character's are. A
// pet's turn is its owner's (pet-conditions.ts).
function petTurnMarks(campaign: Campaign, combatantIds: string[], step: "begin" | "end"): void {
  const ids = new Set(combatantIds);
  for (const stale of listSheets(campaign.id)) {
    const owner = getSheetById(stale.id) ?? stale;
    let changed = false;
    const pets = owner.pets.map((pet) => {
      const meta = (pet.conditionMeta ?? {}) as ConditionMetaMap;
      if (!pet.conditions?.length) {
        return pet;
      }
      if (step === "begin") {
        const next = beginTurnMarks(pet.conditions, meta, combatantIds);
        changed ||= Boolean(next);
        return next ? { ...pet, conditionMeta: next } : pet;
      }
      const removed = withoutTurnEndInstances(pet.conditions, meta, ids);
      changed ||= removed.changed;
      return removed.changed ? { ...pet, conditions: removed.conditions, conditionMeta: removed.meta } : pet;
    });
    if (changed) {
      patchSheetAudited(campaign.id, owner.id, { pets }, { kind: "condition_clock", reason: "a hold on their pet that lasted until a turn's end", delta: { ended: [], added: [] } });
    }
  }
}

// The meta a "until the end of <whose> next turn" effect is written with.
export function untilTurnEnd(whose: string, extra: ConditionMeta = {}): ConditionMeta {
  return { ...extra, untilTurnEndOf: whose };
}

// ---- what an ending does beyond the condition going ----

// A condition whose end does something: Hurl Through Hell's return
// (src/lib/dm/attack-onhit.ts). Looked up when the turn ends, so the import
// cycle between the two modules is never read at load.
function endHookFor(condition: string) {
  // A spell's mark (Acid Arrow's second burn, Phantasmal Killer's dread):
  // src/lib/dm/spell-turn-end.ts.
  return condition.trim().toLowerCase() === HURLED ? hurlReturn : spellTurnEndHook(condition);
}

// ---- the table ----

// These combatants' turns are starting: mark what waits on their end.
export function beginTurns(campaign: Campaign, encounterId: string, combatantIds: string[]): boolean {
  if (!combatantIds.length) {
    return false;
  }
  let enemiesChanged = false;
  for (const enemy of listEnemies(encounterId)) {
    const next = beginTurnMarks(enemy.conditions, enemy.conditionMeta as ConditionMetaMap, combatantIds);
    if (next) {
      patchEnemyConditions(enemy.id, enemy.conditions, next);
      enemiesChanged = true;
    }
  }
  for (const stale of listSheets(campaign.id)) {
    const sheet = getSheetById(stale.id) ?? stale;
    const next = beginTurnMarks(sheet.conditions, sheet.conditionMeta as ConditionMetaMap, combatantIds);
    if (next) {
      // Audited, like everything the pointer writes to a sheet: the turn
      // that moved it takes the mark back when it is reverted (issue #622).
      patchSheetAudited(campaign.id, sheet.id, { conditionMeta: next }, {
        kind: "condition_clock",
        reason: "a turn that holds their conditions began",
        delta: { ended: [], added: [] },
      });
    }
  }
  petTurnMarks(campaign, combatantIds, "begin");
  return enemiesChanged;
}

// These combatants' turns are ending: what lasted until then ends. Returns
// the table lines the endings produced (a hook's damage), and whether any
// enemy row changed.
export function endTurns(
  campaign: Campaign,
  encounterId: string,
  combatantIds: string[],
): { lines: string[]; enemiesChanged: boolean } {
  const lines: string[] = [];
  let enemiesChanged = false;
  if (!combatantIds.length) {
    return { lines, enemiesChanged };
  }
  const endingIds = new Set(combatantIds);
  for (const enemy of listEnemies(encounterId)) {
    const removed = withoutTurnEndInstances(enemy.conditions, enemy.conditionMeta as ConditionMetaMap, endingIds);
    if (!removed.changed) {
      continue;
    }
    patchEnemyConditions(enemy.id, removed.conditions, removed.meta);
    enemiesChanged = true;
    for (const [name, instance] of removed.gone) {
      const hook = endHookFor(name);
      const fresh = hook ? getEnemy(enemy.id) : null;
      const line = hook && fresh ? hook(campaign, fresh, instance) : null;
      if (line) {
        lines.push(line);
      }
    }
  }
  for (const stale of listSheets(campaign.id)) {
    const sheet = getSheetById(stale.id) ?? stale;
    const removed = withoutTurnEndInstances(sheet.conditions, sheet.conditionMeta as ConditionMetaMap, endingIds);
    if (!removed.changed) {
      continue;
    }
    // Strength before Death's extra turn is over: still at 0, they fall.
    const falls =
      removed.gone.some(([name]) => name.trim().toLowerCase() === HOLDING_ON) && sheet.currentHp <= 0 && !sheet.deathSaves?.dead;
    const down = falls ? downConditions({ conditions: removed.conditions, conditionMeta: removed.meta }) : null;
    const after = down ?? { conditions: removed.conditions, conditionMeta: removed.meta };
    const ended = sheet.conditions.filter((name) => !after.conditions.includes(name));
    patchSheetAudited(campaign.id, sheet.id, after, {
      kind: "condition_clock",
      reason: ended.length ? `no longer ${ended.join(" or ")} as the turn ends` : "a hold that lasted until a turn's end ended",
      delta: { ended, added: after.conditions.filter((name) => !sheet.conditions.includes(name)) },
    });
    if (falls) {
      lines.push(`${sheet.name}'s extra turn ends at 0 hit points, and they fall unconscious.`);
    }
    // A spell's mark on a character fighting on the other side (cast_at_enemy
    // and a spell attack lay it through the foe view): its end does to them
    // what it does to an enemy, read through that view (sheet-foe.ts). Only
    // the marks stood there before: Phantasmal Killer's dread dealt nothing
    // and never let go, Acid Arrow never burned again.
    for (const [name, instance] of removed.gone) {
      const hook = spellTurnEndHook(name);
      const view = hook ? getFoe(sheet.id) : null;
      const line = hook && view ? hook(campaign, view, instance) : null;
      if (line) {
        lines.push(line);
      }
    }
  }
  petTurnMarks(campaign, combatantIds, "end");
  // A hold its source has let go of (Champion Challenge): condition-leash.ts.
  const leashes = endLeashes(encounterId);
  lines.push(...leashes.lines);
  // Feline Agility's refresh, Inner Radiance's burn (mt-species-turns.ts).
  lines.push(...speciesTurnEnd(campaign, encounterId, combatantIds));
  enemiesChanged ||= leashes.enemiesChanged;
  // A fear held only within sight and 60 feet of its source (mt-srd-barbarian.ts).
  const presence = endPresenceOutOfReach(encounterId, combatantIds);
  lines.push(...presence.lines);
  enemiesChanged ||= presence.enemiesChanged;
  // A Countercharm whose bard is silenced, or whose listener no longer hears (mt-srd-bard.ts).
  lines.push(...endBrokenPerformances(campaign.id));
  // What lasted until a rage now over ended (rage-bound.ts).
  const rageBound = endRageBound(campaign.id);
  lines.push(...rageBound.lines);
  enemiesChanged ||= rageBound.enemiesChanged;
  // An echo more than 30 feet from its knight as their turn ends (mt-fb-echo.ts).
  lines.push(...echoTurnEnd(campaign, combatantIds));
  // A spellbook mind more than 300 feet from its wizard (scribe-mind.ts).
  lines.push(...mindTurnEnd(campaign, combatantIds));
  // An Eagle totem barbarian in the air on the burst alone falls (fall-landing.ts).
  lines.push(...eagleBurstFalls(campaign, combatantIds));
  // A paladin more than 30 feet from the foe of their duel (compelled-duel.ts).
  lines.push(...duelTurnEnd(campaign, combatantIds));
  // What an authored subclass feature does as a turn ends (Protective Spirit): authored-hooks.ts.
  lines.push(...authoredTurnEnd(campaign, combatantIds));
  // A spell area that strikes as a turn ends there (Grease, Wall of Fire): zone-triggers.ts.
  lines.push(...zoneTurnEnd(campaign, encounterId, combatantIds));
  // Blink's d20 as its caster's turn ends: spell-planes.ts.
  lines.push(...blinkTurnEnd(campaign, combatantIds));
  // A spirit projection's body and its passage through things: spirit-projection.ts.
  lines.push(...projectionTurnEnd(campaign, combatantIds));
  return { lines, enemiesChanged };
}
