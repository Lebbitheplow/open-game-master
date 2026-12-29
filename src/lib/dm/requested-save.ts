// A save the GM asked a player to roll (request_roll, invoke-roll.ts), made or
// failed: request_roll names no creature, so in a fight the save is put to
// the foe whose turn it is (its spell or its ability forced it), and the
// reactions and rerolls that answer a save read it off the record
// (last-save.ts). On a character's own turn there is no forcer to name, and
// nothing is kept, as for any save with no forcer.
//
// Whose turn it is cannot be read off the pointer alone. Enemies who still
// take their turns are walked past, and the pointer rests on the character
// after them while they do (held-turn.ts), which is how most fights are
// played: with the pointer alone read, a save asked for in the enemies' own
// turns was kept by nobody, and Vigilant Rebuke had nothing to answer.
import { getActiveEncounter, listEnemies, orderEntryId, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { enemyActedThisRound } from "@/lib/dm/can-act";
import { passEnemies } from "@/lib/dm/held-turn";
import { recordSave, type SaveAbility } from "@/lib/dm/last-save";
import { textKey } from "@/lib/language/text-logic";

const SAVES = ["str", "dex", "con", "int", "wis", "cha"];

// The foe of the pass before a held turn whose turn it now is: they take
// their turns in order and each has acted when its turn is done, so it is
// the first that has not. When the last of them has acted too the pass is
// still that one's, until the turn is handed on.
function foeOfThePass(encounter: Encounter, foes: EncounterEnemy[]): EncounterEnemy | null {
  const pass = new Set(passEnemies(encounter));
  const theirs = encounter.order.flatMap((entry) => foes.filter((foe) => pass.has(foe.id) && orderEntryId(entry) === foe.id));
  return theirs.find((foe) => !enemyActedThisRound(encounter, foe.id)) ?? theirs.at(-1) ?? null;
}

function foeUp(encounter: Encounter): EncounterEnemy | null {
  const entry = encounter.orderReady ? encounter.order[encounter.turnIndex] : undefined;
  if (!entry) {
    return null;
  }
  const id = orderEntryId(entry);
  const foes = listEnemies(encounter.id);
  if (entry.kind !== "pc") {
    return foes.find((foe) => foe.id === id) ?? null;
  }
  // A pass that would turn the round over waits at the end of the order, with
  // no turn marked as held (releasesReadiedOffTurn reads the two the same way).
  const held = encounter.legendary.turnStart === id || encounter.legendary.rest?.wrap === true;
  return held ? foeOfThePass(encounter, foes) : null;
}

export function recordRequestedSave(campaignId: string, characterId: string, ability: string | undefined, success: boolean, dc?: number) {
  const encounter = getActiveEncounter(campaignId);
  const key = textKey(ability ?? "").slice(0, 3);
  if (!encounter || (encounter.kind ?? "fight") !== "fight" || !SAVES.includes(key)) {
    return;
  }
  const foe = foeUp(encounter);
  if (foe) {
    recordSave(campaignId, characterId, key as SaveAbility, { id: foe.id, name: foe.displayName }, success, undefined, dc);
  }
}
