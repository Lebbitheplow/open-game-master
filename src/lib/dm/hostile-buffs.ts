// A spell the engine casts on characters as a buff, cast at a character on
// the other side of the fight (issue 503, Phase 6): a turncoat polymorphed
// into a toad, a companion turned on the party shrunk by Enlarge/Reduce. The
// spell takes its own path on the target's sheet (cast-buff.ts: the form's
// statistics, the condition and its end), and the target first makes the
// save the spell's text gives an unwilling creature (SRD 5.1): Polymorph and
// True Polymorph a Wisdom save ("An unwilling creature must make a Wisdom
// saving throw, and if it succeeds, it isn't affected"), Enlarge/Reduce a
// Constitution save ("If the target is unwilling, it can make a
// Constitution saving throw. On a success, the spell has no effect"). The
// save is the character's own (forced-save.ts rollCharacterSave: proficiency,
// auras, conditions), against the caster's spell save DC; a success leaves
// the slot spent and the target as it was.

import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { saveSaid } from "@/lib/roll-parts";
import { getActiveEncounter, getEnemy, type EncounterEnemy } from "@/lib/db/encounters";
import { hostileTo } from "@/lib/dm/combatant";
import { charmedBy } from "@/lib/dm/enemy-profile";
import { rollCharacterSave, rollEnemySave } from "@/lib/dm/forced-save";
import { autoLegendaryResistance } from "@/lib/dm/legendary-tools";
import { isSheetFoe } from "@/lib/dm/combat-sides-logic";
import { resolveTargetFoe } from "@/lib/dm/sheet-foe";
import type { ToolError } from "@/lib/dm/tool-errors";
import { conditionUntargetable } from "@/lib/srd/condition-effect-queries";
import { unwillingSaveFor } from "@/lib/srd/unwilling-saves";
import { spellSaveDcFor, type CastingSheet } from "@/lib/srd";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// Rolls the save of every target fighting against the caster; returns the
// line for each one who made it, by id (cast-buff.ts skips them, as it
// skips a target a ward kept the spell from).
export function unwillingResist(
  campaign: Campaign,
  turn: DmTurn,
  caster: CastingSheet<CharacterSheet>,
  spell: { name: string; engine: string },
  targets: readonly CharacterSheet[],
  rows: readonly EncounterEnemy[] = [],
): Map<string, string> {
  const resisted = new Map<string, string>();
  const ability = unwillingSaveFor(spell.engine);
  const encounter = getActiveEncounter(campaign.id);
  if (!ability || !encounter) {
    return resisted;
  }
  const dc = spellSaveDcFor(caster, spell.name);
  for (const target of targets) {
    if (target.id === caster.id || !hostileTo(encounter, { kind: "sheet", id: caster.id }, { kind: "sheet", id: target.id })) {
      continue;
    }
    const save = rollCharacterSave(campaign, turn, target, ability, dc, saveSaid("against", spell.name, { named: true }));
    if (save.success) {
      resisted.set(target.id, `${target.name} resists ${spell.name} (${ability.toUpperCase()} save ${save.total ?? "made"} vs DC ${dc}): the spell has no effect on them.`);
    }
  }
  // A creature on a stat block: its own save, magic resistance and legendary
  // resistance with it, as Polymorph asks it (enemy-polymorph.ts).
  for (const row of rows) {
    const live = getEnemy(row.id);
    if (!live || !hostileTo(encounter, { kind: "sheet", id: caster.id }, { kind: "enemy", id: row.id })) {
      continue;
    }
    const save = rollEnemySave(campaign.id, live, ability, dc, { magical: true, origin: { ref: caster.id }, record: { turn, save: saveSaid("against", spell.name) } });
    if (save.success) {
      resisted.set(row.id, `${row.displayName} resists ${spell.name} (${ability.toUpperCase()} save ${save.total ?? "made"} vs DC ${dc}): the spell has no effect on it.`);
      continue;
    }
    if (autoLegendaryResistance(campaign, encounter, live)) {
      resisted.set(row.id, `${row.displayName} spends a legendary resistance against ${spell.name}: the failed save becomes a success, and the spell has no effect on it.`);
    }
  }
  return resisted;
}

// The creature of the other side such a spell is cast at, as cast_buff lands
// it: a stat block's row, or a character's sheet. Null for any other spell or
// creature, and the refusals a harmful spell at it gets, unspent.
export function unwillingFoe(
  campaignId: string,
  caster: CharacterSheet,
  engine: string,
  ref: string,
): { row?: EncounterEnemy; sheet?: string } | ToolError | null {
  const encounter = getActiveEncounter(campaignId);
  const foe = encounter && unwillingSaveFor(engine) ? resolveTargetFoe(campaignId, encounter, ref) : null;
  if (!encounter || !foe) {
    return null;
  }
  const kind = isSheetFoe(foe) ? "sheet" : "enemy";
  if (!hostileTo(encounter, { kind: "sheet", id: caster.id }, { kind, id: foe.id })) {
    return null;
  }
  if (charmedBy(caster.conditions, caster.conditionMeta, foe.id)) {
    return { error: `${caster.name} is charmed by ${foe.displayName} and cannot target it with harmful magic. Nothing was spent; pick another target.`, refused: "rules" };
  }
  if (isSheetFoe(foe)) {
    return { sheet: foe.id };
  }
  if (foe.status !== "alive") {
    return { error: `${foe.displayName} is already ${foe.status}. Ask the player which living creature to target instead. Nothing was spent.`, retry: true };
  }
  const sealed = conditionUntargetable(foe.conditions) ?? (foe.conditions.includes("banished") ? "banished" : null);
  if (sealed) {
    return { error: `${foe.displayName} is ${sealed} and nothing from outside reaches it until that ends. Nothing was spent; pick another target.`, refused: "rules" };
  }
  return { row: foe };
}
