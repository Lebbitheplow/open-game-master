// The creatures fighting beside an attacker, by its side and not by its kind
// (issue 503, Phase 6). Martial Advantage and Pack Tactics ask for an ally of
// the attacker next to its target (SRD 5.1); a goblin's allies are the foes'
// side (its kin, and a companion who turned on the party), not a goblin the
// party dominates, and a dominated ogre's are the party.
//
// Database reads only: enemy-attack.ts, enemy-strike.ts and
// enemy-swing-odds.ts ask it for every swing of a stat block's routine.

import { isPetToken } from "@/lib/battlemap/pet-ref";
import { petOfRef, petStandsAble } from "@/lib/dm/pet-on-board";
import { getBattleMapForEncounter, getTokenByRef, listTokens } from "@/lib/db/battle-maps";
import { getEncounter } from "@/lib/db/encounters";
import { tilesBetween } from "@/lib/dm/attack-spatial";
import { tilesApart } from "@/lib/dm/board-reach";
import type { XY } from "@/lib/battlemap/sight-lines";
import type { CombatantKind } from "@/lib/dm/combat-sides-logic";
import { combatantDefeated, combatantsOf, sideOf } from "@/lib/dm/combatant";
import { incapacitatedBy } from "@/lib/dm/condition-logic";
import { catchesSurprised } from "@/lib/dm/first-strike";
import { martialAdvantageDice, surpriseAttackDice } from "@/lib/dm/monster-traits";

// Whether an ally of the attacker, up and able, stands within 5 feet of the
// target: any combatant of its side but itself and the target. `at`: the
// square the target is struck in when its token is no longer there (an
// opportunity attack lands where the walker left the reach, and the walk has
// moved the token on by then).
export function allyBeside(encounterId: string, attacker: { kind: CombatantKind; id: string }, targetRef: string, at?: XY): boolean {
  const encounter = getEncounter(encounterId);
  if (!encounter) {
    return false;
  }
  const map = at ? getBattleMapForEncounter(encounterId) : null;
  const walker = map ? getTokenByRef(map.id, targetRef) : null;
  const struckAt = walker && at ? { ...walker, x: at.x, y: at.y } : null;
  const apart = (allyId: string) => {
    const token = map && struckAt ? getTokenByRef(map.id, allyId) : null;
    return token && struckAt ? tilesApart(token, struckAt) : tilesBetween(encounterId, allyId, targetRef);
  };
  const mine = sideOf(encounter, attacker.kind, attacker.id);
  // A pet on the attacker's side, on a square of its own, is an ally beside
  // the target as anyone is: the rogue's owl on the far side of the bandit.
  const board = getBattleMapForEncounter(encounterId);
  const petBeside = (board ? listTokens(board.id) : []).some((token) => {
    const pet = token.refId !== attacker.id && isPetToken(token) ? petOfRef(token.refId)?.pet : null;
    return Boolean(pet && petStandsAble(pet) && sideOf(encounter, "sheet", token.refId) === mine && (apart(token.refId) ?? Infinity) <= 1);
  });
  return petBeside || combatantsOf(encounter.campaignId, encounter).some((ally) => {
    if (ally.id === attacker.id || ally.id === targetRef || ally.side !== mine || combatantDefeated(ally)) {
      return false;
    }
    const conditions = ally.kind === "enemy" ? ally.enemy.conditions : ally.sheet.conditions;
    return !incapacitatedBy(conditions) && (apart(ally.id) ?? Infinity) <= 1;
  });
}

// The dice a stat block's trait adds to a hit: Martial Advantage (a weapon
// hit on a creature within 5 feet of one of its allies that isn't
// incapacitated, once a turn) and Surprise Attack (a hit on a creature it
// surprised, in the first round). Whatever the target is.
export function hitTraitDice(
  encounter: Parameters<typeof catchesSurprised>[0] & { id: string },
  enemy: { id: string; stats: { traits?: string[] } },
  targetId: string,
  attack: { spellAttack?: boolean },
  martialSpent: boolean,
): { dice: string[]; martial: boolean } {
  const dice: string[] = [];
  let martial = false;
  const martialDice = martialAdvantageDice(enemy.stats);
  if (martialDice && !martialSpent && !attack.spellAttack && allyBeside(encounter.id, { kind: "enemy", id: enemy.id }, targetId)) {
    dice.push(martialDice);
    martial = true;
  }
  const surprise = surpriseAttackDice(enemy.stats);
  // The round a wholly surprised party lost is played after the order opened
  // on round 2 (first-strike.ts): the ambush of a whole party dealt none.
  if (surprise && catchesSurprised(encounter, enemy.id, targetId)) {
    dice.push(surprise);
  }
  return { dice, martial };
}
