// Time that passes by itself, as the table plays (scene-time-logic.ts holds
// the rules): a move between places takes its travel time, and a story turn
// out of a fight takes a few minutes. Passed through advanceClock, the one
// door every passing of time goes through, so the sky, the torches, the
// timed effects and a turn's revert all follow.
import { getDatabase, parseJson } from "@/lib/db/core";
import { advanceClock, getClock, openShortRestWindow } from "@/lib/db/clock";
import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { getPreparedMap } from "@/lib/db/prepared-maps";
import { listSheets } from "@/lib/db/sheets";
import { currentTurnId } from "@/lib/dm/job-control";
import { placeKindOf, type PlaceKind } from "@/lib/dm/notice-logic";
import { meanwhileMinutes, spendMeanwhile } from "@/lib/dm/party-split";
import { moveMinutes, sceneMinutes } from "@/lib/dm/scene-time-logic";
import { turnClockMinutes } from "@/lib/db/clock-moves";
import { refreshSky } from "@/lib/dm/sky";
import type { ClockSpare } from "@/lib/dm/condition-tick";
import { settleDying } from "@/lib/dm/death";
import { isDying } from "@/lib/dm/death-logic";
import { textKey } from "@/lib/language/text-logic";
import type { PlaceDistance } from "@/lib/overworld/places";
import type { TableLanguage } from "@/lib/schemas/game-settings-options";

type PlaceRow = { name: string; layoutDescription: string; parentName?: string | null; preparedMapId?: string | null; ambience?: { bed?: string } | null };

function kindOf(campaignId: string, place: PlaceRow, language: TableLanguage | undefined): PlaceKind | null {
  return placeKindOf(
    {
      scene: place.ambience?.bed || null,
      outdoors: place.preparedMapId ? (getPreparedMap(campaignId, place.preparedMapId)?.outdoors ?? null) : null,
      name: place.name,
      description: place.layoutDescription,
    },
    language,
  );
}

// The minutes of walking each running turn's moves have taken so far, added
// to the clock as the turn ends. Held back because a reply's location calls
// run before its other calls (turn.ts): passed at once, a move sent beside
// `travel` took its time twice. In memory: a turn lost to a restart loses a
// few minutes of walking and nothing else.
const walkedByTurn = new Map<string, number>();

// A move from `from` to `to` has just been recorded in a storyteller's turn.
// The GM at the console keeps the clock in their own hands (the clock's
// control, pass_time, travel): their move passes nothing by itself.
export function noteMove(
  campaign: Campaign,
  move: { from: PlaceRow; to: PlaceRow; partOf: string; distance: PlaceDistance | null; byPerson: boolean; known?: number },
): number {
  const turnId = currentTurnId();
  if (move.byPerson || !turnId || getActiveEncounter(campaign.id)) {
    return 0;
  }
  const language = campaign.gameSettings.tableLanguage;
  // `known`: what the same way took the party before (ways.ts).
  const minutes = move.known || moveMinutes({
    distance: move.distance,
    from: { name: move.from.name, partOf: move.from.parentName ?? "", kind: kindOf(campaign.id, move.from, language) },
    to: { name: move.to.name, partOf: move.partOf || (move.to.parentName ?? ""), kind: kindOf(campaign.id, move.to, language) },
  });
  if (minutes > 0) {
    walkedByTurn.set(turnId, (walkedByTurn.get(turnId) ?? 0) + minutes);
  }
  return minutes;
}

// The hours those who joined the scene had to come (catch-up.ts), passed as
// the turn ends like the walk of a move, and never twice beside one.
export function noteWait(campaign: Campaign, minutes: number) {
  const turnId = currentTurnId();
  if (turnId && minutes > 0 && !getActiveEncounter(campaign.id)) {
    walkedByTurn.set(turnId, Math.max(walkedByTurn.get(turnId) ?? 0, minutes));
  }
}

type CallRead = { name: string; args: Record<string, unknown>; result: unknown };

function succeeded(call: CallRead): boolean {
  const result = typeof call.result === "string" ? parseJson<Record<string, unknown> | null>(call.result, null) : (call.result as Record<string, unknown> | null);
  return Boolean(result) && !("error" in (result as Record<string, unknown>));
}

// What was laid on the party in this turn, read against the turn journal's
// image of each sheet as the turn found it: those conditions and that
// concentration are not counted down by the turn's own automatic minutes.
// Guidance cast as a round ends is for the check the next round asks for;
// counted at once, its minute was over before anyone could use it.
function laidThisTurn(campaign: Campaign, turn: { id: string; createdAt: string }): ClockSpare {
  const rows = getDatabase()
    .prepare(`SELECT row_id, before_json FROM turn_rows WHERE turn_id = ? AND tbl = 'character_sheets' AND reverted_at IS NULL`)
    .all(turn.id) as Array<{ row_id: string; before_json: string | null }>;
  const before = new Map(rows.map((row) => [row.row_id, parseJson<{ conditions_json?: string; concentrating_on?: string | null } | null>(row.before_json ?? "", null)]));
  const conditions = new Map<string, Set<string>>();
  const casters = new Set<string>();
  for (const sheet of listSheets(campaign.id)) {
    if (!before.has(sheet.id)) {
      continue;
    }
    const image = before.get(sheet.id);
    const had = new Set(parseJson<string[]>(image?.conditions_json ?? "", []).map((name) => name.toLowerCase()));
    const fresh = sheet.conditions.map((name) => name.toLowerCase()).filter((name) => !had.has(name));
    if (fresh.length) {
      conditions.set(sheet.id, new Set(fresh));
    }
    if (sheet.concentratingOn && textKey(sheet.concentratingOn) !== textKey(image?.concentrating_on ?? "")) {
      casters.add(sheet.id);
    }
  }
  return { conditions, casters, since: turn.createdAt };
}

// The story turn is ending: the minutes its moves took and the scene it
// told pass now. Nothing in a fight, nothing for a turn that told nothing,
// and nothing when the storyteller set the time itself in this turn.
// Returns the minutes passed.
export function passSceneTime(campaign: Campaign, turn: { id: string; createdAt: string; narrationParts: readonly string[] }, calls: readonly CallRead[]): number {
  const walked = walkedByTurn.get(turn.id) ?? 0;
  walkedByTurn.delete(turn.id);
  const ran = calls.filter(succeeded);
  const names = ran.map((call) => call.name);
  // A fight running, or one this turn began or ended: its rounds are its time.
  if (getActiveEncounter(campaign.id) || names.some((name) => name === "start_encounter" || name === "end_encounter" || name === "run_prepared_encounter")) {
    return 0;
  }
  if (!turn.narrationParts.some((part) => part.trim())) {
    return 0;
  }
  const scene = sceneMinutes({
    calls: names,
    skills: ran.filter((call) => call.name === "request_roll" || call.name === "group_check").map((call) => textKey(String(call.args.skill ?? "")).replace(/[\s-]+/g, "_")),
    usedTools: ran.some((call) => call.name === "request_roll" && typeof call.args.tool === "string" && call.args.tool.trim() !== ""),
  });
  // The storyteller set the time, or something in the turn took its own (a
  // ritual's ten minutes, armour put on): that is the scene's time, told.
  if (scene === null || turnClockMinutes(campaign.id, turn.id) > 0) {
    return 0;
  }
  // Somebody lies dying: the table is counting rounds, as it did in the fight,
  // and a turn of the story is one of them. Charged its minutes, the first
  // word anyone said rolled every save left, and the hero was dead before a
  // friend could kneel.
  const dying = walked > 0 ? [] : listSheets(campaign.id).filter((sheet) => isDying(sheet));
  if (dying.length) {
    for (const sheet of dying) {
      settleDying(campaign, sheet.id, 1);
    }
    return 0;
  }
  const minutes = walked + scene;
  // A party split up: the minutes this group's scene took may already have
  // passed while the scene was with the others (party-split.ts).
  if (meanwhileMinutes(campaign.id) >= minutes) {
    spendMeanwhile(campaign.id, minutes);
    return 0;
  }
  const before = getClock(campaign.id);
  const moved = advanceClock(campaign.id, minutes, "minutes", { automatic: laidThisTurn(campaign, turn) });
  if ("error" in moved) {
    return 0;
  }
  // The sky follows the clock: dusk falls, a storm blows over. Asked only
  // as an hour turns, which is when the light or the weather can change: a
  // few minutes inside one hour are no news for every screen.
  if (Math.floor(moved.clock.instant / 60) !== Math.floor(before.instant / 60)) {
    refreshSky(campaign.id, { before, minutes: moved.minutes });
  }
  // The party walked on: the hit dice of the rest they left behind are no
  // longer theirs to choose. (A scene's own minutes leave that choice open,
  // src/lib/db/clock.ts.)
  if (walked > 0 && getClock(campaign.id).shortRest) {
    openShortRestWindow(campaign.id, []);
  }
  return moved.minutes;
}

// A turn that will not end (it failed, or was given up): its walking is forgotten.
export function forgetSceneTime(turnId: string) {
  walkedByTurn.delete(turnId);
}
