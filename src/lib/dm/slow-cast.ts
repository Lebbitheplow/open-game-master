// Slow's hold on a spell (SRD 5.1): a slowed creature that casts a spell
// with a casting time of 1 action rolls a d20; on an 11 or higher the spell
// does not take effect until its next turn, and it must use its action on
// that turn to complete it, or the spell is wasted.
//
// The cast guard (cast-guard.ts) rolls it once the cast is paid for: the
// slot and this turn's action are spent and the spell does nothing yet. The
// "slowed casting" mark keeps the spell and its slot until the end of the
// caster's next turn (turn-end.ts untilTurnEndOf); casting it again on that
// turn completes it for the turn's action and no slot.

import { recordRoll } from "@/lib/dm/roll-record";
import type { Campaign } from "@/lib/db/campaigns";
import { textKey } from "@/lib/language/text-logic";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { getEnemy, patchEnemyConditions } from "@/lib/db/encounters";
import { enemyAttacker, wordedCard } from "@/lib/dm/roll-card";
import { conditionTurnShape } from "@/lib/srd/condition-effects";
import { rollExpression } from "@/lib/dice";
import { publishPersisted } from "@/lib/events";
import { addConditionInstance, removeConditions, type ConditionMetaMap } from "@/lib/dm/condition-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { besideParts, dieParts, dieSaid, foeTarget, sheetTarget, spellUsed } from "@/lib/roll-parts";

export const SLOWED_CASTING = "slowed casting";

// Who a casting is held on: a character's sheet, or a creature in a fight.
type Holder = { conditions: string[]; conditionMeta?: unknown };

const sameSpell = (a: string, b: string) => textKey(a) === textKey(b);

// The casting Slow held back that this call completes, or null. Only on the
// caster's next turn: the mark's turn has begun.
export function heldBySlow(holder: Holder, spell: string): { slotLevel: number | null } | null {
  const mark = holder.conditions.find((entry) => entry.trim().toLowerCase() === SLOWED_CASTING);
  const meta = mark ? ((holder.conditionMeta ?? {}) as ConditionMetaMap)[mark] : undefined;
  return meta?.spell && sameSpell(meta.spell, spell) && meta.turnBegun ? { slotLevel: meta.slotLevel ?? null } : null;
}

// Rolls Slow's d20 for a cast it applies to; true when the spell is held.
export function slowHoldsCast(campaign: Campaign, sheet: CharacterSheet, spell: string): boolean {
  const outcome = rollExpression("1d20");
  recordRoll({
    campaignId: campaign.id,
    characterId: sheet.id,
    requestedBy: "dm",
    kind: "custom",
    parts: besideParts(dieParts(dieSaid("slow_cast", { from: spellUsed("Slow"), of: sheetTarget(sheet) })), spellUsed(spell)),
    result: outcome,
    // Thrown here, on the server's dice.
    landing: null,
  });
  return outcome.total >= 11;
}

// The holder's conditions with the mark of a casting Slow held back laid, or
// cleared with no spell.
function withHeldCast(holder: Holder, id: string, held: { spell: string; slotLevel: number | null } | null) {
  const cleared = removeConditions(holder.conditions, (holder.conditionMeta ?? {}) as ConditionMetaMap, [SLOWED_CASTING]);
  return held
    ? addConditionInstance(cleared.conditions, cleared.meta, SLOWED_CASTING, {
        spell: held.spell,
        source: id,
        untilTurnEndOf: id,
        ...(held.slotLevel ? { slotLevel: held.slotLevel } : {}),
      })
    : cleared;
}

// A creature's casting Slow held back is over: completed, or answered as it was.
export function endHeldCast(enemyId: string) {
  const enemy = getEnemy(enemyId);
  if (enemy) {
    const next = withHeldCast(enemy, enemyId, null);
    patchEnemyConditions(enemyId, next.conditions, next.meta);
  }
}

// The same rule for a creature the GM plays, once its casting is paid for
// (enemy-casting.ts commit): what the tool answers when Slow holds the spell
// back, or null when it takes effect now. `completes` is a casting held on its
// last turn that this action finishes.
export function slowHoldsEnemyCast(
  campaign: Campaign,
  enemyId: string,
  cast: { spell: string; slotLevel: number | null; action: boolean; completes: boolean },
): { ok: true; source: string; heldBySlow: string } | null {
  const enemy = getEnemy(enemyId);
  if (!enemy) {
    return null;
  }
  if (cast.completes) {
    endHeldCast(enemy.id);
    return null;
  }
  if (!cast.action || !conditionTurnShape(enemy.conditions).slowed) {
    return null;
  }
  const said = besideParts(dieParts(dieSaid("slow_cast", { from: spellUsed("Slow"), of: foeTarget(enemy) })), spellUsed(cast.spell));
  const rolled = wordedCard(campaign, null, null, "custom", said, "1d20", enemyAttacker(enemy));
  if (rolled.total < 11) {
    return null;
  }
  const next = withHeldCast(enemy, enemy.id, cast);
  patchEnemyConditions(enemy.id, next.conditions, next.meta);
  return {
    ok: true,
    source: `${enemy.displayName}'s ${cast.spell}`,
    heldBySlow: `Slow holds ${cast.spell} back (the d20 came up ${rolled.total}, 11 or higher): the casting is spent and the spell does not take effect yet, so nobody saves and nobody is hurt. On ${enemy.displayName}'s next turn, cast it again with its tool to complete it: that spends its action and nothing more. If it does anything else with that action, the spell is wasted.`,
  };
}

// Lays (or clears, with no spell) the mark of a casting Slow held back.
export function markSlowedCast(campaignId: string, sheetId: string, held: { spell: string; slotLevel: number | null } | null) {
  const sheet = getSheetById(sheetId);
  if (!sheet) {
    return;
  }
  const next = withHeldCast(sheet, sheetId, held);
  const updated = patchSheet(sheetId, { conditions: next.conditions, conditionMeta: next.meta });
  if (updated) {
    publishPersisted(campaignId, "sheet_updated", { sheet: updated });
  }
}
