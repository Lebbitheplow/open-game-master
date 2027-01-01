// A walk made for a clear line that did not give one. "I move to where Hedda
// isn't between me and Bren" ended on a square with Hedda still in the line,
// and neither the player nor the GM was told until the shot met half cover
// (arc run 2027-01-01). So the walk's answer names the friend its player named,
// when that friend stands between them and a foe from the square they reached,
// with the nearest square in reach that has the line clear.

import type { Campaign } from "@/lib/db/campaigns";
import { getTokenByRef, type BattleMap } from "@/lib/db/battle-maps";
import { listEnemies, type Encounter } from "@/lib/db/encounters";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { creatureCover, coverFromPoint } from "@/lib/dm/attack-spatial";
import { foeRows } from "@/lib/dm/combatant";
import { spokenOf } from "@/lib/dm/party-npcs-fight-logic";
import { wordsThisTurn } from "@/lib/dm/player-word";
import { walkCharacter } from "@/lib/dm/token-rules";
import { textKey } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// How far round the square a better one is looked for.
const LOOK_TILES = 3;

export function friendInTheLine(campaign: Campaign, encounter: Encounter, map: BattleMap, hero: Pick<CharacterSheet, "id" | "name">): { stillInTheWay?: string } {
  const said = wordsThisTurn(campaign.id, hero.id);
  const me = getTokenByRef(map.id, hero.id);
  const sheet = getSheetById(hero.id);
  if (!said.trim() || !me || !sheet) {
    return {};
  }
  const rows = listEnemies(encounter.id);
  const foes = foeRows(encounter, rows).filter((enemy) => enemy.status === "alive");
  const friends = [...listSheets(campaign.id).filter((other) => other.id !== hero.id), ...rows.filter((row) => !foes.includes(row) && row.status === "alive").map((row) => ({ id: row.id, name: row.displayName }))];
  const people = [...friends.map((each) => ({ names: [each.name], friend: true, id: each.id })), ...foes.map((each) => ({ names: [each.displayName], friend: false, id: each.id }))];
  const spoken = spokenOf(people, [said]).map(({ person }) => person);
  const named = spoken.filter((person) => person.friend);
  if (!named.length) {
    return {};
  }
  // The foes the words name, or every foe where they name none.
  const aims = spoken.some((person) => !person.friend) ? foes.filter((foe) => spoken.some((person) => person.id === foe.id)) : foes;
  const between = (foeId: string, at?: { x: number; y: number }) => creatureCover(encounter.id, hero.id, foeId, at);
  const foe = aims.find((each) => named.some((friend) => textKey(friend.names[0]) === textKey(between(each.id) ?? "")));
  if (!foe) {
    return {};
  }
  const squares: Array<{ x: number; y: number; away: number }> = [];
  for (let y = me.y - LOOK_TILES; y <= me.y + LOOK_TILES; y += 1) {
    for (let x = me.x - LOOK_TILES; x <= me.x + LOOK_TILES; x += 1) {
      const away = Math.max(Math.abs(x - me.x), Math.abs(y - me.y));
      if (away && x >= 0 && y >= 0 && x < map.width && y < map.height) {
        squares.push({ x, y, away });
      }
    }
  }
  const clear = squares
    .sort((a, b) => a.away - b.away || a.y - b.y || a.x - b.x)
    .find((at) => between(foe.id, at) === null && coverFromPoint(encounter.id, at, foe.id) === 0 && !("error" in walkCharacter(campaign, encounter, map, sheet, me, at, { whole: true, dryRun: true })));
  return {
    stillInTheWay: `From (${me.x},${me.y}) ${between(foe.id)} still stands between ${hero.name} and ${foe.displayName}: half cover against a shot. ${clear ? `The line is clear from (${clear.x},${clear.y}): if their words ask for a clear line, move ${hero.name} there too.` : "No square left in reach clears it: say so if their words ask for a clear line."}`,
  };
}
