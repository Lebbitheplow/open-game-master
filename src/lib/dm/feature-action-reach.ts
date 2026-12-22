// Who a workshop feature's reaction reaches beyond the one creature its
// trigger names (src/lib/dm/feature-action-reaction.ts): an area laid where
// the trigger happened, or several creatures from one use. use_reaction
// names one creature at most, and its fields are paid on every turn of a
// small model's prompt, so the engine reads the rest off the board, as
// the action's author set it: the area on its user or on the creature it
// answers, the further creatures nearest first within the action's range.
//
// Must not be imported by mutations.ts (feature-action-reaction.ts is
// reached from reaction-tools.ts, which mutations.ts imports).
import { getBattleMapForEncounter, getTokenByRef } from "@/lib/db/battle-maps";
import type { BattleToken } from "@/lib/battlemap/types";
import { listEnemies, type Encounter } from "@/lib/db/encounters";
import { tilesApart } from "@/lib/dm/board-reach";
import { hostileTo } from "@/lib/dm/combatant";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { FeatureAction } from "@/lib/srd/feature-actions";

function spotOf(encounterId: string, ref: string): BattleToken | null {
  const map = getBattleMapForEncounter(encounterId);
  return map ? getTokenByRef(map.id, ref) : null;
}

const rangeFeetOf = (action: FeatureAction): number => (action.range.kind === "feet" ? action.range.feet : 5);

// Where an area reaction is laid, in aoe_damage's own placement words
// (zone-args.ts): around its user for an emanation of Self range (nothing
// to say), toward the creature it answers for a cone or a line from its
// user, centred on that creature for an area at a range.
export function reactionPlacement(encounterId: string, action: FeatureAction, foe: string | null): Record<string, number> | { error: string } {
  if (action.target.kind !== "area") return {};
  const spot = foe ? spotOf(encounterId, foe) : null;
  if (action.range.kind === "self") {
    const aimed = action.target.shape === "cone" || action.target.shape === "line";
    if (!aimed) return {};
    return spot ? { towardX: spot.x, towardY: spot.y } : { error: `${action.name}'s ${action.target.shape} points at the creature it answers, and none stands on the board.` };
  }
  return spot ? { atX: spot.x, atY: spot.y } : { error: `${action.name} is laid on the creature it answers, and none stands on the board.` };
}

// The further foes a several-creature reaction takes, nearest first, within
// its range of its user: the creature it answers is the first, chosen by
// its trigger.
export function furtherFoes(encounter: Encounter, sheet: CharacterSheet, action: FeatureAction, first: string): string[] {
  const extra = action.target.kind === "creature" ? action.target.count - 1 : 0;
  if (extra < 1) return [];
  const me = spotOf(encounter.id, sheet.id);
  if (!me) return [];
  const reach = Math.floor(rangeFeetOf(action) / 5);
  return listEnemies(encounter.id)
    .filter((enemy) => enemy.id !== first && enemy.status === "alive" && hostileTo(encounter, { kind: "sheet", id: sheet.id }, { kind: "enemy", id: enemy.id }))
    .map((enemy) => ({ id: enemy.id, spot: spotOf(encounter.id, enemy.id) }))
    .filter((entry): entry is { id: string; spot: BattleToken } => entry.spot !== null && tilesApart(me, entry.spot) <= reach)
    .sort((a, b) => tilesApart(me, a.spot) - tilesApart(me, b.spot))
    .slice(0, extra)
    .map((entry) => entry.id);
}

// The allies a several-creature or area reaction that heals or helps takes:
// the one first named, then the user's other allies standing up, nearest
// first, within its range (several creatures) or its area (laid on its user
// or on the one first named), up to its count.
export function furtherAllies(encounter: Encounter, sheet: CharacterSheet, sheets: CharacterSheet[], action: FeatureAction, first: string): string[] {
  const area = action.target.kind === "area" ? action.target : null;
  const extra = area ? Number.POSITIVE_INFINITY : action.target.kind === "creature" ? action.target.count - 1 : 0;
  if (extra < 1) return [];
  const center = spotOf(encounter.id, area && action.range.kind !== "self" ? first : sheet.id);
  if (!center) return [];
  const reach = Math.floor((area ? area.feet : rangeFeetOf(action)) / 5);
  return sheets
    .filter((other) => other.id !== first && other.currentHp > 0 && !hostileTo(encounter, { kind: "sheet", id: sheet.id }, { kind: "sheet", id: other.id }))
    .map((other) => ({ id: other.id, spot: spotOf(encounter.id, other.id) }))
    .filter((entry): entry is { id: string; spot: BattleToken } => entry.spot !== null && tilesApart(center, entry.spot) <= reach)
    .sort((a, b) => tilesApart(center, a.spot) - tilesApart(center, b.spot))
    .slice(0, extra)
    .map((entry) => entry.id);
}
