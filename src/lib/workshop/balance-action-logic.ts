import { actionSpellData, type ActionCost } from "@/lib/srd/feature-actions";
import { readFeatureActions } from "@/lib/srd/feature-actions-check";
import { readSpell, spellReadLevel, type SpellBaselines } from "@/lib/workshop/balance-spell-logic";

// A workshop feature's actions (src/lib/srd/feature-actions.ts) in the
// balance advisor's units. Each action is the spell the table plays it as
// (actionSpellData), read by the spell advisor's own fit against the
// content pack's spells, so "this action is about a 2nd-level spell" is the
// same judgement a homebrew spell gets. What it costs decides how often it
// comes: at will like a cantrip, on the feature's limited uses, or from a
// pool the character already spends (slots, points). Advice only. Pure.

export type ActionReading = { name: string; level: number; cost: ActionCost["kind"] };

// Only a finished action is weighed: the editor holds one the author is
// still building (a name and nothing else yet), which the table would not
// play either, so it goes through the same check the save does.
export function readActions(raw: unknown, spells: SpellBaselines): ActionReading[] {
  return readFeatureActions(raw).map((action) => {
    // An action with no roll to weigh (a push, a summoning, a condition
    // alone) reads as a 1st-level spell's worth when it spends something,
    // a cantrip's when it is at will.
    const level = spellReadLevel(readSpell(actionSpellData(action, "")), spells) ?? (action.cost.kind === "none" ? 0 : 1);
    return { name: action.name, level, cost: action.cost.kind };
  });
}

// In the feat advisor's unit, the ability score increase a feat costs. A
// cantrip at will is about a third of one (Magic Initiate teaches two and a
// 1st-level spell for one); a stronger action at will is worth far more; one
// that spends the feat's limited uses is worth what a use of a spell that
// level is, times how often it comes back; one fed by slots or points adds
// a little, the character paying for it from what they already have.
export function actionsWorth(readings: readonly ActionReading[], uses: { count: number; short: boolean } | null): number {
  let worth = 0;
  for (const reading of readings) {
    switch (reading.cost) {
      case "none":
        worth += reading.level === 0 ? 0.35 : 0.6 + 0.5 * reading.level;
        break;
      case "use":
        worth += (0.2 + 0.18 * reading.level) * Math.max(1, Math.min(3, uses?.count ?? 1)) * (uses?.short ? 1.5 : 1);
        break;
      default:
        worth += 0.15 + 0.08 * reading.level;
    }
  }
  return Math.round(worth * 100) / 100;
}

// For the item advisor, which reads an item by the highest spell it casts:
// an action at will casts its spell every turn, a level higher than one
// fed by charges.
export function actionSpellLevel(readings: readonly ActionReading[]): number {
  return readings.reduce((top, reading) => Math.max(top, Math.min(9, reading.level + (reading.cost === "none" ? 1 : 0))), 0);
}
