// A casting's own say in where its creatures appear, on the live board
// (summon-place-logic.ts holds the rule): read before the casting is paid,
// used by summon-store.ts when it sets them down, and told back in the
// answer, so the narration puts them where they stand.

import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter, getEnemy } from "@/lib/db/encounters";
import { getSheetById } from "@/lib/db/sheets";
import { getBattleMapForEncounter, listStandings, listTokens, type BattleMap } from "@/lib/db/battle-maps";
import type { BattleToken, XY } from "@/lib/battlemap/types";
import { TILE_FEET } from "@/lib/battlemap/types";
import { occupiedTiles } from "@/lib/battlemap/view";
import { spellFactsFor } from "@/lib/content";
import { characterFootprint, tilesApart, tokenFootprint } from "@/lib/dm/board-reach";
import { declaringWords } from "@/lib/dm/player-word-logic";
import { linesThisTurn } from "@/lib/dm/player-word";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { placeSaid, placesNear, type Standing } from "@/lib/dm/summon-place-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";

export type SummonPlace = {
  // The square asked for, or the creature to stand beside (a token's refId).
  at?: XY;
  besideRef?: string;
  // How far from the caster the spell reaches; null when it says no distance.
  rangeSquares: number | null;
};

const standing = (token: BattleToken): Standing => ({ x: token.x, y: token.y, footprint: tokenFootprint(token) });

// A token keeps the name it was set down with; its sheet or its stat block
// has the one the table calls it by now.
const nameOf = (token: BattleToken): string =>
  (token.kind === "pc" ? getSheetById(token.refId)?.name : token.kind === "enemy" ? getEnemy(token.refId)?.displayName : null) ?? token.name;

function board(campaignId: string): BattleMap | null {
  const encounter = getActiveEncounter(campaignId);
  return encounter ? getBattleMapForEncounter(encounter.id) : null;
}

// Where this casting puts them, or null: beside the caster, as ever. A
// square, then a creature the call names, then one the words name.
export function placeAsked(
  campaign: Campaign,
  caster: CharacterSheet,
  asked: { spell: string; creatures: string[]; at?: XY; refs: string[]; reason?: string },
): SummonPlace | null {
  const map = board(campaign.id);
  if (!map) {
    return null;
  }
  const range = spellFactsFor(asked.spell, spellAuthorsFor(campaign))?.range;
  const rangeSquares = range?.kind === "feet" ? Math.floor(range.feet / TILE_FEET) : null;
  if (asked.at) {
    return { at: asked.at, rangeSquares };
  }
  const others = listStandings(map.id).filter((token) => token.kind !== "prop" && token.refId !== caster.id);
  const named = asked.refs.find((ref) => others.some((token) => token.refId === ref));
  if (named) {
    return { besideRef: named, rangeSquares };
  }
  const said = declaringWords(linesThisTurn(campaign.id, caster.id).map((line) => line.content), campaign.gameSettings.tableLanguage);
  const fighter = placeSaid(asked.reason ?? "", [said], asked.spell, asked.creatures, others.map((token) => ({ ref: token.refId, name: nameOf(token) })));
  return fighter ? { besideRef: fighter.ref, rangeSquares } : null;
}

// The squares `created` take for that place, or null when it names none on
// this board: the caller's own rule decides then.
export function squaresAsked(map: BattleMap, caster: Pick<CharacterSheet, "id">, created: CharacterSheet[], place: SummonPlace): XY[] | null {
  const tokens = listStandings(map.id);
  const beside = place.besideRef ? tokens.find((token) => token.refId === place.besideRef) : null;
  const goal = place.at ? { ...place.at, footprint: 1 as const, square: true } : beside ? standing(beside) : null;
  if (!goal) {
    return null;
  }
  const own = tokens.find((token) => token.refId === caster.id);
  const occupied = occupiedTiles(map, tokens, null, tokenFootprint);
  const foes = tokens.filter((token) => token.kind === "enemy").map(standing);
  const spots = placesNear(map, occupied, goal, created.map((sheet) => characterFootprint(sheet.id)), foes, own ? standing(own) : null, place.rangeSquares);
  return spots.length === created.length ? spots : null;
}

// Where each of them stands now, for the answer: its square, and who is
// within 5 feet. The model wrote "on either side of Sarnivax" of wolves that
// stood nine squares away, because nothing it read said where they were.
export function whereTheyStand(campaignId: string, sheets: readonly Pick<CharacterSheet, "id">[]): Map<string, { at: string; beside?: string }> {
  const map = board(campaignId);
  const tokens = map ? listTokens(map.id) : [];
  const made = new Set(sheets.map((sheet) => sheet.id));
  return new Map(sheets.flatMap((sheet) => {
    const token = tokens.find((entry) => entry.refId === sheet.id);
    if (!token) {
      return [];
    }
    const near = tokens.filter((other) => !made.has(other.refId) && other.kind !== "prop" && tilesApart(token, other) <= 1).map(nameOf);
    return [[sheet.id, { at: `${token.x},${token.y}`, ...(near.length ? { beside: near.join(", ") } : {}) }] as const];
  }));
}
