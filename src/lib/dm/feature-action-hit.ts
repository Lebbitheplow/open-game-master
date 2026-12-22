// What a workshop feature's attack action leaves on the creature it hits
// (src/lib/srd/feature-actions.ts): its condition and its push or pull. A
// published attack spell's hit riders are read by name from a table of its
// own (spell-attack-riders.ts), which an author's action is not in, so the
// condition its block names never landed on a hit; a save action's lands
// through cast_at_enemy's failed save, as a spell's does.
//
// Must not be imported by mutations.ts (attack-swing.ts imports it).
import type { Campaign } from "@/lib/db/campaigns";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { getActiveEncounter } from "@/lib/db/encounters";
import { publishEncounter } from "@/lib/dm/enemy-damage";
import { getFoe } from "@/lib/dm/sheet-foe";
import { forcedMove, layOnEnemy } from "@/lib/dm/spell-riders";
import { spellConditionMeta } from "@/lib/dm/spell-effects";
import { heldActionNamed } from "@/lib/srd/workshop-actions";
import { actionMech } from "@/lib/srd/feature-actions";

export function landActionHit(campaign: Campaign, sheet: CharacterSheet, spell: string | undefined, enemyId: string, slotLevel?: number): string[] {
  const held = spell ? heldActionNamed(sheet, spell) : null;
  if (!held) {
    return [];
  }
  const mech = actionMech(held.action);
  if (mech.resolution !== "attack") {
    return [];
  }
  const lines: string[] = [];
  const enemy = getFoe(enemyId);
  if (!enemy || enemy.status !== "alive") {
    return lines;
  }
  if (mech.condition) {
    const meta = spellConditionMeta({ rounds: mech.condition.rounds }, { spell: held.action.name, casterId: sheet.id, ...(slotLevel ? { slotLevel } : {}) }, null);
    const landed = layOnEnemy(enemy.id, [[mech.condition.name, meta]]);
    if (landed.length) {
      publishEncounter(campaign.id);
      lines.push(`${enemy.displayName} is ${landed.join(" and ")} (${held.action.name}).`);
    }
  }
  const encounter = getActiveEncounter(campaign.id);
  const push = mech.riders?.pushFeet;
  const pull = mech.riders?.pullFeet;
  if (encounter && (push || pull)) {
    const moved = forcedMove(campaign, encounter.id, sheet.id, enemy.id, push ?? pull ?? 0, push ? "push" : "pull");
    if (moved) {
      lines.push(push ? `${enemy.displayName} is pushed ${moved} feet away from ${sheet.name}.` : `${enemy.displayName} is pulled ${moved} feet toward ${sheet.name}.`);
    }
  }
  return lines;
}
