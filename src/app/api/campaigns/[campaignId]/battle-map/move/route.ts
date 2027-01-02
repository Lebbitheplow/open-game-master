import { requestT } from "@/lib/request-locale";
import { engineLine } from "@/lib/i18n/engine-lines";
import { readiedReleaseFor } from "@/lib/dm/readied-release";
import { noteRun } from "@/lib/dm/mt-fb-charge";
import { endShadowInvisibility } from "@/lib/dm/one-with-shadows";
import { cloakIntoLight } from "@/lib/dm/mt-mr-spends";
import { tokenSides } from "@/lib/dm/combatant";
import { z } from "zod";
import { actingSheetFor, lentRefusal } from "@/lib/character-seat";
import { capsFor, isErrorResponse, requireMember } from "@/lib/campaign-api";
import { getFloor } from "@/lib/db/campaigns";
import { getActiveBoard, listEnemies } from "@/lib/db/encounters";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import {
  getBattleMapForEncounter,
  addFound,
  getTokenByRef,
  listTokens,
  moveToken,
} from "@/lib/db/battle-maps";
import { buildPlayerMapView, footprintLookup, occupiedTiles, pcMoveBudget, type PlayerMapView } from "@/lib/battlemap/view";
import { tokenFootprint } from "@/lib/dm/board-reach";
import { boardState, forgetMoves, keepMove, revealedSince, sightOf, stepFeet, type MoveStep } from "@/lib/battlemap/move-undo";
import { findPath, reachableTiles, speedToTiles, walkPathWithBudget } from "@/lib/battlemap/movement";
import { hasUnseen, knownTerrain, walkTrueGround } from "@/lib/battlemap/unseen";
import { settleDrops } from "@/lib/dm/drops";
import { pcMoveTraits } from "@/lib/battlemap/passage";
import { crawlingTraits, tileIndex, withBrink } from "@/lib/battlemap/types";
import { publishBattleMapUpdate } from "@/lib/dm/map-tools";
import { carriedRefusal } from "@/lib/dm/token-rules";
import { publishFx } from "@/lib/dm/fx";
import { planDoorFx } from "@/lib/battlemap/fx-plan";
import { getCampaignById } from "@/lib/db/campaigns";
import { budgetApplies } from "@/lib/dm/action-budget";
import { aggressiveRefusal } from "@/lib/dm/mt-species-board";
import { crossesAnyGround, noteStraightRun } from "@/lib/dm/ar-wbf-feat-turn";
import { resolveOpportunityAttacks } from "@/lib/dm/opportunity";
import { landWaits } from "@/lib/dm/retort-wait";
import { riskyOrderGate } from "@/lib/dm/party-conduct";
import { canAct } from "@/lib/dm/can-act";
import { dominatedRefusal } from "@/lib/dm/companion-command";
import { removeConditions, type ConditionMeta } from "@/lib/dm/condition-logic";
import { awayFromFear, fearSourcesAt } from "@/lib/dm/enemy-approach";
import { publishPersisted } from "@/lib/events";
import { releaseGrapplesOutOfReach } from "@/lib/dm/grapple";
import { duelRefusal } from "@/lib/dm/compelled-duel";
import { afterMoveLeashes } from "@/lib/dm/condition-leash";
import { withZoneSteps } from "@/lib/dm/zone-rules";
import { zonesAfterMove } from "@/lib/dm/zone-triggers";
import { isSetTrap } from "@/lib/dm/set-traps";
import { standUpTiles } from "@/lib/srd/authored-effects-more";
import { dragCostFactor, grappledBy, walkCostFactor } from "@/lib/dm/drag";
import { dragLandings, setDownDragged } from "@/lib/dm/drag-move";
import { jumpMove } from "@/lib/dm/jump-move";
import { jumpLine } from "@/lib/srd/jump";
import { sheetSize } from "@/lib/srd";
import { proneCharge } from "@/lib/battlemap/board-move";
import { refuseDuringBreak } from "@/lib/dm/table-break";
import { swallowWalk } from "@/lib/dm/swallow";
import { beginHeldTurnOf, enemiesAhead, heldTurnLine } from "@/lib/dm/held-turn";
import { heldMoveLine } from "@/lib/dm/turn-hold";
import { turnAllSpent } from "@/lib/dm/turn-spent";
import { settleBoard } from "@/lib/dm/board-settle";
import { movePet } from "@/lib/dm/pet-walk";
import { petRefParts } from "@/lib/battlemap/pet-ref";
import { endOwnTurn } from "@/lib/dm/encounter-tools";
import { requestDmTurn } from "@/lib/dm/loop";

export const runtime = "nodejs";

// A locked door standing next to the mover or the destination is what
// stopped a move that otherwise looked open.
function lockedDoorNear(
  map: { doors: Record<string, string>; drawnTerrain: string; width: number },
  from: { x: number; y: number },
  to: { x: number; y: number },
): { x: number; y: number } | null {
  for (const [key, state] of Object.entries(map.doors)) {
    if (state !== "locked") {
      continue;
    }
    const [dx, dy] = key.split(",").map(Number);
    const nearFrom = Math.max(Math.abs(dx - from.x), Math.abs(dy - from.y)) <= 1;
    const nearTo = Math.max(Math.abs(dx - to.x), Math.abs(dy - to.y)) <= 1;
    if (nearFrom || nearTo) {
      return { x: dx, y: dy };
    }
  }
  return null;
}
export const dynamic = "force-dynamic";

const moveSchema = z.object({
  x: z.number().int().min(0),
  y: z.number().int().min(0),
  // Drag the creature this character grapples along, at half speed
  // (src/lib/dm/drag.ts).
  drag: z.boolean().optional(),
  // A long jump in a straight line to the square (src/lib/dm/jump-move.ts).
  jump: z.boolean().optional(),
  // A careful walk at half speed, every square doubled: through caltrops or
  // ball bearings it asks no save (src/lib/battlemap/zones-gear.ts).
  careful: z.boolean().optional(),
  // The character's own pet instead of them, by its token's ref
  // (src/lib/dm/pet-walk.ts movePet): it walks on their turn, at its speed.
  pet: z.string().max(200).optional(),
});

// The player's familiar or companion sent to a square: what movePet says, with
// the walk kept for Undo when nothing answered it, as their own is.
function sendPet(
  t: ReturnType<typeof requestT>,
  campaign: NonNullable<ReturnType<typeof getCampaignById>>,
  context: Exclude<Awaited<ReturnType<typeof requireMember>>, Response>,
  encounter: NonNullable<ReturnType<typeof getActiveBoard>>,
  map: NonNullable<ReturnType<typeof getBattleMapForEncounter>>,
  sheet: { id: string },
  pet: string,
  to: { x: number; y: number },
): Response {
  const look = () => buildPlayerMapView(campaign.id, context.user.id, { enemyNumbers: capsFor(context).enemyNumbers });
  const token = petRefParts(pet)?.ownerId === sheet.id ? listTokens(map.id).find((entry) => entry.refId === pet) : undefined;
  const before = sightOf(look());
  const sent = token ? movePet(campaign, encounter, map, { token: token.id, x: to.x, y: to.y }) : null;
  if (!token || !sent) {
    return Response.json({ error: t("That creature is not on this board, or is not yours to send.") }, { status: 404 });
  }
  if (typeof sent.error === "string") {
    return Response.json({ error: engineLine(sent.error, t) }, { status: 409 });
  }
  const met = [...(Array.isArray(sent.onTheWay) ? (sent.onTheWay as string[]) : []), ...settleDrops(campaign)];
  const went = settleBoard(campaign.id);
  met.push(...went.notes);
  const view = look();
  const live = getActiveBoard(campaign.id);
  if (encounter.kind !== "scene" && live?.id === encounter.id) {
    if (met.length || revealedSince(before, view)) {
      forgetMoves(encounter.id);
    } else {
      const feet = stepFeet((listTokens(map.id).find((entry) => entry.id === token.id)?.movedThisRound ?? token.movedThisRound) - token.movedThisRound);
      keepMove(encounter.id, { sheetId: sheet.id, tokenId: token.id, from: { x: token.x, y: token.y }, movedBefore: token.movedThisRound, carried: went.moved, stood: null, feet, state: boardState(live, map.id, sheet.id) });
      if (view) {
        view.undoMove = { feet };
      }
    }
  }
  return Response.json({ view, ...(met.length ? { zoneEffects: met } : {}) });
}

// A player moves their own token. Server-authoritative: walls, occupancy,
// and the turn's remaining speed budget are enforced here, and moving is
// only allowed on an open floor or the player's own initiative turn.
// Movement never wakes the DM; it reads fresh positions at its next turn.
// The one exception is a walk that leaves the turn with nothing to spend,
// which ends it (endSpentTurn below).
export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);
  const { user } = context;
  // Tokens stay where they stood while the table is on a break.
  const paused = refuseDuringBreak(campaignId, undefined, request);
  if (paused) {
    return paused;
  }

  // The board, which is a fight or an exploration scene. Every combat rule
  // below is written against a fight and is skipped on a scene.
  const encounter = getActiveBoard(campaignId);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  if (!encounter || !map) {
    return Response.json({ error: t("No active battle map.") }, { status: 404 });
  }
  const campaign = getCampaignById(campaignId);
  // The mover is the character acting now, whichever sheet the player has
  // open (src/lib/character-seat.ts).
  const sheet = actingSheetFor(campaignId, user.id, undefined, encounter);
  const token = sheet ? getTokenByRef(map.id, sheet.id) : null;
  if (!sheet || !token) {
    return Response.json({ error: t("You have no token on this map.") }, { status: 400 });
  }
  // A character somebody plays for its own player is theirs to walk.
  const lent = lentRefusal(sheet, user.id);
  if (lent) {
    return Response.json({ error: engineLine(lent, t) }, { status: 409 });
  }
  // A character dominated by the other side is the GM's to play until the
  // charm ends (src/lib/dm/companion-command.ts), its walk included: the
  // actions route refused its player's words while this route still walked
  // its token on its turn.
  const held = dominatedRefusal(campaignId, sheet);
  if (held) {
    return Response.json({ error: engineLine(held, t), dominated: true }, { status: 409 });
  }
  // The one guard every acting handler asks (src/lib/dm/can-act.ts): the
  // dead, the dying, the incapacitated and the surprised do not move, and in
  // a fight nobody moves on a turn that is not theirs.
  // The move they readied releases off their turn: their reaction, up to
  // their full speed, their own turn's movement untouched (readied-release.ts).
  const readied = readiedReleaseFor(sheet, encounter, "move");
  if (readied && "error" in readied) {
    return Response.json({ error: engineLine(readied.error, t) }, { status: 409 });
  }
  if (!readied) {
    const allowed = canAct({ sheet, encounter, kind: "move" });
    if (!allowed.ok) {
      return Response.json({ error: engineLine(allowed.error, t) }, { status: 409 });
    }
  }

  // On an independent mount the pair moves on the mount's turn, which the
  // GM plays (token-rules.ts carriedRefusal).
  const carriedOn = carriedRefusal(campaignId, encounter, sheet);
  if (carriedOn) {
    return Response.json({ error: engineLine(carriedOn, t) }, { status: 409 });
  }

  const floor = getFloor(campaignId);
  // Their End Turn is in and the move waits on a watcher's stop
  // (src/lib/dm/turn-hold.ts): the turn is over.
  const ending = heldMoveLine(encounter, sheet.id);
  if (ending) {
    return Response.json({ error: engineLine(ending, t) }, { status: 409 });
  }
  // A turn held for the enemies before it has not begun until they have
  // acted (src/lib/dm/held-turn.ts): the walk waits for it, as an action
  // does, and once nothing is still to act it begins the turn.
  if (!readied && encounter.legendary.turnStart === sheet.id) {
    const ahead = enemiesAhead(encounter, sheet.id);
    if (ahead.length || floor.mode === "hold") {
      return Response.json({ error: engineLine(heldTurnLine(sheet.name, ahead), t) }, { status: 409 });
    }
  }
  if (floor.mode === "initiative") {
    const current = encounter.orderReady ? encounter.order[encounter.turnIndex] : undefined;
    if (!readied && (!current || current.kind !== "pc" || current.characterId !== sheet.id)) {
      return Response.json(
        { error: current?.name ? t("It is {who}'s turn to move.", { who: current.name }) : t("It is another combatant's turn to move.") },
        { status: 409 },
      );
    }
  } else if (floor.mode !== "open") {
    return Response.json({ error: t("You cannot move right now.") }, { status: 409 });
  }
  if (!readied) {
    beginHeldTurnOf(encounter, sheet.id);
  }

  const raw = await request.json().catch(() => ({}));
  const parsed = moveSchema.safeParse(raw);
  if (!parsed.success || parsed.data.x >= map.width || parsed.data.y >= map.height) {
    return Response.json({ error: t("Invalid destination.") }, { status: 400 });
  }
  if (parsed.data.pet && campaign) {
    return sendPet(t, campaign, context, encounter, map, sheet, parsed.data.pet, parsed.data);
  }
  // Where the walk is headed; an unseen wall on the way stops it short.
  let { x, y } = parsed.data;
  // An answer still waiting on the reaction to a hit lands before the walk
  // (retort-wait.ts): the move is the next thing done, so that reaction's
  // moment has passed. Left waiting, a goblin it slays struck the walker's
  // opportunity attack, and only the next call through the door landed it.
  if (campaign) {
    landWaits(campaign, null, { holdVictory: true, tell: true });
  }

  // Grappled/restrained/paralyzed... = speed 0; exhaustion 2+ halves speed
  // and 5+ zeroes it. speedFor applies the class bonuses with their armor
  // gates and the heavy-armor Strength penalty, and the Dash action doubles
  // whatever is left. The same computation lights the board's reachable
  // tiles, so a tile the player was shown is never refused here.
  const turnBudget = pcMoveBudget(campaignId, encounter, map, sheet, token);
  const speed = turnBudget.speed;
  const budget = readied ? speedToTiles(speed) : turnBudget.tiles;
  const fullTiles = readied ? speedToTiles(speed) : turnBudget.fullTiles;
  // Swallowed (src/lib/dm/swallow.ts): inside a living creature the route
  // says so, and how out; out of a dead one the walk is the climb out of its
  // corpse.
  const climb = campaign && !readied ? swallowWalk(campaign, encounter, map, sheet, token) : null;
  if (climb) {
    return "error" in climb
      ? Response.json({ error: engineLine(String(climb.error), t) }, { status: 409 })
      : Response.json({ ...climb, view: buildPlayerMapView(campaignId, user.id) });
  }
  if (speed <= 0) {
    const cause =
      sheet.conditions.join(", ") ||
      ((sheet.exhaustion ?? 0) >= 5 ? `exhaustion level ${sheet.exhaustion}` : "a condition");
    // Read as the engine's lines are: the conditions in it have names of
    // their own in the language.
    return Response.json(
      { error: engineLine(`You cannot move while ${cause} holds you (speed 0).`, t) },
      { status: 409 },
    );
  }
  const scene = encounter.kind === "scene";
  const turnState =
    !scene && budgetApplies(encounter.turnBudget, sheet.id, encounter.round)
      ? encounter.turnBudget
      : null;
  // What the mover sees before the walk, and whether the walk can be taken
  // back afterwards (src/lib/battlemap/move-undo.ts): only a fight's own
  // walk on its own turn is kept, and only when nothing answered it.
  const undoable = !scene && !readied;
  const sightBefore = undoable ? sightOf(buildPlayerMapView(campaignId, user.id)) : null;
  const settle = (view: PlayerMapView | null, lasting: boolean, step: Omit<MoveStep, "sheetId" | "tokenId" | "state">) => {
    if (!undoable) {
      return;
    }
    const live = getActiveBoard(campaignId);
    const revealed = sightBefore !== null && revealedSince(sightBefore, view);
    if (lasting || revealed || !live || live.id !== encounter.id) {
      forgetMoves(encounter.id);
      return;
    }
    keepMove(encounter.id, { ...step, sheetId: sheet.id, tokenId: token.id, state: boardState(live, map.id, sheet.id) });
    if (view) {
      view.undoMove = { feet: step.feet };
    }
  };
  // The walk that spends the last of the turn's movement, with its action and
  // bonus action already gone, ends the turn as the End Turn button ends it
  // (src/lib/dm/turn-spent.ts), and the GM wakes for whoever acts next. The
  // walk can no longer be taken back once the turn has moved on.
  const endSpentTurn = (): boolean => {
    if (scene || readied || !campaign || !turnAllSpent(campaignId, sheet.id)) {
      return false;
    }
    const ended = endOwnTurn(campaignId, user.id, "spent");
    if (!ended) {
      return false;
    }
    forgetMoves(encounter.id);
    // Held for a watcher's stop, the GM's turn follows once the stop closes
    // (src/lib/dm/turn-hold.ts), as after the button.
    if (ended === true) {
      requestDmTurn(campaignId);
    }
    return true;
  };
  // Frightened: a jump may not carry them closer to what they fear either.
  const feared = scene ? [] : fearSourcesAt(map.id, sheet.conditions, sheet.conditionMeta as Record<string, ConditionMeta>);
  if (parsed.data.jump && campaign) {
    if (readied) {
      return Response.json({ error: t("A readied move is a walk up to your speed; jump on your own turn.") }, { status: 409 });
    }
    const line = jumpLine(token, { x, y });
    if (awayFromFear(token, line, feared).length < line.length) {
      return Response.json({ error: t("You are frightened and cannot move closer to what you fear. Move away from it, or hold your ground.") }, { status: 409 });
    }
    const leap = jumpMove({ campaign, encounter, map, sheet, token, to: { x, y }, budgetTiles: budget, scene, disengaged: turnState?.disengaged ?? false });
    if ("error" in leap) {
      return Response.json({ error: engineLine(leap.error, t) }, { status: leap.status });
    }
    const followed = settleBoard(campaignId);
    const leapt = buildPlayerMapView(campaignId, user.id, { enemyNumbers: capsFor(context).enemyNumbers });
    settle(
      leapt,
      leap.lasting || leap.opportunity.notes.length > 0 || leap.zoneEffects.length > 0 || followed.notes.length > 0 || Boolean(leap.opportunity.downedAt),
      { from: { x: token.x, y: token.y }, movedBefore: token.movedThisRound, carried: followed.moved, stood: null, feet: leap.jump.feet },
    );
    const over = endSpentTurn();
    return Response.json({
      view: over ? buildPlayerMapView(campaignId, user.id, { enemyNumbers: capsFor(context).enemyNumbers }) : leapt,
      ...(over ? { turnEnded: true } : {}),
      jump: leap.jump,
      ...(leap.opportunity.notes.length ? { opportunityAttacks: leap.opportunity.notes } : {}),
      ...(leap.zoneEffects.length + followed.notes.length ? { zoneEffects: [...leap.zoneEffects, ...followed.notes] } : {}),
    });
  }
  // The ground the party knows (src/lib/battlemap/unseen.ts): the walk is
  // planned on it and taken on the true ground below.
  const knownGround = knownTerrain({ engine: map.terrain, drawn: map.drawnTerrain, width: map.width, height: map.height, found: new Set(map.found) });
  // Large enemies hold every square of their footprint, as the board shows.
  const enemiesById = new Map(listEnemies(encounter.id).map((enemy) => [enemy.id, enemy]));
  const tokens = listTokens(map.id);
  const occupied = occupiedTiles(map, tokens, token, footprintLookup(enemiesById));
  // Allies' spaces, and a hostile's two sizes apart (or larger, for Halfling
  // Nimbleness), are walked through at double cost (src/lib/battlemap/passage.ts).
  // And the spell areas on the board: difficult ground, Spirit Guardians (zone-rules.ts).
  const traits = withZoneSteps(pcMoveTraits({
    width: map.width,
    theme: map.theme, drawnTerrain: map.drawnTerrain,
    tokens,
    mover: token,
    sheet,
    footprintOf: footprintLookup(enemiesById),
    enemySize: (refId) => enemiesById.get(refId)?.stats.size,
    sideOf: tokenSides(encounter),
    anyGround: crossesAnyGround(encounter, sheet),
  }), map, "pc", sheet.id);
  // A rider walks as the mount's space walks: every square of it fits where
  // they stop, as the board's lit squares were worked out (issue 1055).
  const riding = tokenFootprint(token);
  // A character's own walk may end one step off the edge (types.ts brink).
  const reach = reachableTiles(
    knownGround,
    map.width,
    map.height,
    occupied,
    token,
    budget,
    riding,
    token.movement === "fly",
    withBrink(traits),
  );
  const stepCost = reach.get(tileIndex(map.width, x, y));
  // Moving carefully at half speed (caltrops, ball bearings): each square
  // costs double. A scene rations no movement, and its areas strike nobody.
  const careful = Boolean(parsed.data.careful) && !scene;
  const walkCost = stepCost === undefined ? undefined : stepCost * walkCostFactor(1, careful);
  // Prone: standing up costs half the character's speed and ends the
  // condition; without the movement for that the character crawls, every
  // foot costing one extra (SRD 5.1, Being Prone).
  const prone =
    !scene && sheet.conditions.some((entry) => entry.trim().toLowerCase() === "prone");
  // Half the speed, or a feature's own price (Tipsy Sway: 5 feet).
  const standCost = standUpTiles(sheet, speedToTiles(speed));
  const crawlTraits = crawlingTraits(traits);
  const crawlCost = prone
    ? reachableTiles(knownGround, map.width, map.height, occupied, token, fullTiles, riding, token.movement === "fly", withBrink(crawlTraits)).get(tileIndex(map.width, x, y))
    : undefined;
  // The board's lit squares price a prone walk with the same function; a
  // careful one pays double for the walk after standing and for the crawl.
  const charged = prone ? proneCharge(stepCost, crawlCost, standCost, fullTiles, walkCostFactor(1, careful)) : null;
  const stands = Boolean(charged?.stands);
  const cost = !prone ? walkCost : charged?.cost;
  if (cost === undefined) {
    // A locked door on the way: the handle rattles for everyone (the shake
    // and the sting), and the DM's prompt is told so the model can offer
    // the lock or the key.
    const lockedDoor = lockedDoorNear(map, { x: token.x, y: token.y }, { x, y });
    if (lockedDoor) {
      publishFx(campaignId, planDoorFx({ at: lockedDoor, state: "locked" }));
      return Response.json({ error: t("The door there is locked.") }, { status: 400 });
    }
    return Response.json(
      {
        error: prone
          ? t("You are prone: standing costs half your speed and every foot crawled costs one extra. You cannot reach that tile this turn.")
          : t("You cannot reach that tile this turn."),
      },
      { status: 400 },
    );
  }

  // The lit squares were priced at full speed; a careful walk pays double.
  // The sentence names its second distance without a unit, so it is read as
  // the engine's lines are, for the readers who count in metres.
  if (careful && !prone && cost > budget) {
    return Response.json(
      { error: engineLine(`Moving carefully at half speed doubles every square: that move costs ${cost * 5} feet and ${budget * 5} are left this turn.`, t) },
      { status: 400 },
    );
  }

  const from = { x: token.x, y: token.y };
  // The walk itself, square by square, so an enemy passed on the way gets
  // its opportunity attack (src/lib/dm/opportunity.ts).
  const walkTraits = withBrink(charged && !charged.stands ? crawlTraits : traits);
  // On a scene only a board that answers a walk (an unseen wall, a trapdoor,
  // a set trap) needs to know its way.
  const springs = map.movingParts.length > 0 || map.spellZones.some(isSetTrap);
  const planned = scene && !springs && !hasUnseen(map.drawnTerrain)
    ? null
    : findPath(
        knownGround,
        map.width,
        map.height,
        occupied,
        token,
        { x, y },
        riding,
        token.movement === "fly",
        // A crawl takes the way that is cheapest to crawl, which it was charged for.
        walkTraits,
      );
  // Taken on the true ground: an unseen wall walked or flown into stops the
  // walk on the square before it, and is found; an unseen platform stood on
  // is found (unseen.ts walkTrueGround).
  const truth = planned && hasUnseen(map.drawnTerrain)
    ? walkTrueGround({ engine: map.terrain, drawn: map.drawnTerrain, width: map.width, path: planned, flying: token.movement === "fly" })
    : null;
  let bumpCost: number | null = null;
  if (truth?.bumped) {
    const stop = truth.walked[truth.walked.length - 1] ?? null;
    addFound(map.id, truth.felt);
    publishBattleMapUpdate(campaignId);
    if (!stop) {
      return Response.json({
        view: buildPlayerMapView(campaignId, user.id, { enemyNumbers: capsFor(context).enemyNumbers }),
        zoneEffects: [`${sheet.name} walks into something unseen at (${truth.bumped.x},${truth.bumped.y}) and cannot go that way.`],
      });
    }
    x = stop.x;
    y = stop.y;
    bumpCost = walkPathWithBudget(knownGround, map.width, truth.walked, Number.MAX_SAFE_INTEGER, walkTraits, from).spent * walkCostFactor(1, careful) + (stands ? standCost : 0);
  }
  const way = truth ? truth.walked : planned;
  const path = scene ? null : way;
  // Frightened: no square of the walk may be closer to the source of the
  // fear than where it began (SRD 5.1, Frightened).
  if (path && awayFromFear(token, path, feared).length < path.length) {
    return Response.json(
      { error: t("You are frightened and cannot move closer to what you fear. Move away from it, or hold your ground.") },
      { status: 409 },
    );
  }
  // Dragging the creature they grapple (src/lib/dm/drag.ts): every square
  // costs double unless it is two sizes smaller, and it is set down beside
  // them where they stop, so the grapple holds.
  // A companion wary of its commander will not walk out of a foe's reach
  // on their word (issue 503, src/lib/dm/party-conduct.ts).
  // An orc's Aggressive Dash carries only toward a hostile creature they
  // can see (src/lib/dm/mt-species-board.ts).
  const rush = path && turnState ? aggressiveRefusal({ encounter, map, sheet, token, path, budgetTiles: budget, speedTiles: speedToTiles(speed), marks: turnState.oncePerTurn, traits }) : null;
  if (rush) {
    return Response.json({ error: engineLine(rush, t) }, { status: 409 });
  }
  const refusedOrder = campaign && path && !readied ? riskyOrderGate(campaign, sheet, user.id, [from, ...path], turnState?.disengaged ?? false) : null;
  if (refusedOrder) {
    return Response.json({ error: engineLine(refusedOrder, t) }, { status: 409 });
  }
  let spend = bumpCost ?? cost;
  let carried: Array<{ token: (typeof tokens)[number]; at: { x: number; y: number } }> = [];
  if (parsed.data.drag && !scene) {
    const held = [...enemiesById.values()].filter((enemy) => enemy.status === "alive" && grappledBy(enemy, sheet.id));
    const heldTokens = held
      .map((enemy) => ({ token: tokens.find((entry) => entry.refId === enemy.id), enemy }))
      .filter((entry): entry is { token: (typeof tokens)[number]; enemy: (typeof held)[number] } => Boolean(entry.token));
    if (!heldTokens.length) {
      return Response.json({ error: t("{name} is not grappling anyone on the board, so there is nothing to drag. Move without dragging.", { name: sheet.name }) }, { status: 400 });
    }
    if (prone) {
      return Response.json({ error: t("{name} is prone; they stand up before dragging anyone.", { name: sheet.name }) }, { status: 409 });
    }
    // A careful drag is half speed, as the drag alone is (drag.ts).
    spend = (stepCost ?? cost) * walkCostFactor(dragCostFactor(sheetSize(sheet), held.map((enemy) => ({ refId: enemy.id, name: enemy.displayName, size: enemy.stats.size }))), careful);
    if (spend > budget) {
      return Response.json({ error: engineLine(`Dragging a grappled creature halves ${sheet.name}'s speed: that move costs ${spend * 5} feet and ${budget * 5} are left this turn.`, t) }, { status: 400 });
    }
    // A rider held goes alone, and its mount keeps the pair's space (drag-move.ts).
    const placed = dragLandings({ map, tokens, mover: token, landing: { x, y }, walked: [from, ...(path ?? [])], held: heldTokens.map((entry) => entry.token), footprintOf: footprintLookup(enemiesById) });
    if (!placed) {
      return Response.json({ error: t("There is no room beside ({x},{y}) to set down the creature {name} drags. Choose another square.", { x, y, name: sheet.name }) }, { status: 400 });
    }
    carried = placed;
  }
  // A character fighting on the other side, held in a duel by one of the
  // party, saves to walk away from them (src/lib/dm/compelled-duel.ts). Last
  // of the refusals: it rolls, and the turn's one save stands.
  const dueled = campaign && !scene ? duelRefusal(campaign, map.id, sheet.id, token, { x, y }) : null;
  if (dueled) {
    return Response.json({ error: engineLine(dueled.error, t) }, { status: 409 });
  }
  moveToken(token.id, x, y, scene ? 0 : token.movedThisRound + (readied ? 0 : spend),
    path && token.movement === "walk" ? [from, ...path] : undefined);
  // The run a charge is measured from begins where they stood (mt-fb-charge.ts).
  if (!scene && !readied) {
    noteRun(campaignId, sheet, from);
  }
  // A Charger's straight run is read off the walk (ar-wbf-feat-turn.ts).
  noteStraightRun(scene ? null : encounter, sheet, from, path);
  // Moving ends One with Shadows' invisibility (src/lib/dm/one-with-shadows.ts).
  if (!scene) {
    endShadowInvisibility(campaignId, sheet.id, "moves");
    cloakIntoLight(campaignId, sheet.id);
  }
  // A rider dragged leaves the saddle, and its mount stays (drag-move.ts);
  // that is not taken back with the walk.
  const riders = new Set([...enemiesById.values()].filter((enemy) => enemy.ridesEnemyId).map((enemy) => enemy.id));
  const unsaddled = carried.some((entry) => riders.has(entry.token.refId));
  const dragged = campaign ? setDownDragged(campaign, map, carried, sheet.name).flatMap((entry) => entry.fell ?? []) : [];
  // Walking away from a grapple ends it (src/lib/dm/grapple.ts), and away
  // from a creature the walker leashes ends the leash (condition-leash.ts).
  const letGo = campaign ? releaseGrapplesOutOfReach(campaign) : [];
  if (campaign) {
    afterMoveLeashes(campaign);
  }
  if (stands) {
    // Read again: the move above may have ended an invisibility on the sheet.
    const current = getSheetById(sheet.id) ?? sheet;
    const stood = removeConditions(current.conditions, current.conditionMeta, ["prone"]);
    const updated = patchSheet(sheet.id, {
      conditions: stood.conditions,
      conditionMeta: stood.meta,
    });
    if (updated) {
      publishPersisted(campaignId, "sheet_updated", { sheet: updated });
    }
  }
  publishBattleMapUpdate(campaignId);
  // The walk was made: the readied move is released, whatever it draws.
  const released = readied ? readied.release() : null;

  // Walking out of an enemy's reach is not free. Disengage suppresses it;
  // the budget carries that decision from the take_action tool.
  const opportunity =
    campaign && !scene
      ? resolveOpportunityAttacks(
          campaign,
          sheet.id,
          from,
          { x, y },
          turnState?.disengaged ?? false,
          path ?? undefined,
        )
      : { notes: [], downed: false };
  // What the walk went into: Spike Growth's spikes, a web's hold, a floor
  // that opens (moving-parts.ts), on a scene too.
  const zoneEffects = campaign && way && !opportunity.downedAt ? zonesAfterMove(campaign, encounter.id, { kind: "pc", refId: sheet.id }, from, way, { careful }) : [];
  // Struck down on the way: they fall where they were hit, not where they
  // were going.
  if (opportunity.downedAt) {
    moveToken(token.id, opportunity.downedAt.x, opportunity.downedAt.y, token.movedThisRound + (readied ? 0 : spend));
    publishBattleMapUpdate(campaignId);
  }

  // What the true ground answered: an unseen wall bumped, an unseen platform
  // stood on, and a step off the edge onto open air, which drops the walker
  // (src/lib/dm/drops.ts).
  if (truth) {
    addFound(map.id, truth.felt);
    if (truth.bumped) {
      zoneEffects.push(`${sheet.name} walks into something unseen at (${truth.bumped.x},${truth.bumped.y}) and stops.`);
    }
  }
  const fell = campaign ? settleDrops(campaign) : [];
  // Their pets walk after them (src/lib/dm/pet-walk.ts), and what those drew
  // stands as what the walk itself drew does.
  const followed = settleBoard(campaignId);
  zoneEffects.push(...dragged, ...fell, ...followed.notes);
  // Fresh self view in the response saves the mover a follow-up fetch.
  const view = buildPlayerMapView(campaignId, user.id, { enemyNumbers: capsFor(context).enemyNumbers });
  settle(view, unsaddled || opportunity.notes.length > 0 || zoneEffects.length > 0 || letGo.length > 0 || Boolean(opportunity.downedAt) || Boolean(truth?.felt.length), {
    from,
    movedBefore: token.movedThisRound,
    carried: [...carried.map((entry) => ({ tokenId: entry.token.id, from: { x: entry.token.x, y: entry.token.y }, movedThisRound: entry.token.movedThisRound })), ...followed.moved],
    stood: stands ? { conditions: sheet.conditions, conditionMeta: sheet.conditionMeta } : null,
    feet: stepFeet(spend),
  });
  const over = endSpentTurn();
  return Response.json({
    view: over ? buildPlayerMapView(campaignId, user.id, { enemyNumbers: capsFor(context).enemyNumbers }) : view,
    ...(over ? { turnEnded: true } : {}),
    ...(released ? { released: true } : {}),
    ...(opportunity.notes.length ? { opportunityAttacks: opportunity.notes } : {}),
    ...(zoneEffects.length ? { zoneEffects } : {}),
  });
}
