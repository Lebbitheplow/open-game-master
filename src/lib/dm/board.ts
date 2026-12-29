import { isPetToken } from "@/lib/battlemap/pet-ref";
import { placedByHand } from "@/lib/dm/pet-token";
import type { Campaign } from "@/lib/db/campaigns";
import { getActiveBoard, getEnemy, listEnemies, patchEnemyConditions } from "@/lib/db/encounters";
import { listSheets } from "@/lib/db/sheets";
import {
  deleteToken,
  getBattleMapForEncounter,
  getToken,
  insertToken,
  listStandings,
  getTokenByRef,
  listTokens,
  placeToken,
  setTokenHidden,
  type BattleMap,
} from "@/lib/db/battle-maps";
import { templateTiles, tokensInTemplate, type TemplateSpec } from "@/lib/battlemap/template";
import { tileIndex, type AdhocTokenKind, type BattleToken } from "@/lib/battlemap/types";
import {
  adhocRefId,
  checkAdhocName,
  checkAdhocRoom,
  checkPlacement,
  isAdhocRef,
  type MapPing,
} from "@/lib/dm/board-logic";
import { tokenFootprint } from "@/lib/dm/board-reach";
import { holdsHidden } from "@/lib/dm/board-secrets-logic";
import { footprintTiles } from "@/lib/battlemap/footprint";
import { padsAfterPlacing } from "@/lib/dm/moving-parts";
import { publishBattleMapUpdate } from "@/lib/dm/map-tools";
import { publishEncounter } from "@/lib/dm/enemy-damage";
import { publishEphemeral, publishPersisted } from "@/lib/events";

// The DM's hands on the tactical board: pick a token up and put it down
// anywhere legal, place their own people and furniture, hide a combatant the
// party has not met, drop a measured template and see who is standing in it,
// and ping a tile so everyone looks at the same place.
//
// None of this is an adjudication, so none of it is in the catalog: a person
// moving a figurine on the table is not a rules call the engine has to be
// able to make. It is DM-only for the same reason the map studio is
// (src/lib/dm/map-studio.ts). Hiding and showing is the one exception: the
// AI GM does it with hide_or_reveal (board-secrets.ts), through
// setTokenVisibility below, so a lurker it keeps is kept as a person's is.

export type BoardOutcome = { ok: true; note: string } | { error: string };

function boardMap(campaign: Campaign): BattleMap | null {
  const board = getActiveBoard(campaign.id);
  return board ? getBattleMapForEncounter(board.id) : null;
}

// Every square someone stands in, a Large creature or a rider on a Large
// mount by its whole space: read by its corner, the GM set a token down
// inside an ogre with no word against it.
function occupiedExcept(
  map: BattleMap,
  tokens: BattleToken[],
  exceptId: string | null,
): Set<number> {
  const taken = new Set<number>();
  for (const token of tokens) {
    if (token.id === exceptId) {
      continue;
    }
    for (const square of footprintTiles(token, tokenFootprint(token))) {
      taken.add(tileIndex(map.width, square.x, square.y));
    }
  }
  return taken;
}

// The record of a DM's board handling. It is a persisted campaign event
// rather than a table note on purpose: the plan asks for these moves to be
// recorded in the audit rather than charged against the round, and a line in
// the transcript every time the DM nudges a goblin two squares would bury
// the story it is supposed to be serving.
function recordBoardAction(campaign: Campaign, note: string) {
  publishPersisted(campaign.id, "dm_board_action", { note });
}

// Free placement. Ignores reach, the movement budget and whose turn it is,
// and enforces only what the board itself cannot be wrong about: inside the
// map, not inside a wall, not on top of somebody.
export function moveTokenFreely(
  campaign: Campaign,
  tokenId: string,
  x: number,
  y: number,
): BoardOutcome {
  const map = boardMap(campaign);
  if (!map) {
    return { error: "There is no board on the table." };
  }
  const token = getToken(tokenId);
  if (!token) {
    return { error: "That token is not on this board." };
  }
  const tokens = listTokens(map.id);
  if (!tokens.some((other) => other.id === token.id)) {
    return { error: "That token is not on this board." };
  }
  // A token larger than a square needs every square of its space open.
  const occupied = occupiedExcept(map, tokens, token.id);
  for (const square of footprintTiles({ x, y }, tokenFootprint(token))) {
    const placement = checkPlacement({ terrain: map.terrain, width: map.width, height: map.height, occupied, x: square.x, y: square.y });
    if ("error" in placement) {
      return placement;
    }
  }
  placeToken(token.id, x, y);
  placedByHand(map, { ...token, x, y });
  // Set down by hand it springs nothing, but a plate it covers is covered.
  padsAfterPlacing(campaign);
  publishBattleMapUpdate(campaign.id);
  const note = `The GM moved ${token.name} to ${x + 1}, ${y + 1}.`;
  recordBoardAction(campaign, note);
  return { ok: true, note };
}

export function addAdhocToken(
  campaign: Campaign,
  input: { kind: AdhocTokenKind; name: unknown; x: number; y: number; hidden?: boolean },
): BoardOutcome {
  const map = boardMap(campaign);
  if (!map) {
    return { error: "There is no board on the table." };
  }
  const named = checkAdhocName(input.name);
  if ("error" in named) {
    return named;
  }
  const tokens = listTokens(map.id);
  const room = checkAdhocRoom(tokens.filter((token) => isAdhocRef(token.refId)).length);
  if ("error" in room) {
    return room;
  }
  const placement = checkPlacement({
    terrain: map.terrain,
    width: map.width,
    height: map.height,
    occupied: occupiedExcept(map, tokens, null),
    x: input.x,
    y: input.y,
  });
  if ("error" in placement) {
    return placement;
  }
  insertToken({
    mapId: map.id,
    campaignId: campaign.id,
    kind: input.kind,
    refId: adhocRefId(input.kind, crypto.randomUUID()),
    name: named.name,
    x: input.x,
    y: input.y,
    hidden: input.hidden === true,
  });
  padsAfterPlacing(campaign);
  publishBattleMapUpdate(campaign.id);
  const note = `The GM placed ${named.name} on the board.`;
  recordBoardAction(campaign, note);
  return { ok: true, note };
}

// Only the DM's own pieces can be cleared away. A PC or an enemy token is
// owned by a sheet or a stat block, and deleting it here would leave a
// combatant in the initiative order with nowhere to stand.
export function removeAdhocToken(campaign: Campaign, tokenId: string): BoardOutcome {
  const map = boardMap(campaign);
  const token = map ? getToken(tokenId) : null;
  if (!map || !token) {
    return { error: "That token is not on this board." };
  }
  if (!isAdhocRef(token.refId)) {
    return {
      error: `${token.name} belongs to the fight, not to the scenery. Take them out of the initiative order instead.`,
    };
  }
  deleteToken(token.id);
  publishBattleMapUpdate(campaign.id);
  const note = `The GM took ${token.name} off the board.`;
  recordBoardAction(campaign, note);
  return { ok: true, note };
}

// One flag, two surfaces: hidden keeps a combatant off the players' map and
// off their initiative tracker (src/lib/db/encounters.ts). A player's own
// character is never hideable, because the projection that would hide them
// from the table is the same one they play from.
export function setTokenVisibility(
  campaign: Campaign,
  tokenId: string,
  hidden: boolean,
): BoardOutcome {
  const map = boardMap(campaign);
  const token = map ? getToken(tokenId) : null;
  if (!map || !token) {
    return { error: "That token is not on this board." };
  }
  if (token.kind === "pc" || isPetToken(token)) {
    return { error: token.kind === "pc" ? "A player's own character cannot be hidden from them." : `${token.name} is a player's own creature: it cannot be hidden from them.` };
  }
  setTokenHidden(token.id, hidden);
  // Shown, a creature is no longer hidden from the party: the condition
  // that had it hiding (the Hide action, a foe that came in hidden) goes
  // with the figure's flag, or its next swing still struck from hiding.
  const enemy = !hidden && token.kind === "enemy" ? getEnemy(token.refId) : null;
  if (enemy && holdsHidden(enemy.conditions)) {
    patchEnemyConditions(enemy.id, enemy.conditions.filter((entry) => !holdsHidden([entry])));
  }
  publishBattleMapUpdate(campaign.id);
  publishEncounter(campaign.id);
  const note = hidden
    ? `The GM hid ${token.name} from the party.`
    : `${token.name} is revealed.`;
  recordBoardAction(campaign, note);
  return { ok: true, note };
}

// The same, by the combatant the token stands for: the GM's fight tracker
// hides a row without knowing its token. Hiding is the token's flag, so a
// combatant with no figure on the board has nothing to hide.
export function setCombatantVisibility(
  campaign: Campaign,
  refId: string,
  hidden: boolean,
): BoardOutcome {
  const map = boardMap(campaign);
  const token = map ? getTokenByRef(map.id, refId) : null;
  if (!map || !token) {
    return { error: "They have no figure on the board, so there is nothing to hide: hiding keeps a figure off the players' board and order." };
  }
  return setTokenVisibility(campaign, token.id, hidden);
}

export type TemplateReadout = {
  tiles: number[];
  caught: Array<{
    tokenId: string;
    name: string;
    kind: string;
    // Ids the DM can hand straight to aoe_damage.
    characterId?: string;
    enemyId?: string;
  }>;
};

// Drops a measured area on the board and reports who is standing in it.
// Writes nothing: the DM is looking, not casting. What comes back is the
// target list aoe_damage takes, so placing the fireball and resolving it are
// the same two clicks they are at a table.
export function readTemplate(campaign: Campaign, spec: TemplateSpec): TemplateReadout | null {
  const map = boardMap(campaign);
  if (!map) {
    return null;
  }
  const tiles = templateTiles(
    { terrain: map.terrain, width: map.width, height: map.height },
    spec,
  );
  // Everyone standing there, a ridden mount apart from its rider (issue
  // 1055, ruling 6: "an area that catches both creatures resolves each one
  // separately"), by every square of their space: read from the pieces, a
  // template over a goblin on a worg named the goblin alone, and the ids
  // handed on to aoe_damage left the worg out.
  const tokens = listStandings(map.id);
  const board = getActiveBoard(campaign.id);
  const enemyIds = new Set(board ? listEnemies(board.id).map((enemy) => enemy.id) : []);
  const sheetIds = new Set(listSheets(campaign.id).map((sheet) => sheet.id));
  return {
    tiles,
    caught: tokensInTemplate(map.width, tiles, tokens, tokenFootprint).map((token) => ({
      tokenId: token.id,
      name: token.name,
      kind: token.kind,
      ...(token.kind === "pc" && sheetIds.has(token.refId) ? { characterId: token.refId } : {}),
      ...(token.kind === "enemy" && enemyIds.has(token.refId) ? { enemyId: token.refId } : {}),
    })),
  };
}

// A ping is a pointing finger, so it is ephemeral: it is never replayed on
// reconnect, because "look here" is only true while somebody is saying it.
// `focus` is the DM's version, which opens the board on every client rather
// than only flashing on the ones already looking at it.
export function pingBoard(
  campaign: Campaign,
  input: { x: number; y: number; byName: string; focus: boolean },
) {
  const ping: MapPing = {
    x: input.x,
    y: input.y,
    by: input.byName,
    focus: input.focus,
    at: Date.now(),
  };
  publishEphemeral(campaign.id, "map_ping", ping);
}
