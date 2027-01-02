import type { Campaign } from "@/lib/db/campaigns";
import { closeStandInTurn, openStandInTurn, type DmTurn } from "@/lib/db/dm-turns";
import {
  deleteToken,
  forgetExplored,
  getBattleMap,
  getBattleMapForEncounter,
  listTokens,
  placeToken,
  placeTokens,
  setBattleMapLights,
  setBattleMapMovingParts,
  setBattleMapScene,
  setBattleMapTerrain,
  setTokenHidden,
  setTokenLook,
  type BattleMap,
} from "@/lib/db/battle-maps";
import { listDroppedItems, moveDroppedItem } from "@/lib/db/dropped-items";
import { getActiveBoard, getEnemy, listEnemies, type Encounter } from "@/lib/db/encounters";
import { getPreparedMap, listPreparedMaps } from "@/lib/db/prepared-maps";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { heldAloft } from "@/lib/battlemap/drop-logic";
import { footprintIndexes } from "@/lib/battlemap/footprint";
import type { MovingPart, PartState } from "@/lib/battlemap/moving-parts";
import { goesBySquare } from "@/lib/battlemap/part-state";
import { partSquares } from "@/lib/battlemap/view-parts";
import { overOpening, partTargets, planBack, planPart, rideOf, type PartBoard, type PartPlan, type PartStanding } from "@/lib/battlemap/moving-parts-plan";
import { tileIndex } from "@/lib/battlemap/types";
import { footprintLookup } from "@/lib/battlemap/view";
import { fallIntoPit, settleDrops } from "@/lib/dm/drops";
import { publishEncounter } from "@/lib/dm/enemy-damage";
import { springOnEnemy } from "@/lib/dm/enemy-trap";
import { handleAddEnemies } from "@/lib/dm/encounter-spawn";
import { groundLine, listWords, type GroundKind } from "@/lib/dm/fight-ground-logic";
import { rollCharacterSave, rollEnemySave } from "@/lib/dm/forced-save";
import { closeScene } from "@/lib/dm/map-studio";
import { openSceneOnPreparedMap } from "@/lib/dm/map-library";
import { publishBattleMapUpdate } from "@/lib/dm/map-tools";
import { fightOnSceneBoard } from "@/lib/dm/moving-parts-fight";
import { partySight } from "@/lib/dm/party-sight";
import { placeArrivals } from "@/lib/dm/place-arrivals";
import { springTrapOn } from "@/lib/dm/trap-run";
import { playMoment } from "@/lib/dm/table-sounds";
import { partSound } from "@/lib/ambience/moment-sounds-logic";
import { saveSaid, trapUsed } from "@/lib/roll-parts";
import { trapAt } from "@/lib/srd/table-hazards";
import { textKey } from "@/lib/language/text-logic";

// A moving part going off on the live board, and going back. What it does is
// planned in src/lib/battlemap/moving-parts-plan.ts; here the plan is
// written, whoever could leap clear rolls for it, whoever could not falls,
// and what it does beyond the ground (a trap, a creature, another map) goes
// through the doors those already have. What sets a part off is
// src/lib/dm/moving-parts.ts.

export type Who = { kind: "pc" | "enemy"; id: string };
export type Cause = {
  // Whoever set it off, when somebody did: a trap springs on them.
  by?: Who | null;
  // The squares stepped on, for a part that goes one at a time.
  only?: number[];
};
// `open`: it happened where the party could see it, so the table is told
// (moving-parts.ts tell); otherwise only the GM is.
export type Ran = { lines: string[]; open: boolean } | { refused: string };
// What one kind of part did, before anyone asks who saw it.
type Did = { lines: string[] } | { refused: string };

const mapNow = (campaign: Campaign): { encounter: Encounter; map: BattleMap } | null => {
  const encounter = getActiveBoard(campaign.id);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  return encounter && map ? { encounter, map } : null;
};

const boardOf = (map: BattleMap): PartBoard => ({ drawn: map.drawnTerrain, ground: map.terrain, width: map.width, height: map.height, doors: map.doors });

// One part's record rewritten, the others as they are now: what a part does
// (a fall, a fight that begins) may have moved another meanwhile.
export function savePart(mapId: string, partId: string, change: (state: PartState, all: readonly MovingPart[]) => Partial<PartState>) {
  const map = getBattleMap(mapId);
  if (!map) {
    return;
  }
  setBattleMapMovingParts(mapId, map.movingParts.map((part) => (part.id === partId ? { ...part, state: { ...part.state, ...change(part.state, map.movingParts) } } : part)));
}

export function standingOn(encounter: Encounter, map: BattleMap): Array<PartStanding & { kind: string; refId: string; name: string; hidden: boolean; stamp?: string; flying: boolean }> {
  const enemies = new Map(listEnemies(encounter.id).map((enemy) => [enemy.id, enemy]));
  const footprint = footprintLookup(enemies);
  return listTokens(map.id)
    .filter((token) => token.kind !== "enemy" || enemies.get(token.refId)?.status === "alive")
    .map((token) => {
      const conditions = token.kind === "pc" ? (getSheetById(token.refId)?.conditions ?? []) : (enemies.get(token.refId)?.conditions ?? []);
      const flying = token.movement === "fly" || heldAloft(conditions);
      return { id: token.id, x: token.x, y: token.y, footprint: footprint(token), falls: (token.kind === "pc" || token.kind === "enemy") && !flying, kind: token.kind, refId: token.refId, name: token.name, hidden: token.hidden, stamp: token.stamp, flying };
    });
}

function withTurn<T>(campaign: Campaign, turn: DmTurn | undefined, run: (turn: DmTurn) => T): T {
  if (turn) {
    return run(turn);
  }
  const own = openStandInTurn(campaign.id);
  try {
    return run(own);
  } finally {
    closeStandInTurn(own);
  }
}

// The Dexterity save to leap clear, for each creature the ground is about to
// open under. The dead and the helpless go with the floor.
function leapers(campaign: Campaign, encounter: Encounter, part: MovingPart, board: PartBoard, standing: ReturnType<typeof standingOn>, turn: DmTurn, only?: number[]): { ids: Set<string>; lines: string[] } {
  const ids = new Set<string>();
  const lines: string[] = [];
  const targets = part.leap ? partTargets(part, board, only) : null;
  if (!targets || "error" in targets) {
    return { ids, lines };
  }
  for (const token of standing.filter((entry) => overOpening(targets, board.width, entry))) {
    const sheet = token.kind === "pc" ? getSheetById(token.refId) : null;
    const enemy = token.kind === "enemy" ? getEnemy(token.refId) : null;
    const save = sheet && sheet.currentHp > 0
      ? rollCharacterSave(campaign, turn, sheet, "dex", part.leap as number, saveSaid("against", trapUsed(part.name)))
      : enemy
        ? rollEnemySave(campaign.id, enemy, "dex", part.leap as number, { record: { turn, save: saveSaid("against", trapUsed(part.name)) } })
        : null;
    if (save?.success) {
      ids.add(token.id);
      lines.push(`${token.name} leaps clear.`);
    }
  }
  publishEncounter(encounter.campaignId);
  return { ids, lines };
}

// The plan written to the board: the ground, its doors, whoever it moved,
// what lay on it, and the memory of how it looked.
function writePlan(campaign: Campaign, map: BattleMap, part: MovingPart, plan: PartPlan, back: boolean) {
  for (const move of plan.moves) {
    placeToken(move.id, move.x, move.y);
  }
  setBattleMapTerrain(map.id, plan.terrain);
  setBattleMapScene(map.id, { doors: plan.doors });
  const ride = rideOf(part, map.width, back);
  const lights = map.lights.map((light) => ({ ...light, ...(ride(light, 1) ?? {}) }));
  if (lights.some((light, index) => light.x !== map.lights[index].x || light.y !== map.lights[index].y)) {
    setBattleMapLights(map.id, lights);
  }
  for (const item of listDroppedItems(campaign.id)) {
    const at = item.mapId === map.id && item.x !== null && item.y !== null ? ride({ x: item.x, y: item.y }, 1) : null;
    if (at) {
      moveDroppedItem(item.id, { mapId: map.id, x: at.x, y: at.y, heldByEnemy: null });
    }
  }
  forgetExplored(map.id, plan.changed);
}

function changeSquares(campaign: Campaign, encounter: Encounter, map: BattleMap, part: MovingPart, turn: DmTurn, only?: number[]): Did {
  const board = boardOf(map);
  const standing = standingOn(encounter, map);
  const leapt = leapers(campaign, encounter, part, board, standing, turn, only);
  const plan = planPart(part, board, standing.map((token) => ({ ...token, leaps: leapt.ids.has(token.id) })), only);
  if ("error" in plan) {
    return { refused: plan.error };
  }
  if ("nothing" in plan) {
    return { refused: "It has nothing left to change." };
  }
  writePlan(campaign, map, part, plan, false);
  savePart(map.id, part.id, () => ({ squares: plan.squares, doors: plan.heldDoors }));
  const down = standing.filter((token) => plan.pitfall.includes(token.id)).map((token) => token.refId);
  const fell = [...fallIntoPit(campaign, down, turn), ...settleDrops(campaign, turn)];
  return { lines: [changeLine(part, standing, plan, leapt.ids), ...leapt.lines, ...fell] };
}

function changeLine(part: MovingPart, standing: ReturnType<typeof standingOn>, plan: PartPlan, leapt: ReadonlySet<string>): string {
  const seen = (ids: readonly string[]) => standing.filter((token) => ids.includes(token.id) && !token.hidden && token.kind !== "prop").map((token) => token.name);
  const moved = seen(plan.moves.map((move) => move.id).filter((id) => !leapt.has(id)));
  switch (part.does.kind) {
    case "move":
      return `${part.name}: it slides across${moved.length ? `, carrying ${listWords(moved)}` : ""}.`;
    case "turn":
      return `${part.name}: with a grinding of stone it makes a quarter turn${moved.length ? `, and ${listWords(moved)} with it` : ""}.`;
    case "grow":
      return part.state.fired > 0 ? `${part.name}: it spreads further.` : `${part.name}: ${groundLine(part.does.to as GroundKind, moved)}`;
    case "close":
      return part.state.fired > 0 ? `${part.name}: it closes in.${moved.length ? ` ${listWords(moved)} ${moved.length === 1 ? "is" : "are"} forced back.` : ""}` : `${part.name}: ${groundLine(part.does.to as GroundKind, moved)}`;
    case "ground":
      return `${part.name}: ${groundLine(part.does.to as GroundKind, moved)}`;
    default:
      return "";
  }
}

// The object on the part's squares, if one stands there.
const propOn = (map: BattleMap, part: MovingPart) => {
  const own = new Set(part.tiles.map((tile) => tileIndex(map.width, tile.x, tile.y)));
  return listTokens(map.id).find((token) => token.kind === "prop" && own.has(tileIndex(map.width, token.x, token.y))) ?? null;
};

function changeObject(campaign: Campaign, map: BattleMap, part: MovingPart, look: { name: string; stamp: string }): Did {
  const was = propOn(map, part);
  if (was) {
    setTokenLook(was.id, look);
    if (was.hidden) {
      setTokenHidden(was.id, false);
    }
    savePart(map.id, part.id, () => ({ prop: { id: was.id, name: was.name, stamp: was.stamp ?? "", made: false } }));
    return { lines: [was.hidden ? `${part.name}: ${look.name} comes into view.` : `${part.name}: the ${was.name.toLowerCase()} is ${withArticle(look.name)}.`] };
  }
  const refId = crypto.randomUUID();
  placeTokens(map.id, campaign.id, [{ kind: "prop", refId, name: look.name, spot: part.tiles[0], stamp: look.stamp }]);
  const made = listTokens(map.id).find((token) => token.refId === refId);
  savePart(map.id, part.id, () => ({ prop: made ? { id: made.id, name: look.name, stamp: look.stamp, made: true } : null }));
  return { lines: [`${part.name}: ${withArticle(look.name)} appears.`] };
}

const withArticle = (name: string) => `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name.charAt(0).toLowerCase()}${name.slice(1)}`;

// The object was a creature: it is gone, and the creature stands in its
// place. In a fight it joins as reinforcements do; on a scene its fight
// begins there and then, on the board everyone is standing on.
function wakeCreature(campaign: Campaign, encounter: Encounter, map: BattleMap, part: MovingPart, monster: string): Did {
  const was = propOn(map, part);
  const what = was ? `the ${was.name.toLowerCase()}` : "something here";
  if (encounter.kind === "scene") {
    const started = fightOnSceneBoard(campaign, { monster, at: part.tiles[0], without: was?.id ?? null, summary: `${part.name}: ${what} is ${withArticle(monster)}` });
    return "error" in started ? { refused: started.error } : { lines: [`${part.name}: ${what} is ${withArticle(started.name)}! The fight begins.`] };
  }
  const before = new Set(listEnemies(encounter.id).map((enemy) => enemy.id));
  const sheets = listSheets(campaign.id);
  const result = handleAddEnemies(campaign, JSON.stringify({ enemies: [{ monster, count: 1 }] }), sheets);
  if (typeof result.error === "string") {
    return { refused: result.error };
  }
  if (was) {
    deleteToken(was.id);
  }
  const arrivals = listEnemies(encounter.id).filter((enemy) => !before.has(enemy.id));
  placeArrivals(campaign, encounter.id, arrivals, part.tiles[0]);
  return { lines: [`${part.name}: ${what} is ${withArticle(arrivals[0]?.displayName ?? monster)}!`] };
}

// A trap goes off on whoever set it off and whoever stands on its squares,
// by its own numbers, through the engines apply_hazard runs.
function springTrap(campaign: Campaign, encounter: Encounter, map: BattleMap, part: MovingPart, name: string, turn: DmTurn, by: Who | null): Did {
  const found = trapAt(name, campaign.id);
  if (!found) {
    return { refused: `No trap is named "${name}".` };
  }
  const own = new Set(part.tiles.map((tile) => tileIndex(map.width, tile.x, tile.y)));
  const under = standingOn(encounter, map).filter((token) => (token.kind === "pc" || token.kind === "enemy") && !token.flying && footprintIndexes(map.width, token, token.footprint).some((index) => own.has(index)));
  const victims = new Map(under.map((token) => [token.refId, token.kind]));
  if (by) {
    victims.set(by.id, by.kind);
  }
  const lines = [`${part.name}: the ${found.name.toLowerCase()} goes off.`];
  // Before the harm it does. Caught on nobody of the party, it is heard only
  // where they can see it (firePart).
  if ([...victims.values()].includes("pc")) {
    playMoment(campaign, "trap_trigger");
  }
  const from = { fromX: part.tiles[0].x, fromY: part.tiles[0].y };
  const sheets = listSheets(campaign.id).map((sheet) => getSheetById(sheet.id) ?? sheet);
  const sheetsById = new Map(sheets.map((sheet) => [sheet.id, sheet]));
  for (const [id, kind] of victims) {
    const sheet = kind === "pc" ? sheetsById.get(id) : undefined;
    const enemy = kind === "enemy" ? getEnemy(id) : null;
    const outcome = sheet
      ? springTrapOn(campaign, turn, sheet, found.name, found.trap, sheets, sheetsById, from)
      : enemy?.status === "alive"
        ? springOnEnemy({ campaign, turn, encounter, sheets, sheetsById }, enemy, found.name, found.trap, from)
        : null;
    if (typeof outcome?.note === "string" && outcome.note) {
      lines.push(outcome.note);
    }
  }
  return { lines };
}

function goToMap(campaign: Campaign, encounter: Encounter, part: MovingPart, to: { mapId: string; name: string }): Did {
  if (encounter.kind !== "scene") {
    return { refused: "The party cannot leave for another map in the middle of a fight." };
  }
  const target = (to.mapId ? getPreparedMap(campaign.id, to.mapId) : null) ?? listPreparedMaps(campaign.id).find((map) => textKey(map.name) === textKey(to.name));
  if (!target) {
    return { refused: "The map it leads to is not in this library any more." };
  }
  closeScene(campaign);
  const opened = openSceneOnPreparedMap(campaign, target.id, target.name);
  return "error" in opened ? { refused: opened.error } : { lines: [`${part.name}: the party goes through, to ${target.name}.`] };
}

// ---- going off, going back ----

const turnAfter = (all: readonly MovingPart[]) => Math.max(0, ...all.map((entry) => entry.state.turn)) + 1;

export function firePart(campaign: Campaign, partId: string, cause: Cause = {}, turn?: DmTurn): Ran {
  const now = mapNow(campaign);
  const part = now?.map.movingParts.find((entry) => entry.id === partId);
  if (!now || !part) {
    return { refused: "That part is not on this board." };
  }
  if (part.after === "toggles" && part.state.on) {
    return restorePart(campaign, partId, turn);
  }
  // Set off twice, a platform would travel on from where it was drawn and a
  // changed chest would forget what it had been.
  if (part.state.on && part.after !== "again" && !goesBySquare(part.does)) {
    return { refused: `${part.name} has gone off already. Put it back first.` };
  }
  const { encounter, map } = now;
  const sight = partySight(map);
  // Off its wait before it runs, so a part that fails halfway is not run
  // again by the same round.
  const only = goesBySquare(part.does) ? cause.only : undefined;
  savePart(map.id, part.id, (state) => ({ due: null, lastRound: encounter.round, waiting: only ? state.waiting.filter(([index]) => !only.includes(index)) : state.waiting }));
  const done = withTurn(campaign, turn, (rolls): Did => {
    switch (part.does.kind) {
      case "prop":
        return changeObject(campaign, map, part, part.does);
      case "creature":
        return wakeCreature(campaign, encounter, map, part, part.does.monster);
      case "trap":
        return springTrap(campaign, encounter, map, part, part.does.trap, rolls, cause.by ?? null);
      case "map":
        return goToMap(campaign, encounter, part, part.does);
      default:
        return changeSquares(campaign, encounter, map, part, rolls, only);
    }
  });
  if ("refused" in done) {
    return done;
  }
  // The party is on another map: nothing there is this part, whatever its id.
  if (part.does.kind === "map") {
    return { ...done, open: true };
  }
  // On the board that is up now: a fight begun on a scene carried the part over.
  const after = mapNow(campaign);
  const changed = after?.map.movingParts.find((entry) => entry.id === part.id);
  const open = Boolean(after && after.map.id !== map.id) || partSquares(changed ?? part, map.width).some((index) => sight.has(index));
  // Only what the party can see: a wall that slides behind a closed door is
  // the GM's to tell.
  if (open) {
    playMoment(campaign, partSound(part.does, part.style));
  }
  if (after) {
    savePart(after.map.id, part.id, (state, all) => ({
      on: true,
      fired: state.fired + 1,
      turn: turnAfter(all),
      seen: state.seen || open,
      back: part.after === "returns" ? encounter.round + part.rounds : null,
    }));
  }
  publishBattleMapUpdate(campaign.id);
  return { ...done, open };
}

export function restorePart(campaign: Campaign, partId: string, turn?: DmTurn): Ran {
  const now = mapNow(campaign);
  const part = now?.map.movingParts.find((entry) => entry.id === partId);
  if (!now || !part) {
    return { refused: "That part is not on this board." };
  }
  if (!part.state.on && part.state.due === null && !part.state.waiting.length) {
    return { refused: `${part.name} is as it was drawn: there is nothing to put back.` };
  }
  const { encounter, map } = now;
  const prop = part.state.prop;
  const sight = partySight(map);
  const open = partSquares(part, map.width).some((index) => sight.has(index));
  const plan = planBack(part, boardOf(map), standingOn(encounter, map));
  if ("error" in plan) {
    return { refused: plan.error };
  }
  if (!("nothing" in plan)) {
    writePlan(campaign, map, part, plan, true);
  }
  if (prop?.made) {
    deleteToken(prop.id);
  } else if (prop) {
    setTokenLook(prop.id, prop);
  }
  // As it was drawn, ready to go off again from the start.
  savePart(map.id, part.id, (_, all) => ({ on: false, fired: 0, back: null, due: null, waiting: [], squares: [], doors: {}, prop: null, lastRound: encounter.round, turn: turnAfter(all) }));
  const fell = settleDrops(campaign, turn);
  if (open && part.does.kind !== "trap") {
    playMoment(campaign, partSound(part.does, part.style));
  }
  publishBattleMapUpdate(campaign.id);
  return { lines: [`${part.name}: ${part.does.kind === "move" ? "it slides back." : "it goes back to how it was."}`, ...fell], open };
}
