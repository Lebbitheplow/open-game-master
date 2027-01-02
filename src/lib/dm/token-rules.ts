import { copyNamed } from "@/lib/dm/encounter-logic";
import { opportunityThreats } from "@/lib/dm/opportunity-warning";
import { firstAsk, provokingMoveRefusal } from "@/lib/dm/provoking-move-logic";
import { readiedReleaseFor } from "@/lib/dm/readied-release";
import { noteRun } from "@/lib/dm/mt-fb-charge";
import { endShadowInvisibility } from "@/lib/dm/one-with-shadows";
import { cloakIntoLight } from "@/lib/dm/mt-mr-spends";
import { allyRowIds, tokenSides } from "@/lib/dm/combatant";
import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import type { Encounter } from "@/lib/db/encounters";
import { getActiveEncounter, getEncounter, getEnemy, listEnemies } from "@/lib/db/encounters";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { getTokenByRef, listTokens, moveToken, type BattleMap } from "@/lib/db/battle-maps";
import { publishEphemeral, publishPersisted } from "@/lib/events";
import { spellFactsFor } from "@/lib/content";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { withZoneSteps } from "@/lib/dm/zone-rules";
import { zonesAfterMove } from "@/lib/dm/zone-triggers";
import { findPath, speedToTiles, walkPathWithBudget } from "@/lib/battlemap/movement";
import { footprintLookup, occupiedTiles, pcMoveBudget } from "@/lib/battlemap/view";
import { tileIndex, type BattleToken } from "@/lib/battlemap/types";
import { pcMoveTraits } from "@/lib/battlemap/passage";
import { describeDistances } from "@/lib/battlemap/serialize";
import { tokenFootprint } from "@/lib/dm/board-reach";
import { standUpTiles } from "@/lib/srd/authored-effects-more";
import { budgetApplies, dashCount } from "@/lib/dm/action-budget";
import { crossesAnyGround, noteStraightRun } from "@/lib/dm/ar-wbf-feat-turn";
import { canAct } from "@/lib/dm/can-act";
import { heldTurnRefusal } from "@/lib/dm/held-turn";
import { independentMountOf } from "@/lib/dm/mount-link";
import { removeConditions, type ConditionMeta } from "@/lib/dm/condition-logic";
import { awayFromFear, fearSourcesAt } from "@/lib/dm/enemy-approach";
import { abilityNames } from "@/lib/dm/monster-abilities";
import { applyDmMutation } from "@/lib/dm/mutations";
import { characterDrag, dragLandings, draggedWords, setDownDragged } from "@/lib/dm/drag-move";
import { walkCostFactor } from "@/lib/dm/drag";
import { releaseGrapplesOutOfReach } from "@/lib/dm/grapple";
import { resolveOpportunityAttacks } from "@/lib/dm/opportunity";
import { resolveSheetRef, unknownSheetRef } from "@/lib/dm/rolls";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { toolError, type ToolError, type ToolResult } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import { takeFeatureTeleport } from "@/lib/dm/feature-teleport";
import { unaskedPiece } from "@/lib/dm/willing-move";
import { unknownEnemyRef } from "@/lib/dm/enemy-damage";
import { duelRefusal } from "@/lib/dm/compelled-duel";
import { afterMoveLeashes } from "@/lib/dm/condition-leash";
import { swallowWalk } from "@/lib/dm/swallow";

// The rules behind two board moves the model can make: a teleport, which
// the AI makes only through the spell or ability that does it (cast and
// paid for) or a hazard, and a character's walk on their own turn (an AI
// companion's, or the move a player just declared), which costs their speed
// and draws opportunity attacks exactly as a player's walk from the board
// does. Split from map-tools.ts, which calls both.

type XY = { x: number; y: number };

// How far the teleport spells carry, for a spell whose range line reads
// "Self" and whose distance is in its text.
const TELEPORT_FEET: Record<string, number> = {
  "misty step": 30,
  "thunder step": 90,
  "dimension door": 500,
  "far step": 60,
  "blink": 10,
};

// What a walk that ran out of speed is told when the hero still has the
// action a Dash takes: a player who said "I take the Dash action and run at
// it" was walked 30 of the 55 feet with move_token alone, the Dash never
// taken, and told as standing beside a foe 25 feet off (live table of
// 2026-12-12). Only on their own turn's walk, with the action unspent.
function dashHint(encounter: Encounter, sheet: CharacterSheet, readied: boolean): string {
  if (readied) {
    return "";
  }
  const budget = encounter.turnBudget;
  const fresh = !budgetApplies(budget, sheet.id, encounter.round);
  if (!fresh && (budget.actionUsed || budget.attacksMade > 0 || dashCount(budget) > 0)) {
    return "";
  }
  return ` Their action is unspent: if their player declared a Dash, call take_action with action "dash" and toward (who or where they run to), which adds their speed again and walks the rest.`;
}

export function teleportRangeFeet(spell: string): number | null {
  const key = textKey(spell);
  if (TELEPORT_FEET[key]) {
    return TELEPORT_FEET[key];
  }
  const facts = spellFactsFor(spell);
  return facts?.range.kind === "feet" ? facts.range.feet : null;
}

export type TeleportArgs = {
  spell?: string;
  enemyAbility?: string;
  casterCharacterId?: string;
  casterEnemyId?: string;
  cause?: "hazard";
  reason?: string;
};

// Whether the AI may make this teleport, and what it costs. A character's
// spell is cast through the one guard (the slot, the casting time); an
// enemy's must be on its block; a hazard moves whoever it moves. Returns
// the refusal, or null once the cost is paid. The DM's own hand is not
// asked (the caller skips this for a person at the console).
export function payForTeleport(
  campaign: Campaign,
  turn: DmTurn,
  encounter: Encounter | null,
  token: BattleToken,
  args: TeleportArgs,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): ToolError | null {
  if (args.cause === "hazard") {
    return null;
  }
  const spell = (args.spell ?? "").trim();
  const ability = (args.enemyAbility ?? "").trim();
  if (ability && !args.casterEnemyId) {
    return { error: "enemyAbility is an enemy's own ability: send it with casterEnemyId. A character's teleport is spell with casterCharacterId.", retry: true };
  }
  if (!spell && !ability) {
    return { error: "A teleport is a spell or an ability: pass spell with casterCharacterId (a character's, cast and paid for), casterEnemyId with enemyAbility or spell (one on the enemy's block), or cause 'hazard' for a trap door or a portal. Walking is move_token or the player's own board.", retry: true };
  }
  if (args.casterCharacterId && spell) {
    const caster = resolveSheetRef(args.casterCharacterId, sheets, sheetsById);
    if (!caster) {
      return unknownSheetRef("casterCharacterId", args.casterCharacterId, sheets);
    }
    // A class feature's spend paid for it already (src/lib/dm/feature-teleport.ts).
    if (takeFeatureTeleport(caster.id, spell, token.refId, unaskedPiece(token))) {
      return null;
    }
    const facts = spellFactsFor(spell);
    if (facts?.range.kind === "self" && token.refId !== caster.id) {
      return { error: `${spell} moves only its caster, ${caster.name}.`, retry: true };
    }
    const cast = applyDmMutation(
      campaign,
      turn.id,
      "use_spell_slot",
      JSON.stringify({ characterId: caster.id, spell, via: "buff", reason: (args.reason ?? "").slice(0, 200) }),
      sheets,
      sheetsById,
    ).result;
    return typeof cast.error === "string" ? toolError(cast) : null;
  }
  if (args.casterEnemyId && encounter) {
    const ref = textKey(args.casterEnemyId);
    const enemy = listEnemies(encounter.id).find(
      (entry) => entry.id === args.casterEnemyId || copyNamed(entry.displayName, ref),
    );
    if (!enemy) {
      return unknownEnemyRef(encounter.id, "casterEnemyId", args.casterEnemyId);
    }
    if (enemy.status !== "alive") {
      return { error: `${enemy.displayName} is ${enemy.status} and casts nothing.`, retry: true };
    }
    const named = ability || spell;
    const key = textKey(named);
    const listed =
      (enemy.stats.spells ?? []).some((name) => textKey(name) === key) ||
      abilityNames(enemy.stats).some((name) => textKey(name) === key) ||
      (enemy.stats.traits ?? []).some((line) => textKey(line).startsWith(key));
    // Its Misty Step moved a hero, or another creature, as an ally's never
    // could: the caster's own token alone, as for a character above.
    if (listed && token.refId !== enemy.id && spellFactsFor(named, spellAuthorsFor(campaign))?.range.kind === "self") {
      return { error: `${named} moves only its caster, ${enemy.displayName}.`, retry: true };
    }
    return listed ? null : { error: `${enemy.displayName} has no ${named} on its stat block, so it cannot teleport. It may move with move_token or take another action.`, retry: true };
  }
  return { error: `${spell} needs its caster: casterCharacterId for a character, casterEnemyId for an enemy.`, retry: true };
}

// Everyone else's distance from a square, friends under "Allies" as GAME STATE
// lists them: left out here, the party's own guide stood under "Enemies",
// ADJACENT, in the result of every step (arc run 2027-01-01, A16).
function rangesOf(tokens: BattleToken[], mover: BattleToken, at: XY): string {
  const row = tokens.flatMap((token) => (token.kind === "enemy" ? [getEnemy(token.refId)] : [])).find(Boolean);
  const encounter = row ? getEncounter(row.encounterId) : null;
  const allies = encounter ? allyRowIds(encounter, listEnemies(encounter.id)) : undefined;
  return describeDistances({ ...at, footprint: tokenFootprint(mover) }, tokens.filter((other) => other.id !== mover.id), tokenFootprint, allies);
}

// Fresh ranges from where a mover landed to everyone else on the board, so
// the model narrates the new distances instead of remembering the pre-move
// map.
export function distancesFrom(tokens: BattleToken[], mover: BattleToken, at: XY): { distancesNow?: string } {
  const distances = rangesOf(tokens, mover, at);
  return distances ? { distancesNow: distances } : {};
}

// Where a refused walk leaves the mover and its ranges from there, appended
// to the refusal, so the reply reads the board's distances whether the walk
// happened or not.
export function stillAt(tokens: BattleToken[], mover: BattleToken): string {
  const distances = rangesOf(tokens, mover, mover);
  return ` Still at (${mover.x},${mover.y})${distances ? `: ${distances}` : "."}`;
}

// A character walking on their own turn, an AI companion or a player's typed
// move (map-tools.ts), as the board's move route walks them: their speed this
// turn (conditions, exhaustion, Dash), standing from prone for half of it,
// through allies' spaces, never closer to what they fear, dragging the
// creature they grapple when asked, letting go of it otherwise, and the
// opportunity attacks of every enemy they walk away from. Returns the
// move_token result.
// A rider on an independent mount walks nowhere of their own: the mount
// "moves and acts as it wishes" on its own turn, which the GM plays, and
// that walk carries them (SRD 5.1, Controlling a Mount; issue 1036, rulings
// 2 and 3). Their own turn keeps their action, and getting down. Null for
// anyone else, and in a scene, which has no turns to move on.
export function carriedRefusal(campaignId: string, encounter: Pick<Encounter, "kind">, sheet: Pick<CharacterSheet, "id" | "name">): string | null {
  const mount = encounter.kind === "scene" ? null : independentMountOf(campaignId, sheet.id);
  return mount
    ? `${sheet.name} rides ${mount.name}, an independent mount: it moves on its own turn, as the GM plays it, and carries ${sheet.name} with it. On their own turn ${sheet.name} acts, or gets down (dismount), and does not move the pair.`
    : null;
}

export function walkCharacter(
  campaign: Campaign,
  encounter: Encounter,
  map: BattleMap,
  sheet: CharacterSheet,
  token: BattleToken,
  destination: XY,
  // whole: a walk the movement cannot finish is refused, nothing moved
  // (pc_attack's approach walks only when the swing can follow). dryRun:
  // the same walk worked out and nothing moved, to ask whether it can be
  // made (companion-approach.ts companionShot). careful: at half speed, so
  // caltrops and ball bearings ask no save.
  // askFirst: the GM's own move for a player's hero, by the id of its turn:
  // a walk that would draw an opportunity attack is refused once, with who
  // strikes, and made when sent again (provoking-move-logic.ts).
  options: { drag?: boolean; whole?: boolean; dryRun?: boolean; careful?: boolean; askFirst?: string } = {},
): ToolResult {
  // Off their turn, the move they readied (SRD 5.1, Ready): their reaction,
  // up to their full speed, their own turn's movement untouched.
  const readied = readiedReleaseFor(sheet, encounter, "move");
  if (readied && "error" in readied) {
    return toolError(readied);
  }
  if (!readied) {
    const allowed = canAct({ sheet, encounter, kind: "move" });
    if (!allowed.ok) {
      return toolError(allowed);
    }
    const heldOff = heldTurnRefusal(encounter, sheet);
    if (heldOff) {
      return heldOff;
    }
  }
  const carriedOn = carriedRefusal(campaign.id, encounter, sheet);
  if (carriedOn) {
    return { error: carriedOn, refused: "rules" };
  }
  if (destination.x < 0 || destination.y < 0 || destination.x >= map.width || destination.y >= map.height) {
    return { error: `(${destination.x},${destination.y}) is outside the ${map.width}x${map.height} map.`, retry: true };
  }
  // Swallowed: no walk inside a living creature, and out of a dead one the
  // walk is the climb out of its corpse (src/lib/dm/swallow.ts).
  const inside = options.dryRun ? null : swallowWalk(campaign, encounter, map, sheet, token);
  if (inside) {
    return inside;
  }
  const budget = pcMoveBudget(campaign.id, encounter, map, sheet, token);
  const speed = budget.speed;
  const fullTiles = readied ? speedToTiles(speed) : budget.fullTiles;
  if (speed <= 0 || fullTiles <= 0) {
    return { error: `${sheet.name} has no movement left this turn.${stillAt(listTokens(map.id), token)}`, refused: "rules" };
  }
  // Prone: standing costs half the speed; without that much left it cannot
  // stand, and this walk does not crawl.
  const prone = sheet.conditions.find((entry) => entry.toLowerCase() === "prone");
  const standCost = prone ? standUpTiles(sheet, speedToTiles(speed)) : 0;
  if (prone && standCost > fullTiles) {
    return { error: `${sheet.name} is prone and has too little movement left to stand.${stillAt(listTokens(map.id), token)}`, refused: "rules" };
  }
  // A walk to the square they stand on is a prone character getting up.
  const here = destination.x === token.x && destination.y === token.y;
  if (here && !prone) {
    return { error: `${sheet.name} already stands at (${token.x},${token.y}).`, retry: true };
  }
  const enemiesById = new Map(listEnemies(encounter.id).map((enemy) => [enemy.id, enemy]));
  const tokens = listTokens(map.id);
  const footprintOf = footprintLookup(enemiesById);
  const occupied = occupiedTiles(map, tokens, token, footprintOf);
  if (occupied.has(tileIndex(map.width, destination.x, destination.y))) {
    return { error: `(${destination.x},${destination.y}) is occupied by another combatant.`, retry: true };
  }
  // Dragging the creature they grapple doubles every square unless it is two
  // sizes smaller (drag-move.ts), as on the board.
  const drag = options.drag ? characterDrag(sheet, [...enemiesById.values()], tokens) : null;
  if (drag && "error" in drag) {
    return toolError(drag);
  }
  // Walking carefully halves the speed as a drag does (drag.ts).
  const factor = walkCostFactor(drag?.factor ?? 1, Boolean(options.careful));
  // The board's own walking traits: allies' spaces, a swimming or climbing
  // speed, Halfling Nimbleness, and the spell areas underfoot.
  const traits = withZoneSteps(
    pcMoveTraits({
      width: map.width,
      theme: map.theme, drawnTerrain: map.drawnTerrain,
      tokens,
      mover: token,
      sheet,
      footprintOf,
      enemySize: (refId) => enemiesById.get(refId)?.stats.size,
      sideOf: tokenSides(getActiveEncounter(campaign.id)),
      anyGround: crossesAnyGround(encounter, sheet),
    }),
    map,
    "pc",
    sheet.id,
  );
  // A rider walks as the mount's space walks (issue 1055).
  const riding = tokenFootprint(token);
  const path = here ? [] : findPath(map.terrain, map.width, map.height, occupied, token, destination, riding, token.movement === "fly", traits);
  if (!path) {
    return { error: `No path to (${destination.x},${destination.y}); walls block the way.`, retry: true };
  }
  const fear = fearSourcesAt(map.id, sheet.conditions, sheet.conditionMeta as Record<string, ConditionMeta>);
  const steps = awayFromFear(token, path, fear);
  const walk = here
    ? { at: { x: token.x, y: token.y }, spent: 0, reachedEnd: true }
    : walkPathWithBudget(map.terrain, map.width, steps, Math.floor((fullTiles - standCost) / factor), traits, token, riding > 1 ? { height: map.height, occupied, footprint: riding } : undefined);
  if (!walk.at) {
    const why = fear.length ? `${sheet.name} is frightened and cannot move closer to what it fears.` : `${sheet.name} has no movement left for that.`;
    return { error: `${why}${stillAt(listTokens(map.id), token)}`, refused: "rules" };
  }
  if (options.whole && !walk.reachedEnd) {
    return { error: `${sheet.name} cannot reach (${destination.x},${destination.y}) with the movement left this turn.`, refused: "rules" };
  }
  if (options.dryRun) {
    return { ok: true, name: sheet.name, at: `(${walk.at.x},${walk.at.y})` };
  }
  const origin = { x: token.x, y: token.y };
  const walkedSquares = steps.slice(0, steps.findIndex((step) => step.x === walk.at?.x && step.y === walk.at?.y) + 1);
  if (options.askFirst && !readied && !(budgetApplies(encounter.turnBudget, sheet.id, encounter.round) && encounter.turnBudget?.disengaged)) {
    const threats = opportunityThreats(campaign, sheet.id, origin, walkedSquares, new Set((drag?.held ?? []).map((held) => held.refId)));
    if (threats.length && firstAsk(options.askFirst, sheet.id, destination)) {
      return { error: provokingMoveRefusal(sheet.name, threats, destination), refused: "rules", provokes: threats.map((threat) => threat.name) };
    }
  }
  const carried = drag
    ? dragLandings({ map, tokens, mover: token, landing: walk.at, walked: [origin, ...walkedSquares], held: drag.held, footprintOf })
    : [];
  if (!carried) {
    return { error: `There is no room beside (${walk.at.x},${walk.at.y}) to set down the creature ${sheet.name} drags. Choose another square.`, retry: true };
  }
  // A character fighting on the other side, held in a duel by one of the
  // party, saves to walk away from them (compelled-duel.ts).
  const dueled = here ? null : duelRefusal(campaign, map.id, sheet.id, token, walk.at);
  if (dueled) {
    return dueled;
  }
  const spent = walk.spent * factor + standCost;
  moveToken(token.id, walk.at.x, walk.at.y, token.movedThisRound + (readied ? 0 : spent),
    token.movement === "walk" ? [origin, ...walkedSquares] : undefined);
  // The run a charge is measured from begins where they stood (mt-fb-charge.ts).
  if (!readied) {
    noteRun(campaign.id, sheet, origin);
  }
  // A Charger's straight run is read off the walk (ar-wbf-feat-turn.ts).
  noteStraightRun(encounter, sheet, origin, walkedSquares);
  // Moving ends One with Shadows' invisibility (one-with-shadows.ts).
  endShadowInvisibility(campaign.id, sheet.id, "moves");
  cloakIntoLight(campaign.id, sheet.id);
  // An enemy rider leaves the saddle, and its mount stays (drag-move.ts).
  const setDown = setDownDragged(campaign, map, carried, sheet.name);
  // Walking away from a grapple ends it (grapple.ts), and away from a
  // creature it leashes ends the leash (condition-leash.ts); the board shows
  // the walk at once rather than at the end of the DM turn.
  releaseGrapplesOutOfReach(campaign);
  afterMoveLeashes(campaign);
  publishEphemeral(campaign.id, "battle_map_updated", {});
  if (prone) {
    // Read again: the walk may have written on the sheet (the duel's save).
    const current = getSheetById(sheet.id) ?? sheet;
    const stood = removeConditions(current.conditions, current.conditionMeta, [prone]);
    const updated = patchSheet(sheet.id, { conditions: stood.conditions, conditionMeta: stood.meta });
    if (updated) {
      publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
    }
  }
  const walked = walkedSquares;
  const disengaged = budgetApplies(encounter.turnBudget, sheet.id, encounter.round)
    ? Boolean(encounter.turnBudget?.disengaged)
    : false;
  const opportunity = resolveOpportunityAttacks(campaign, sheet.id, origin, walk.at, disengaged, walked);
  if (opportunity.downedAt) {
    moveToken(token.id, opportunity.downedAt.x, opportunity.downedAt.y, token.movedThisRound + (readied ? 0 : spent));
    publishEphemeral(campaign.id, "battle_map_updated", {});
  }
  const landed = opportunity.downedAt ?? walk.at;
  // The walk was made, so the readied move is released, struck down or not.
  const released = readied ? readied.release() : {};
  const zoneEffects = opportunity.downedAt ? [] : zonesAfterMove(campaign, encounter.id, { kind: "pc", refId: sheet.id }, origin, walked, { careful: options.careful });
  // A web, a trap or a floor that opened may have ended the walk short, with
  // the squares never walked given back (zone-triggers.ts, moving-parts.ts).
  const now = getTokenByRef(map.id, sheet.id);
  const stands = now ?? landed;
  const paid = now && !readied ? Math.max(0, now.movedThisRound - token.movedThisRound) : spent;
  return {
    ok: true,
    name: token.name,
    at: `(${stands.x},${stands.y})`,
    movementSpent: `${paid * 5} ft`,
    movementLeft: readied ? "their own turn's movement, untouched by the readied move" : `${(fullTiles - paid) * 5} ft`,
    ...released,
    ...distancesFrom(listTokens(map.id), token, stands),
    ...(prone ? { stood: `stood up for ${standCost * 5} ft of movement` } : {}),
    ...(setDown.length ? { dragged: draggedWords(setDown) } : {}),
    ...(opportunity.notes.length
      ? {
          opportunityAttacks: opportunity.notes,
          opportunityNote: "The server already rolled and applied these; narrate them.",
        }
      : {}),
    ...(walk.reachedEnd ? {} : { note: `Speed limited the move: ${sheet.name} stopped at (${walk.at.x},${walk.at.y}).${dashHint(encounter, sheet, Boolean(readied))}` }),
    ...(zoneEffects.length ? { zoneEffects } : {}),
    ...(getSheetById(sheet.id)?.currentHp === 0 ? { dropped: `${sheet.name} falls on the way.` } : {}),
  };
}
