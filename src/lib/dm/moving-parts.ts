import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import {
  getBattleMapForEncounter,
  getTokenByRef,
  listTokens,
  moveToken,
  setBattleMapMovingParts,
  type BattleMap,
} from "@/lib/db/battle-maps";
import { getActiveBoard, listEnemies, type Encounter } from "@/lib/db/encounters";
import { insertCampaignMessage } from "@/lib/db/messages";
import { getSheetById } from "@/lib/db/sheets";
import { footprintDistance, stepsToRest, type Footprint } from "@/lib/battlemap/footprint";
import { padsOf, partsDue, tickWalk, whoCounts, type MovingPart } from "@/lib/battlemap/moving-parts";
import { canGoOff, goesBySquare, partKnown } from "@/lib/battlemap/part-state";
import { landsUnder, padsCovered, treads } from "@/lib/battlemap/moving-parts-plan";
import { occupiedTiles } from "@/lib/battlemap/view";
import { partSquares } from "@/lib/battlemap/view-parts";
import { stepCost, tileIndex, type BattleToken, type XY } from "@/lib/battlemap/types";
import { hiddenNow } from "@/lib/dm/board-hidden";
import { tokenFootprint } from "@/lib/dm/board-reach";
import { passiveScore } from "@/lib/dm/check-tools";
import { UNSEEN } from "@/lib/dm/fight-event-logic";
import { publishBattleMapUpdate } from "@/lib/dm/map-tools";
import { currentTurnId } from "@/lib/dm/job-control";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import { firePart, restorePart, savePart, standingOn, type Cause, type Ran } from "@/lib/dm/moving-parts-run";
import { partySight } from "@/lib/dm/party-sight";
import { wakeDm } from "@/lib/dm/wake";
import { publishPersisted, publishWithSeq } from "@/lib/events";
import { namesPattern } from "@/lib/language/text-logic";

// What sets a board's moving parts off (the parts themselves:
// src/lib/battlemap/moving-parts.ts; what they do then: moving-parts-run.ts).
// Nobody has to remember a trapdoor: every walk and push ends here
// (zone-triggers.ts zonesAfterMove), every round of a fight ticks here
// (fight-events.ts), a search comes here from the door it already has, and a
// lever, a smashed door and the GM's hand are in moving-parts-worked.ts. The
// table reads one line of what happened, whoever runs the story.

type Mover = { kind: string; refId: string };
export type Board = { encounter: Encounter; map: BattleMap };

// How far a search reaches.
const SEARCH_TILES = 6;

// Campaigns with a part going off now, each with the names of the creatures
// the GM kept off its board as it began (the fall may kill one, and its token
// with it). A trap that shoves someone onto the next plate is settled when
// this one is done (settlePads), not inside it.
const running = new Map<string, string[]>();
export function guarded(campaign: Campaign, run: () => Told): Told {
  if (running.has(campaign.id)) {
    return NOTHING;
  }
  running.set(campaign.id, keptNames(campaign));
  try {
    return run();
  } finally {
    running.delete(campaign.id);
  }
}

// The board that is up, when it has parts: every other board costs one read.
export function partBoard(campaign: Campaign): Board | null {
  const encounter = getActiveBoard(campaign.id);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  return encounter && map?.movingParts.length ? { encounter, map } : null;
}

// ---- telling the table ----

// One thing that happened, and whether the party could see it.
export type Line = { text: string; open: boolean };
// What everyone read, and what the GM is told: all of it, by its own names.
export type Told = { table: string[]; gm: string[] };
export const NOTHING: Told = { table: [], gm: [] };
export const seenLine = (text: string): Line => ({ text, open: true });

// The names a line everyone reads may not hold (board-hidden.ts).
function keptNames(campaign: Campaign): string[] {
  const encounter = getActiveBoard(campaign.id);
  const hidden = encounter ? hiddenNow(encounter.id) : new Set<string>();
  return encounter ? listEnemies(encounter.id).filter((enemy) => hidden.has(enemy.id)).map((enemy) => enemy.displayName) : [];
}

// A chat line is stored with the words its writer chose, so a creature the
// GM keeps off the board is not named in it, and a wall that moved behind a
// shut door is not told of at all: that goes to the GM's own record
// (board-secrets.ts). `heard`: a character set it off and saw nothing come of
// it, and the table is told that much.
export function tell(campaign: Campaign, lines: Line[], heard = false): Told {
  // Said once, however many squares of the same floor crack under one walk.
  const all = lines.filter((line, index) => line.text && lines.findIndex((other) => other.text === line.text && other.open === line.open) === index);
  if (!all.length) {
    return NOTHING;
  }
  const names = [...new Set([...(running.get(campaign.id) ?? []), ...keptNames(campaign)])];
  // Whole names only: with "Goblin 1" kept off the board, a "Goblin 12"
  // everyone sees keeps its own.
  const kept = names.length ? namesPattern(names, "giu") : null;
  const seen = all.filter((line) => line.open).map((line) => (kept ? line.text.replace(kept, UNSEEN) : line.text));
  const unseen = all.filter((line) => !line.open).map((line) => line.text);
  const table = heard && unseen.length ? [...seen, "Something heavy moves, out of sight."] : seen;
  if (table.length) {
    const seq = tableNoteSeq(campaign.id);
    const message = insertCampaignMessage({ campaignId: campaign.id, seq, authorType: "system", glyph: "cue-battle", content: table.join(" ") });
    publishWithSeq(campaign.id, seq, "message_added", { message });
  }
  if (unseen.length) {
    publishPersisted(campaign.id, "dm_board_action", { note: unseen.join(" ") });
  }
  return { table, gm: all.map((line) => line.text) };
}

// A part that could not go off (someone in the way, nothing left to change)
// says so to whoever asked for it; set off by a step or a round, it is quiet.
export const linesOf = (ran: Ran): Line[] => ("lines" in ran ? ran.lines.map((text) => ({ text, open: ran.open })) : []);

// Whether the party can see the squares of a part that is about to go.
function inSight(map: BattleMap, part: MovingPart, squares?: readonly number[]): boolean {
  const sight = partySight(map);
  return (squares ?? partSquares(part, map.width)).some((index) => sight.has(index));
}

// ---- waiting, or going off ----

export function setOff(campaign: Campaign, board: Board, part: MovingPart, cause: Cause, turn?: DmTurn): Line[] {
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
    return [{ text: `${part.name}: it cracks underfoot.`, open: inSight(board.map, part, fresh) }];
  }
  savePart(board.map.id, part.id, () => ({ due: at }));
  return [{ text: `${part.name}: something clicks and begins to move.`, open: inSight(board.map, part) }];
}

// ---- walks and pushes ----

// Returns what the mover's player may read; for a creature of the GM's, all.
export function partsAfterMove(campaign: Campaign, mover: Mover, start: XY, walked: XY[], options: { forced?: boolean } = {}): string[] {
  const up = partBoard(campaign);
  if (!up || !walked.length) {
    return [];
  }
  const told = guarded(campaign, () => {
    const lines: Line[] = [];
    if (up.encounter.kind === "scene" && !options.forced) {
      setBattleMapMovingParts(up.map.id, tickWalk(up.map.movingParts));
      lines.push(...runDue(campaign, up.encounter.id));
    }
    lines.push(...stepped(campaign, up.encounter.id, mover, start, walked, Boolean(options.forced)));
    lines.push(...settlePads(campaign, up.encounter.id));
    if (!lines.length) {
      return NOTHING;
    }
    publishBattleMapUpdate(campaign.id);
    // Nobody holds the turn on a scene: the storyteller is woken to say what
    // the ground just did to them.
    if (up.encounter.kind === "scene" && !currentTurnId()) {
      wakeDm(campaign.id);
    }
    return tell(campaign, lines, mover.kind === "pc");
  });
  return mover.kind === "pc" ? told.table : told.gm;
}

// The board still up, read fresh: a part may have changed it or left it.
function sameBoard(campaign: Campaign, encounterId: string): Board | null {
  const board = partBoard(campaign);
  return board && board.encounter.id === encounterId ? board : null;
}

function stepped(campaign: Campaign, encounterId: string, mover: Mover, start: XY, path: XY[], forced: boolean): Line[] {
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
  const lines: Line[] = [];
  const by = mover.kind === "pc" || mover.kind === "enemy" ? { kind: mover.kind, id: mover.refId } as const : null;
  // Stopped after so many of its squares, or short of a friend it was only
  // passing, a walker has spent no more than the squares it walked.
  const stop = (steps: number) => {
    const taken = occupiedTiles(board.map, listTokens(board.map.id), token, tokenFootprint);
    const kept = stepsToRest(board.map.width, walked.slice(0, steps), footprint, taken);
    const at = kept > 0 ? walked[kept - 1] : start;
    const ground = (at: XY) => board.map.terrain[tileIndex(board.map.width, at.x, at.y)];
    const unwalked = forced ? [] : walked.slice(kept);
    const saved = unwalked.reduce((sum, step, index) => sum + stepCost(ground(index ? unwalked[index - 1] : at), ground(step)), 0);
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
        stop(tread.step);
        lines.push(seenLine(`${sheet.name} notices something in passing and stops short of it: ${part.name}.`));
        lines.push(...foundPart(campaign, now, part));
        break;
      }
    }
    const under = landsUnder(part, { drawn: now.map.drawnTerrain, ground: now.map.terrain, width: now.map.width, height: now.map.height, doors: now.map.doors }, tread.at, footprint);
    if (under && (tread.at.x !== last.x || tread.at.y !== last.y)) {
      stop(tread.step + 1);
    }
    lines.push(...setOff(campaign, now, part, { by, only: tread.squares }));
    if (under) {
      break;
    }
  }
  return lines;
}

// The plates that ask to be covered, all at once or for as long as they are:
// read whenever something may have come onto one or off it. One that lasts
// while it is covered goes back as it is stepped off, and not before: a gate
// the GM opened with nobody on its plate stays open until somebody has been.
export function settlePads(campaign: Campaign, encounterId: string): Line[] {
  const lines: Line[] = [];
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
    if (covered === part.state.covered) {
      continue;
    }
    if (!covered && part.after === "held" && (part.state.on || part.state.due !== null)) {
      const ran = part.state.on ? restorePart(campaign, id) : null;
      // Someone is down in the hole it would close: it tries again.
      if (ran && "refused" in ran) {
        continue;
      }
      lines.push(...(ran ? linesOf(ran) : []));
      savePart(board.map.id, id, () => ({ covered, due: null }));
      continue;
    }
    savePart(board.map.id, id, () => ({ covered }));
    if (covered && canGoOff(part)) {
      lines.push(...setOff(campaign, board, part, {}));
    }
  }
  return lines;
}

// The parts whose wait is over, each once a tick: one that is refused (someone
// down in the hole it would close) asks again at the next.
function runDue(campaign: Campaign, encounterId: string): Line[] {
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
  return guarded(campaign, () => tell(campaign, [...runDue(campaign, up.encounter.id), ...settlePads(campaign, up.encounter.id)])).table;
}

// The GM set a figure or a crate down by hand: that springs nothing, but a
// plate it covers is covered.
export function padsAfterPlacing(campaign: Campaign) {
  const up = partBoard(campaign);
  if (up) {
    guarded(campaign, () => tell(campaign, settlePads(campaign, up.encounter.id)));
  }
}

// ---- finding them ----

function foundPart(campaign: Campaign, board: Board, part: MovingPart): Line[] {
  savePart(board.map.id, part.id, () => ({ found: true }));
  return part.on.kind === "found" && canGoOff(part) ? setOff(campaign, board, part, {}) : [];
}

const whereIs = (part: MovingPart): string => `(${padsOf(part)[0].x},${padsOf(part)[0].y})`;
// From any square of whoever is asking: a rider has the mount's whole space.
const toPad = (pad: XY, token: BattleToken) => footprintDistance(pad, 1, token, tokenFootprint(token));
export const near = (part: MovingPart, token: BattleToken, tiles: number) => padsOf(part).some((pad) => toPad(pad, token) <= tiles);

// Hidden parts turned up within thirty feet of whoever looked. `total`: a
// Search's roll, against each part's own DC; without one a check the GM has
// already ruled a success, which finds the nearest.
export function findParts(campaign: Campaign, finderIds: readonly string[], total: number | null): string[] {
  const up = partBoard(campaign);
  if (!up) {
    return [];
  }
  const at = finderIds.flatMap((id) => getTokenByRef(up.map.id, id) ?? []);
  const reach = (part: MovingPart) => Math.min(...at.flatMap((token) => padsOf(part).map((pad) => toPad(pad, token))));
  const hidden = up.map.movingParts.filter((part) => !partKnown(part) && !part.state.off && part.spot !== null && at.some((token) => near(part, token, SEARCH_TILES)));
  const found = total === null ? hidden.sort((a, b) => reach(a) - reach(b)).slice(0, 1) : hidden.filter((part) => total >= (part.spot ?? 0));
  if (!found.length) {
    return [];
  }
  return guarded(campaign, () => {
    const lines = found.flatMap((part) => [seenLine(`Found: ${part.name} at ${whereIs(part)}.`), ...foundPart(campaign, up, part)]);
    publishBattleMapUpdate(campaign.id);
    return tell(campaign, lines);
  }).table;
}
