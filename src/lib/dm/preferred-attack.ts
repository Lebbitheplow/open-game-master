// Preferred weapons, the engine's half (issue 1500, step 3): the author's
// words and the board, handed to the rule in preferred-attack-logic.ts. The
// one reading for both places the server picks an enemy's attack when none
// is named: at a character (enemy-attack.ts) and at another creature
// (enemy-strike.ts), so the two cannot disagree.
import type { EnemyAttack } from "@/lib/bestiary/statblock";
import { getEncounterNote, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { tilesBetween } from "@/lib/dm/attack-spatial";
import { sideOf } from "@/lib/dm/combatant";
import { enemyAttackProfile } from "@/lib/dm/enemy-profile";
import { creatureTactics } from "@/lib/dm/tactics-logic";
import { preferredAttack } from "@/lib/dm/preferred-attack-logic";

// The attack this creature reaches for at this target, of `attacks` (the
// ones its action may make), or null to leave the server's pick as it was.
// `lands`: the caller's own reading of whether an attack reaches this turn,
// which it has already asked for the routine it would make.
// The words are the nearest source's, as the storyteller reads them
// (prepared-encounter-tool.ts): the prepared fight's notes, and with none
// what the creature's own block says of how it fights (tactics-logic.ts).
// The notes only for a creature on the foes' side: they are the table's prep
// for the enemies, and say nothing of an ally of the party's that fights
// from a row of its own or of a creature a spell has turned. Its own block's
// words are its own on either side.
// Never for the swing a legendary action bought: that action names its
// attack ("The dragon makes a tail attack"), not the creature's habit.
export function preferredSwing(
  encounter: Pick<Encounter, "id" | "sides" | "legendary">,
  enemy: EncounterEnemy,
  targetRef: string,
  attacks: readonly EnemyAttack[],
  lands: (attack: EnemyAttack) => boolean,
): EnemyAttack | null {
  if (attacks.length < 2 || (encounter.legendary.strikes ?? []).includes(enemy.id)) {
    return null;
  }
  const note = getEncounterNote(encounter.id);
  const words = !note ? creatureTactics(enemy.stats.tactics) : sideOf(encounter, "enemy", enemy.id, enemy) === "foe" ? note : "";
  if (!words) {
    return null;
  }
  const traits = enemy.stats.traits ?? [];
  const tiles = tilesBetween(encounter.id, enemy.id, targetRef);
  return preferredAttack(words, attacks, {
    lands,
    rangedOnly: (attack) => !enemyAttackProfile(attack, traits).melee,
    beside: tiles !== null && tiles <= 1,
  });
}
