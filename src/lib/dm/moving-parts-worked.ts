import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getBattleMap, getBattleMapForEncounter, getTokenByRef, listTokens, setBattleMapScene, type BattleMap } from "@/lib/db/battle-maps";
import { getActiveBoard } from "@/lib/db/encounters";
import { padsOf, type MovingPart } from "@/lib/battlemap/moving-parts";
import { canGoOff, partKnown, partUsable } from "@/lib/battlemap/part-state";
import { parseDoorKey } from "@/lib/battlemap/scene";
import { chebyshev, tileIndex } from "@/lib/battlemap/types";
import { nameShown } from "@/lib/battlemap/view-parts";
import { hasFastHands } from "@/lib/dm/bonus-routes";
import { canAct } from "@/lib/dm/can-act";
import { rollCharacterCheck } from "@/lib/dm/contest-roll";
import { spendInteraction } from "@/lib/dm/gear-hands";
import { ownBudget } from "@/lib/dm/gear-store";
import { heldTurnRefusal } from "@/lib/dm/held-turn";
import { currentTurnId } from "@/lib/dm/job-control";
import { publishBattleMapUpdate } from "@/lib/dm/map-tools";
import { guarded, linesOf, near, partBoard, seenLine, setOff, settlePads, tell, type Line, type Told } from "@/lib/dm/moving-parts";
import { firePart, restorePart, savePart } from "@/lib/dm/moving-parts-run";
import { partyKnows } from "@/lib/dm/party-sight";
import type { ToolResult } from "@/lib/dm/tool-errors";
import { storeBudget } from "@/lib/dm/turn-budget";
import { wakeDm } from "@/lib/dm/wake";
import { containsPhrase, findNamed, textKey } from "@/lib/language/text-logic";
import { checkSaid, trapUsed } from "@/lib/roll-parts";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// A moving part set off on purpose: a character's hand on a lever, a blow
// that smashes what it hangs on, and the GM's own say (moving-parts.ts sets
// them off by steps, rounds and searches; what they do then is
// moving-parts-run.ts).

// How near a lever its hand has to be.
const REACH_TILES = 1;

// `note`: what the player may read. `full`: all of it, for the GM.
export type Worked = { ok: true; note: string; full: string } | { error: string };
const worked = (told: Told): Worked => ({ ok: true, note: told.table.join(" "), full: told.gm.join(" ") });

// ---- a character's hand ----

// What a player may read a part called: a chest is not named a mimic to the
// one who reaches for it (view-parts.ts nameShown).
const calledBy = (part: MovingPart): string => (nameShown(part) ? part.name : part.does.kind === "map" ? "the way through" : part.pads.length ? "the lever" : "the mechanism");
const opening = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

// A character works a lever, a wheel or a lock beside them. In a fight it is
// their free object interaction, or their action when that is spent.
export function workPart(campaign: Campaign, sheet: CharacterSheet, partId: string, turn: DmTurn | null = null): Worked {
  const up = partBoard(campaign);
  const part = up?.map.movingParts.find((entry) => entry.id === partId);
  const token = up ? getTokenByRef(up.map.id, sheet.id) : null;
  if (!up || !part || !token || !partKnown(part) || part.on.kind !== "use") {
    return { error: "There is nothing like that on the board." };
  }
  const name = calledBy(part);
  if (!near(part, token, REACH_TILES)) {
    // One nobody has come upon yet is answered as one that is not there.
    const known = partyKnows(up.map);
    return { error: padsOf(part).some((pad) => known.has(tileIndex(up.map.width, pad.x, pad.y))) ? `${sheet.name} has to stand beside ${name} to work it.` : "There is nothing like that on the board." };
  }
  if (!partUsable(part)) {
    return { error: `${opening(name)} does not move.` };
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
      return { error: heldOff?.error ?? `Working ${name} happens on ${sheet.name}'s own turn.` };
    }
    const spent = spendInteraction(budget, { what: `working ${name}`, who: sheet.name, fastHands: hasFastHands(sheet) });
    if (!spent.ok) {
      return { error: spent.error };
    }
    storeBudget(encounter, spent.budget);
  }
  const { check } = part.on;
  let said = `${sheet.name} works ${name}.`;
  if (check) {
    const rolled = rollCharacterCheck(campaign, sheet, { skill: check.skill, dc: check.dc }, checkSaid("item_check", { from: trapUsed(name) }), turn);
    const made = !rolled.autoFailed && rolled.total >= check.dc;
    said = `${sheet.name} works ${name}: ${made ? "it gives" : "it does not give"} (${rolled.total} against DC ${check.dc}).`;
    if (made === check.fails) {
      return worked(tell(campaign, [seenLine(said)]));
    }
  }
  const told = guarded(campaign, () => {
    const by = { kind: "pc", id: sheet.id } as const;
    const ran = part.delay > 0 ? null : firePart(campaign, part.id, { by }, turn ?? undefined);
    if (ran && "refused" in ran) {
      return tell(campaign, [seenLine(`${said} It jams.`), { text: ran.refused, open: false }]);
    }
    const [first, ...rest] = ran ? linesOf(ran) : setOff(campaign, up, part, { by }, turn ?? undefined);
    return tell(campaign, [...joined(said, first, part, name, sheet.name, Boolean(check)), ...rest, ...settlePads(campaign, up.encounter.id)], true);
  });
  publishBattleMapUpdate(campaign.id);
  if (up.encounter.kind === "scene" && !currentTurnId()) {
    wakeDm(campaign.id);
  }
  return worked(told);
}

// "Mira works the winch" and what came of it, in one breath: the first line
// opens with the part's name, which was just said. Out of sight, the hand on
// the lever is all the table sees.
function joined(said: string, first: Line | undefined, part: MovingPart, name: string, who: string, checked: boolean): Line[] {
  if (!first?.open) {
    return [seenLine(said), ...(first ? [first] : [])];
  }
  const own = `${part.name}: `;
  const what = first.text.startsWith(own) ? first.text.slice(own.length) : first.text;
  return [seenLine(checked || what === first.text ? `${said} ${opening(what)}` : `${who} works ${name}: ${what}`)];
}

// take_action use_object on a lever of the board: null when the words name
// none in reach, and the plain Use an Object goes on.
export function workNamedPart(campaign: Campaign, sheet: CharacterSheet, words: string, turn: DmTurn): ToolResult | null {
  const part = partInReach(campaign, sheet, words);
  if (!part) {
    return null;
  }
  const done = workPart(campaign, sheet, part.id, turn);
  return "error" in done
    ? { error: done.error, refused: "rules" }
    : { ok: true, action: "Use an Object", applied: `${done.full} The server did it and the board shows it: narrate it, and do not repeat it with a tool.` };
}

// The storyteller's "she pulls the lever" (take_action use_object): the part
// in reach the words name, or null when they name none or could mean two.
function partInReach(campaign: Campaign, sheet: CharacterSheet, words: string): MovingPart | null {
  const up = partBoard(campaign);
  const token = up ? getTokenByRef(up.map.id, sheet.id) : null;
  if (!up || !token || !textKey(words)) {
    return null;
  }
  const inReach = up.map.movingParts.filter((part) => partUsable(part) && near(part, token, REACH_TILES));
  return wholeNamed(inReach, words) ?? onlyOne(inReach.filter((part) => containsPhrase(words, part.name) || containsPhrase(part.name, words)));
}

const wholeNamed = (parts: readonly MovingPart[], words: string) => findNamed(parts, words, (part) => [part.name, part.id]);
const onlyOne = <T,>(list: readonly T[]): T | null => (list.length === 1 ? list[0] : null);

// ---- smashing things ----

// What a locked way is called. In another language the door stays as it was
// drawn, for the GM to open, as every smashed door did before.
const DOOR_WORDS = ["door", "doors", "gate", "portcullis", "hatch", "barricade"];

// An object of the story was smashed (object-damage.ts). A part waiting on
// that object goes off; a door or a gate smashed on the board is open, where
// before the party broke it down and still could not walk through.
export function boardAfterBreaking(campaign: Campaign, name: string, breakerId: string | null, turn: DmTurn | null): string[] {
  const encounter = getActiveBoard(campaign.id);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  if (!encounter || !map || !textKey(name)) {
    return [];
  }
  const props = listTokens(map.id).filter((token) => token.kind === "prop");
  const named = (words: string) => containsPhrase(name, words) || containsPhrase(words, name);
  const parts = map.movingParts.filter((part) => {
    const own = new Set(part.tiles.map((tile) => tileIndex(map.width, tile.x, tile.y)));
    return part.on.kind === "broken" && canGoOff(part) && (named(part.name) || props.some((prop) => own.has(tileIndex(map.width, prop.x, prop.y)) && named(prop.name)));
  });
  return guarded(campaign, () => {
    const by = breakerId ? ({ kind: "pc", id: breakerId } as const) : null;
    const lines = parts.flatMap((part) => setOff(campaign, { encounter, map }, part, { by }, turn ?? undefined));
    if (!parts.length && DOOR_WORDS.some((word) => containsPhrase(name, word))) {
      lines.push(...smashDoor(campaign, map, breakerId));
    }
    return tell(campaign, lines, by !== null);
  }).gm;
}

// The locked door it was: the one beside whoever struck it, or the only one
// the party knows. Two to choose from and nobody near either opens none, and
// a door they have never seen is not the one the story broke.
function smashDoor(campaign: Campaign, map: BattleMap, breakerId: string | null): Line[] {
  const locked = Object.entries(map.doors).flatMap(([door, state]) => (state === "locked" ? (parseDoorKey(door) ?? []) : []));
  const token = breakerId ? getTokenByRef(map.id, breakerId) : null;
  const beside = token ? locked.filter((door) => chebyshev(door.x, door.y, token.x, token.y) <= REACH_TILES) : [];
  const known = beside.length ? new Set<number>() : partyKnows(map);
  const door = onlyOne(beside.length ? beside : locked.filter((at) => known.has(tileIndex(map.width, at.x, at.y))));
  if (!door) {
    return [];
  }
  const doors = Object.fromEntries(Object.entries(getBattleMap(map.id)?.doors ?? map.doors).filter(([entry]) => entry !== `${door.x},${door.y}`));
  setBattleMapScene(map.id, { doors });
  publishBattleMapUpdate(campaign.id);
  return [seenLine("The door is broken down: the way through is open.")];
}

// ---- the GM's hand ----

// The part the storyteller names: by its whole name, the one that can do what
// is asked before one that cannot, else the only one whose name the words
// hold. `whole`: by its whole name or not at all. `back`: to put it back, so
// the last one that went off is meant.
export function partNamed(campaign: Campaign, words: string, want: { whole?: boolean; back?: boolean } = {}): MovingPart | null {
  const ready = (part: MovingPart) => (want.back ? part.state.on : canGoOff(part) && !part.state.on);
  const parts = [...(partBoard(campaign)?.map.movingParts ?? [])].sort((a, b) => Number(ready(b)) - Number(ready(a)) || b.state.turn - a.state.turn);
  const whole = wholeNamed(parts, words);
  if (whole || want.whole) {
    return whole;
  }
  const held = parts.filter((part) => containsPhrase(words, part.name));
  return onlyOne(held) ?? onlyOne(held.filter(ready));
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
    const note = deed === "off" ? `${part.name} is switched off.` : `${part.name} is ready again.`;
    return { ok: true, note, full: note };
  }
  let refused = "";
  const told = guarded(campaign, () => {
    const ran = deed === "back" ? restorePart(campaign, partId, turn) : firePart(campaign, partId, {}, turn);
    refused = "refused" in ran ? ran.refused : "";
    return tell(campaign, refused ? [] : [...linesOf(ran), ...settlePads(campaign, up.encounter.id)]);
  });
  return refused ? { error: refused } : worked(told);
}
