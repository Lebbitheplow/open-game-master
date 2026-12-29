// Where a shooter stands, said in the answer of the shot.
//
// A halfling shot a foe from 45 feet; the narration had him close in and put
// his hand on it, and three replies later he was "fifty feet back" again
// (full arc run 2026-12-26). The shot's answer said nothing of where he
// stood, and an attack moves nobody. A narration check for it would need a
// new reading of every fight passage, and "at the foe" against "shot at the
// foe" is the kind of reading a small reader gets wrong; the distance costs a
// line in an answer the narrator reads as it writes.

import { getBattleMapForEncounter, listTokens } from "@/lib/db/battle-maps";
import { tilesApart } from "@/lib/dm/board-reach";

// A shot from within two squares is told as close work anyway.
const NEAR_FEET = 10;

export function shotDistanceWords(shooter: string, target: string, feet: number): string | null {
  return feet > NEAR_FEET ? `${shooter} stands ${feet} ft from ${target} and this attack moves nobody: tell it from there` : null;
}

export function shotDistanceNote(encounterId: string, sheet: { id: string; name: string }, enemy: { id: string; displayName: string }): string | null {
  const map = getBattleMapForEncounter(encounterId);
  if (!map) {
    return null;
  }
  const tokens = listTokens(map.id);
  const shooter = tokens.find((token) => token.refId === sheet.id);
  const target = tokens.find((token) => token.refId === enemy.id);
  return shooter && target ? shotDistanceWords(sheet.name, enemy.displayName, tilesApart(shooter, target) * 5) : null;
}
