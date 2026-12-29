// Armor Class with every active effect folded in
// (src/lib/dm/effects-logic.ts). Every attack resolution asks here rather
// than reading the sheet or the enemy row, so a Shield of Faith and a curse
// land on the same number whichever engine rolls against it: enemy_attack,
// pc_attack, the opportunity attacks and the parked physical roll.
//
// Its own module because both sides need it: encounter-tools imports
// pc-attack, so pc-attack could not reach a helper that lived there.

import type { EncounterEnemy } from "@/lib/db/encounters";
import { effectOutcome } from "@/lib/dm/effect-tools";
import { applyField } from "@/lib/dm/effects-logic";
import { effectiveAcFor } from "@/lib/srd";
import { rangedAcBonus } from "@/lib/srd/armor";
import { conditionAcRiders } from "@/lib/srd/condition-effects";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { getSheetById } from "@/lib/db/sheets";
import { isSheetFoe } from "@/lib/dm/combat-sides-logic";
import { horrorAcBonus } from "@/lib/dm/genre-a-horror-board";
import { genreBAuraAc } from "@/lib/dm/genre-b-auras";
import { wardedAc } from "@/lib/srd/genre-gh-warded";

// `attacker`: the creature attacking, when one is: a Hunter's Kit warding
// counts against its type only (src/lib/srd/genre-gh-warded.ts). `ranged`: the
// attack is made at range, which an Arrow-Catching Shield answers (armor.ts
// rangedAcBonus).
export function acWithEffects(campaignId: string, sheet: CharacterSheet, attacker?: { stats?: { type?: string | null } } | null, ranged = false): number {
  return applyField(
    // Alone in the Dark's +1 reads the board (src/lib/dm/genre-a-horror-board.ts),
    // and an ally's genre aura (Guardian's Instinct, Shield Coupling) is
    // measured on the board as the attack is made (src/lib/dm/genre-b-auras.ts).
    effectiveAcFor(sheet) + horrorAcBonus(campaignId, sheet) + genreBAuraAc(campaignId, sheet) + wardedAc(sheet.conditions, attacker?.stats?.type) + (ranged ? rangedAcBonus(sheet.equipment ?? []) : 0),
    effectOutcome(campaignId, { kind: "character", id: sheet.id }, "ac"),
  );
}

// The same for an enemy, whose base AC is a column rather than a derivation,
// with what its conditions add or take away (its own Shield, Shield of
// Faith, Haste, a Slow).
export function enemyAcWithEffects(campaignId: string, enemy: EncounterEnemy, ranged = false): number {
  // A character fighting the party, seen as a foe (sheet-foe.ts): the AC is
  // the sheet's own, with what its effects add.
  const sheet = isSheetFoe(enemy) ? getSheetById(enemy.id) : null;
  if (sheet) {
    return acWithEffects(campaignId, sheet, null, ranged);
  }
  // Barkskin's floor too, as a character's AC reads it (srd/index.ts): "the
  // target's AC can't be less than 16". A druid's Barkskin on itself left
  // its AC 11.
  const riders = conditionAcRiders(enemy.conditions);
  return applyField(
    Math.max(enemy.ac + riders.bonus, riders.floor),
    effectOutcome(campaignId, { kind: "enemy", id: enemy.id }, "ac"),
  );
}
