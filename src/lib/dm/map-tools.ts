import { isPetToken } from "@/lib/battlemap/pet-ref";
import { petOfRef, petStandsAble } from "@/lib/dm/pet-on-board";
import { placedByHand } from "@/lib/dm/pet-token";
import { movePet } from "@/lib/dm/pet-walk";
import { calledNames, copyNamed } from "@/lib/dm/encounter-logic";
import { pushImmune } from "@/lib/srd/genre-b-steampunk-moves";
import { fightOverRefusal } from "@/lib/dm/cast-foes-scene";
import { mountMoved, wentWithMount } from "@/lib/dm/mount-moved";
import { pushedFromSaddle } from "@/lib/dm/pc-rider-push";
import { getMounts } from "@/lib/db/mounts";
import { enemyMountMoved, forcedEnemyMove, movedWithMount, shovedFromSaddle } from "@/lib/dm/enemy-rider-falls";
import { roadRaging } from "@/lib/dm/genre-gb-road-rage";
import { readiedHeld } from "@/lib/dm/readied-kinds";
import { boardLight } from "@/lib/dm/light-timers";
import { foeLights, lightForFight, lightZones } from "@/lib/dm/fight-light";
import { getClock } from "@/lib/db/clock";
import { effectiveAmbient } from "@/lib/battlemap/daylight";
import type { AmbientLight } from "@/lib/battlemap/types";
import { skyMomentOf } from "@/lib/dm/sun-logic";
import { getDatabase } from "@/lib/db/core";
import type { Campaign } from "@/lib/db/campaigns";
import {
  getActiveBoard,
  getActiveEncounter,
  getEncounter,
  getEnemy,
  listEnemies,
  saveEncounter,
  turnKey,
  type Encounter,
  type EncounterEnemy,
} from "@/lib/db/encounters";
import type { CombatSide } from "@/lib/dm/combat-sides-logic";
import { sideOf, standingFoesLine } from "@/lib/dm/combatant";
import {
  addFound,
  createBattleMap,
  getBattleMapForEncounter,
  getTokenByRef,
  listStandings, listTokens,
  moveToken,
  placeTokens,
  resetTurnBudgets,
  setTokenMovement,
  type BattleMap,
} from "@/lib/db/battle-maps";
import { planTeleportFx } from "@/lib/battlemap/fx-plan";
import { placeTeleported } from "@/lib/dm/teleport-place";
import { publishFx } from "@/lib/dm/fx";
import { buildingSkin, drawBuilding, groundSkin, holdsBuilding, type BuildingPlan } from "@/lib/battlemap/building";
import { boardForOpening, generateBattleMap, fnv1a, sceneTheme, spotAtDistance, spotOnTheirOwn, spotsBesideParty, spotsForTokens, tilesBetweenSides, type RoomSize } from "@/lib/battlemap/generate";
import { findPath, squeezedAt, walkPathWithBudget } from "@/lib/battlemap/movement";
import { coverBetweenSpaces, hasLineOfSightBetween } from "@/lib/battlemap/los";
import { footprintLookup, occupiedTiles } from "@/lib/battlemap/view";
import { seatBigFoes, seatMountedParty } from "@/lib/dm/mount-space";
import { enemyFootprint, spaceRefusal, type Footprint } from "@/lib/battlemap/footprint";
import { openSquaresBeside } from "@/lib/dm/companion-approach";
import { aiPlaysSheet } from "@/lib/dm/companion-command";
import { spaceOf, tilesApart, tokenFootprint } from "@/lib/dm/board-reach";

import {
  blocksMove,
  crawlingTraits,
  isDrop,
  withBrink,

  tileAt,
  tileIndex,
  TILE_FEET,
  TOKEN_MOVEMENTS,
  type BattleToken,
} from "@/lib/battlemap/types";
import { getCurrentLocation } from "@/lib/db/locations";
import { getParty } from "@/lib/db/party";
import { placeByFormation } from "@/lib/dm/formation-logic";
import { leaderStoodSpots, restandLeader } from "@/lib/dm/leader-stand";
import { getSheetById } from "@/lib/db/sheets";
import { publishEphemeral } from "@/lib/events";
import { resolveSheetRef } from "@/lib/dm/rolls";
import { resolvePcOpportunityWalk } from "@/lib/dm/opportunity";
import { releaseGrapplesOutOfReach } from "@/lib/dm/grapple";
import { isIncapacitated, type ConditionMeta } from "@/lib/dm/condition-logic";
import { isConditionNamed } from "@/lib/srd/feature-names";
import { canAct, canEnemyAct } from "@/lib/dm/can-act";
import { heldTurnRefusal, ownTurnOf } from "@/lib/dm/held-turn";
import { afterMoveLeashes, leashRefusal } from "@/lib/dm/condition-leash";
import { duelRefusal } from "@/lib/dm/compelled-duel";
import { auraMenaceAsk } from "@/lib/dm/aura-menace";
import { awayFromFear, enemyMoveTraits, fearSourcesAt, standUpCost, standUpIfProne } from "@/lib/dm/enemy-approach";
import { enemyMoveBudget } from "@/lib/dm/enemy-speed";
import { movementLeft, spendEnemyDisengage } from "@/lib/dm/enemy-actions";
import { picketHolds } from "@/lib/dm/genre-b-mystery-enforcer";
import { forgetEnemyTurns, enemyTurnEntry, speedWords } from "@/lib/dm/enemy-turn-logic";
import { nearerAnySquares } from "@/lib/dm/flee-logic";
import { aggressiveSteps, approachSteps } from "@/lib/dm/enemy-aggressive";
import { enemyTurnRefusal } from "@/lib/dm/enemy-turn-order";
import { declaredThisTurn, walkHeld } from "@/lib/dm/player-word";
import { featureTeleportFeet } from "@/lib/dm/feature-teleport";
import { paidMoveRefusal, unaskedPiece } from "@/lib/dm/willing-move";
import { featureLandingRefusal } from "@/lib/dm/mt-mr-spends";
import { goesBetweenShadows, shadowsRefusal } from "@/lib/dm/ar-ws-shadow-light";
import { horrorTeleportRefusal } from "@/lib/dm/genre-a-horror-wards";
import { distancesFrom, payForTeleport, stillAt, teleportRangeFeet, walkCharacter } from "@/lib/dm/token-rules";
import type { DmTurn } from "@/lib/db/dm-turns";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { z } from "zod";
import { zonesAfterMove } from "@/lib/dm/zone-triggers";
import { recordMovesNear } from "@/lib/dm/move-near";
import { antimagicTravel, CHAINED_IN_PLACE, chainedInPlace, zoneCoverBetween } from "@/lib/dm/zone-rules";
import { longRangeTilesOf, pastNormalRange } from "@/lib/dm/attack-rules";
import { dragLandings, draggedWords, enemyDrag, setDownDragged } from "@/lib/dm/drag-move";
import { walkCostFactor } from "@/lib/dm/drag";
import { flightOf, markSqueezing } from "@/lib/dm/token-state";
import { friendInTheLine } from "@/lib/dm/walk-cover";
import { livePurchase } from "@/lib/dm/legendary-logic";
import { swallowRowWalk } from "@/lib/dm/swallow";
import { badArguments, toolError, type ToolError, type ToolResult } from "@/lib/dm/tool-errors";
import { echoStrikeFrom, moveEcho } from "@/lib/dm/mt-fb-echo";
import { moveMind } from "@/lib/dm/scribe-mind";
import { findNamed, textKey } from "@/lib/language/text-logic";
import { pushedOnto } from "@/lib/battlemap/drop-logic";
import { settleDrops } from "@/lib/dm/drops";
import { dressBoard, placedFeaturesLine, readPlaceFeatures } from "@/lib/battlemap/place-features-logic";
import { placeDeclared, readDeclaredPositions } from "@/lib/battlemap/declared-positions-logic";
import { listRecentMessages } from "@/lib/db/messages";
import { isNarration } from "@/lib/dm/ooc-question";
import { landPush } from "@/lib/dm/push-landing";

export { landTheFlightless } from "@/lib/dm/token-state";

// Battle-map lifecycle and the move_token DM tool. Kept separate from
// encounter-tools.ts to hold both files under the size limit; this module
// must not import encounter-tools (the import points the other way).

type ToolDef = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

// Contentless ping: with per-character fog even token coordinates are
// secret, so clients re-fetch their own filtered projection.
export function publishBattleMapUpdate(campaignId: string) {
  publishEphemeral(campaignId, "battle_map_updated", {});
}

// The token fields for that light as the party steps onto `board`: lit now,
// or carried with the burn it has left, and not lit where the board is
// already bright, by the sky's hour and weather under the sky or by its own
// light under a roof (light-timers.ts boardLight).
export function carriedLightFields(campaignId: string, sheet: CharacterSheet, board: { ambient: AmbientLight; outdoors: boolean }) {
  const clock = getClock(campaignId);
  const bright = effectiveAmbient(board.ambient, board.outdoors, skyMomentOf(clock), clock.weather) === "bright";
  return boardLight(campaignId, sheet, clock.instant, bright);
}

export function createBattleMapForEncounter(
  campaign: Campaign,
  encounter: Encounter,
  enemies: EncounterEnemy[],
  sheets: CharacterSheet[],
  // How far the nearest enemy stands as the fight opens, when the story
  // said (start_encounter's distanceFeet); a tile is five feet.
  distanceFeet?: number,
  // The ground the fight is on when it is not the place's own
  // (start_encounter's scene).
  scene?: string,
  // Where the enemy comes from against the travel formation (issue 230).
  from: "ahead" | "behind" = "ahead",
  // One side caught the other unawares: the board opens close
  // (battlemap/generate.ts CLOSE_OPENING_TILES) unless distanceFeet said.
  ambush = false,
  // The party inside a building, the enemies outside (issue 743).
  building?: BuildingPlan,
  // Rows on the party's side (the NPCs it travels with,
  // src/lib/dm/party-npcs-fight.ts): they stand among the party.
  allies: EncounterEnemy[] = [],
  // Enemies whose tokens go down hidden from the players, written with the
  // board so no seat is shown them first (start_encounter's hidden).
  hiddenIds: ReadonlySet<string> = new Set(),
  // Sheets and rows of the party's side who stand outside that building with
  // the enemies (issue 1787): the walls are between them and the rest.
  outsideIds: ReadonlySet<string> = new Set(),
  // Heroes the story has farther from the enemies than the rest, in feet: an
  // archer on the hill behind the ones at the ford.
  fartherFeet: ReadonlyMap<string, number> = new Map(),
  // How the words have the enemies lit (fight-placement-logic.ts).
  foeLight: AmbientLight | null = null,
  // A place the words make cramped or vast.
  room?: RoomSize,
  // Enemies the story has well behind the nearest ones, in feet from the
  // nearest hero (foes-farther-logic.ts): the guards still out in the boat.
  foesFartherFeet: ReadonlyMap<string, number> = new Map(),
  // Whoever the story has away from the rest of the party, by sheet or fight
  // row: feet from the nearest of the others, and from the nearest enemy.
  ownPlaces: ReadonlyMap<string, { others: number | null; foes: number | null }> = new Map(),
): { map: BattleMap; formation: string; distance?: string; building?: string; features?: string; positions?: string } | null {
  const location = getCurrentLocation(campaign.id);
  const askedTiles = distanceFeet ? Math.max(1, Math.round(distanceFeet / TILE_FEET)) : undefined;
  const place = scene ?? location?.ambience?.bed ?? null;
  // The place itself may be the building: an inn's own ambience would draw
  // the yard as more inn, so the ground outside it is open ground.
  const ground = building && !holdsBuilding(place) ? null : place;
  const outsideSheets = building ? sheets.filter((sheet) => outsideIds.has(sheet.id)) : [];
  const outsideAllies = building ? allies.filter((ally) => outsideIds.has(ally.id)) : [];
  // Somebody has to be at the front for one to be behind it, and in a
  // building the walls say who stands where.
  const hangingBack = building ? [] : sheets.filter((sheet) => fartherFeet.has(sheet.id));
  const backTiles = new Map(hangingBack.length < sheets.length ? hangingBack.map((sheet) => [sheet.id, Math.max(1, Math.round((fartherFeet.get(sheet.id) as number) / TILE_FEET))]) : []);
  const withOthers = sheets.filter((sheet) => !outsideSheets.includes(sheet) && !backTiles.has(sheet.id));
  // On their own, as long as a hero is left for them to be away from.
  const alone = (id: string) => !building && ownPlaces.has(id) && withOthers.some((sheet) => !ownPlaces.has(sheet.id));
  const together = withOthers.filter((sheet) => !alone(sheet.id));
  const beside = allies.filter((ally) => !outsideAllies.includes(ally) && !alone(ally.id));
  // A building's yard is laid out for everyone in it, and one enemy has to be
  // near for another to be far.
  const farFoes = building ? [] : enemies.filter((enemy) => foesFartherFeet.has(enemy.id));
  const farTiles = new Map(farFoes.length < enemies.length ? farFoes.map((enemy) => [enemy.id, Math.max(1, Math.round((foesFartherFeet.get(enemy.id) as number) / TILE_FEET))]) : []);
  const nearFoes = enemies.filter((enemy) => !farTiles.has(enemy.id));
  // As big as the story's distance needs (battlemap/generate.ts): a shot from
  // 120 feet off used to open at 65 to 85, the most the one size held.
  const light = lightForFight(campaign.id, { theme: sceneTheme(ground), scene, building: Boolean(building), said: foeLight });
  // Ground for whoever is on their own: past the enemies for one the words have
  // near them, else behind the party.
  const aside = [...withOthers, ...allies].filter((each) => alone(each.id)).map((each) => ownPlaces.get(each.id) as { others: number | null; foes: number | null });
  const groundFor = (near: boolean) => aside.filter((each) => (each.foes !== null && each.others !== null) === near).map((each) => Math.round(((each.others ?? each.foes) as number) / TILE_FEET));
  const bodies = [...enemies, ...allies.filter((ally) => !outsideAllies.includes(ally))].map((row) => enemyFootprint(row));
  const board = boardForOpening(sceneTheme(ground), {
    tiles: askedTiles,
    dark: light.level === "dark" && !light.onFoes,
    farther: Math.max(0, ...backTiles.values(), ...groundFor(false)),
    foesFarther: Math.max(0, ...farTiles.values(), ...groundFor(true)),
    close: ambush,
    room,
    squares: together.length + bodies.reduce((sum, side) => sum + side ** 2, 0),
    largest: Math.max(1, ...bodies),
    building: Boolean(building),
    upright: building?.enemySide === "north" || building?.enemySide === "south",
  });
  const drawn = generateBattleMap({
    seed: fnv1a(encounter.id),
    width: board.width,
    height: board.height,
    behindTiles: board.behind,
    beyondTiles: board.beyond,
    oneRoom: Boolean(room),
    scene: ground,
    ...(light.ambient ? { ambient: light.ambient } : {}),
    pcCount: together.length + beside.length,
    enemyCount: nearFoes.length,
    enemyDistanceTiles: board.tiles,
    ambush,
  });
  const house = building
    ? drawBuilding(drawn, {
        plan: building,
        seed: fnv1a(encounter.id),
        pcCount: together.length + beside.length,
        enemyFootprints: enemies.map((enemy) => enemyFootprint(enemy)),
        enemyDistanceTiles: askedTiles,
        outsideFootprints: [...outsideSheets.map((): Footprint => 1), ...outsideAllies.map((ally) => enemyFootprint(ally))],
      })
    : null;
  const base = house ?? drawn;
  // What the place's own layout names goes on the board (battlemap/
  // place-features-logic.ts): the place's own ground only, never a scene the
  // GM named instead of it nor a building drawn around the party.
  const features = !scene && !house ? readPlaceFeatures(location?.layoutDescription ?? "", location?.name ?? "") : [];
  const dressed = features.length ? dressBoard({ ...base, enemyFootprints: nearFoes.map((enemy) => enemyFootprint(enemy)) }, features, fnv1a(encounter.id)) : null;
  const generated = dressed ? { ...base, terrain: dressed.terrain } : base;
  // Every token's tile is settled before anything is written, and the map and
  // its tokens are written together: a failure leaves no board without its
  // tokens (issue 741).
  const taken = new Set<number>();
  const partySpots = spotsForTokens(generated, generated.pcSpawns, together.length + beside.length, taken);
  // The side's leader stands in front of its own or behind them, by its
  // kind (leader-stand.ts): a trade of squares within the side.
  const nearSpots = leaderStoodSpots(encounter, nearFoes, spotsForTokens(generated, generated.enemySpawns, nearFoes.length, taken), partySpots, house !== null);
  // And the ones well behind those, on the enemies' own side of the board.
  const spotOfFoe = new Map(nearFoes.map((enemy, index) => [enemy.id, nearSpots[index]]));
  for (const [id, tiles] of farTiles) {
    const spot = spotAtDistance(generated, partySpots, nearSpots, tiles, taken) ?? nearSpots[0];
    taken.add(tileIndex(generated.width, spot.x, spot.y));
    spotOfFoe.set(id, spot);
  }
  const enemySpots = enemies.map((enemy) => spotOfFoe.get(enemy.id) as { x: number; y: number });
  // The party stands by its travel formation: the front of it nearest the
  // enemy, or the rear when they came from behind (formation-logic.ts).
  const formation = placeByFormation(together, partySpots, enemySpots, getParty(campaign.id).marchingOrder, from);
  const heroSpots = new Set([...formation.spots.values()].map((spot) => `${spot.x},${spot.y}`));
  const leftOver = partySpots.filter((spot) => !heroSpots.has(`${spot.x},${spot.y}`));
  // The allies stand beside the heroes (generate.ts spotsBesideParty), not on
  // the spawn spots the heroes left over, which can lie across the board.
  for (const spot of leftOver) {
    taken.delete(tileIndex(generated.width, spot.x, spot.y));
  }
  const nextTo = spotsBesideParty(generated, [...formation.spots.values()], beside.map((ally) => enemyFootprint(ally)), taken);
  const besideSpots = nextTo.length ? nextTo : leftOver;
  const outsideSpots = new Map([...outsideSheets, ...outsideAllies].map((each, index) => [each.id, house?.outsideSpawns[index]] as const));
  const allySpots = allies.map((ally) => outsideSpots.get(ally.id) ?? besideSpots[beside.indexOf(ally)]);
  // Where each said they stand, on a board that now holds the thing they
  // named (battlemap/declared-positions-logic.ts): "behind the desk".
  const backSpots = new Map<string, { x: number; y: number }>();
  for (const [id, tiles] of backTiles) {
    const spot = spotAtDistance(generated, enemySpots, partySpots, tiles, taken);
    if (spot) {
      taken.add(tileIndex(generated.width, spot.x, spot.y));
      backSpots.set(id, spot);
    }
  }
  const company = [...formation.spots.values(), ...besideSpots.slice(0, beside.length)];
  const least = askedTiles ?? tilesBetweenSides(company, enemySpots);
  const aloneSpots = new Map<string, { x: number; y: number }>();
  for (const { id } of [...withOthers, ...allies].filter((each) => alone(each.id))) {
    const { others, foes } = ownPlaces.get(id) as { others: number | null; foes: number | null };
    const tilesOf = (feet: number | null) => (feet === null ? null : Math.max(1, Math.round(feet / TILE_FEET)));
    const spot = spotOnTheirOwn(generated, enemySpots, company, { others: tilesOf(others), foes: tilesOf(foes), least }, taken);
    if (spot) {
      taken.add(tileIndex(generated.width, spot.x, spot.y));
      aloneSpots.set(id, spot);
    }
  }
  const stood = new Map<string, { x: number; y: number }>();
  for (const sheet of sheets) {
    const spot = backSpots.get(sheet.id) ?? aloneSpots.get(sheet.id) ?? formation.spots.get(sheet.id) ?? partySpots[0];
    if (spot) {
      stood.set(sheet.name, spot);
    }
  }
  allies.forEach((ally, index) => {
    const spot = aloneSpots.get(ally.id) ?? allySpots[index] ?? partySpots[partySpots.length - 1];
    if (spot) {
      stood.set(ally.displayName, spot);
    }
  });
  const declared = dressed ? declaredOpening(campaign.id, sheets, [...stood.keys()], dressed.placed.map((feature) => feature.label)) : [];
  const declaredAt = dressed && declared.length ? placeDeclared(declared, generated, dressed.placed, stood, enemySpots) : new Map<string, { x: number; y: number }>();
  const labels = dressed?.labels.map((label) => ({ ...label, dmOnly: false })) ?? [];
  const zones = lightZones(light, generated, house?.building);
  const map = getDatabase().transaction(() => {
    const created = createBattleMap({
      encounterId: encounter.id,
      campaignId: campaign.id,
      width: generated.width,
      height: generated.height,
      terrain: generated.terrain,
      ambient: generated.ambient,
      theme: generated.theme,
      lights: [...generated.lights, ...foeLights(light, enemySpots, generated)],
      ...(light.outdoors === false ? { outdoors: false } : {}),
      seed: fnv1a(encounter.id),
      skin: house ? buildingSkin(campaign.gameSettings.genre, generated.theme, ground) : groundSkin(campaign.gameSettings.genre, { scene: ground }),
      ...(labels.length || zones.length ? { scene: { ...(labels.length ? { labels } : {}), ...(zones.length ? { zones } : {}) } } : {}),
    });
    placeTokens(created.id, campaign.id, [
      ...sheets.map((sheet) => ({
        kind: "pc" as const,
        refId: sheet.id,
        name: sheet.name,
        spot: backSpots.get(sheet.id) ?? aloneSpots.get(sheet.id) ?? declaredAt.get(sheet.name) ?? outsideSpots.get(sheet.id) ?? formation.spots.get(sheet.id) ?? partySpots[0],
        ...carriedLightFields(campaign.id, sheet, created),
      })),
      ...enemies.map((enemy, index) => ({
        kind: "enemy" as const,
        refId: enemy.id,
        name: enemy.displayName,
        spot: enemySpots[index],
        ...(hiddenIds.has(enemy.id) ? { hidden: true } : {}),
      })),
      ...allies.flatMap((ally, index) => {
        const spot = aloneSpots.get(ally.id) ?? declaredAt.get(ally.displayName) ?? allySpots[index] ?? partySpots[partySpots.length - 1];
        return spot ? [{ kind: "enemy" as const, refId: ally.id, name: ally.displayName, spot }] : [];
      }),
    ]);
    return created;
  })();
  // A rider needs the mount's space, not the one square they were given, and
  // a big creature its own.
  seatMountedParty(map.id);
  if (seatBigFoes(map.id, { picked: true })) {
    restandLeader(encounter, map, new Set(farTiles.keys()));
  }
  publishBattleMapUpdate(campaign.id);
  // The tool promises the board places them at the distance asked, so a
  // distance past the board's edge is said out loud: range and movement run
  // on the tiles, and a GM narrating 200 feet would misread both.
  const fielded = new Set(enemies.map((enemy) => enemy.id));
  const seated = listTokens(map.id).filter((token) => fielded.has(token.refId));
  const apart = askedTiles && partySpots.length && seated.length ? tilesBetweenSides(partySpots, seated) : undefined;
  const distance = askedTiles && apart !== undefined && apart < askedTiles
    ? `This board cannot hold ${distanceFeet} feet: the nearest enemy stands ${apart * TILE_FEET} feet from the party on it. Range and movement go by the board, so narrate them that far off.`
    : house && askedTiles && apart !== undefined && apart > askedTiles
      ? `The building's wall stands between them, so the nearest enemy stands ${apart * TILE_FEET} feet from the party, not ${distanceFeet}. Range and movement go by the board, so narrate them that far off.`
      : undefined;
  const hanging = sheets.flatMap((sheet) => {
    const spot = backSpots.get(sheet.id);
    return spot && seated.length ? [`${sheet.name} stands farther back, ${tilesBetweenSides([spot], seated) * TILE_FEET} feet from the nearest enemy.`] : [];
  });
  for (const [id, spot] of aloneSpots) {
    const name = sheets.find((sheet) => sheet.id === id)?.name ?? allies.find((ally) => ally.id === id)?.displayName;
    hanging.push(`${name} stands apart, ${tilesBetweenSides([spot], company) * TILE_FEET} feet from the nearest of the party and ${tilesBetweenSides([spot], seated) * TILE_FEET} feet from the nearest enemy.`);
  }
  // The far ones by the distance they were given on the board, each once.
  const farOff = Map.groupBy(
    enemies.filter((enemy) => farTiles.has(enemy.id)),
    (enemy) => tilesBetweenSides(partySpots, seated.filter((token) => token.refId === enemy.id)) * TILE_FEET,
  );
  for (const [feet, group] of farOff) {
    hanging.push(`${group.map((enemy) => enemy.displayName).join(" and ")} ${group.length === 1 ? "stands" : "stand"} farther off, ${feet} feet from the party.`);
  }
  const featuresLine = dressed ? placedFeaturesLine(dressed.placed) : "";
  const positions = [...declaredAt].map(([name, spot]) => {
    const said = declared.find((entry) => entry.who === name);
    return `${name} ${said?.relation === "behind" ? "behind" : said?.relation === "front" ? "in front of" : "at"} ${said?.person ? said.target : `the ${said?.target ?? "place they named"}`} (${spot.x},${spot.y})`;
  });
  return {
    map,
    formation: formation.line,
    ...(distance || hanging.length ? { distance: [distance, ...hanging].filter(Boolean).join(" ") } : {}),
    ...(house ? { building: `${house.building.line}${outsideSpots.size ? ` ${[...outsideSheets.map((sheet) => sheet.name), ...outsideAllies.map((ally) => ally.displayName)].join(" and ")} ${outsideSpots.size === 1 ? "stands" : "stand"} outside with the enemies: the walls are between them and those inside.` : ""}` } : {}),
    ...(featuresLine ? { features: featuresLine } : {}),
    ...(positions.length ? { positions: `Standing where they said: ${positions.join("; ")}.` } : {}),
  };
}

// What was said of where anyone stands, since the GM last narrated and in
// that narration (declared-positions-logic.ts): the players' lines by their
// hero's name, the narration with no speaker.
function declaredOpening(campaignId: string, sheets: CharacterSheet[], names: string[], labels: string[]) {
  const recent = listRecentMessages(campaignId, 30);
  const last = recent.findLastIndex((message) => isNarration(message));
  const byId = new Map(sheets.map((sheet) => [sheet.id, sheet.name]));
  const lines = recent.slice(Math.max(0, last)).flatMap((message): Array<{ speaker: string | null; text: string }> => {
    if (message.authorType === "dm") {
      return isNarration(message) ? [{ speaker: null, text: message.content }] : [];
    }
    const speaker = message.authorType === "player" && message.characterId ? byId.get(message.characterId) : undefined;
    return speaker && !message.content.startsWith("(ooc)") ? [{ speaker, text: message.content }] : [];
  });
  return readDeclaredPositions(lines, names, labels);
}

// ---- teleports and set_movement ----
//
// A teleport is move_token with teleport (issue #471); handleTeleportToken
// keeps its own name in the engine, for the callers that still send it.

export const setMovementTool: ToolDef = {
  type: "function",
  function: {
    name: "set_movement",
    description:
      "Record that a combatant is now flying, burrowing or back on foot (Fly spell, wings, Wild Shape into a bird, a burrowing worm). Only a creature with a flying speed takes to the air (the Fly spell cast with cast_buff, wings, a flying form, a stat block's fly); the server refuses the rest. A flying character moves at their flying speed (Fly: 60 feet), and one whose flight ends comes down prone. Flying creatures pass over ground obstacles and are missed by tremorsense; the board draws them lifted.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        token: { type: "string", description: "Character, pet or enemy name or id, exactly as shown on the battle map in GAME STATE." },
        movement: { type: "string", enum: ["walk", "fly", "burrow"] },
        reason: { type: "string", description: "Short in-fiction cause." },
      },
      required: ["token", "movement"],
    },
  },
};

const teleportArgsSchema = z.object({
  token: z.string(),
  x: z.coerce.number().int(),
  y: z.coerce.number().int(),
  rangeFeet: z.coerce.number().int().optional(),
  spell: z.string().max(80).optional(),
  enemyAbility: z.string().max(80).optional(),
  casterCharacterId: z.string().max(80).optional(),
  casterEnemyId: z.string().max(80).optional(),
  cause: z.enum(["hazard"]).optional(),
  reason: z.string().optional(),
});

const movementArgsSchema = z.object({
  token: z.string(),
  movement: z.enum(TOKEN_MOVEMENTS),
  reason: z.string().optional(),
});

// The board's own token id, as the battle map's view lists each token, read
// as the character or enemy it stands for. A GM or agent reading the board
// copies that id; the tools otherwise know only a sheet's or an enemy's.
function boardTokenById(map: BattleMap, ref: string): BattleToken | null {
  return listTokens(map.id).find((token) => token.id === ref) ?? null;
}

// Any combatant on the board by name or id, PC or enemy, alive or not:
// a teleport works on whoever is asked for, unlike a walk.
function resolveAnyToken(
  map: BattleMap,
  encounterId: string,
  ref: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): BattleToken | null {
  const own = boardTokenById(map, ref.trim());
  if (own && own.kind !== "pc" && own.kind !== "enemy") {
    return own;
  }
  const trimmed = own?.refId ?? ref.trim();
  const sheet = resolveSheetRef(trimmed, sheets, sheetsById);
  if (sheet) {
    return getTokenByRef(map.id, sheet.id);
  }
  const enemies = listEnemies(encounterId);
  const byId = enemies.find((entry) => entry.id === trimmed);
  if (byId) {
    return getTokenByRef(map.id, byId.id);
  }
  // An enemy or one of the DM's own pieces by its whole name
  // (src/lib/language/text-logic.ts findNamed): "goblin" with Goblin 1 on the
  // board is no piece, and is asked again with the names there are
  // (unknownCombatant).
  const named = [
    ...enemies.map((enemy) => ({ names: calledNames(enemy.displayName), token: () => getTokenByRef(map.id, enemy.id) })),
    ...listTokens(map.id)
      .filter((token) => token.kind !== "pc" && token.kind !== "enemy")
      .map((token) => ({ names: [token.name] as [string], token: () => token })),
  ];
  return findNamed(named, trimmed, (entry) => entry.names)?.token() ?? null;
}

// A name the board holds no single token for: the names it does hold.
function unknownCombatant(map: BattleMap, name: string): ToolError {
  return { error: `No combatant on the battle map is called "${name}"; it holds ${listStandings(map.id).map((token) => token.name).join(", ")}.`, retry: true };
}

// Whether `token` may teleport to (x, y): on the map, open floor, nobody
// there, and within `rangeFeet` when one is given. Every teleport reads it
// (handleTeleportToken, a counter's teleport taken with its reaction:
// src/lib/dm/reaction-tools.ts counterTeleport), so a square refused here is
// refused before anything is spent.
export function teleportSquareRefusal(map: BattleMap, token: BattleToken, x: number, y: number, rangeFeet: number | null): ToolError | null {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) {
    return { error: `(${x},${y}) is outside the ${map.width}x${map.height} map.`, retry: true };
  }
  const ground = tileAt(map.terrain, map.width, x, y);
  // Over the drop a flyer hangs in the air; anyone else would only fall.
  if (isDrop(ground) && token.movement !== "fly") {
    return { error: `(${x},${y}) is open air over the drop; a teleport needs ground to stand on (or a flyer to hover there).`, retry: true };
  }
  if (blocksMove(ground) && !isDrop(ground)) {
    return { error: `(${x},${y}) is a wall; a teleport needs open floor.`, retry: true };
  }
  if (occupiedTiles(map, listTokens(map.id), token).has(tileIndex(map.width, x, y))) {
    return { error: `(${x},${y}) is occupied by another combatant.`, retry: true };
  }
  if (chainedInPlace(token.refId)) {
    return { error: `${token.name} cannot be moved: ${CHAINED_IN_PLACE}.`, refused: "rules" };
  }
  const suppressed = antimagicTravel(map, token, { x, y });
  if (suppressed) {
    return { error: suppressed, retry: true };
  }
  const distanceFeet = Math.max(Math.abs(x - token.x), Math.abs(y - token.y)) * TILE_FEET;
  if (rangeFeet !== null && distanceFeet > rangeFeet) {
    return { error: `(${x},${y}) is ${distanceFeet} ft away, past the ${rangeFeet} ft range. Pick a tile within range.`, retry: true };
  }
  return null;
}

export function handleTeleportToken(
  campaign: Campaign,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  // The DM turn behind the call: the AI's teleport is a spell cast and paid
  // for (token-rules.ts); a person at the console moves pieces freely.
  turn?: DmTurn,
): ToolResult {
  const board = getActiveBoard(campaign.id);
  if (!board) {
    return { error: "There is no board on the table.", retry: true };
  }
  const map = getBattleMapForEncounter(board.id);
  if (!map) {
    return { error: "This board has no battle map.", retry: true };
  }
  let args: z.infer<typeof teleportArgsSchema>;
  try {
    args = teleportArgsSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: a teleport needs token, x and y.", error, rawArguments);
  }
  const token = resolveAnyToken(map, board.id, args.token, sheets, sheetsById);
  if (!token) {
    return unknownCombatant(map, args.token);
  }
  const square = teleportSquareRefusal(map, token, args.x, args.y, null);
  if (square) {
    return square;
  }
  const distanceFeet = Math.max(Math.abs(args.x - token.x), Math.abs(args.y - token.y)) * TILE_FEET;
  const spender = args.spell && args.casterCharacterId ? resolveSheetRef(args.casterCharacterId, sheets, sheetsById) : null;
  // The move a feature's spend paid for moves who the feature moves: its
  // spender, or a willing creature (willing-move.ts). Refused, the credit
  // waits for the right token. A person at the console moves pieces freely,
  // and the table's own npc and prop pieces are the GM's call.
  const notTheirs = turn?.actor === "ai" && spender && args.spell ? paidMoveRefusal(campaign.id, spender, args.spell, token) : null;
  if (notTheirs) {
    return { error: notTheirs, retry: true };
  }
  const featureFeet = spender && args.spell ? featureTeleportFeet(spender.id, args.spell, token.refId, turn?.actor !== "ai" || unaskedPiece(token)) : null;
  // Shadow Step lands in dim light or darkness (mt-mr-spends.ts).
  const landing = spender && args.spell && featureFeet !== null ? featureLandingRefusal(campaign.id, spender, args.spell, { x: args.x, y: args.y }) : null;
  if (landing) {
    return landing;
  }
  // The horror classes' rules on a teleport (Warden of the Threshold, Walk
  // Between's "a space you can see": src/lib/dm/genre-a-horror-wards.ts).
  const warded = horrorTeleportRefusal(campaign.id, map, token, { x: args.x, y: args.y }, args.spell);
  if (warded) {
    return warded;
  }
  // A legendary action that bought the jump (a sphinx's or a solar's
  // Teleport) gives its reach and has paid for it.
  const live = token.kind === "enemy" ? getActiveEncounter(campaign.id) : null;
  const legendaryFeet = live ? (livePurchase(live.legendary, { turn: turnKey(live), round: live.round }, token.refId)?.teleportFeet ?? null) : null;
  const rangeFeet = legendaryFeet ?? featureFeet ?? (args.spell ? teleportRangeFeet(args.spell) : null) ?? args.rangeFeet;
  if (rangeFeet !== undefined && rangeFeet !== null && distanceFeet > rangeFeet) {
    return {
      error: `(${args.x},${args.y}) is ${distanceFeet} ft away, past the ${rangeFeet} ft range. Pick a tile within range.`,
      retry: true,
    };
  }
  // A feature that goes only between shadows (Shadow Walk) asks the light
  // at both ends of the teleport its spend paid for (ar-ws-shadow-light.ts).
  const lit = spender && args.spell && featureFeet !== null && goesBetweenShadows(spender, args.spell) ? shadowsRefusal(campaign.id, map, token, { x: args.x, y: args.y }, args.spell) : null;
  if (lit) {
    return lit;
  }
  // Every refusal above spends nothing; the spell is cast (or the enemy's
  // block checked) only now.
  if (turn?.actor === "ai" && legendaryFeet === null) {
    const refused = payForTeleport(
      campaign,
      turn,
      getActiveEncounter(campaign.id),
      token,
      args,
      sheets,
      sheetsById,
    );
    if (refused) {
      return refused;
    }
  }
  const from = { x: token.x, y: token.y };
  // On record for what answers a teleport (teleport-place.ts).
  placeTeleported(campaign.id, token, { x: args.x, y: args.y });
  // A pet carried off by a teleport stays where it lands: it is no walk its
  // owner's next step calls back to heel (pet-walk.ts callToHeel).
  if (isPetToken(token)) {
    placedByHand(map, { ...token, x: args.x, y: args.y });
  }
  publishBattleMapUpdate(campaign.id);
  publishFx(campaign.id, planTeleportFx({ from, to: { x: args.x, y: args.y }, tokenId: token.id }));
  return {
    ok: true,
    name: token.name,
    from: `(${from.x},${from.y})`,
    at: `(${args.x},${args.y})`,
    distanceFeet,
    note: "No movement was spent; the board already shows the new position.",
  };
}

export function handleSetMovement(
  campaign: Campaign,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  // The AI takes to the air only what has a flying speed; a person at the
  // console keeps a free hand (a turn left out is theirs).
  turn?: Pick<DmTurn, "actor">,
): ToolResult {
  const board = getActiveBoard(campaign.id);
  if (!board) {
    return { error: "There is no board on the table.", retry: true };
  }
  const map = getBattleMapForEncounter(board.id);
  if (!map) {
    return { error: "This board has no battle map.", retry: true };
  }
  let args: z.infer<typeof movementArgsSchema>;
  try {
    args = movementArgsSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: set_movement needs token and movement (walk, fly or burrow).", error, rawArguments);
  }
  const token = resolveAnyToken(map, board.id, args.token, sheets, sheetsById);
  if (!token) {
    return unknownCombatant(map, args.token);
  }
  if (token.movement === args.movement) {
    return { ok: true, name: token.name, movement: args.movement, note: "Already so." };
  }
  // A pet's figure flies while the pet can and walks while it cannot
  // (pet-token.ts), so another way of going would not last the call.
  if (isPetToken(token)) {
    return { error: `${token.name} ${token.movement === "fly" ? "flies while it is able to, and comes down when it cannot" : "goes on foot, having no way to fly just now"}: the board sees to that by itself. Nothing changed.`, refused: "rules" };
  }
  if (turn?.actor === "ai" && args.movement === "fly" && flightOf(board.id, token) === null) {
    return {
      error: `${token.name} has no flying speed, so they cannot take to the air: a creature flies with a flying speed (the Fly spell, wings, a flying Wild Shape form, a stat block's fly). Nothing changed.`,
      refused: "rules",
    };
  }
  setTokenMovement(token.id, args.movement);
  publishBattleMapUpdate(campaign.id);
  // Back on foot over the drop: it falls (drops.ts).
  const fell = args.movement === "walk" ? settleDrops(campaign) : [];
  return {
    ok: true,
    name: token.name,
    movement: args.movement,
    ...(fell.length ? { fell } : {}),
    note:
      args.movement === "fly"
        ? `${token.name} is airborne: ground hazards and tremorsense no longer apply.`
        : args.movement === "burrow"
          ? `${token.name} is underground: unseen from above unless it surfaces.`
          : `${token.name} is back on foot.`,
  };
}

// ---- move_token tool ----

export const moveTokenTool: ToolDef = {
  type: "function",
  function: {
    name: "move_token",
    description:
      "Move a combatant on the battle map. A walk (no forced): an enemy taking its movement, or a character on their own turn, either an AI companion or a player character walking the move their player just declared; it spends their speed (standing from prone too) and draws opportunity attacks. A forced move (forced:true): a character pushed, pulled, or carried. A teleport (teleport:true): to an open, empty tile WITHOUT walking (Misty Step, a portal, a trap door), by spell with casterCharacterId for a character's (the server casts it and refuses a jump past its range), casterEnemyId with enemyAbility or spell for an enemy's, or cause 'hazard'. The server enforces walls, occupancy, speed, fear and squeezing, and clamps a move to the farthest legal tile toward the target.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        token: {
          type: "string",
          description:
            "Character or enemy name or id, exactly as shown on the battle map in GAME STATE.",
        },
        x: { type: "integer", description: "Destination column." },
        y: { type: "integer", description: "Destination row." },
        forced: {
          type: "boolean",
          description: "True only when a character is moved against their will.",
        },
        disengage: {
          type: "boolean",
          description:
            "An enemy Disengages before it walks, so leaving reach draws no opportunity attack. Its action, or a bonus action with Nimble Escape.",
        },
        drag: {
          type: "boolean",
          description:
            "An enemy drags the character it grapples, keeping the grapple; without drag, leaving reach lets go. The server halves its speed as the rules say.",
        },
        careful: { type: "boolean", description: "Half speed: no save in caltrops or ball bearings." },
        teleport: { type: "boolean", description: "No walking and no movement spent." },
        spell: { type: "string", description: "A teleport's spell (Misty Step), or the feature a character spent on it." },
        casterCharacterId: { type: "string", description: "Its caster: exact characterId from GAME STATE." },
        casterEnemyId: { type: "string", description: "Or its user: exact enemyId from GAME STATE." },
        enemyAbility: { type: "string", description: "An enemy's teleport ability, named as on its stat block (Fey Step), when it is no spell." },
        cause: { type: "string", enum: ["hazard"], description: "A teleport no spell made (a trap door, a portal)." },
        rangeFeet: { type: "integer", minimum: 5, maximum: 1000, description: "A teleport spell's range, if the server does not know it." },
        reason: { type: "string", description: "Short in-fiction cause." },
      },
      required: ["token", "x", "y"],
    },
  },
};

const moveArgsSchema = z.object({
  token: z.string(),
  x: z.coerce.number().int(),
  y: z.coerce.number().int(),
  forced: z.coerce.boolean().optional(),
  disengage: z.coerce.boolean().optional(),
  drag: z.boolean().optional(),
  careful: z.boolean().optional(),
  reason: z.string().optional(),
});

function resolveMoveTarget(
  map: BattleMap,
  encounterId: string,
  ref: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): { token: BattleToken; kind: "pc" | "enemy"; enemy?: EncounterEnemy; sheet?: CharacterSheet } | null {
  const trimmed = boardTokenById(map, ref.trim())?.refId ?? ref.trim();
  const sheet = resolveSheetRef(trimmed, sheets, sheetsById);
  if (sheet) {
    // An independent mount stands on its rider's token (db/battle-maps.ts
    // getTokenByRef), so the creature asked for is kept beside it.
    const token = getTokenByRef(map.id, sheet.id);
    return token ? { token, kind: "pc", sheet } : null;
  }
  const enemies = listEnemies(encounterId);
  // By its whole name only, as resolveAnyToken reads it: "A" (gpt-oss-20b
  // meaning Avery) once walked Bandit 1, the first name with an "a" in it.
  const enemy =
    enemies.find((entry) => entry.id === trimmed) ??
    enemies.find((entry) => copyNamed(entry.displayName, textKey(trimmed)));
  if (!enemy || enemy.status !== "alive") {
    return null;
  }
  const token = getTokenByRef(map.id, enemy.id);
  // Grappled/restrained/stunned... = speed 0; the budget clamp refuses the
  // move with the standard "no movement left" error.
  return token ? { token, kind: "enemy", enemy } : null;
}

// The squares of a path up to and including the one landed on.
function walkedPart(path: Array<{ x: number; y: number }>, landing: { x: number; y: number }) {
  const at = path.findIndex((step) => step.x === landing.x && step.y === landing.y);
  return at >= 0 ? path.slice(0, at + 1) : path;
}

function scoutScene(campaign: Campaign, scene: Encounter, rawArguments: string): ToolResult | null {
  const map = getBattleMapForEncounter(scene.id);
  try {
    return map ? movePet(campaign, scene, map, moveArgsSchema.parse(JSON.parse(rawArguments || "{}"))) : null;
  } catch {
    return null;
  }
}

export function handleMoveToken(
  campaign: Campaign,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  turn: Pick<DmTurn, "id" | "actor">,
  // A legendary move (src/lib/dm/legendary-play.ts): this many squares, none
  // of the creature's own turn's movement, opportunity attacks only when the
  // option provokes them, aloft for a flight. A move_token after a
  // legendary_action that bought a move reads the same from the purchase.
  legendaryMove?: { tiles: number; provokes: boolean; fly: boolean },
): ToolResult {
  const encounter = getActiveEncounter(campaign.id);
  // A pet is sent about a scene's board too: that is what scouting is.
  const stage = encounter ? null : getActiveBoard(campaign.id);
  const scouted = stage ? scoutScene(campaign, stage, rawArguments) : null;
  if (scouted) {
    return scouted;
  }
  if (!encounter) {
    return fightOverRefusal(campaign.id) ?? { error: "No active encounter: there is no board to move tokens on. Call start_encounter first, or move the party with move_party.", retry: true };
  }
  const map = getBattleMapForEncounter(encounter.id);
  if (!map) {
    return { error: "This encounter has no battle map.", retry: true };
  }
  let args: z.infer<typeof moveArgsSchema>;
  try {
    args = moveArgsSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: move_token needs token, x, and y.", error, rawArguments);
  }
  // An Echo Knight's echo is no combatant: it moves by its own rule (mt-fb-echo.ts).
  const echoMoved = moveEcho(campaign, encounter, map, args);
  if (echoMoved) {
    return echoMoved;
  }
  // A Scribes wizard's spellbook mind moves for their bonus action (scribe-mind.ts).
  const mindMoved = moveMind(campaign, encounter, map, args);
  if (mindMoved) {
    return mindMoved;
  }
  // A familiar, a companion, a drake or a story pet on its own feet (pet-walk.ts).
  const petMoved = movePet(campaign, encounter, map, args);
  if (petMoved) {
    return petMoved;
  }
  const resolved = resolveMoveTarget(map, encounter.id, args.token, sheets, sheetsById);
  if (!resolved) {
    return unknownCombatant(map, args.token);
  }
  const allowance =
    resolved.kind === "enemy" && resolved.enemy && !args.forced
      ? (legendaryMove ?? livePurchase(encounter.legendary, { turn: turnKey(encounter), round: encounter.round }, resolved.enemy.id)?.move ?? null)
      : null;
  if (resolved.kind === "pc" && !args.forced) {
    // An AI companion walks on its own turn as a player walks from the
    // board: its speed, standing from prone, fear, opportunity attacks. So
    // does a character whose player just typed the move on their own turn,
    // and a companion a player commands, once they have given the order.
    const walker = resolveSheetRef(args.token, sheets, sheetsById);
    const fresh = walker ? (getSheetById(walker.id) ?? walker) : null;
    const declared = fresh && turn.actor === "ai" && declaredThisTurn(campaign.id, fresh.id);
    // Their own turn, not one held for the enemies before them (held-turn.ts
    // ownTurnOf): the pointer resting on them while the goblins act is the
    // goblins' turn.
    const ownTurn = Boolean(fresh && ownTurnOf(encounter, fresh.id));
    // A player who said their character stays put is not walked, whatever
    // else they asked for (src/lib/dm/player-word-logic.ts).
    const held = fresh && ownTurn ? walkHeld(campaign.id, turn, fresh, " Nothing was moved.") : null;
    if (held) {
      return held;
    }
    if (fresh && (aiPlaysSheet(campaign, fresh) || declared) && ownTurn) {
      // The AI's move for a player's hero asks before it draws an
      // opportunity attack (provoking-move-logic.ts); a companion it plays
      // is its own to risk.
      const askFirst = turn.actor === "ai" && !aiPlaysSheet(campaign, fresh) ? turn.id : undefined;
      const walked = walkCharacter(campaign, encounter, map, fresh, resolved.token, { x: args.x, y: args.y }, { drag: args.drag, careful: args.careful, ...(askFirst ? { askFirst } : {}) });
      return askFirst && !("error" in walked) ? { ...walked, ...friendInTheLine(campaign, encounter, map, fresh) } : walked;
    }
    // The move a character readied releases off their turn, by whoever runs
    // the table (readied-release.ts: their reaction, up to their speed).
    // A readied move, or Road Rage's move as an ally drops (genre-gb-road-rage.ts).
    if (fresh && (readiedHeld(fresh)?.holds === "move" || roadRaging(fresh)) && !ownTurn) {
      return walkCharacter(campaign, encounter, map, fresh, resolved.token, { x: args.x, y: args.y }, { drag: args.drag, careful: args.careful });
    }
    // Off their own turn, a character in the order is the game saying no, as
    // pc_attack and take_action say it (can-act.ts): answered as a retry that
    // named forced:true, it invited the model to send the walk again as a
    // push. The retry below stays for a walk on their turn nobody declared.
    const placed = encounter.orderReady && encounter.order.some((entry) => entry.kind === "pc" && entry.characterId === fresh?.id);
    if (fresh && placed && !ownTurn) {
      const heldOff = heldTurnRefusal(encounter, fresh);
      if (heldOff) {
        return heldOff;
      }
      const able = canAct({ sheet: fresh, encounter, kind: "move" });
      if (!able.ok) {
        return toolError(able);
      }
    }
    return {
      error: fresh?.isCompanion && aiPlaysSheet(campaign, fresh)
        ? `${resolved.token.name} walks on their own turn only; pass forced:true when something pushes, drags, or carries them.`
        : fresh?.isCompanion
          ? `${resolved.token.name} follows their player's orders in fights; move_token walks them on their own turn only, for the move that player just declared. Pass forced:true only when something pushes, drags, or carries them.`
          : `${resolved.token.name} is a player character; players move their own tokens, and move_token walks one only on their own turn, for the move their player just declared. Pass forced:true only when something pushes, drags, or carries them.`,
      retry: true,
    };
  }
  // On their own turn the player moves from the board; a "forced" move here
  // is the model walking a character for them (issue 17: a token that moved
  // with no input). Pushes and drags happen on somebody else's turn, and the
  // goblins' pass before a hero is theirs though the pointer already rests
  // on the hero (held-turn.ts ownTurnOf): a goblin's shove of Brom then was
  // refused as Brom walking himself.
  // An independent mount's token is its rider's: on the mount's own turn a
  // forced move by its name carried the pair past its speed, as the token's
  // owner (the rider) was the one whose turn was asked about.
  if (resolved.kind === "pc" && args.forced && encounter.orderReady) {
    const own = [resolved.sheet, { id: resolved.token.refId, name: resolved.token.name }].find((who) => who && ownTurnOf(encounter, who.id));
    if (own) {
      return {
        error: `It is ${own.name}'s own turn; they move their own token from the board (a companion walks with move_token and no forced). Forced movement is for a push, drag or carry on someone else's turn.`,
        retry: true,
      };
    }
  }
  // Who is moving, which is not always whose token moves: an enemy's mount
  // stands on its rider's token (issue 1055, ruling 1), and the walk, its
  // opportunity attacks and its turn are the mount's.
  const moverId = resolved.kind === "enemy" && resolved.enemy ? resolved.enemy.id : resolved.token.refId;
  const moverName = resolved.kind === "enemy" && resolved.enemy ? resolved.enemy.displayName : resolved.token.name;
  if (args.forced && chainedInPlace(moverId)) {
    return { error: `${moverName} cannot be moved: ${CHAINED_IN_PLACE}.`, refused: "rules" };
  }
  // A rider is carried (ruling 2): the pair moves on its mount's turn.
  const ridden = resolved.enemy?.ridesEnemyId && !args.forced ? getEnemy(resolved.enemy.ridesEnemyId) : null;
  if (ridden) {
    return {
      error: ridden.ledBy === resolved.enemy?.id
        ? `${moverName} rides ${ridden.displayName}, a controlled mount, and moves on its legs: on ${moverName}'s turn call move_token for ${ridden.displayName}, which walks the pair at ${ridden.displayName}'s speed. Nothing was moved.`
        : `${moverName} rides ${ridden.displayName} and has no movement of its own: the pair moves on ${ridden.displayName}'s turn, with move_token for ${ridden.displayName}. Nothing was moved.`,
      refused: "rules",
    };
  }
  // An enemy walking is an enemy acting: a surprised one stands where it is
  // through round 1, on its own (lost) turn too, which the reaction's
  // question let pass once the pointer had gone by its place. A legendary
  // move is spent on another creature's turn, and asks as a reaction does. A
  // push or a drag moves whoever it moves.
  if (resolved.kind === "enemy" && resolved.enemy && !args.forced) {
    const allowed = canEnemyAct({ enemy: resolved.enemy, encounter, kind: allowance ? "reaction" : "move" });
    if (!allowed.ok && allowed.reason === "surprised") {
      return toolError(allowed);
    }
    // Movement belongs to its turn, and every turn now brings its own
    // (advancePointer): a walk taken before its turn would be given back when
    // its turn starts. A legendary creature may still move on a legendary
    // action.
    const early = encounter.legendary.pools[resolved.enemy.id] ? null : enemyTurnRefusal(encounter, resolved.enemy, turn);
    if (early) {
      return early;
    }
  }
  if (args.x < 0 || args.y < 0 || args.x >= map.width || args.y >= map.height) {
    return { error: `(${args.x},${args.y}) is outside the ${map.width}x${map.height} map.`, retry: true };
  }

  const tokens = listTokens(map.id);
  // Large creatures cover their whole footprint, so an ogre neither walks
  // through a one-tile gap nor stops where its second row would overlap.
  const enemiesById = new Map(listEnemies(encounter.id).map((enemy) => [enemy.id, enemy]));
  const footprints = footprintLookup(enemiesById);
  const occupied = occupiedTiles(map, tokens, resolved.token, footprints);
  const moverFootprint = footprints(resolved.token);
  if (occupied.has(tileIndex(map.width, args.x, args.y))) {
    return { error: `(${args.x},${args.y}) is occupied by another combatant.`, retry: true };
  }
  // A push, a drag or a carry that names a rider takes the rider alone out of
  // the saddle, and the mount stays (issue 1055, ruling 6:
  // enemy-rider-falls.ts). The rider is its own size on the way, and a square
  // inside its mount's space sets it down just outside.
  if (args.forced && resolved.kind === "enemy" && resolved.enemy?.ridesEnemyId) {
    const rider = resolved.enemy;
    const way = findPath(map.terrain, map.width, map.height, occupied, resolved.token, { x: args.x, y: args.y }, 1, resolved.token.movement === "fly", withBrink(false));
    if (!way) {
      return { error: `No path to (${args.x},${args.y}); walls block the way.`, retry: true };
    }
    const from = { x: resolved.token.x, y: resolved.token.y };
    const together = movedWithMount(campaign.id, rider);
    const out = forcedEnemyMove(campaign, map.id, rider, { x: args.x, y: args.y });
    if (out) {
      publishBattleMapUpdate(campaign.id);
      releaseGrapplesOutOfReach(campaign);
      // Out over the drop, the rider falls (drops.ts).
      const zoneEffects = [...(together ? [] : zonesAfterMove(campaign, encounter.id, { kind: "enemy", refId: rider.id }, from, walkedPart(way, out.at), { forced: true })), ...settleDrops(campaign)];
      return {
        ok: true,
        name: moverName,
        at: `(${out.at.x},${out.at.y})`,
        ...(zoneEffects.length ? { zoneEffects } : {}),
        note: together
          ? `${moverName} went with its mount, which this call already moved: the pair moved as one, and the rider saves once to stay on.`
          : `${moverName} was taken out of the saddle and lies prone at (${out.at.x},${out.at.y}); its mount stays where the pair stood. No save to stay mounted.`,
      };
    }
  }
  // The same for a character (pc-rider-push.ts): named by their own id they
  // are the rider. A creature mount that keeps its own turn is named by its
  // own, which is the mount moved, answered below with the pair on it.
  if (args.forced && resolved.kind === "pc" && resolved.sheet?.id === resolved.token.refId && getMounts(campaign.id)[resolved.sheet.id]) {
    const rider = resolved.sheet;
    if (wentWithMount(campaign.id, rider.id)) {
      return {
        ok: true,
        name: moverName,
        at: `(${resolved.token.x},${resolved.token.y})`,
        note: `${moverName} went with their mount, which this call already moved: the pair moved as one, and the rider saves once to stay on.`,
      };
    }
    const way = findPath(map.terrain, map.width, map.height, occupied, resolved.token, { x: args.x, y: args.y }, 1, resolved.token.movement === "fly", withBrink(false));
    if (!way) {
      return { error: `No path to (${args.x},${args.y}); walls block the way.`, retry: true };
    }
    const from = { x: resolved.token.x, y: resolved.token.y };
    const out = pushedFromSaddle(campaign, map, rider.id, { x: args.x, y: args.y });
    if (out) {
      publishBattleMapUpdate(campaign.id);
      releaseGrapplesOutOfReach(campaign);
      const leashesEnded = afterMoveLeashes(campaign);
      const zoneEffects = [...zonesAfterMove(campaign, encounter.id, { kind: "pc", refId: rider.id }, from, walkedPart(way, out.at), { forced: true }), ...settleDrops(campaign)];
      return {
        ok: true,
        name: moverName,
        at: `(${out.at.x},${out.at.y})`,
        ...(zoneEffects.length ? { zoneEffects } : {}),
        ...(leashesEnded.length ? { released: leashesEnded.join(" ") } : {}),
        note: `${moverName} was taken out of the saddle and is at (${out.at.x},${out.at.y}); their mount stays where the pair stood. No save to stay mounted.`,
      };
    }
  }
  // An enemy walking on its own passes its allies and squeezes where it
  // must (enemy-approach.ts enemyMoveTraits); a forced move does neither.
  // A push may carry a creature out over the drop, and the GM may walk a
  // character off the edge (they find an unseen platform or fall: drops.ts);
  // an enemy walking on its own keeps to the ground.
  const traits =
    resolved.kind === "enemy" && !args.forced
      ? enemyMoveTraits(map.width, tokens, allowance?.fly ? { ...resolved.token, movement: "fly" } : resolved.token, encounter.id)
      : withBrink(false);
  // A frightened or turned enemy takes a way that never comes nearer what
  // it fears, when there is one: the cheapest path stepped closer first, and
  // the walk stopped there (issue #621, a turned zombie that could not run).
  const feared = resolved.kind === "enemy" && resolved.enemy && !args.forced
    ? fearSourcesAt(map.id, resolved.enemy.conditions, resolved.enemy.conditionMeta as Record<string, ConditionMeta>)
    : [];
  const pathAvoiding = (blocked: Set<number>) =>
    findPath(map.terrain, map.width, map.height, blocked, resolved.token, { x: args.x, y: args.y }, moverFootprint, resolved.token.movement === "fly" || Boolean(allowance?.fly), traits);
  const path =
    (feared.length ? pathAvoiding(new Set([...occupied, ...nearerAnySquares(map.width, map.height, resolved.token, feared)])) : null) ??
    pathAvoiding(occupied);
  if (!path) {
    return {
      error:
        moverFootprint > 1
          ? `No path to (${args.x},${args.y}) for a creature ${moverFootprint} squares wide; walls or others block the way.`
          : `No path to (${args.x},${args.y}); walls block the way.`,
      retry: true,
    };
  }

  // Forced movement ignores speed (the force decides the distance); normal
  // enemy movement clamps to the turn's remaining budget along the path.
  let landing = { x: args.x, y: args.y };
  let spent = 0;
  let clamped = false;
  // Dragging the character it grapples halves its speed (drag-move.ts), and
  // so does walking carefully; a creature pushed or carried chooses neither.
  const drag = args.drag && !args.forced && resolved.enemy ? enemyDrag(campaign.id, resolved.enemy, tokens) : null;
  if (drag && "error" in drag) {
    return toolError(drag);
  }
  // An enemy walking on its own: its movement this turn with its Dashes
  // counted, and the Disengage it took earlier in the turn (issue #621).
  // A forced move is clamped by the same count, as it always was, and
  // stands, fears and Disengages nothing.
  const move = resolved.kind === "enemy" && resolved.enemy ? enemyMoveBudget(encounter, resolved.enemy, resolved.token) : null;
  const walking = move !== null && !args.forced;
  // Swallowed, as a character is (swallow.ts): no walk inside a living
  // creature, and out of a dead one the walk is the climb out of its corpse.
  const climb = walking && resolved.enemy ? swallowRowWalk(campaign, encounter, resolved.enemy, move?.tilesLeft ?? 0) : null;
  if (climb) {
    return climb;
  }
  let standCost = 0;
  let aggressiveCut = false;
  let approachCut = false;
  // Careful: at half speed, so caltrops and ball bearings ask no save.
  const careful = Boolean(args.careful) && !args.forced;
  const factor = walkCostFactor(drag?.factor ?? 1, careful);
  if (resolved.kind === "enemy") {
    // Walking on its own: a prone creature stands first for half its speed,
    // and a frightened one never steps closer to what it fears. Standing is
    // worked out here and made only once the walk and its Disengage hold:
    // a refused walk stood the creature up all the same.
    let steps = path;
    let fearCut = false;
    // Prone with less than half its speed left, it cannot stand and only
    // crawls, every square costing one more (SRD 5.1, Being Prone): it
    // walked at full cost, still prone.
    let crawls = false;
    if (walking && resolved.enemy) {
      const stand = standUpCost(encounter.id, resolved.enemy);
      crawls = stand === null && resolved.enemy.conditions.some((entry) => isConditionNamed(entry, "prone"));
      standCost = stand ?? 0;
      steps = awayFromFear(
        resolved.token,
        path,
        feared,
      );
      fearCut = steps.length < path.length;
      // Aggressive's speed goes only toward a hostile it can see, and
      // Command's Approach only toward the caster (enemy-aggressive.ts).
      const rushed = aggressiveSteps(encounter, map, resolved.enemy, resolved.token, steps, traits);
      const drawn = approachSteps(map, resolved.enemy, resolved.token, rushed.steps);
      steps = drawn.steps;
      aggressiveCut = rushed.cut;
      approachCut = drawn.cut;
    }
    const budget = Math.floor(Math.max(0, (allowance ? allowance.tiles : (move?.tilesLeft ?? 0)) - standCost) / factor);
    const walk = walkPathWithBudget(map.terrain, map.width, steps, budget, crawls ? crawlingTraits(traits) : traits, resolved.token, moverFootprint > 1 ? { height: map.height, occupied, footprint: moverFootprint } : undefined);
    if (!walk.at && allowance) {
      return { error: `${moverName} cannot get anywhere toward (${args.x},${args.y}) on its legendary move (${allowance.tiles * 5} ft).${stillAt(tokens, resolved.token)}`, refused: "rules" };
    }
    if (!walk.at) {
      const words = move && resolved.enemy ? speedWords(move.speedTiles, enemyTurnEntry(encounter, resolved.enemy.id)) : "speed 0 ft";
      const why = approachCut
        ? ", and Command draws it only toward its caster"
        : aggressiveCut
          ? ", and Aggressive carries it only toward a hostile creature it can see"
          : fearCut
            ? ", and it will not move closer to what it fears"
            : "";
      return {
        error: `${moverName} has no movement left this turn (${words})${why}.${stillAt(tokens, resolved.token)}`,
        refused: "rules",
      };
    }
    landing = walk.at;
    spent = walk.spent * factor;
    clamped = !walk.reachedEnd || aggressiveCut || approachCut;
    // Its own walk keeps to a leash on it (condition-leash.ts): Champion
    // Challenge's "cannot move more than 30 feet away".
    const leashed = !args.forced && resolved.enemy ? (leashRefusal(map.id, resolved.enemy, resolved.token, landing) ?? duelRefusal(campaign, map.id, resolved.enemy.id, resolved.token, landing)) : null;
    if (leashed) {
      return leashed;
    }
  }
  const origin = { x: resolved.token.x, y: resolved.token.y };
  const carried = drag ? dragLandings({ map, tokens, mover: resolved.token, landing, walked: [origin, ...walkedPart(path, landing)], held: drag.held, footprintOf: footprints }) : [];
  if (!carried) {
    return { error: `There is no room beside (${landing.x},${landing.y}) to set down the character ${moverName} drags. Choose another square.`, retry: true };
  }
  // Disengage first, paid for (enemy-actions.ts): then leaving reach draws
  // nothing, on this walk and every later one this turn. Every refusal is
  // above: nothing has changed until here.
  let disengaged: string | null = walking && move.disengaged ? "its Disengage earlier this turn" : null;
  let closesOwedTurn = false;
  if (args.disengage && walking && resolved.enemy && !disengaged && !allowance) {
    const paid = spendEnemyDisengage(campaign.id, resolved.enemy);
    if ("error" in paid) {
      return toolError(paid);
    }
    disengaged = paid.how;
    closesOwedTurn = Boolean(paid.closesOwedTurn);
  }
  if (standCost && resolved.enemy) {
    standUpIfProne(encounter.id, resolved.enemy);
  }
  // An enemy breaking away from a character eats their opportunity attack,
  // exactly as the reverse does when a player walks off. Forced movement
  // (a shove, a gust of wind) provokes nothing. Taken before the token moves:
  // a hit that leaves its speed at 0 (Sentinel, Hold the Line) or drops it
  // ends the walk on the square the swing was taken on. The token used to go
  // the whole way first, so a goblin Orin's Sentinel stopped still stood at
  // the far end, with movement to spare.
  const struck =
    resolved.kind === "enemy" && !args.forced && (!allowance || allowance.provokes)
      ? resolvePcOpportunityWalk(
          campaign,
          moverId,
          origin,
          landing,
          walkedPart(path, landing),
          Boolean(disengaged),
          // Picket Stance strikes a walker that Disengaged (genre-b-mystery-enforcer.ts).
          picketHolds,
        )
      : { notes: [] as string[] };
  const opportunity = struck.notes;
  const stoppedAt = struck.stoppedAt ?? null;
  const intended = landing;
  if (stoppedAt) {
    landing = stoppedAt;
  }
  // The squares actually walked: none when it was stopped where it began.
  const walked = stoppedAt && stoppedAt.x === origin.x && stoppedAt.y === origin.y ? [] : walkedPart(path, landing);
  // What it drags comes with it only as far as it got; with no room there,
  // they stay where they are.
  const carriedNow = stoppedAt && drag
    ? (walked.length ? (dragLandings({ map, tokens, mover: resolved.token, landing, walked: [origin, ...walked], held: drag.held, footprintOf: footprints }) ?? []) : [])
    : carried;
  moveToken(
    resolved.token.id,
    landing.x,
    landing.y,
    resolved.kind === "enemy" && !allowance
      ? (getTokenByRef(map.id, moverId)?.movedThisRound ?? resolved.token.movedThisRound) + spent
      : (getTokenByRef(map.id, moverId)?.movedThisRound ?? resolved.token.movedThisRound),
    !args.forced && !allowance?.fly && resolved.token.movement === "walk" ? [origin, ...walked] : undefined,
  );
  // A flight takes it up: it stays aloft where it lands (set_movement).
  if (allowance?.fly && resolved.token.movement !== "fly") {
    setTokenMovement(resolved.token.id, "fly");
  }
  // Dragged along: a character in the saddle leaves it, and their mount
  // stays where the pair stood (drag-move.ts).
  const setDown = setDownDragged(campaign, map, carriedNow, moverName);
  // A push or a carry that moved the pair's token moved the mount against its
  // will: the rider's save to stay on is asked as this call finishes. One
  // that named the rider was answered above, and took them alone.
  if (args.forced && resolved.token.kind === "pc" && (landing.x !== origin.x || landing.y !== origin.y)) {
    mountMoved(campaign.id, moverId);
  }
  // The same for an enemy's mount, named by the forced move
  // (enemy-rider-falls.ts); a forced move that named its rider was answered
  // above, and took the rider alone.
  if (args.forced && resolved.kind === "enemy" && resolved.enemy && (landing.x !== origin.x || landing.y !== origin.y)) {
    enemyMountMoved(campaign.id, resolved.enemy.id);
  }
  // The Disengage and this walk were the turn it was owed; its own turn
  // follows on fresh movement, with no Disengage (enemy-actions.ts
  // spendEnemyDisengage).
  if (closesOwedTurn) {
    resetTurnBudgets(map.id, [moverId]);
    const live = getActiveEncounter(campaign.id);
    if (live) {
      forgetEnemyTurns(live, [moverId]);
      saveEncounter(live);
    }
  }
  publishBattleMapUpdate(campaign.id);
  // Moving two creatures apart ends a grapple between them (src/lib/dm/grapple.ts),
  // and a leash whose source is now too far (condition-leash.ts).
  releaseGrapplesOutOfReach(campaign);
  const leashesEnded = afterMoveLeashes(campaign);
  // A large creature that ended its move where only one size smaller fits is
  // squeezing (SRD 5.1); one that has room again is not.
  if (resolved.kind === "enemy" && resolved.enemy) {
    markSqueezing(campaign.id, resolved.enemy.id, squeezedAt(map.terrain, map.width, map.height, occupied, landing, moverFootprint));
  }
  // The spell areas walked (or pushed) into: their saves and damage (zone-triggers.ts).
  // The creature walking is the one that walked in: a mount under its rider, not the rider whose token it moves.
  const zoneEffects = zonesAfterMove(campaign, encounter.id, { kind: resolved.token.kind, refId: moverId }, origin, walked, { careful, forced: Boolean(args.forced) });
  // Who it came near, on record for what answers a creature moving up (move-near.ts).
  recordMovesNear(campaign.id, tokens, resolved.token, origin, walked);
  // An enemy entering an aura that asks once (Avenging Angel's aura of
  // menace, src/lib/dm/aura-menace.ts): its save as it comes in.
  if (resolved.kind === "enemy" && resolved.enemy) {
    zoneEffects.push(...auraMenaceAsk(campaign, resolved.enemy.id));
  }
  // A character walked across unseen platforms has found them underfoot
  // (unseen.ts), and anyone left over the drop falls (drops.ts).
  if (resolved.token.kind === "pc") {
    addFound(map.id, walked.map((step) => tileIndex(map.width, step.x, step.y)));
  }
  zoneEffects.push(...settleDrops(campaign));
  // Where it stands now: a web, a trap or a floor that opened may have ended
  // the walk short of where it was going, and the storyteller plays on from
  // the square named here. Off the board (down the drop), where it went over.
  const stands = getTokenByRef(map.id, moverId) ?? landing;
  return {
    ok: true,
    name: moverName,
    at: `(${stands.x},${stands.y})`,
    ...(setDown.length ? { dragged: draggedWords(setDown) } : {}),
    ...distancesFrom(tokens, resolved.token, stands),
    ...(zoneEffects.length ? { zoneEffects } : {}),
    ...(leashesEnded.length ? { released: leashesEnded.join(" ") } : {}),
    ...(opportunity.length
      ? {
          opportunityAttacks: opportunity,
          opportunityNote:
            "The server already rolled and applied these; narrate them, and do not call pc_attack for them.",
        }
      : {}),
    ...(stoppedAt
      ? {
          note: getEnemy(moverId)?.status === "alive"
            ? `${moverName} was stopped at (${landing.x},${landing.y}), where the opportunity attack was taken, short of (${intended.x},${intended.y}): its speed is 0 for the rest of the turn.`
            : `${moverName} fell at (${landing.x},${landing.y}), where the opportunity attack was taken, short of (${intended.x},${intended.y}).`,
        }
      : clamped
      ? {
          note: approachCut
            ? `Command draws ${moverName} only toward its caster: it stopped at (${landing.x},${landing.y}) short of (${args.x},${args.y}).`
            : aggressiveCut
              ? `Aggressive carries ${moverName} only toward a hostile creature it can see: it stopped at (${landing.x},${landing.y}) short of (${args.x},${args.y}).`
              : allowance
                ? `Its legendary move goes ${allowance.tiles * 5} ft: ${moverName} stopped at (${landing.x},${landing.y}) short of (${args.x},${args.y}).`
                : `Speed limited the move: ${moverName} stopped at (${landing.x},${landing.y}) short of (${args.x},${args.y}).`,
        }
      : {}),
    ...(disengaged ? { disengaged: `Disengaged with ${disengaged}: no opportunity attacks${opportunity.length ? " but a Sentinel's" : ""}.` } : {}),
    ...(allowance ? { legendaryMove: `A legendary move: none of its own turn's movement spent${allowance.provokes ? "" : ", and no opportunity attacks"}.` } : {}),
    // Read from the creature as it is now: a stop the swing laid is in it.
    ...(walking && resolved.enemy && !allowance ? { movementLeft: movementLeft(campaign.id, getEnemy(resolved.enemy.id) ?? resolved.enemy) } : {}),
  };
}

// A push or a pull that names an enemy rider takes the rider alone (issue
// 1055, ruling 6): the square it is sent to may lie inside its own mount's
// space, which is no obstacle to leaving it (the rider then lands just
// outside). Null when the one named rides nothing; a reason when the push
// that moved its mount a moment ago has already carried it.
function riderNamed(
  campaignId: string,
  targetRef: string,
  shared: BattleToken,
  at: { x: number; y: number },
): { rider: EncounterEnemy; insideMount: boolean } | { reason: string } | null {
  const rider = getEnemy(targetRef);
  if (!rider?.ridesEnemyId || shared.refId !== rider.id) {
    return null;
  }
  if (movedWithMount(campaignId, rider)) {
    return { reason: "it went with its mount, which this already moved: the pair moved as one, and the rider saves once to stay on" };
  }
  const wide = footprintLookup(new Map([[rider.id, rider]]))(shared);
  return { rider, insideMount: at.x >= shared.x && at.x < shared.x + wide && at.y >= shared.y && at.y < shared.y + wide };
}

// The same question of a character (pc-rider-push.ts): the push was given
// their own id, and they ride. Null for a character on foot, for a creature
// mount named by its own id (the pair's token is its rider's), and for a move
// the rider agreed to, which their mount makes with them.
function characterRiderNamed(
  campaignId: string,
  targetRef: string,
  shared: BattleToken,
  at: { x: number; y: number },
  willing: boolean,
): { riderId: string; insideMount: boolean } | { reason: string } | null {
  if (willing || shared.kind !== "pc" || shared.refId !== targetRef || !getMounts(campaignId)[shared.refId]) {
    return null;
  }
  if (wentWithMount(campaignId, shared.refId)) {
    return { reason: "they went with their mount, which this already moved: the pair moved as one, and the rider saves once to stay on" };
  }
  const wide = tokenFootprint(shared);
  return { riderId: shared.refId, insideMount: at.x >= shared.x && at.x < shared.x + wide && at.y >= shared.y && at.y < shared.y + wide };
}

// The character leaves the saddle for `at`, and the mount stays.
function characterLeavesSaddle(campaign: Campaign, map: BattleMap, riderId: string, at: { x: number; y: number }): { moved: true; at: { x: number; y: number } } | { moved: false; reason: string } {
  const thrown = pushedFromSaddle(campaign, map, riderId, at);
  if (!thrown) {
    return { moved: false, reason: "there is no saddle to leave" };
  }
  releaseGrapplesOutOfReach(campaign);
  publishBattleMapUpdate(campaign.id);
  return { moved: true, at: thrown.at };
}

// Why the creature on `target` cannot be set down with its corner at `at`
// by a push or a pull: its whole space must fit, clear of every other
// token's whole space. A rider the effect named goes alone, one square, and
// its own mount's space is no obstacle (ruling 6); the pair's token is the
// mover, so that space is never counted against it.
function forcedLandingRefusal(
  map: BattleMap,
  encounterId: string,
  target: BattleToken,
  at: { x: number; y: number },
  saddle: { insideMount: boolean } | null,
): "edge" | "wall" | "taken" | null {
  const footprints = footprintLookup(new Map(listEnemies(encounterId).map((enemy) => [enemy.id, enemy])));
  // Forced, so it may carry the creature out over the drop (drops.ts).
  const refused = spaceRefusal(map, occupiedTiles(map, listTokens(map.id), target, footprints), at, saddle ? 1 : footprints(target), true);
  return refused === "taken" && saddle?.insideMount ? null : refused;
}

// The rider leaves the saddle for `at`, prone, and the mount stays.
function leavesSaddle(campaign: Campaign, rider: EncounterEnemy, at: { x: number; y: number }): { moved: true; at: { x: number; y: number } } | { moved: false; reason: string } {
  const thrown = shovedFromSaddle(campaign, rider, at);
  if (!thrown) {
    return { moved: false, reason: "there is no saddle to leave" };
  }
  releaseGrapplesOutOfReach(campaign);
  publishBattleMapUpdate(campaign.id);
  return { moved: true, at: thrown.at };
}

// A creature a push or a pull carried out over the drop falls (drops.ts);
// the lines ride on the result for the door that made the push to tell.
type ForcedMove = { moved: true; at: { x: number; y: number }; fell?: string[] } | { moved: false; reason: string };
function overTheEdge(campaign: Campaign, outcome: ForcedMove, refId: string, from: { x: number; y: number }): ForcedMove {
  if (!outcome.moved) {
    return outcome;
  }
  const fell = landPush(campaign, refId, from);
  return fell.length ? { ...outcome, fell } : outcome;
}

// A shove: the target goes one square straight away from whoever pushed it.
// Forced movement, so nothing is spent and nothing is provoked. The square
// has to be open floor with nobody on it; otherwise the target stays.
export function pushTokenAway(
  campaign: Campaign,
  encounterId: string,
  pusherRef: string,
  targetRef: string,
  // The target lets itself be moved (an ally's Telekinetic shove): a rider's
  // mount goes with them, and nobody leaves the saddle.
  willing = false,
): ForcedMove {
  const map = getBattleMapForEncounter(encounterId);
  const pusher = map ? getTokenByRef(map.id, pusherRef) : null;
  const target = map ? getTokenByRef(map.id, targetRef) : null;
  if (!map || !pusher || !target) {
    return { moved: false, reason: "there is no battle map to move it on" };
  }
  if (chainedInPlace(target.refId)) {
    return { moved: false, reason: CHAINED_IN_PLACE };
  }
  // Boiler Plate: an armored, conscious steam knight is not pushed
  // (src/lib/srd/genre-b-steampunk-moves.ts).
  const pushed = target.kind === "pc" ? getSheetById(target.refId) : null;
  if (pushed && pushImmune(pushed)) {
    return { moved: false, reason: `${pushed.name}'s Boiler Plate holds them in place: they cannot be pushed while conscious` };
  }
  const at = {
    x: target.x + Math.sign(target.x - pusher.x),
    y: target.y + Math.sign(target.y - pusher.y),
  };
  const saddle = target.kind === "enemy" ? riderNamed(campaign.id, targetRef, target, at) : characterRiderNamed(campaign.id, targetRef, target, at, willing);
  if (saddle && "reason" in saddle) {
    return { moved: false, reason: saddle.reason };
  }
  // The whole space it goes to (a rider out of the saddle goes alone): read
  // by its corner, a Large creature or a pair on a Large mount was pushed
  // half into whoever stood past its far squares.
  const refused = forcedLandingRefusal(map, encounterId, target, at, saddle);
  if (refused === "edge") {
    return { moved: false, reason: "the edge of the map is behind it" };
  }
  if (refused === "wall") {
    return { moved: false, reason: "a wall is behind it" };
  }
  if (refused === "taken") {
    return { moved: false, reason: "someone stands behind it" };
  }
  if (pushedOnto(map.terrain, map.width, map.height, target, at, saddle ? 1 : tokenFootprint(target)) === "wall") {
    return { moved: false, reason: "it is down in the pit, and the pit's wall is behind it" };
  }
  if (saddle) {
    return overTheEdge(campaign, "rider" in saddle ? leavesSaddle(campaign, saddle.rider, at) : characterLeavesSaddle(campaign, map, saddle.riderId, at), targetRef, { x: target.x, y: target.y });
  }
  moveToken(target.id, at.x, at.y, target.movedThisRound);
  // The pair's token pushed with the pair on it (the mount was named) is a mount moved against its will (mount-moved.ts),
  // unless they let it happen.
  if (target.kind === "pc") {
    if (!willing) {
      mountMoved(campaign.id, target.refId);
    }
  } else if (target.kind === "enemy") {
    enemyMountMoved(campaign.id, targetRef);
  }
  // A push is forced movement, and "the condition also ends if an effect
  // removes the grappled creature from the reach of the grappler ... such
  // as when a creature is hurled away by the thunderwave spell" (SRD 5.1,
  // Grappled). Only a walk asked this, so a hero who shoved the goblin
  // holding them 5 feet back stayed grappled.
  releaseGrapplesOutOfReach(campaign);
  publishBattleMapUpdate(campaign.id);
  return overTheEdge(campaign, { moved: true, at }, targetRef, { x: target.x, y: target.y });
}

// A pull: the target goes one square straight toward whoever pulls it, and
// stops beside them. Forced movement under pushTokenAway's rules: nothing is
// spent, nothing is provoked, and the square must be open floor with nobody
// on it.
export function pullTokenToward(
  campaign: Campaign,
  encounterId: string,
  pullerRef: string,
  targetRef: string,
): ForcedMove {
  const map = getBattleMapForEncounter(encounterId);
  const puller = map ? getTokenByRef(map.id, pullerRef) : null;
  const target = map ? getTokenByRef(map.id, targetRef) : null;
  if (!map || !puller || !target) {
    return { moved: false, reason: "there is no battle map to move it on" };
  }
  if (chainedInPlace(target.refId)) {
    return { moved: false, reason: CHAINED_IN_PLACE };
  }
  if (tilesApart(puller, target) <= 1) {
    return { moved: false, reason: "it is already beside them" };
  }
  const at = {
    x: target.x + Math.sign(puller.x - target.x),
    y: target.y + Math.sign(puller.y - target.y),
  };
  const saddle = target.kind === "enemy" ? riderNamed(campaign.id, targetRef, target, at) : characterRiderNamed(campaign.id, targetRef, target, at, false);
  if (saddle && "reason" in saddle) {
    return { moved: false, reason: saddle.reason };
  }
  // Its whole space, as a push reads it (forcedLandingRefusal).
  const refused = forcedLandingRefusal(map, encounterId, target, at, saddle);
  if (refused === "edge" || refused === "wall") {
    return { moved: false, reason: "a wall is in the way" };
  }
  if (refused === "taken") {
    return { moved: false, reason: "someone stands in the way" };
  }
  if (saddle) {
    return overTheEdge(campaign, "rider" in saddle ? leavesSaddle(campaign, saddle.rider, at) : characterLeavesSaddle(campaign, map, saddle.riderId, at), targetRef, { x: target.x, y: target.y });
  }
  moveToken(target.id, at.x, at.y, target.movedThisRound);
  // The pair's token pulled with the pair on it is a mount moved against its
  // will (mount-moved.ts).
  if (target.kind === "pc") {
    mountMoved(campaign.id, target.refId);
  } else if (target.kind === "enemy") {
    enemyMountMoved(campaign.id, targetRef);
  }
  // A push is forced movement, and "the condition also ends if an effect
  // removes the grappled creature from the reach of the grappler ... such
  // as when a creature is hurled away by the thunderwave spell" (SRD 5.1,
  // Grappled). Only a walk asked this, so a hero who shoved the goblin
  // holding them 5 feet back stayed grappled.
  releaseGrapplesOutOfReach(campaign);
  publishBattleMapUpdate(campaign.id);
  return overTheEdge(campaign, { moved: true, at }, targetRef, { x: target.x, y: target.y });
}

// ---- spatial checks for pc_attack ----

// Sneak Attack's second trigger: another enemy of the target is within 5 ft
// of it and is not incapacitated (SRD 5.1), meaning a PC token other than the
// attacker, standing adjacent, whose sheet is up and able to act; a party
// companion is a PC token too. Null map = no spatial information, so the
// caller falls back to the advantage trigger alone rather than guessing.
export function allyAdjacentToEnemy(
  encounterId: string,
  attackerCharacterId: string,
  enemyId: string,
): boolean {
  const map = getBattleMapForEncounter(encounterId);
  if (!map) {
    return false;
  }
  const target = getTokenByRef(map.id, enemyId);
  if (!target) {
    return false;
  }
  // An ally is a creature of the attacker's side (src/lib/dm/combatant.ts):
  // a companion that turned on the party is no rogue's ally, and a creature
  // the party dominates is.
  const encounter = getEncounter(encounterId);
  const mine = encounter ? sideOf(encounter, "sheet", attackerCharacterId) : "party";
  // A mount under a rider is a creature beside the target too (listStandings).
  return listStandings(map.id).some(
    (token) =>
      token.refId !== attackerCharacterId &&
      token.refId !== enemyId &&
      tilesApart(token, target) <= 1 &&
      allyCanThreaten(token, encounter, mine),
  );
}

// An ally standing up: on the attacker's side, above 0 hit points, alive,
// and not incapacitated.
function allyCanThreaten(token: Pick<BattleToken, "kind" | "refId">, encounter: Encounter | null, side: CombatSide): boolean {
  if (token.kind === "enemy") {
    const enemy = getEnemy(token.refId);
    return Boolean(encounter && enemy && enemy.status === "alive" && !isIncapacitated(enemy.conditions) && sideOf(encounter, "enemy", enemy.id, enemy) === side);
  }
  if (isPetToken(token)) {
    const pet = petOfRef(token.refId)?.pet;
    return Boolean(pet && petStandsAble(pet) && (!encounter || sideOf(encounter, "sheet", token.refId) === side));
  }
  if (token.kind !== "pc") {
    return false;
  }
  const sheet = getSheetById(token.refId);
  return Boolean(
    sheet && sheet.currentHp > 0 && !sheet.deathSaves?.dead && !isIncapacitated(sheet.conditions) && (!encounter || sideOf(encounter, "sheet", sheet.id, sheet) === side),
  );
}

// Read-only range gate for player attacks: PCs are never auto-moved (players
// walk their own tokens), so an out-of-reach attack is refused with the
// distance spelled out. No map = no spatial enforcement. Returns an error
// string, or null when the attack may proceed.
// What the map says about an attack beyond whether it is legal: the cover
// the target enjoys and whether the shot is past its normal range. Returned
// alongside the refusal so pc_attack can fold both into the roll.
export type AttackSpatials = {
  cover: 0 | 2 | 5;
  longRange: boolean;
  // Tiles between the two, and whether the board is under the sky, so the
  // weather riders can be applied (src/lib/srd/weather.ts). Zero and false
  // when there is no board.
  distanceTiles: number;
  outdoors: boolean;
};

export function pcAttackSpatials(
  encounterId: string,
  characterId: string,
  enemyId: string,
  options: { ranged: boolean; rangeTiles: number; thrown: boolean },
  // The square a strike is made from when it is not the attacker's own
  // (Spiritual Weapon's weapon, issue 659): cover is read from there.
  from?: { x: number; y: number },
): AttackSpatials {
  const none: AttackSpatials = { cover: 0, longRange: false, distanceTiles: 0, outdoors: false };
  const map = getBattleMapForEncounter(encounterId);
  if (!map) {
    return none;
  }
  const own = getTokenByRef(map.id, characterId);
  const target = getTokenByRef(map.id, enemyId);
  // An Echo Knight's melee attack is made from their echo's square when it is
  // the nearer (mt-fb-echo.ts echoStrikeFrom, as checkPcAttackRange reads it).
  from ??= own && target && !options.ranged ? (echoStrikeFrom(map.id, characterId, target) ?? undefined) : undefined;
  const attacker = own && from ? { ...own, x: from.x, y: from.y } : own;
  if (!attacker || !target) {
    return none;
  }
  // Nearest square to nearest square: a Large target's space is four squares.
  // Cover is read to the one of them the attacker sees best.
  const distance = tilesApart(attacker, target);
  return {
    // Blade Barrier's three-quarters cover counts as a wall's (zone-rules.ts).
    cover: Math.max(coverBetweenSpaces(map.terrain, map.width, map.height, spaceOf(attacker), spaceOf(target)), zoneCoverBetween(encounterId, characterId, enemyId, from)) as 0 | 2 | 5,

    // Past the weapon's normal range but inside its long range: the SRD
    // penalty is disadvantage, and checkPcAttackRange allows up to double.
    longRange: pastNormalRange(options, distance),
    distanceTiles: distance,
    outdoors: map.outdoors,
  };
}

export function checkPcAttackRange(
  encounterId: string,
  characterId: string,
  enemyId: string,
  options: {
    ranged: boolean;
    rangeTiles: number;
    reachTiles: number;
    thrown: boolean;
    // The weapon's printed long range. Absent, the attack reaches twice its
    // normal range, which is what an attack-roll spell and a homebrew weapon
    // saved without one still do.
    longRangeTiles?: number;
    // The square the attack is made from when it is not the attacker's own
    // (a Scribes wizard's spell from their spellbook mind, scribe-mind.ts).
    from?: { x: number; y: number };
  },
): (ToolError & { closeIn?: string }) | null {
  const encounter = getEncounter(encounterId);
  const map = getBattleMapForEncounter(encounterId);
  if (!encounter || !map) {
    return null;
  }
  const own = getTokenByRef(map.id, characterId);
  const target = getTokenByRef(map.id, enemyId);
  if (!own || !target) {
    return null;
  }
  // "Make any attack of the Attack action from its space": an Echo Knight's
  // melee attack is measured from their echo's square when it is the nearer
  // (mt-fb-echo.ts echoStrikeFrom).
  const echoAt = options.from ?? (options.ranged ? null : echoStrikeFrom(map.id, characterId, target));
  const attacker = echoAt ? { ...own, ...echoAt } : own;
  const distance = tilesApart(attacker, target);
  const maxTiles = longRangeTilesOf(options);
  const sighted = hasLineOfSightBetween(map.terrain, map.width, spaceOf(attacker), spaceOf(target));

  if (!options.ranged && distance <= options.reachTiles) {
    // In reach. Toe to toe nothing can stand between; a reach weapon at 10
    // feet does not strike through the wall square in the middle.
    return distance <= 1 || sighted
      ? null
      : { error: `A wall stands between ${attacker.name} and ${target.name}; the blow cannot reach through it. They must move their token to a clear line first or pick another target.`, retry: true };
  }
  // The SRD long-range rule: past its normal range a weapon shoots at
  // disadvantage out to its long range. Past that it cannot reach at all.
  if ((options.ranged || options.thrown) && distance <= maxTiles) {
    return sighted
      ? null
      : { error: `${attacker.name} has no line of sight to ${target.name}; something blocks the shot. They must move their token to a sightline first or pick another target.`, retry: true };
  }
  // The foes this same attack reaches from where they stand, for the next
  // call to aim at instead.
  const tokens = listStandings(map.id);
  const within = (tiles: number) => {
    const line = standingFoesLine(encounter.campaignId, encounter, (id) => {
      const token = tokens.find((entry) => entry.refId === id);
      return Boolean(token && tilesApart(attacker, token) <= tiles);
    });
    return line ? ` ${options.ranged || options.thrown ? "In range" : "Within reach"}: ${line}.` : "";
  };
  if (options.ranged || options.thrown) {
    return { error: `${attacker.name} is ${distance * 5} ft from ${target.name}, beyond this attack's ${maxTiles * 5} ft maximum range.${within(maxTiles)} They must move their token closer or pick another target.`, retry: true };
  }
  // Named, so a model that cannot count tiles knows where the walk ends.
  // The directions name the model's own tools, so they ride beside the
  // sentence: a person refused at the Hand or the console reads the
  // sentence alone, and a model reads both (src/lib/dm/invoke.ts).
  const enemy = listEnemies(encounterId).find((entry) => entry.id === target.refId);
  const square = openSquaresBeside(encounterId, map, attacker, target, enemyFootprint(enemy))[0];
  const refusal = { error: `${attacker.name} is ${distance * 5} ft from ${target.name}, out of melee reach (${options.reachTiles * 5} ft).${within(options.reachTiles)} They must move their token adjacent first or attack with a ranged weapon.`, retry: true as const };
  return square
    ? { ...refusal, closeIn: `When their player said they close in, send the attack again with approach true: the server walks them to (${square.x},${square.y}), the nearest open square beside ${target.name}, and attacks. The nearest open square beside ${target.name} is (${square.x},${square.y}): move_token ${attacker.name} there, then attack.` }
    : refusal;
}
