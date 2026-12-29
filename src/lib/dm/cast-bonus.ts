// What belongs to one casting as a whole while its rays, darts or targets are
// resolved a call at a time (cast-rules.ts openCastOf):
//
//   bonus        what a caster's features add to "one damage roll" of a spell
//                (Elemental Affinity, Empowered Evocation, SRD 5.1). The first
//                roll that carries it uses it, so a ray that misses does not.
//   overchannel  the casting was overchanneled: "you can deal maximum damage
//                with that spell", paid for once.
//
// Kept on the caster's turn beside the casting itself; a new casting of the
// spell starts with neither.

import { getActiveEncounter, type Encounter } from "@/lib/db/encounters";
import { budgetApplies, type TurnBudget } from "@/lib/dm/action-budget";
import { openCastOf } from "@/lib/dm/cast-rules";
import { transmutedType } from "@/lib/dm/mt-srd-metamagic-logic";
import { storeBudget } from "@/lib/dm/turn-budget";
import { textKey } from "@/lib/language/text-logic";

type CastMark = "bonus" | "overchannel";
const MARKS: CastMark[] = ["bonus", "overchannel"];
const keyOf = (mark: CastMark, spell: string) => `cast-${mark}|${textKey(spell)}`;

function turnOf(campaignId: string, casterId: string): { encounter: Encounter; budget: TurnBudget } | null {
  const encounter = getActiveEncounter(campaignId);
  const budget = encounter?.turnBudget ?? null;
  return encounter && budget && budgetApplies(budget, casterId, encounter.round) ? { encounter, budget } : null;
}

export function castMarked(campaignId: string, casterId: string, spell: string, mark: CastMark): boolean {
  return Boolean(turnOf(campaignId, casterId)?.budget.oncePerTurn.includes(keyOf(mark, spell)));
}

// Whether the attack about to be made is a later one of a casting so marked. A
// casting not begun yet is its own, whatever an earlier one of the same spell
// did this turn.
export function openCastMarked(campaignId: string, casterId: string, spell: string, mark: CastMark): boolean {
  return castMarked(campaignId, casterId, spell, mark) && openCastOf(turnOf(campaignId, casterId)?.budget ?? null, spell) !== null;
}

export function markCast(campaignId: string, casterId: string, spell: string, mark: CastMark) {
  const turn = turnOf(campaignId, casterId);
  if (turn && !turn.budget.oncePerTurn.includes(keyOf(mark, spell))) {
    storeBudget(turn.encounter, { ...turn.budget, oncePerTurn: [...turn.budget.oncePerTurn, keyOf(mark, spell)] });
  }
}

// The damage type an attack of this casting deals: the one the casting was given
// in place of the spell's own (Transmuted Spell), or is about to be.
export function castTypeNow(campaignId: string, sheet: { id: string; conditions: string[] }, cast: { spell: string; asked?: string; own?: string }): string | undefined {
  const open = openCastOf(turnOf(campaignId, sheet.id)?.budget ?? null, cast.spell);
  if (open) {
    return open.damageType ?? cast.own;
  }
  const given = transmutedType(sheet, cast);
  return given && "type" in given ? given.type : cast.own;
}

// The turn as a new casting of the spell begins on it.
export function withNewCast(budget: TurnBudget, spell: string): TurnBudget {
  const keys = MARKS.map((mark) => keyOf(mark, spell));
  return { ...budget, oncePerTurn: budget.oncePerTurn.filter((entry) => !keys.includes(entry)) };
}
