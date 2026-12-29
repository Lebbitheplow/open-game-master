import { petOfRef, petSize } from "@/lib/dm/pet-on-board";
import { getEncounter, listEnemies } from "@/lib/db/encounters";
import { getSheetById } from "@/lib/db/sheets";
import { enemyFootprint } from "@/lib/battlemap/footprint";
import { passableTiles } from "@/lib/battlemap/passage";
import { climbsFrom, swimsFrom, type BattleToken, type MoveTraits } from "@/lib/battlemap/types";
import { tokenFootprint } from "@/lib/dm/board-reach";
import { tokenSides } from "@/lib/dm/combatant";
import { zoneStepsFor } from "@/lib/dm/zone-rules";
import { sheetSize } from "@/lib/srd";

// Apart from enemy-approach.ts so the board's view can ask for its badges
// (src/lib/battlemap/view-intents.ts): that file imports the view.

// An enemy's walking traits on the board: a swimming or climbing speed from
// its stat block, whose spaces it may pass through (its allies', a
// character's two sizes apart, src/lib/battlemap/passage.ts), and, for a
// creature larger than one square, squeezing where one size smaller fits.
export function enemyMoveTraits(width: number, tokens: BattleToken[], mover: BattleToken, encounterId: string): MoveTraits {
  const enemies = new Map(listEnemies(encounterId).map((entry) => [entry.id, entry]));
  const sizeOf = (token: BattleToken): string | undefined => {
    if (token.kind === "enemy") {
      return enemies.get(token.refId)?.stats.size;
    }
    if (token.kind === "pc") {
      const sheet = getSheetById(token.refId);
      return sheet ? sheetSize(sheet) : undefined;
    }
    const pet = petOfRef(token.refId)?.pet;
    return pet ? petSize(pet) : undefined;
  };
  const footprintOf = (token: BattleToken) =>
    token.kind === "enemy" ? enemyFootprint(enemies.get(token.refId)) : tokenFootprint(token);
  // The creature walking. A rider's token is walked only by its mount, on
  // the mount's legs (issue 1055, ruling 2), so a crocodile's swim speed is
  // the pair's: read from the goblin on its back, the pair waded.
  const standing = enemies.get(mover.refId);
  const walker = standing?.ridesEnemyId ? (enemies.get(standing.ridesEnemyId) ?? standing) : standing;
  const speed = walker?.stats.speed;
  // And what the spell areas on the board make of each step (zone-rules.ts).
  return zoneStepsFor({
    swims: swimsFrom(speed),
    climbs: climbsFrom(speed),
    ...(mover.movement === "fly" ? { flies: true } : {}),
    passable: passableTiles({ width, tokens, mover, footprintOf, sizeOf, sideOf: tokenSides(getEncounter(encounterId)) }),
    squeeze: footprintOf(mover) > 1,
  }, encounterId, "enemy", walker?.id ?? mover.refId);
}
