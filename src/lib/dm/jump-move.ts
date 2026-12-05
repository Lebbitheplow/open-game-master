// A character's long jump on the board, called by the battle-map move route
// when the move asks for one (src/lib/srd/jump.ts has the rule): Strength
// and the run-up decide the distance, each foot costs a foot of movement,
// the squares under the jump are not walked, and a landing in difficult
// terrain takes a DC 10 Acrobatics check or the jumper lands prone. Leaving
// a reach by jumping still draws the opportunity attack. A jump die
// (Mirthful Leaps) is rolled only for a jump the reach alone falls short of,
// and only once the jump could be made at all: a die too small lands the
// jumper where it reaches, on the same line.

import type { Campaign } from "@/lib/db/campaigns";
import { getTokenByRef, listTokens, moveToken, type BattleMap } from "@/lib/db/battle-maps";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import type { Encounter } from "@/lib/db/encounters";
import { listEnemies } from "@/lib/db/encounters";
import { publishPersisted } from "@/lib/events";
import { footprintLookup, occupiedTiles } from "@/lib/battlemap/view";
import type { BattleToken, XY } from "@/lib/battlemap/types";
import { landingWithin, longJumpFeet, planLongJump } from "@/lib/srd/jump";
import { chebyshev } from "@/lib/battlemap/types";
import { rollOwnDice } from "@/lib/dm/character-roll";
import { jumpReach, windStepOn } from "@/lib/dm/jump-reach";
import { runUpTiles } from "@/lib/srd/feat-moves";
import { rollCharacterCheck } from "@/lib/dm/contest-roll";
import { checkSaid, ownDieParts, sheetTarget } from "@/lib/roll-parts";
import { releaseGrapplesOutOfReach } from "@/lib/dm/grapple";
import { publishBattleMapUpdate } from "@/lib/dm/map-tools";
import { resolveOpportunityAttacks, type OpportunityOutcome } from "@/lib/dm/opportunity";
import { zonesAfterMove } from "@/lib/dm/zone-triggers";
import type { CharacterSheet } from "@/lib/schemas/sheet";

export type JumpOutcome =
  | { error: string; status: number }
  // `lasting`: the leap rolled a check or let a grapple go, so it cannot be
  // taken back (src/lib/battlemap/move-undo.ts).
  // `highJumpDie`: the die a high jump adds feet from as well (Mirthful
  // Leaps: "each long or high jump"), when the jumper holds one.
  | { ok: true; jump: { feet: number; highJumpFeet: number; highJumpDie?: number; landed: string }; opportunity: OpportunityOutcome; zoneEffects: string[]; lasting: boolean };

export function jumpMove(input: {
  campaign: Campaign;
  encounter: Encounter;
  map: BattleMap;
  sheet: CharacterSheet;
  token: BattleToken;
  to: XY;
  budgetTiles: number;
  scene: boolean;
  disengaged: boolean;
}): JumpOutcome {
  const { campaign, encounter, map, sheet, token, to, scene } = input;
  if (sheet.conditions.some((entry) => entry.trim().toLowerCase() === "prone")) {
    return { error: `${sheet.name} is prone and cannot jump from the ground; they stand up first (half their speed).`, status: 409 };
  }
  const enemiesById = new Map(listEnemies(encounter.id).map((enemy) => [enemy.id, enemy]));
  const occupied = occupiedTiles(map, listTokens(map.id), token, footprintLookup(enemiesById));
  // A 10-foot run on foot this turn is the running start; out of a fight
  // there is all the room in the world to take one.
  const runningStart = scene || token.movedThisRound >= runUpTiles(sheet);
  // Strength, the features and the spells that change a jump, and Step of
  // the Wind's doubling for the turn: the reach the board view shows, from
  // the same helper (jump-reach.ts).
  const reach = jumpReach(sheet, runningStart, !scene && windStepOn(encounter, sheet.id));
  const planTo = (target: XY, dieFeet: number) =>
    planLongJump({
      terrain: map.terrain,
      width: map.width,
      height: map.height,
      occupied,
      from: token,
      to: target,
      strength: reach.strength,
      extraFeet: reach.extraFeet,
      dieFeet,
      runningStart,
      budgetTiles: input.budgetTiles,
      name: sheet.name,
    });
  const bare = longJumpFeet(reach.strength, runningStart) + reach.extraFeet;
  const wanted = chebyshev(token.x, token.y, to.x, to.y) * 5;
  let plan = planTo(to, 0);
  let landing = to;
  let leapNote: string | null = null;
  // The die this leap rolled, which its high jump gets too.
  let leapRolled = 0;
  if (!plan.ok && reach.leapDie && wanted > bare) {
    // Possible at all with the die at its best: then it is rolled.
    const best = planTo(to, reach.leapDie);
    if (!best.ok) {
      return { error: best.error, status: 400 };
    }
    const rolled = Math.max(0, rollOwnDice(campaign, sheet, ownDieParts("Mirthful Leaps", sheetTarget(sheet)), `1d${reach.leapDie}`).total);
    leapRolled = rolled;
    const covers = bare + rolled;
    if (covers < wanted) {
      const short = landingWithin(token, to, covers);
      if (!short) {
        return { error: `Mirthful Leaps rolled ${rolled}: ${sheet.name}'s jump covers ${covers} feet, not a whole square. They stay where they are.`, status: 400 };
      }
      landing = short;
    }
    plan = planTo(landing, rolled);
    leapNote = `Mirthful Leaps: +${rolled} feet${landing !== to ? `, so the jump comes down ${covers} feet on` : ""}`;
  }
  if (!plan.ok) {
    return { error: plan.error, status: 400 };
  }
  const from = { x: token.x, y: token.y };
  moveToken(token.id, landing.x, landing.y, scene ? 0 : token.movedThisRound + plan.cost);
  const letGo = releaseGrapplesOutOfReach(campaign);
  let landed = "on their feet";
  if (plan.landsInDifficult) {
    const check = rollCharacterCheck(campaign, sheet, { skill: "acrobatics" }, checkSaid("land_jump", { dc: 10, named: true }));
    if (check.autoFailed || check.total < 10) {
      const fresh = getSheetById(sheet.id) ?? sheet;
      const updated = patchSheet(sheet.id, { conditions: [...fresh.conditions, "prone"] });
      if (updated) {
        publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
      }
      landed = `prone (Acrobatics ${check.total} against DC 10 in difficult terrain)`;
    } else {
      landed = `on their feet (Acrobatics ${check.total} against DC 10)`;
    }
  }
  publishBattleMapUpdate(campaign.id);
  const opportunity = scene
    ? { notes: [], downed: false }
    : resolveOpportunityAttacks(campaign, sheet.id, from, landing, input.disengaged, plan.path);
  const zoneEffects = scene || opportunity.downedAt ? [] : zonesAfterMove(campaign, encounter.id, { kind: "pc", refId: sheet.id }, from, [landing]);
  if (opportunity.downedAt) {
    const moved = getTokenByRef(map.id, sheet.id);
    moveToken(token.id, opportunity.downedAt.x, opportunity.downedAt.y, moved?.movedThisRound ?? token.movedThisRound);
    publishBattleMapUpdate(campaign.id);
  }
  return {
    ok: true,
    // Mirthful Leaps adds its d8 to "each long or high jump": the high jump
    // this leap reports carries the die it rolled, and the die is named for
    // a high jump made apart from it.
    jump: { feet: plan.feet, highJumpFeet: reach.highFeet + leapRolled, ...(reach.leapDie ? { highJumpDie: reach.leapDie } : {}), landed: leapNote ? `${landed} (${leapNote})` : landed },
    opportunity,
    zoneEffects,
    lasting: plan.landsInDifficult || letGo.length > 0 || leapNote !== null,
  };
}
