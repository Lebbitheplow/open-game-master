import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import {
  getBattleMap,
  getBattleMapForEncounter,
  getTokenByRef,
  listTokens,
  moveToken,
  setBattleMapMovingParts,
  setBattleMapScene,
  type BattleMap,
} from "@/lib/db/battle-maps";
import { getActiveBoard, listEnemies, type Encounter } from "@/lib/db/encounters";
import { insertCampaignMessage } from "@/lib/db/messages";
import { getSheetById } from "@/lib/db/sheets";
import type { Footprint } from "@/lib/battlemap/footprint";
import { canGoOff, goesBySquare, padsOf, partKnown, partUsable, partsDue, tickWalk, whoCounts, type MovingPart } from "@/lib/battlemap/moving-parts";
import { landsUnder, padsCovered, treads } from "@/lib/battlemap/moving-parts-plan";
import { parseDoorKey } from "@/lib/battlemap/scene";
import { chebyshev, moveCost, tileIndex, type XY } from "@/lib/battlemap/types";
import { hiddenNow } from "@/lib/dm/board-hidden";
import { hasFastHands } from "@/lib/dm/bonus-routes";
import { canAct } from "@/lib/dm/can-act";
import { passiveScore } from "@/lib/dm/check-tools";
import { rollCharacterCheck } from "@/lib/dm/contest-roll";
import { UNSEEN } from "@/lib/dm/fight-event-logic";
import { spendInteraction } from "@/lib/dm/gear-hands";
import { ownBudget } from "@/lib/dm/gear-store";
import { heldTurnRefusal } from "@/lib/dm/held-turn";
import { publishBattleMapUpdate } from "@/lib/dm/map-tools";
import { currentTurnId } from "@/lib/dm/job-control";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import { firePart, restorePart, savePart, standingOn, type Cause, type Ran } from "@/lib/dm/moving-parts-run";
import { storeBudget } from "@/lib/dm/turn-budget";
import { wakeDm } from "@/lib/dm/wake";
import type { ToolResult } from "@/lib/dm/tool-errors";
import { publishWithSeq } from "@/lib/events";
import { textKey } from "@/lib/language/text-logic";
import { checkSaid, trapUsed } from "@/lib/roll-parts";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// What sets a board's moving parts off (the parts themselves:
// src/lib/battlemap/moving-parts.ts; what they do then: moving-parts-run.ts).
// Nobody has to remember a trapdoor: every walk and push ends here
// (zone-triggers.ts zonesAfterMove), every round of a fight ticks here
// (fight-events.ts), and a lever, a search and a smashed door come here from
// the doors they already have. The table reads one line of what happened,
// whoever runs the story.

type Mover = { kind: string; refId: string };
type Board = { encounter: Encounter; map: BattleMap };

// How near a lever its hand has to be, and how far a search reaches.
const REACH_TILES = 1;
const SEARCH_TILES = 6;

// Campaigns with a part going off now: a trap that shoves someone onto the
// next plate is settled when this one is done (settlePads), not inside it.
const running = new Set<string>();
function guarded(campaign: Campaign, run: () => string[]): string[] {
  if (running.has(campaign.id)) {
    return [];
  }
  running.add(campaign.id);
  try {
    return run();
  } finally {
    running.delete(campaign.id);
  }
}

// The board that is up, when it has parts: every other board costs one read.
function partBoard(campaign: Campaign): Board | null {
  const encounter = getActiveBoard(campaign.id);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  return encounter && map?.movingParts.length ? { encounter, map } : null;
}

// ---- telling the table ----

// A chat line is stored with the words its writer chose, so a creature the
// GM keeps off the board is not named in it (board-hidden.ts).
function tell(campaign: Campaign, lines: string[]): string[] {
  const encounter = getActiveBoard(campaign.id);
  const hidden = encounter ? hiddenNow(encounter.id) : new Set<string>();
  const secret = encounter ? listEnemies(encounter.id).filter((enemy) => hidden.has(enemy.id)).map((enemy) => enemy.displayName) : [];
  const said = lines.filter(Boolean).map((line) => secret.reduce((text, name) => text.replaceAll(name, UNSEEN), line));
  if (said.length) {
    const seq = tableNoteSeq(campaign.id);
    const message = insertCampaignMessage({ campaignId: campaign.id, seq, authorType: "system", glyph: "cue-battle", content: said.join(" ") });
    publishWithSeq(campaign.id, seq, "message_added", { message });
  }
  return said;
}

// A part that could not go off (someone in the way, nothing left to change)
// says so to whoever asked for it; set off by a step or a round, it is quiet.
const linesOf = (ran: Ran): string[] => ("lines" in ran ? ran.lines : []);

// ---- waiting, or going off ----

function setOff(campaign: Campaign, board: Board, part: MovingPart, cause: Cause, turn?: DmTurn): string[] {
  if (part.delay <= 0) {
    return linesOf(firePart(campaign, part.id, cause, turn));
  }
  const at = board.encounter.round + part.delay;
  if (goesBySquare(part.does) && cause.only) {
    const waiting = new Set(part.state.waiting.map(([index]) => index));
    const changed = new Set(part.state.squares.map(([index]) => index));
    const fresh = cause.only.filter((index) => !waiting.has(index) && !changed.has(index));
    if (!fresh.length) {
      return [];
    }
    savePart(board.map.id, part.id, (state) => ({ waiting: [...state.waiting, ...fresh.map((index): [number, number] => [index, at])] }));
    return [`${part.name}: it cracks underfoot.`];
  }
  savePart(board.map.id, part.id, () => ({ due: at }));
  return [`${part.name}: something clicks and begins to move.`];
}

// ---- walks and pushes ----

export function partsAfterMove(campaign: Campaign, mover: Mover, start: XY, walked: XY[], options: { forced?: boolean } = {}): string[] {
  const up = partBoard(campaign);
  if (!up || !walked.length) {
    return [];
  }
  return guarded(campaign, () => {
    const lines: string[] = [];
    if (up.encounter.kind === "scene" && !options.forced) {
      setBattleMapMovingParts(up.map.id, tickWalk(up.map.movingParts));
      lines.push(...runDue(campaign, up.encounter.id));
    }
    lines.push(...stepped(campaign, up.encounter.id, mover, start, walked, Boolean(options.forced)));
    lines.push(...settlePads(campaign, up.encounter.id));
    if (!lines.length) {
      return [];
    }
    publishBattleMapUpdate(campaign.id);
    // Nobody holds the turn on a scene: the storyteller is woken to say what
    // the ground just did to them.
    if (up.encounter.kind === "scene" && !currentTurnId()) {
      wakeDm(campaign.id);
    }
    return tell(campaign, lines);
  });
}

// The board still up, read fresh: a part may have changed it or left it.
function sameBoard(campaign: Campaign, encounterId: string): Board | null {
  const board = partBoard(campaign);
  return board && board.encounter.id === encounterId ? board : null;
}

function stepped(campaign: Campaign, encounterId: string, mover: Mover, start: XY, path: XY[], forced: boolean): string[] {
  const board = sameBoard(campaign, encounterId);
  const token = board ? getTokenByRef(board.map.id, mover.refId) : null;
  const walker = board && token ? standingOn(board.encounter, board.map).find((entry) => entry.id === token.id) : null;
  if (!board || !token || !walker || walker.flying) {
    return [];
  }
  // As far as it got: an opportunity attack or a web may have held it.
  const end = path.findIndex((step) => step.x === token.x && step.y === token.y);
  const walked = end >= 0 ? path.slice(0, end + 1) : path;
  const sheet = mover.kind === "pc" ? getSheetById(mover.refId) : null;
  const large = walker.footprint >= 2;
  const last = walked[walked.length - 1];
  const footprint: Footprint = walker.footprint;
  // Someone who knows where a plate is steps over it, unless that is where
  // they mean to stand.
  const pads = (part: MovingPart) => {
    const all = padsOf(part);
    const stepsOver = sheet && !forced && part.state.found && !part.shown && part.on.kind === "step";
    return stepsOver ? all.filter((pad) => pad.x >= last.x && pad.y >= last.y && pad.x < last.x + footprint && pad.y < last.y + footprint) : all;
  };
  const sets = (part: MovingPart) =>
    canGoOff(part) && part.after !== "held" && (part.on.kind === "step" ? !part.on.all && whoCounts(part.on.who, { kind: mover.kind, large }) : part.on.kind === "leave" && whoCounts(part.on.who, { kind: mover.kind, large }));
  const lines: string[] = [];
  const by = mover.kind === "pc" || mover.kind === "enemy" ? { kind: mover.kind, id: mover.refId } as const : null;
  // Stopped part of the way, a walker has only spent the squares it walked.
  const stop = (at: XY, steps: number) => {
    const unwalked = forced ? [] : walked.slice(steps);
    const saved = unwalked.reduce((sum, step) => sum + moveCost(board.map.terrain[tileIndex(board.map.width, step.x, step.y)], false), 0);
    moveToken(token.id, at.x, at.y, Math.max(0, token.movedThisRound - saved));
  };
  for (const tread of treads({ parts: board.map.movingParts, width: board.map.width, footprint, start, walked, sets, padsOf: pads })) {
    const now = sameBoard(campaign, encounterId);
    const part = now?.map.movingParts.find((entry) => entry.id === tread.part.id);
    if (!now || !part) {
      break;
    }
    if (!canGoOff(part)) {
      continue;
    }
    if (sheet && !forced && !partKnown(part) && part.spot !== null && part.on.kind === "step") {
      const passive = passiveScore(campaign, sheet, "perception");
      if (passive >= part.spot) {
        const short = tread.step > 0 ? walked[tread.step - 1] : start;
        stop(short, tread.step);
        lines.push(`${sheet.name} notices something in passing and stops short of it: ${part.name}.`);
        lines.push(...foundPart(campaign, now, part));
        break;
      }
    }
    const under = landsUnder(part, { drawn: now.map.drawnTerrain, ground: now.map.terrain, width: now.map.width, height: now.map.height, doors: now.map.doors }, tread.at, footprint);
    if (under && (tread.at.x !== last.x || tread.at.y !== last.y)) {
      stop(tread.at, tread.step + 1);
    }
    lines.push(...setOff(campaign, now, part, { by, only: tread.squares }));
    if (under) {
      break;
    }
  }
  return lines;
}

// The plates that ask to be covered, all at once or for as long as they are:
// read whenever something may have come onto one or off it.
function settlePads(campaign: Campaign, encounterId: string): string[] {
  const lines: string[] = [];
  const ids = sameBoard(campaign, encounterId)?.map.movingParts.filter((part) => part.on.kind === "step" && (part.on.all || part.after === "held")).map((part) => part.id) ?? [];
  for (const id of ids) {
    const board = sameBoard(campaign, encounterId);
    const part = board?.map.movingParts.find((entry) => entry.id === id);
    if (!board || !part || part.on.kind !== "step" || part.state.off) {
      continue;
    }
    const { who, all } = part.on;
    const weights = standingOn(board.encounter, board.map).filter((token) => whoCounts(who, { kind: token.kind, large: token.footprint >= 2 }));
    const covered = padsCovered(padsOf(part), all, weights);
    if (covered !== part.state.covered) {
      savePart(board.map.id, id, () => ({ covered }));
    }
    if (covered && !part.state.covered && canGoOff(part) && !(part.after === "held" && part.state.on)) {
      lines.push(...setOff(campaign, board, part, {}));
    } else if (!covered && part.after === "held") {
      if (part.state.due !== null) {
        savePart(board.map.id, id, () => ({ due: null }));
      }
      if (part.state.on) {
        lines.push(...linesOf(restorePart(campaign, id)));
      }
    }
  }
  return lines;
}

// The parts whose wait is over, each once a tick: one that is refused (someone
// down in the hole it would close) asks again at the next.
function runDue(campaign: Campaign, encounterId: string): string[] {
  const board = sameBoard(campaign, encounterId);
  if (!board) {
    return [];
  }
  return partsDue(board.map.movingParts, board.encounter.round, board.encounter.kind !== "scene").flatMap((due) =>
    sameBoard(campaign, encounterId) ? linesOf(due.what === "back" ? restorePart(campaign, due.id) : firePart(campaign, due.id, { only: due.only })) : [],
  );
}

// A fight's own time, asked where an engine call finishes (fight-events.ts).
export function tickMovingParts(campaign: Campaign): string[] {
  const up = partBoard(campaign);
  if (!up || up.encounter.kind === "scene") {
    return [];
  }
  return guarded(campaign, () => {
    const lines = [...runDue(campaign, up.encounter.id), ...settlePads(campaign, up.encounter.id)];
    return lines.length ? tell(campaign, lines) : [];
  });
}

// The GM set a figure or a crate down by hand: that springs nothing, but a
// plate it covers is covered.
export function padsAfterPlacing(campaign: Campaign): string[] {
  const up = partBoard(campaign);
  return up ? guarded(campaign, () => tell(campaign, settlePads(campaign, up.encounter.id))) : [];
}

// ---- finding them ----

function foundPart(campaign: Campaign, board: Board, part: MovingPart): string[] {
  savePart(board.map.id, part.id, () => ({ found: true }));
  return part.on.kind === "found" && canGoOff(part) ? setOff(campaign, board, part, {}) : [];
}

const whereIs = (part: MovingPart): string => `(${padsOf(part)[0].x},${padsOf(part)[0].y})`;
const near = (part: MovingPart, at: XY, tiles: number) => padsOf(part).some((pad) => chebyshev(pad.x, pad.y, at.x, at.y) <= tiles);

// Hidden parts turned up within thirty feet of whoever looked. `total`: a
// Search's roll, against each part's own DC; without one a check the GM has
// already ruled a success, which finds the nearest.
export function findParts(campaign: Campaign, finderIds: readonly string[], total: number | null): string[] {
  const up = partBoard(campaign);
  if (!up) {
    return [];
  }
  const at = finderIds.flatMap((id) => getTokenByRef(up.map.id, id) ?? []);
  const reach = (part: MovingPart) => Math.min(...at.flatMap((token) => padsOf(part).map((pad) => chebyshev(pad.x, pad.y, token.x, token.y))));
  const hidden = up.map.movingParts.filter((part) => !partKnown(part) && !part.state.off && part.spot !== null && at.some((token) => near(part, token, SEARCH_TILES)));
  const found = total === null ? hidden.sort((a, b) => reach(a) - reach(b)).slice(0, 1) : hidden.filter((part) => total >= (part.spot ?? 0));
  if (!found.length) {
    return [];
  }
  return guarded(campaign, () => {
    const lines = found.flatMap((part) => [`Found: ${part.name} at ${whereIs(part)}.`, ...foundPart(campaign, up, part)]);
    publishBattleMapUpdate(campaign.id);
    return tell(campaign, lines);
  });
}

// ---- working one by hand ----

export type Worked = { ok: true; note: string } | { error: string };

// A character works a lever, a wheel or a lock beside them. In a fight it is
// their free object interaction, or their action when that is spent.
export function workPart(campaign: Campaign, sheet: CharacterSheet, partId: string, turn: DmTurn | null = null): Worked {
  const up = partBoard(campaign);
  const part = up?.map.movingParts.find((entry) => entry.id === partId);
  const token = up ? getTokenByRef(up.map.id, sheet.id) : null;
  if (!up || !part || !token || !partKnown(part) || part.on.kind !== "use") {
    return { error: "There is nothing like that on the board." };
  }
  if (!partUsable(part)) {
    return { error: `${part.name} does not move.` };
  }
  if (!near(part, token, REACH_TILES)) {
    return { error: `${sheet.name} has to stand beside ${part.name} to work it.` };
  }
  const { encounter } = up;
  const able = canAct({ sheet, encounter, kind: "free" });
  if (!able.ok) {
    return { error: able.error };
  }
  if (encounter.kind !== "scene") {
    const heldOff = heldTurnRefusal(encounter, sheet);
    const budget = heldOff ? null : ownBudget(encounter, sheet);
    if (heldOff || !budget) {
      return { error: heldOff?.error ?? `Working ${part.name} happens on ${sheet.name}'s own turn.` };
    }
    const spent = spendInteraction(budget, { what: `working ${part.name}`, who: sheet.name, fastHands: hasFastHands(sheet) });
    if (!spent.ok) {
      return { error: spent.error };
    }
    storeBudget(encounter, spent.budget);
  }
  const { check } = part.on;
  let said = `${sheet.name} works ${part.name}.`;
  if (check) {
    const rolled = rollCharacterCheck(campaign, sheet, { skill: check.skill, dc: check.dc }, checkSaid("item_check", { from: trapUsed(part.name) }), turn);
    const made = !rolled.autoFailed && rolled.total >= check.dc;
    said = `${sheet.name} works ${part.name}: ${made ? "it gives" : "it does not give"} (${rolled.total} against DC ${check.dc}).`;
    if (made === check.fails) {
      return { ok: true, note: told(tell(campaign, [said])) };
    }
  }
  const lines = guarded(campaign, () => {
    const ran = part.delay > 0 ? { lines: setOff(campaign, up, part, { by: { kind: "pc", id: sheet.id } }, turn ?? undefined) } : firePart(campaign, part.id, { by: { kind: "pc", id: sheet.id } }, turn ?? undefined);
    const done = "refused" in ran ? [`${part.name}: it jams. ${ran.refused}`] : ran.lines;
    return tell(campaign, [said, ...done, ...settlePads(campaign, up.encounter.id)]);
  });
  publishBattleMapUpdate(campaign.id);
  if (up.encounter.kind === "scene" && !currentTurnId()) {
    wakeDm(campaign.id);
  }
  return { ok: true, note: told(lines) };
}

const told = (lines: string[]) => lines.join(" ");

// take_action use_object on a lever of the board: null when the words name
// none in reach, and the plain Use an Object goes on.
export function workNamedPart(campaign: Campaign, sheet: CharacterSheet, words: string, turn: DmTurn): ToolResult | null {
  const part = partInReach(campaign, sheet, words);
  if (!part) {
    return null;
  }
  const worked = workPart(campaign, sheet, part.id, turn);
  return "error" in worked
    ? { error: worked.error, refused: "rules" }
    : { ok: true, action: "Use an Object", applied: `${worked.note} The server did it and the board shows it: narrate it, and do not repeat it with a tool.` };
}

// The storyteller's "she pulls the lever" (take_action use_object): the part
// in reach whose name the words hold, or null when they name none.
function partInReach(campaign: Campaign, sheet: CharacterSheet, words: string): MovingPart | null {
  const up = partBoard(campaign);
  const token = up ? getTokenByRef(up.map.id, sheet.id) : null;
  const said = textKey(words);
  if (!up || !token || !said) {
    return null;
  }
  return up.map.movingParts.find((part) => partUsable(part) && near(part, token, REACH_TILES) && (said.includes(textKey(part.name)) || textKey(part.name).includes(said))) ?? null;
}

// ---- smashing things ----

// An object of the story was smashed (object-damage.ts). A part waiting on
// that object goes off; a door or a gate smashed on the board is open, where
// before the party broke it down and still could not walk through.
export function boardAfterBreaking(campaign: Campaign, name: string, breakerId: string | null, turn: DmTurn | null): string[] {
  const encounter = getActiveBoard(campaign.id);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  const key = textKey(name);
  if (!encounter || !map || !key) {
    return [];
  }
  const props = listTokens(map.id).filter((token) => token.kind === "prop");
  const named = (words: string) => textKey(words).length > 2 && (key.includes(textKey(words)) || textKey(words).includes(key));
  const parts = map.movingParts.filter((part) => {
    const own = new Set(part.tiles.map((tile) => tileIndex(map.width, tile.x, tile.y)));
    return part.on.kind === "broken" && canGoOff(part) && (named(part.name) || props.some((prop) => own.has(tileIndex(map.width, prop.x, prop.y)) && named(prop.name)));
  });
  return guarded(campaign, () => {
    const by = breakerId ? ({ kind: "pc", id: breakerId } as const) : null;
    const lines = parts.flatMap((part) => setOff(campaign, { encounter, map }, part, { by }, turn ?? undefined));
    if (!parts.length && /\b(door|doors|gate|portcullis|hatch|barricade)\b/.test(key)) {
      lines.push(...smashDoor(campaign, map, breakerId));
    }
    return tell(campaign, lines);
  });
}

// The locked door it was: the only one the party knows, or the one beside
// whoever struck it. Two to choose from and nobody near either opens none.
function smashDoor(campaign: Campaign, map: BattleMap, breakerId: string | null): string[] {
  const locked = Object.entries(map.doors).flatMap(([door, state]) => (state === "locked" ? (parseDoorKey(door) ?? []) : []));
  const token = breakerId ? getTokenByRef(map.id, breakerId) : null;
  const beside = token ? locked.filter((door) => chebyshev(door.x, door.y, token.x, token.y) <= REACH_TILES) : [];
  const door = beside.length === 1 ? beside[0] : locked.length === 1 ? locked[0] : null;
  if (!door) {
    return [];
  }
  const doors = Object.fromEntries(Object.entries(getBattleMap(map.id)?.doors ?? map.doors).filter(([entry]) => entry !== `${door.x},${door.y}`));
  setBattleMapScene(map.id, { doors });
  publishBattleMapUpdate(campaign.id);
  return ["The door is broken down: the way through is open."];
}

// ---- the GM's hand ----

// The part the storyteller names, by its whole name first and else by the
// only one whose name the words hold.
export function partNamed(campaign: Campaign, words: string): MovingPart | null {
  const parts = partBoard(campaign)?.map.movingParts ?? [];
  const said = textKey(words);
  const whole = said ? parts.find((part) => textKey(part.name) === said || part.id === words.trim()) : null;
  const holding = said ? parts.filter((part) => said.includes(textKey(part.name))) : [];
  return whole ?? (holding.length === 1 ? holding[0] : null);
}

export type PartDeed = "go" | "back" | "off" | "on";

export function workPartAsGm(campaign: Campaign, partId: string, deed: PartDeed, turn?: DmTurn): Worked {
  const up = partBoard(campaign);
  const part = up?.map.movingParts.find((entry) => entry.id === partId);
  if (!up || !part) {
    return { error: "That part is not on this board." };
  }
  if (deed === "off" || deed === "on") {
    savePart(up.map.id, partId, () => ({ off: deed === "off", due: null, waiting: [] }));
    publishBattleMapUpdate(campaign.id);
    return { ok: true, note: deed === "off" ? `${part.name} is switched off.` : `${part.name} is ready again.` };
  }
  let refused = "";
  const lines = guarded(campaign, () => {
    const ran = deed === "back" ? restorePart(campaign, partId, turn) : firePart(campaign, partId, {}, turn);
    if ("refused" in ran) {
      refused = ran.refused;
      return [];
    }
    return tell(campaign, [...ran.lines, ...settlePads(campaign, up.encounter.id)]);
  });
  return refused ? { error: refused } : { ok: true, note: told(lines) };
}
