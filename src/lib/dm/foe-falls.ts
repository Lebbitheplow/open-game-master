// What a creature's fall sets off, asked by enemy-damage.ts for every blow,
// spell, area, reaction and running effect that lands damage, whoever dealt
// it. Two moments, and a feature's own words say which it answers:
//
//   reduced to 0 hit points, dead or not (a knockout, a troll down but
//   regenerating, a character on the foes' side dying):
//     Dark One's Blessing, "when you reduce a hostile creature to 0 hit points";
//     Touch of Death (Long Death), "when you reduce a creature within 5 feet
//       of you to 0 hit points";
//     Message Sent and Skull Takers, "when you drop a creature";
//   its death:
//     Keeper of Souls, Hexblade's Curse, the slayer's Quarry.
//
// Great Weapon Master and Apex Predator ("dropping a foe to 0") are the
// attack's own and read the same reducedToZero (knockout.ts) in
// attack-blow.ts. Grim Harvest needs the spell that killed, so its callers
// name it (ar-ws-harvest.ts).
//
// Before this each door asked on its own, and only of a death: a knockout
// opened no Great Weapon Master attack (issue 1548), a Fireball's kill gave no
// Dark One's Blessing, and an opportunity attack's or a reaction's gave none
// of these.

import type { Campaign } from "@/lib/db/campaigns";
import { getBattleMapForEncounter } from "@/lib/db/battle-maps";
import type { Encounter, EncounterEnemy } from "@/lib/db/encounters";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { currentActor, struckInMelee } from "@/lib/dm/acting-party";
import { fielded, heal, hitDiceOf, modsOf, publishSheet, setTempHp } from "@/lib/dm/authored-hooks";
import { bothOnBoard, withinFeet } from "@/lib/dm/authored-saves";
import { effectiveMaxHp, isIncapacitated, removeConditions, type ConditionMetaMap } from "@/lib/dm/condition-logic";
import { darkOnesBlessing } from "@/lib/dm/feature-hooks";
import { endHorrorMarks } from "@/lib/dm/genre-a-horror-marks";
import { genreBOnKill } from "@/lib/dm/genre-b-kills";
import { reducedToZero } from "@/lib/dm/knockout";
import { noteCurseHeal } from "@/lib/dm/master-of-hexes";
import { fightMarked, markFight } from "@/lib/dm/turn-marks";
import { textKey } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { activeAuthored, resolveFormula } from "@/lib/srd/authored-effects";
import { isConditionNamed } from "@/lib/srd/feature-names";

// Keeper of Souls works once until the start of the cleric's next turn: the
// round it last worked, a mark the fight's row keeps (turn-marks.ts), which a
// restart remembers.
const keeperKey = (holderId: string) => `keeper of souls:${holderId}`;

// The lines for the tool result. `enemy` is the creature as the blow found it
// and `applied` what the blow did; asked while its token still stands.
export function foeFell(campaign: Campaign, encounter: Encounter, enemy: EncounterEnemy, applied: Record<string, unknown>): string[] {
  const killerId = currentActor()?.ref ?? null;
  return [
    ...(reducedToZero(enemy, applied) ? atZero(campaign, encounter, enemy, killerId) : []),
    ...(applied.dead === true ? atDeath(campaign, encounter, enemy, killerId) : []),
  ];
}

// The lines a landed blow's result carries, for a door that builds its own.
export function fallLines(applied: Record<string, unknown>): string[] {
  return Array.isArray(applied.subclassFeatures) ? (applied.subclassFeatures as string[]) : [];
}

function atZero(campaign: Campaign, encounter: Encounter, enemy: EncounterEnemy, killerId: string | null): string[] {
  const killer = killerId ? getSheetById(killerId) : null;
  if (!killer) {
    return [];
  }
  const lines: string[] = [];
  const blessing = darkOnesBlessing(campaign, killer.id);
  if (blessing) {
    lines.push(blessing);
  }
  // Off the board nothing measures the 5 feet but the blow itself: a melee one.
  const close = bothOnBoard(encounter.id, killer.id, enemy.id) ? withinFeet(encounter.id, killer.id, enemy.id, 5) : struckInMelee();
  if (close && killer.currentHp > 0) {
    for (const { effect, held } of activeAuthored(killer, "kill_temp_hp")) {
      const amount = Math.max(1, Number(resolveFormula(effect.formula, held.level, modsOf(killer))) || 1);
      if (setTempHp(campaign, getSheetById(killer.id) ?? killer, amount)) {
        lines.push(`${held.feature}: ${killer.name} gains ${amount} temporary hit points.`);
      }
    }
  }
  // Message Sent, Skull Takers (src/lib/dm/genre-b-kills.ts).
  lines.push(...genreBOnKill(campaign, encounter, enemy, killer.id));
  return lines;
}

function atDeath(campaign: Campaign, encounter: Encounter, enemy: EncounterEnemy, killerId: string | null): string[] {
  const lines: string[] = [];
  const board = getBattleMapForEncounter(encounter.id) !== null;
  // A creature with no token of its own (a rider in its mount's space) is
  // measured from the one who felled it.
  const near = (holder: CharacterSheet, feet: number) => {
    const from = bothOnBoard(encounter.id, holder.id, enemy.id) ? enemy.id : killerId;
    return !board || !from || holder.id === from || withinFeet(encounter.id, holder.id, from, feet);
  };
  const stamp = `${encounter.id}:${encounter.round}`;
  for (const holder of fielded(campaign.id)) {
    for (const { effect, held } of activeAuthored(holder, "death_heal")) {
      if (!near(holder, effect.rangeFt) || fightMarked(encounter.id, keeperKey(holder.id), stamp) || isIncapacitated(holder.conditions)) {
        continue;
      }
      const party = fielded(campaign.id).filter((ally) => !board || withinFeet(encounter.id, holder.id, ally.id, effect.rangeFt));
      const hurt = party.sort((a, b) => a.currentHp / effectiveMaxHp(a) - b.currentHp / effectiveMaxHp(b))[0];
      if (!hurt || hurt.currentHp >= effectiveMaxHp(hurt)) {
        continue;
      }
      const given = heal(campaign, hurt, hitDiceOf(enemy));
      if (given > 0) {
        markFight(encounter.id, keeperKey(holder.id), stamp);
        lines.push(`${held.feature}: ${hurt.name} regains ${given} hit points from the fallen creature's life.`);
      }
    }
  }
  // Hexblade's Curse: the cursed creature died, and the warlock regains
  // warlock level + Charisma modifier hit points (minimum 1); the curse ends.
  for (const holder of fielded(campaign.id)) {
    for (const condition of holder.conditions.filter((entry) => isConditionNamed(entry, "hexblade's curse"))) {
      const meta = (holder.conditionMeta as ConditionMetaMap)[condition];
      if (meta?.quarry !== enemy.id) {
        continue;
      }
      const level = Math.max(1, (holder.classes ?? []).find((entry) => textKey(entry.id) === "warlock")?.level ?? holder.level);
      const given = heal(campaign, holder, Math.max(1, level + modsOf(holder).cha));
      const fresh = getSheetById(holder.id) ?? holder;
      const cleared = removeConditions(fresh.conditions, fresh.conditionMeta as ConditionMetaMap, [condition]);
      patchSheet(holder.id, { conditions: cleared.conditions, conditionMeta: cleared.meta });
      publishSheet(campaign, holder.id);
      // Master of Hexes may move the curse and give these back (master-of-hexes.ts).
      noteCurseHeal(campaign, holder.id, given, enemy.id);
      lines.push(`Hexblade's Curse: ${enemy.displayName} dies cursed, and ${holder.name} regains ${given} hit points.`);
    }
  }
  lines.push(...endHorrorMarks(campaign, fielded(campaign.id), enemy));
  return lines;
}
