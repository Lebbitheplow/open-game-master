// A magic weapon that ends what its blow has worn down (SRD 5.1):
//
//   Mace of Disruption, a fiend or an undead: "If the target has 25 hit
//   points or fewer after taking this damage, it must succeed on a DC 15
//   Wisdom saving throw or be destroyed. On a successful save, the creature
//   becomes frightened of you until the end of your next turn."
//   Mace of Smiting, on a 20: "If a construct has 25 hit points or fewer after
//   taking this damage, it is destroyed."
//
// Both maces dealt their dice and stopped there. Asked straight after the
// damage lands, before anything that reads whether the blow killed (the
// turn's swing in attack-blow.ts, the opportunity attack in
// opportunity-strike.ts), so a creature destroyed this way counts as slain by
// the blow. Destroyed is not damage: no resistance halves it and no Undead
// Fortitude holds it (enemy-damage.ts `death`).
//
// A character seen as a foe has no creature type these name, and a
// creature's attacks carry no magic item's riders, so only creatures are ever
// destroyed.

import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getEnemy, type Encounter } from "@/lib/db/encounters";
import { applyEnemyDamage } from "@/lib/dm/enemy-damage";
import { rollEnemySave } from "@/lib/dm/forced-save";
import { applyRiderCondition } from "@/lib/dm/pc-attack-riders";
import { untilTurnEnd } from "@/lib/dm/turn-end";
import { saveSaid, type RollUsed } from "@/lib/roll-parts";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { GearFinish } from "@/lib/srd/magic-gear";

export type FinishingBlow = {
  turn: DmTurn;
  encounter: Encounter;
  sheet: CharacterSheet;
  weapon: string;
  used: RollUsed;
  enemyId: string;
  finish: GearFinish;
  natural20: boolean;
  holdVictory?: boolean;
  sheets: CharacterSheet[];
  sheetsById: Map<string, CharacterSheet>;
};

// What became of the creature: the line for the table, and what its death did
// to the fight when it was destroyed. Null when the blow asks nothing.
export function finishWeakened(campaign: Campaign, blow: FinishingBlow): { line: string; applied: Record<string, unknown> | null } | null {
  const { finish, sheet, weapon } = blow;
  const enemy = getEnemy(blow.enemyId);
  if (!enemy || enemy.status !== "alive" || enemy.currentHp <= 0 || enemy.currentHp > finish.hpAtMost || (finish.onNatural20 && !blow.natural20)) {
    return null;
  }
  const save = finish.save
    ? rollEnemySave(campaign.id, enemy, finish.save.ability, finish.save.dc, {
        record: { turn: blow.turn, save: saveSaid("vs", blow.used) },
        resist: true,
        magical: true,
        origin: { ref: sheet.id },
      })
    : null;
  const rolled = save && finish.save ? ` (${finish.save.ability.toUpperCase()} save ${save.total ?? "failed"} vs DC ${finish.save.dc})` : "";
  if (save?.success) {
    const standing = getEnemy(enemy.id) ?? enemy;
    const laid = finish.frightens
      ? applyRiderCondition(campaign, standing, "frightened", { meta: untilTurnEnd(sheet.id, { source: sheet.id }) })
      : null;
    const after = !laid ? "" : laid.applied ? ` and is frightened of ${sheet.name} until the end of ${sheet.name}'s next turn` : `. ${laid.reason}`;
    return { line: `${weapon}: ${enemy.displayName} withstands it${rolled}${after}`, applied: null };
  }
  const applied = applyEnemyDamage(campaign, blow.turn, blow.encounter, getEnemy(enemy.id) ?? enemy, enemy.currentHp, blow.sheets, blow.sheetsById, undefined, {
    death: true,
    magical: true,
    ...(blow.holdVictory ? { holdVictory: true } : {}),
  });
  return { line: `${weapon}: ${enemy.displayName} is destroyed${rolled}`, applied };
}
