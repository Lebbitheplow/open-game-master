// A creature's job, the engine's half (issue 1500, part 2): its row's job
// and what the board says, handed to the rule in src/lib/dm/intent.ts
// (standoffAttack). The one reading for both places the server picks an
// enemy's attack when none is named: at a character (enemy-attack.ts) and at
// another creature (enemy-strike.ts), so the two cannot disagree. Each asks
// here after the attack its fight's notes prefer (preferred-attack.ts): an
// author's own words for this fight come before a job.
//
// The storyteller is told nothing of it and no call of its own is refused:
// an attack it names is made as named.
import type { EnemyAttack } from "@/lib/bestiary/statblock";
import type { Encounter, EncounterEnemy } from "@/lib/db/encounters";
import { tilesBetween } from "@/lib/dm/attack-spatial";
import { standoffAttack } from "@/lib/dm/intent";

// The attack this creature's job has it make at this target, of `attacks`
// (the ones its action may make), or null to leave the server's pick as it
// was. `lands`: the caller's own reading of whether an attack reaches this
// turn. Its job is its own on either side: an archer a spell turned still
// shoots.
// Never for the swing a legendary action bought, which names its attack.
export function jobSwing(
  encounter: Pick<Encounter, "id" | "legendary">,
  enemy: EncounterEnemy,
  targetRef: string,
  attacks: readonly EnemyAttack[],
  lands: (attack: EnemyAttack) => boolean,
): EnemyAttack | null {
  if (!enemy.job || attacks.length < 2 || (encounter.legendary.strikes ?? []).includes(enemy.id)) {
    return null;
  }
  const tiles = tilesBetween(encounter.id, enemy.id, targetRef);
  return standoffAttack(enemy.job, attacks, enemy.stats.traits ?? [], { beside: tiles !== null && tiles <= 1, lands });
}
