import { boardPcStyles } from "@/lib/addons/pc-styles";
import { conditionTruesightFeet } from "@/lib/srd/condition-effect-queries";
import { formSenses } from "@/lib/srd/mt-srd-form-senses";
import { visibleWalk } from "@/lib/battlemap/confirmed-walk";
import { speedCannotBeReduced } from "@/lib/srd/genre-b-post-apocalyptic";
import { readiedReleaseFor } from "@/lib/dm/readied-release";
import { ambushRound } from "@/lib/dm/turn-extra-attacks-logic";
import { tokenSides } from "@/lib/dm/combatant";
import { getCampaignById, getFloor } from "@/lib/db/campaigns";
import { actingSheetFor } from "@/lib/character-seat";
import { isPetToken, petRefParts } from "@/lib/battlemap/pet-ref";
import { petFootprint, stepsAside } from "@/lib/dm/pet-on-board";
import { getClock } from "@/lib/db/clock";
import { lightRemaining } from "@/lib/dm/light-timers";
import { skyMomentOf } from "@/lib/dm/sun-logic";
import { effectiveAmbient } from "@/lib/battlemap/daylight";
import { weatherObscurementTiles } from "@/lib/srd/weather";
import { listEffects } from "@/lib/db/active-effects";
import { applyField, resolveField } from "@/lib/dm/effects-logic";
import { getActiveBoard, getActiveEncounter, getEnemy, listEnemies, type Encounter, orderEntryId } from "@/lib/db/encounters";
import { listDroppedItems } from "@/lib/db/dropped-items";
import { characterFootprint, spaceOf, tilesApart, tokenFootprint } from "@/lib/dm/board-reach";
import { ownZoneFeet } from "@/lib/dm/zone-reach";
import { unseenByConditions } from "@/lib/dm/authored-saves";
import { speedFor } from "@/lib/srd";
import { wearsBodyArmor, wearsMediumOrHeavyArmor } from "@/lib/srd/authored-effects";
import { authoredDarkvisionFeet, attackTurnSpeed, standUpTiles } from "@/lib/srd/authored-effects-more";
import { getMounts } from "@/lib/db/mounts";
import { independentMount, mountActionTaken } from "@/lib/srd/mounts";
import { effectiveMaxHp, effectiveSpeed, exhaustionSpeed } from "@/lib/dm/condition-logic";
import { budgetApplies, dashCount } from "@/lib/dm/action-budget";
import { turnBonusTiles } from "@/lib/dm/mt-mr-turn";
import { crossesAnyGround } from "@/lib/dm/ar-wbf-feat-turn";
import { funeralMarchCovers } from "@/lib/dm/genre-cc-a-march";
import { listSheets } from "@/lib/db/sheets";
import { footprintDistance, enemyFootprint, footprintIndexes, type Footprint } from "@/lib/battlemap/footprint";
import { healthWord } from "@/lib/battlemap/health-words";
import { mountVitals } from "@/lib/dm/mount-link";
import {
  getBattleMapForEncounter,
  getExplored,
  getTokenByRef,
  listStandings,
  listTokens,
  mergeExplored,
  type BattleMap,
} from "@/lib/db/battle-maps";
import {
  darkvisionTilesFromText,
  hasLineOfSightBetween,
  perceivesToken,
  visibleTiles,
  type Viewer,
} from "@/lib/battlemap/los";
import { cachedLitTiles } from "@/lib/battlemap/lit-cache";
import { sensesFromText, type Senses } from "@/lib/srd/senses";
import { mrSensesOver } from "@/lib/srd/mt-mr-senses";
import { reachableTiles, speedToTiles } from "@/lib/battlemap/movement";
import { pcMoveTraits } from "@/lib/battlemap/passage";
import { crawlingTraits, flyingSpeedOf, tileIndex, withBrink, type BattleToken, type TokenMovement } from "@/lib/battlemap/types";
import { itemSpeeds } from "@/lib/srd/magic-items";
import { drawingsFor, labelsFor } from "@/lib/battlemap/scene";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { namesLookup } from "@/lib/battlemap/condition-notes";
import { characterHealthWord, characterStageRows, enemyStageRows } from "@/lib/battlemap/view-stage";
import { ownSquareFacts, targetEdges, targetSight } from "@/lib/battlemap/view-tactics";
import { hiddenFromSeat } from "@/lib/table-delivery";
import { lightSourcesWithZones, lightsWithZones, sightTerrainFor, withZoneSteps } from "@/lib/dm/zone-rules";
import { viewZones } from "@/lib/dm/zone-view";
import { addSilenceChips, movesProne, viewerMoves } from "@/lib/battlemap/view-moves";
import { windStepOn } from "@/lib/dm/jump-reach";
import { undoableMove, undoOffer } from "@/lib/battlemap/move-undo";
import { knownTerrain, shownTerrain, stepsInto } from "@/lib/battlemap/unseen";
import { partyFinds } from "@/lib/battlemap/view-unseen";
import { partyLeaderFacts } from "@/lib/dm/leader-side";
import { viewIntents } from "@/lib/battlemap/view-intents";
import { viewParts } from "@/lib/battlemap/view-parts";
import { familiarViewers, petDown, petHp, petLook, petMoves, petStage } from "@/lib/battlemap/view-pets";
import type { AuraTone, PlayerMapView } from "@/lib/battlemap/view-types";
import { ENEMY_TURN_NAME, turnOwner } from "@/lib/dm/turn-owner";
import { holdsFeature } from "@/lib/srd/feature-names";
import { translate } from "@/lib/messages-logic";
import { foeLook, pickedGender, storedSex, type Sex } from "@/lib/actor-sex-logic";
import { castLookup, npcFace } from "@/lib/db/npc-faces";
import { enemiesAhead, ownTurnOf } from "@/lib/dm/held-turn";
import { soleSurvivorSpeed } from "@/lib/dm/genre-a-horror-party";
import { localeOfTableLanguage } from "@/lib/i18n/locale";

export type { PlayerMapView } from "@/lib/battlemap/view-types";

// The board's words follow the table's language: the projection's rows and
// notes ride to every seat, so they are written where they are built.
function tableT(campaignId: string): (key: string, vars?: Record<string, string | number>) => string {
  const language = getCampaignById(campaignId)?.gameSettings.tableLanguage ?? "english";
  return (key, vars) => translate(localeOfTableLanguage(language), key, vars);
}

// A token's side when it is not its kind's: the rim the board draws.
function offSide(token: { kind: string; refId: string }, side: string): { side?: "party" | "foe" } {
  if (token.kind === "pc" && side === "foe") {
    return { side: "foe" };
  }
  // A familiar is its owner's, whichever side they fight on.
  if (petRefParts(token.refId)) {
    return { side: side === "foe" ? "foe" : "party" };
  }
  return token.kind === "enemy" && side === "party" ? { side: "party" } : {};
}

// Per-player projection of the battle map. This is the ONLY battlemap
// module that touches the DB, and the only shape clients ever see: terrain
// is blanked outside explored tiles, enemy tokens are fog-gated, and ally
// PC tokens are always shown (the party coordinates aloud at the table).


// Aura of Protection reaches 10 ft from paladin 6 and 30 ft from 18; the
// save bonus itself is applied by src/lib/dm/aura.ts. This is only the ring.
function paladinAura(sheet: CharacterSheet): { radiusFeet: number; tone: AuraTone } | null {
  const hasAura = holdsFeature(sheet, "Aura of Protection");
  if (!hasAura) {
    return null;
  }
  return { radiusFeet: sheet.level >= 18 ? 30 : 10, tone: "ward" };
}

function elevationOf(movement: TokenMovement): "flying" | "burrowing" | null {
  return movement === "fly" ? "flying" : movement === "burrow" ? "burrowing" : null;
}

export function sheetDarkvisionTiles(sheet: CharacterSheet): number {
  // A worn form sees by its own senses alone (srd/mt-srd-form-senses.ts).
  const worn = formSenses(sheet);
  if (worn) {
    return worn.darkvision;
  }
  // A subclass's darkvision (Umbral Sight, Eyes of the Dark, Eyes of Night)
  // is asked here, so the board's sight, a lit square's light and an
  // attack's light (attack-light.ts) all read the same feet.
  const named = darkvisionTilesFromText([...sheet.features.map((feature) => feature.name), sheet.race]);
  return Math.floor(authoredDarkvisionFeet(sheet, named * 5) / 5);
}

// Every sense a character has, from race and feature names (Blind Fighting,
// Devil's Sight, Ghostly Gaze, a homebrew "blindsight 30 ft" feature), and
// the truesight a spell on them gives (True Seeing), which an attack and a
// check already saw by (attack-light.ts characterSenses) while the fog of
// war hid the dark from it. A worn form keeps the spell's too.
export function sheetSenses(sheet: CharacterSheet): Senses {
  const seeing = Math.floor(conditionTruesightFeet(sheet.conditions ?? []) / 5);
  const own = ownSenses(sheet);
  return seeing > own.truesight ? { ...own, truesight: seeing } : own;
}

function ownSenses(sheet: CharacterSheet): Senses {
  const worn = formSenses(sheet);
  if (worn) {
    return worn;
  }
  const senses = sensesFromText([...sheet.features.map((feature) => feature.name), sheet.race]);
  return mrSensesOver(sheet, { ...senses, darkvision: Math.max(senses.darkvision, sheetDarkvisionTiles(sheet)) });
}

// Whether this player's PC may move right now: open floor, or their own
// slot in the initiative order once their turn has begun (a turn held for
// the enemies before it waits for them, src/lib/dm/held-turn.ts).
function canMoveNow(campaignId: string, characterId: string): boolean {
  const floor = getFloor(campaignId);
  if (floor.mode === "open") {
    return true;
  }
  if (floor.mode !== "initiative") {
    return false;
  }
  const encounter = getActiveEncounter(campaignId);
  if (!encounter || !encounter.orderReady) {
    return false;
  }
  const current = encounter.order[encounter.turnIndex];
  return current?.kind === "pc" && current.characterId === characterId && !enemiesAhead(encounter, characterId).length;
}

// Movement left this turn for a player character, in tiles, and the speed
// it comes from. The one computation the board's highlights and the move
// route both use: conditions, exhaustion, armor and the Dash action all
// count, so no lit tile is refused and no Dash tile goes unlit (issue 17).
export function pcMoveBudget(
  campaignId: string,
  encounter: Encounter,
  map: BattleMap,
  sheet: CharacterSheet,
  token: BattleToken,
): { speed: number; tiles: number; fullTiles: number } {
  const campaign = getCampaignById(campaignId);
  // A mounted rider moves at the mount's speed (SRD 5.1, Mounted Combat).
  // On an independent mount they do not: it "moves and acts as it wishes" on
  // its own turn, and that walk carries them (walkCharacter refuses the
  // rider's own). What the rider has in hand on their turn is their own
  // speed's movement, for getting down or standing up in the saddle
  // (issue 1036, rulings 2 and 5), so the mount here is none.
  const riding = getMounts(campaignId)[sheet.id];
  const carried = independentMount(riding) && encounter.kind !== "scene";
  const mount = carried ? undefined : riding;
  // Aloft, a character moves at their flying speed (the Fly spell's 60 feet).
  const flying = token.movement === "fly" ? flyingSpeedOf({ conditions: sheet.conditions, features: sheet.features, walkingFeet: sheet.speed, worn: itemSpeeds(sheet.equipment, sheet, sheet.speed).fly, armored: wearsBodyArmor(sheet), bulkyArmor: wearsMediumOrHeavyArmor(sheet) }) : null;
  const base = mount
    ? mount.speed
    : flying ?? speedFor(sheet, {
        encumbrance: campaign?.gameSettings.variantRules.encumbrance ?? false,
      });
  // A turn the character took the Attack action on walks farther (Blade
  // Flourish's 10 feet): their own walk, not a mount's or a flight.
  const ownTurn = budgetApplies(encounter.turnBudget, sheet.id, encounter.round) ? encounter.turnBudget : null;
  const attackTurn = !mount && flying === null && ownTurn && ownTurn.attacksMade > 0 ? attackTurnSpeed(sheet) : 0;
  // An active effect on their speed (set_effect) moves the base first.
  const moved = Math.max(0, applyField(base, resolveField(listEffects(campaignId, { kind: "character", id: sheet.id }), "speed")) + attackTurn);
  // Dread Ambusher: "on your first turn 10 extra feet of speed", on the
  // ranger's own turn of the fight's first round (turn-extra-attacks-logic.ts).
  const ambush = encounter.kind !== "scene" && ownTurnOf(encounter, sheet.id) && ambushRound(sheet, encounter.round) ? 10 : 0;
  // Sole Survivor: the last conscious party member's speed doubles.
  // Unstoppable: a conscious road warrior's speed is never reduced, by a
  // condition or by exhaustion (src/lib/srd/genre-b-post-apocalyptic.ts), nor
  // is the speed of a character a singing dirgesinger's Funeral March covers
  // (src/lib/dm/genre-cc-a-march.ts).
  // A rider's exhaustion is their own speed's, not the mount's: a tired
  // knight's warhorse still walks its 60 feet (SRD 5.1, Exhaustion, "Speed
  // halved"; Mounted Combat, the mount's speed).
  const speed = soleSurvivorSpeed(
    campaignId,
    sheet,
    speedCannotBeReduced(sheet) || funeralMarchCovers(encounter, sheet.id) ? effectiveSpeed(sheet.conditions, moved + ambush, true) : exhaustionSpeed(mount ? 0 : (sheet.exhaustion ?? 0), effectiveSpeed(sheet.conditions, moved + ambush)),
  );
  // A scene has no rounds, so there is no per-round budget to spend: the
  // party walks the board while the DM describes it.
  if (encounter.kind === "scene") {
    return { speed, tiles: map.width * map.height, fullTiles: map.width * map.height };
  }
  // Every Dash adds the speed once more: the action, Cunning Action's bonus
  // action and Action Surge's extra action stack (SRD 5.1, Dash).
  const dashes = budgetApplies(encounter.turnBudget, sheet.id, encounter.round)
    ? dashCount(encounter.turnBudget)
    : 0;
  // A controlled mount has an action of its own, and "only three action
  // options: Dash, Disengage, and Dodge" (SRD 5.1, Controlling a Mount):
  // the ride takes the mount's Dash on top of any the rider takes, unless
  // the mount spent its action on a Disengage or a Dodge (take_action mount).
  const mountActed = budgetApplies(encounter.turnBudget, sheet.id, encounter.round) ? mountActionTaken(encounter.turnBudget.oncePerTurn) : null;
  const mountDash = mount?.controlled && (mountActed === null || mountActed === "dash") ? 1 : 0;
  // Speed 0 is no square at all (speedToTiles keeps one for a speed it cannot
  // read): a grappled or hypnotized character's board lit a square, and
  // GAME STATE gave them 5 feet of movement at speed 0.
  const speedTiles = speed > 0 ? speedToTiles(speed) : 0;
  // Drunken Technique's 10 feet ride the turn's marks (dm/mt-mr-turn.ts).
  const fullTiles = Math.max(0, speedTiles * (1 + dashes + mountDash) + turnBonusTiles(encounter.turnBudget, sheet.id, encounter.round) - token.movedThisRound);
  // Prone: the character stands for half their speed and walks on what is
  // left, or crawls at double cost, whichever reaches farther. `tiles` is
  // what the board lights; `fullTiles` is the movement actually in hand,
  // which the move route charges the standing or the crawling to.
  const prone = sheet.conditions.some((entry) => entry.trim().toLowerCase() === "prone");
  // Tipsy Sway stands for 5 feet (src/lib/srd/authored-effects-more.ts).
  const tiles = prone
    ? Math.max(fullTiles - standUpTiles(sheet, speedTiles), Math.floor(fullTiles / 2))
    : fullTiles;
  // Carried on an independent mount, no square is theirs to walk to.
  return { speed, tiles: carried ? 0 : Math.max(0, tiles), fullTiles };
}

// The board on the table, fight or scene. Only the map layer asks this
// question; everything that enforces a combat rule keeps asking
// getActiveEncounter, which never answers with a scene.
export function getActiveBattleMap(campaignId: string): BattleMap | null {
  const board = getActiveBoard(campaignId);
  if (!board) {
    return null;
  }
  return getBattleMapForEncounter(board.id);
}

// What lies on this board and where (issue #424): dropped things on their
// square, and what a fallen enemy held on its body. Only on squares the
// viewer has explored; the DM's explored set is the whole board.
function dropsOn(
  campaignId: string,
  mapId: string,
  width: number,
  explored: Set<number>,
  mine: BattleToken | null,
): NonNullable<PlayerMapView["drops"]> {
  const out: NonNullable<PlayerMapView["drops"]> = [];
  for (const entry of listDroppedItems(campaignId)) {
    let at: { x: number; y: number } | null = entry.mapId === mapId && entry.x !== null && entry.y !== null ? { x: entry.x, y: entry.y } : null;
    if (entry.heldByEnemy) {
      const enemy = getEnemy(entry.heldByEnemy);
      const body = enemy?.status === "dead" ? getTokenByRef(mapId, enemy.id) : null;
      at = body ? { x: body.x, y: body.y } : null;
    }
    if (!at || !explored.has(tileIndex(width, at.x, at.y))) {
      continue;
    }
    out.push({
      id: entry.id,
      name: `${entry.item.qty > 1 ? `${entry.item.qty} ` : ""}${entry.item.name}`,
      x: at.x,
      y: at.y,
      by: entry.droppedBy,
      reach: Boolean(mine && footprintDistance(mine, tokenFootprint(mine), at, 1) <= 1),
    });
  }
  return out;
}

export function buildPlayerMapView(
  campaignId: string,
  userId: string,
  // `enemyNumbers` is the seat's capsFor().enemyNumbers: whether an intent
  // may carry its expected damage.
  // `table`: the TV's view from a seat that sees the whole map (the GM's,
  // table/page.tsx): the whole board with no fog, but none of what only the
  // GM sees. The TV used to strip only the hidden tokens in the browser, so
  // a GM's TV showed every GM-only marker, secret door, unfound trap and
  // hidden aura to the room.
  options: { fullVision?: boolean; enemyNumbers?: boolean; table?: boolean; readOnly?: boolean } = {},
): PlayerMapView | null {
  // The DM sees the whole board. Everything below that reads `visible` or
  // `explored` then falls through to the full tile set, so there is one
  // branch rather than a fog exception per feature.
  const fullVision = options.fullVision === true;
  // And what only the GM may see of it: hidden creatures, GM-only markers
  // and drawings, door states, unfound traps, the GM's numbers.
  const gmSees = fullVision && options.table !== true;
  const encounter = getActiveBoard(campaignId);
  if (!encounter) {
    return null;
  }
  const map = getBattleMapForEncounter(encounter.id);
  if (!map) {
    return null;
  }
  // "My" token follows the character acting now: on this player's own
  // character's turn that one, else the selected one (character-seat.ts).
  const sheet = actingSheetFor(campaignId, userId, undefined, encounter);
  const tokens = listTokens(map.id);
  const tileCount = map.width * map.height;
  const myToken = sheet ? getTokenByRef(map.id, sheet.id) : null;

  // Under the sky, the clock and the weather decide the light and how far
  // anyone sees; under a roof, the author does (src/lib/battlemap/daylight.ts).
  const clock = getClock(campaignId);
  const clockInstant = clock.instant;
  const ambient = effectiveAmbient(map.ambient, map.outdoors, skyMomentOf(clock), clock.weather);
  // Spectators (no sheet/token) see only ally positions on a dark field.
  // Spell areas stop sight (a fog cloud, magical darkness) and light it
  // (Daylight): src/lib/dm/zone-rules.ts.
  const vision = {
    // `self`: a darkness its own caster sees through is no wall to them.
    terrain: sheet ? sightTerrainFor(map, { ...sheetSenses(sheet), self: sheet.id }) : map.terrain,
    width: map.width,
    height: map.height,
    ambient,
    zones: lightsWithZones(map),
    obscureBeyond: map.outdoors ? weatherObscurementTiles(clock.weather) : Infinity,
  };
  // Shared across every member's projection of this board; read only
  // (src/lib/battlemap/lit-cache.ts). Daylight's dim light past its sphere
  // is a light of its own (zone-rules.ts).
  const sources = lightSourcesWithZones(map);
  const lit = cachedLitTiles({ ...vision, id: map.id }, tokens, sources);
  let visible = new Set<number>();
  let explored = new Set<number>();
  let viewer: Viewer | null = null;
  // Everyone whose eyes this view is: the character's, and their familiar's.
  const seers: Array<{ viewer: Viewer; visible: Set<number> }> = [];
  if (fullVision) {
    for (let i = 0; i < tileCount; i += 1) {
      visible.add(i);
      explored.add(i);
    }
  } else if (sheet && myToken) {
    const senses = sheetSenses(sheet);
    viewer = {
      x: myToken.x,
      y: myToken.y,
      darkvisionTiles: senses.darkvision,
      blindsightTiles: senses.blindsight,
      tremorsenseTiles: senses.tremorsense,
      truesightTiles: senses.truesight,
      devilsSightTiles: senses.devilsSight,
    };
    // A darkness this character sees through is not there for them (zones.ts zoneLights).
    visible = visibleTiles({ ...vision, zones: lightsWithZones(map, sheet.id) }, viewer, tokens, sources, lit);
    seers.push({ viewer, visible });
    for (const eyes of familiarViewers(campaignId, sheet.id, myToken, tokens)) {
      const seen = visibleTiles(vision, eyes, tokens, sources, lit);
      seers.push({ viewer: eyes, visible: seen });
      visible = new Set([...visible, ...seen]);
    }
    // Rechecking an offer is not a visit to the board. It must not add to
    // anyone's fog memory or discover unseen terrain for the party.
    explored = options.readOnly
      ? new Set([...getExplored(map.id, sheet.id, tileCount), ...visible])
      : mergeExplored(map.id, sheet.id, visible, tileCount);
  } else if (sheet) {
    explored = getExplored(map.id, sheet.id, tileCount);
  }

  const enemiesById = new Map(listEnemies(encounter.id).map((enemy) => [enemy.id, enemy]));
  const sheetsById = new Map(listSheets(campaignId).map((entry) => [entry.id, entry]));
  // What the party has found of the unseen platforms and walls, this look
  // included (view-unseen.ts), and the ground it plans its walks on: an
  // unseen square not found is what it looks like (unseen.ts).
  const found = options.readOnly ? new Set(map.found) : partyFinds({ campaignId, map, tokens, sheetsById, vision, sources, lit, sensesOf: sheetSenses, footprintOf: footprintLookup(enemiesById) });
  const ground = { engine: map.terrain, drawn: map.drawnTerrain, width: map.width, height: map.height, found };
  const knownGround = knownTerrain(ground);

  // Terrain memory: what the character has explored, blanked elsewhere.
  // The DM's projection is the DRAWN board, door glyphs and all, with the
  // states beside it; a player's is the engine's, where a locked or secret
  // door is the wall it currently is, and an unseen square the party has
  // not found is what it looks like.
  const terrainChars = (gmSees ? map.drawnTerrain : shownTerrain(ground)).split("");
  for (let i = 0; i < tileCount; i += 1) {
    if (!explored.has(i)) {
      terrainChars[i] = " ";
    }
  }
  // Sides (src/lib/dm/combatant.ts): who is an ally of this viewer, and the
  // rim of a creature fighting on the side its kind does not.
  const sides = tokenSides(encounter);
  // Who leads the enemy, as the party knows it (leader-side.ts): the fight's
  // own list says the same of the same rows (encounter-view.ts).
  const led =
    encounter.status === "active" && encounter.kind !== "scene"
      ? partyLeaderFacts(encounter, [...enemiesById.values()], new Set(tokens.filter((token) => token.hidden).map((token) => token.refId)))
      : null;
  const viewerSide = sheet ? sides({ kind: "pc", refId: sheet.id }) : "party";
  // Who a figure is, for its flat face and a 3D view's model, read after the
  // filter below so a figure a viewer may not see carries nothing to them
  // (src/lib/actor-sex-logic.ts). A foe: its Cast NPC's record, else its
  // own row's look. A figure the GM placed: the Cast NPC of that name, with
  // their face, else a stranger with a pick from its own ref (its flat face
  // stays the one by name, which has no gender to disagree with).
  const cast = castLookup(campaignId);
  const lookOf = (token: (typeof tokens)[number]): { face?: string; sex?: Sex; petOf?: string } => {
    if (token.kind === "enemy") {
      const enemy = enemiesById.get(token.refId);
      const sex = enemy ? storedSex(foeLook(enemy, cast.byId(enemy.npcId)).gender) : undefined;
      return sex ? { sex } : {};
    }
    const pet = isPetToken(token) ? petLook(campaignId, token.refId) : null;
    if (pet) {
      return pet;
    }
    if (token.kind === "npc") {
      const npc = cast.byId(token.refId) ?? cast.byName(token.name);
      const sex = storedSex(npc ? npc.gender : pickedGender(token.refId));
      return { ...(npc ? { face: npcFace(npc) } : {}), ...(sex ? { sex } : {}) };
    }
    return {};
  };
  const perceived = (token: BattleToken) => seers.some((seer) => perceivesToken(vision, seer.viewer, token, seer.visible, spaceOf(token)));
  const shownTokens = tokens
    .filter((token) => {
      // The DM hid it, so for everyone but the DM it is not on the board at
      // all. Withholding rather than dimming is the point: a shape the
      // players can see but not identify is still a warning.
      if (token.hidden && !gmSees) {
        return false;
      }
      if (token.kind === "enemy") {
        const enemy = enemiesById.get(token.refId);
        if (!enemy || enemy.status !== "alive") {
          return false;
        }
        // Seen, or felt through the ground by tremorsense. The DM sees all.
        // A creature fighting at the viewer's side is drawn as an ally is.
        return fullVision || sides(token) === viewerSide || perceived(token);
      }
      // A character fighting against the viewer's side is fog-gated as an
      // enemy is: the party does not see through a turncoat's eyes.
      if ((token.kind === "pc" || isPetToken(token)) && sides(token) !== viewerSide) {
        return fullVision || perceived(token);
      }
      // Allies are always drawn: the party coordinates aloud at the table.
      // The DM's own NPCs and props are things standing in the room, so they
      // follow the same rule the enemies do and appear when they are seen.
      if ((token.kind === "npc" && !isPetToken(token)) || token.kind === "prop") {
        return fullVision || perceived(token);
      }
      return true;
    })
    .map((token) => ({
      id: token.id,
      kind: token.kind,
      refId: token.refId,
      name: token.name,
      x: token.x,
      y: token.y,
      mine: myToken !== null && token.id === myToken.id,
      walkPath: visibleWalk(token, map.width, map.height, visible, fullVision),
      down:
        (token.kind === "pc" && (sheetsById.get(token.refId)?.currentHp ?? 1) <= 0) || (isPetToken(token) && petDown(token.refId)),
      hidden: token.hidden,
      light: lightRemaining(token, clockInstant),
      stamp: token.stamp ?? "",
      ...lookOf(token),
      ...offSide(token, sides(token)),
      ...(token.kind === "enemy" && led?.leaderId === token.refId && (gmSees || led.known) ? { leader: true as const } : {}),
      ...(token.kind === "enemy" && led?.leaderId === token.refId && gmSees && !led.known ? { leaderUnfound: true as const } : {}),
    }));

  // Reachable tiles for click-to-move, only when the player may move now.
  // Out of combat there are no rounds to ration movement against, so a scene
  // spends nothing: the party walks the board while the DM talks.
  let reachable: number[] = [];
  let reachableCost: number[] = [];
  let moves: PlayerMapView["moves"];
  let budgetLeft = 0;
  // A move the character readied lights the board off their turn, for
  // their full speed (readied-release.ts; the move route charges it the same).
  const readiedMove = sheet ? readiedReleaseFor(sheet, encounter, "move") : null;
  const readiedWalk = Boolean(readiedMove && !("error" in readiedMove));
  // The DM's full view moves nobody, except a character the DM plays
  // (a test fight a person runs, issue 553): on its turn it walks by the
  // same rules as anyone's. `sheet` is the viewer's own, so at any other
  // table the DM, who holds none, still gets none.
  if (sheet && myToken && sheet.currentHp > 0 && (canMoveNow(campaignId, sheet.id) || readiedWalk)) {
    const turnBudget = pcMoveBudget(campaignId, encounter, map, sheet, myToken);
    const budget = readiedWalk ? { ...turnBudget, tiles: speedToTiles(turnBudget.speed), fullTiles: speedToTiles(turnBudget.speed) } : turnBudget;
    budgetLeft = budget.tiles;
    if (budgetLeft > 0) {
      const occupied = occupiedTiles(map, tokens, myToken, footprintLookup(enemiesById));
      // The same passage the move route allows (src/lib/battlemap/passage.ts).
      const traits = withZoneSteps(pcMoveTraits({ width: map.width, theme: map.theme, drawnTerrain: map.drawnTerrain, tokens, mover: myToken, sheet, footprintOf: footprintLookup(enemiesById), enemySize: (refId) => enemiesById.get(refId)?.stats.size, sideOf: tokenSides(encounter), anyGround: crossesAnyGround(encounter, sheet) }), map, "pc");
      // Lit on the ground the party knows, with one step off the edge onto
      // what looks like the drop, as the move route takes the walk, and one
      // step into what this character has not explored (unseen.ts stepsInto).
      const reach = (limit: number, moveTraits: typeof traits) =>
        [...reachableTiles(knownGround, map.width, map.height, occupied, myToken, limit, characterFootprint(sheet.id), myToken.movement === "fly", withBrink(moveTraits)).entries()];
      const costs = stepsInto(explored, map.width, map.height, reach(budgetLeft, traits));
      // A prone character's crawl, every square one extra, priced on the
      // movement in hand as the move route prices it (SRD 5.1, Being Prone).
      const scene = encounter.kind === "scene";
      const crawlCosts = movesProne(sheet, scene) ? stepsInto(explored, map.width, map.height, reach(budget.fullTiles, crawlingTraits(traits))) : undefined;
      // What the move route will charge for each square, and what the move
      // may carry this turn (src/lib/battlemap/view-moves.ts).
      ({ reachable, reachableCost, moves } = viewerMoves({
        costs,
        crawlCosts,
        sheet,
        token: myToken,
        scene,
        budget,
        enemies: [...enemiesById.values()],
        windStep: windStepOn(encounter, sheet.id),
      }));
    }
  }

  // Their familiar's or companion's own walk, on their turn (pet-walk.ts).
  const pets = sheet && myToken && canMoveNow(campaignId, sheet.id) ? petMoves({ encounter, map, ownerId: sheet.id, tokens, terrain: knownGround, explored }) : [];

  // Whose turn it is, which is not always who the pointer rests on: while
  // the enemies before the player up next still have their turns, the turn
  // is theirs, so the board lights no figure and names the enemy side
  // (src/lib/dm/turn-owner.ts), as the encounter's `acting` does. The turn
  // chime, the turn banner and End turn key on `turn`, so they wait for the
  // player's turn to begin as well.
  const owner = turnOwner(encounter);
  const enemiesFirst = owner.enemies.length > 0;
  const currentEntry = enemiesFirst ? undefined : (owner.next ?? undefined);

  // The stage layer: facts about each shown token, keyed by token id.
  // Names a condition's metadata may point at: the combatants this viewer
  // can see, and every member of the party.
  const nameOf = namesLookup([
    ...shownTokens.map((token) => ({ id: token.refId, name: token.name })),
    ...[...sheetsById.values()].map((entry) => ({ id: entry.id, name: entry.name })),
  ]);
  const tokenConditions: PlayerMapView["tokenConditions"] = {};
  const tokenHealth: PlayerMapView["tokenHealth"] = {};
  // The mount under each shown rider (issue 1055): its own health word and
  // conditions, under the same gate as the rider's, since they ride the
  // rider's token and a token this viewer is not shown is not in the loop.
  const tokenMounts: NonNullable<PlayerMapView["tokenMounts"]> = {};
  const riddenBy = getMounts(campaignId);
  const tokenAuras: PlayerMapView["tokenAuras"] = {};
  const tokenFootprint: PlayerMapView["tokenFootprint"] = {};
  const tokenElevation: PlayerMapView["tokenElevation"] = {};
  // A mount under a rider is found on its rider's token (listStandings): on
  // the mount's turn the pair's figure is the one lit, and a line drawn from
  // or to the mount ends on it.
  const tokenByRef = new Map(listStandings(map.id).map((token) => [token.refId, token]));
  const effectAuras = new Map<string, Array<{ id: string; radiusFeet: number; tone: AuraTone }>>();
  for (const effect of listEffects(campaignId)) {
    // An effect the party cannot tell is there draws no ring on their board.
    if (!effect.aura || (!effect.visible && !gmSees)) {
      continue;
    }
    const list = effectAuras.get(effect.targetId) ?? [];
    list.push({ id: effect.id, radiusFeet: effect.aura.radiusFeet, tone: effect.aura.tone });
    effectAuras.set(effect.targetId, list);
  }
  for (const shown of shownTokens) {
    const token = tokenByRef.get(shown.refId);
    const elevation = token ? elevationOf(token.movement) : null;
    if (elevation) {
      tokenElevation[shown.id] = elevation;
    }
    const auras = [...(effectAuras.get(shown.refId) ?? [])];
    if (shown.kind === "enemy") {
      const enemy = enemiesById.get(shown.refId);
      if (!enemy) {
        continue;
      }
      const rows = enemyStageRows(enemy, nameOf, tableT(campaignId));
      if (rows.length) {
        tokenConditions[shown.id] = rows;
      }
      tokenHealth[shown.id] = healthWord(enemy.currentHp, enemy.maxHp, {
        dead: enemy.status === "dead",
      });
      const under = enemy.ridesEnemyId ? enemiesById.get(enemy.ridesEnemyId) : undefined;
      if (under && under.status === "alive") {
        const mountRows = enemyStageRows(under, nameOf, tableT(campaignId));
        tokenMounts[shown.id] = { refId: under.id, name: under.displayName, health: healthWord(under.currentHp, under.maxHp), ...(mountRows.length ? { conditions: mountRows } : {}) };
      }
      const footprint = enemyFootprint(enemy);
      if (footprint > 1) {
        tokenFootprint[shown.id] = footprint;
      }
    } else if (shown.kind === "pc") {
      const pcSheet = sheetsById.get(shown.refId);
      if (!pcSheet) {
        continue;
      }
      const rows = characterStageRows(pcSheet, nameOf, tableT(campaignId));
      if (rows.length) {
        tokenConditions[shown.id] = rows;
      }
      tokenHealth[shown.id] = characterHealthWord(pcSheet);
      // What the character rides: a steed that is a creature's sheet is read
      // from that sheet; a mount on record has a health word only when the
      // record keeps hit points (mountVitals), which a blow to it lowers.
      const ridden = riddenBy[pcSheet.id];
      if (ridden) {
        const steed = ridden.sheetId ? sheetsById.get(ridden.sheetId) : undefined;
        const steedRows = steed ? characterStageRows(steed, nameOf, tableT(campaignId)) : [];
        const vitals = steed ? null : mountVitals(ridden);
        tokenMounts[shown.id] = steed
          ? { refId: steed.id, name: steed.name, health: characterHealthWord(steed), ...(steedRows.length ? { conditions: steedRows } : {}) }
          : { ...(ridden.sheetId ? {} : { slug: ridden.ref }), name: ridden.name, ...(vitals ? { health: healthWord(vitals.hp, vitals.maxHp) } : {}) };
      }
      // A rider is drawn in the mount's space (issue 1055).
      const riding = characterFootprint(pcSheet.id);
      if (riding > 1) {
        tokenFootprint[shown.id] = riding;
      }
      const paladin = paladinAura(pcSheet);
      if (paladin) {
        auras.push({ id: `aura-${pcSheet.id}`, ...paladin });
      }
    } else if (shown.petOf) {
      const pet = petStage(shown.refId, nameOf, tableT(campaignId));
      if (pet) {
        tokenHealth[shown.id] = pet.health;
        if (pet.rows.length) {
          tokenConditions[shown.id] = pet.rows;
        }
        if (pet.footprint > 1) {
          tokenFootprint[shown.id] = pet.footprint;
        }
      }
    }
    if (auras.length) {
      tokenAuras[shown.id] = auras;
    }
  }
  // A creature standing in Silence is deafened by it (view-moves.ts).
  const spellZones = viewZones(map, encounter, explored, fullVision ? null : { characterId: sheet?.id ?? null, cell: myToken ? tileIndex(map.width, myToken.x, myToken.y) : null }, gmSees);
  addSilenceChips(spellZones, shownTokens, tokenConditions, map.width);
  const shownIds = new Set(shownTokens.map((token) => token.id));
  const turnToken =
    currentEntry && encounter.kind === "fight"
      ? tokenByRef.get(orderEntryId(currentEntry))
      : undefined;
  const turn =
    turnToken && shownIds.has(turnToken.id)
      ? { tokenId: turnToken.id, round: encounter.round }
      : null;
  const targets: PlayerMapView["targets"] = {};
  if (encounter.targets.round === encounter.round) {
    for (const [attackerRef, targetRefs] of Object.entries(encounter.targets.pairs)) {
      const attacker = tokenByRef.get(attackerRef);
      if (!attacker || !shownIds.has(attacker.id)) {
        continue;
      }
      const ids = targetRefs
        .map((ref) => tokenByRef.get(ref)?.id)
        .filter((id): id is string => Boolean(id) && shownIds.has(id as string));
      if (ids.length) {
        targets[attacker.id] = ids;
      }
    }
  }

  // Intent is a fight's business: a scene has no rounds to declare one for.
  const intentOn =
    encounter.kind === "fight" &&
    getCampaignById(campaignId)?.gameSettings.enemyIntent !== false;
  const footprintOfToken = footprintLookup(enemiesById);
  const intents = intentOn
    ? viewIntents({
        campaignId,
        encounter,
        map,
        tokens,
        enemiesById,
        sheetsById,
        footprintOf: footprintOfToken,
        occupiedBy: (mover) => occupiedTiles(map, tokens, mover, footprintOfToken),
        shownTokenIds: shownIds,
        enemyNumbers: gmSees || options.enemyNumbers === true,
      })
    : [];
  // The viewer's last walk, while it can still be taken back.
  const undoMove = sheet && myToken && encounter.kind !== "scene" ? undoOffer(undoableMove(encounter, map.id, sheet.id)) : undefined;

  // The board's moving parts as this viewer knows them (view-parts.ts).
  const moving = viewParts({
    parts: map.movingParts,
    board: { drawn: map.drawnTerrain, ground: map.terrain, width: map.width, height: map.height, doors: map.doors },
    explored,
    mine: myToken ? { x: myToken.x, y: myToken.y, footprint: footprintLookup(enemiesById)(myToken) } : null,
  });

  const view: PlayerMapView = {
    mapId: map.id,
    width: map.width,
    height: map.height,
    ambient,
    outdoors: map.outdoors,
    theme: map.theme,
    terrain: terrainChars.join(""),
    backdrop: map.backdrop,
    skin: map.skin,
    // Cosmetic like the backdrop, and fetched only by the addon's own board
    // view (src/lib/addons/board-bridge.ts).
    addonView: map.addonView,
    visible: [...visible],
    explored: [...explored],
    tokens: shownTokens,
    lights: map.lights
      .filter((light) => explored.has(tileIndex(map.width, light.x, light.y)))
      .map((light) => ({ x: light.x, y: light.y, radius: light.brightRadius })),
    reachable,
    reachableCost,
    ...(moves ? { moves } : {}),
    budgetLeft,
    ...(pets.length ? { pets } : {}),
    ...(undoMove ? { undoMove } : {}),
    ...(moving ? { moving } : {}),
    myTokenId: myToken?.id ?? null,
    round: encounter.round,
    currentTurnName: enemiesFirst ? ENEMY_TURN_NAME : (currentEntry?.name ?? ""),
    board: encounter.kind,
    fullVision,
    labels: labelsFor(map.labels, map.width, { dm: gmSees, explored }),
    drops: dropsOn(campaignId, map.id, map.width, explored, myToken),
    mounts: Object.fromEntries(Object.entries(riddenBy).map(([characterId, mount]) => [characterId, mount.name])),
    spellZones,
    drawings: drawingsFor(map.drawings, { dm: gmSees, round: encounter.round }),
    tokenConditions,
    tokenHealth,
    tokenMounts,
    tokenAuras,
    tokenFootprint,
    tokenElevation,
    turn,
    targets,
    intents,
    edges:
      sheet && myToken && encounter.kind === "fight"
        ? targetEdges({
            campaignId,
            encounterId: encounter.id,
            characterId: sheet.id,
            characterConditions: sheet.conditions,
            enemyIds: shownTokens.filter((token) => token.kind === "enemy").map((token) => token.refId),
            flankingRule: getCampaignById(campaignId)?.gameSettings.variantRules.flanking === true,
          })
        : {},
    // The engine's own words for the viewer's square name whoever stands in
    // their way ("cannot hide: Bandit sees them clearly"): one the GM keeps
    // off the board is "someone unseen" there, to a view that does not see
    // the whole map, as the tokens above leave it out.
    ...(sheet && myToken ? { self: hiddenFromSeat(campaignId, fullVision, ownSquareFacts(campaignId, encounter, sheet)) } : {}),
    ...(sheet && myToken && encounter.kind === "fight"
      ? { sight: targetSight({ campaignId, encounterId: encounter.id, characterId: sheet.id, enemyIds: tokens.filter((token) => token.kind === "enemy" && (!token.hidden || fullVision)).map((token) => token.refId) }) }
      : {}),
    ...(sheet && myToken && encounter.kind === "fight"
      ? (() => {
          // Measured on the stored tokens, footprints and all, as withinFeet
          // measures them; only those this viewer is shown.
          const shown = new Set(shownTokens.map((token) => token.id));
          const others = tokens.filter((token) => token.id !== myToken.id && shown.has(token.id));
          // Sight as the engine reads it for a reaction (authored-saves.ts
          // reactionUnseen): the line of sight, and the conditions (a blinded
          // character, an invisible creature), which hiding does not join.
          const sight = sightTerrainFor(map);
          const blocked = (token: (typeof others)[number]) => {
            const other = enemiesById.get(token.refId) ?? sheetsById.get(token.refId);
            return Boolean(other && unseenByConditions(encounter.id, sheet, other, { hidden: false }));
          };
          return {
            // With them, the feet from an area the character keeps on the
            // board to each creature and to themselves (zone-reach.ts).
            feet: { ...Object.fromEntries(others.map((token) => [token.refId, tilesApart(myToken, token) * 5])), ...ownZoneFeet(encounter, sheet, [sheet.id, ...others.map((token) => token.refId)]) },
            unseen: others
              .filter((token) => token.x >= 0 && token.y >= 0 && token.x < map.width && token.y < map.height)
              .filter((token) => blocked(token) || !hasLineOfSightBetween(sight, map.width, spaceOf(myToken), spaceOf(token)))
              .map((token) => token.refId),
          };
        })()
      : {}),
    ...(gmSees
      ? {
          doors: map.doors,
          zones: map.zones,
          ...(map.movingParts.length ? { movingParts: map.movingParts } : {}),
          ...(map.overlayPath ? { overlayPath: map.overlayPath } : {}),
          tokenHp: Object.fromEntries(
            shownTokens.flatMap((token) => {
              const source =
                token.kind === "enemy"
                  ? enemiesById.get(token.refId)
                  : sheetsById.get(token.refId);
              if (!source) {
                const pet = petHp(token.refId);
                return pet ? [[token.id, pet]] : [];
              }
              const max = token.kind === "enemy" ? source.maxHp : effectiveMaxHp(source as CharacterSheet);
              return [[token.id, { current: source.currentHp, max }]];
            }),
          ),
        }
      : {}),
  };
  const styles = boardPcStyles(campaignId, userId, view, sheetsById);
  if (styles.length) view.pcStyles = styles;
  return view;
}

// Tiles no one may move through or onto: every living token except the
// mover, with a large creature covering its whole footprint. Dead enemies
// keep no token (removed on death), but guard anyway.
export function occupiedTiles(
  map: BattleMap,
  tokens: BattleToken[],
  mover: BattleToken | null,
  footprintOf?: (token: BattleToken) => Footprint,
): Set<number> {
  const occupied = new Set<number>();
  for (const token of tokens) {
    // A pet at its owner's heel makes way for them (pet-on-board.ts).
    if (mover && (token.id === mover.id || stepsAside(token, mover.refId))) {
      continue;
    }
    const footprint = footprintOf?.(token) ?? 1;
    if (footprint === 1) {
      occupied.add(tileIndex(map.width, token.x, token.y));
      continue;
    }
    for (const idx of footprintIndexes(map.width, { x: token.x, y: token.y }, footprint)) {
      occupied.add(idx);
    }
  }
  return occupied;
}

// The footprint of each token on a board, from the enemies' stat blocks.
// Player characters are Small or Medium and take one square, unless they
// ride: a rider's token fills the mount's space (board-reach.ts
// characterFootprint), and a pet its form's; read once for each character a lookup is asked about.
export function footprintLookup(
  enemiesById: Map<string, { stats: { size?: string }; pairSize?: string }>,
): (token: BattleToken) => Footprint {
  const riders = new Map<string, Footprint>();
  const riding = (refId: string) => {
    const known = riders.get(refId) ?? (petRefParts(refId) ? petFootprint(refId) : characterFootprint(refId));
    riders.set(refId, known);
    return known;
  };
  return (token) =>
    token.kind === "enemy" ? enemyFootprint(enemiesById.get(token.refId)) : token.kind === "pc" || isPetToken(token) ? riding(token.refId) : 1;
}
