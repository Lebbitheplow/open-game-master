// The enemy side as the leader rules read it (issue 1501, step 5,
// src/lib/dm/leader-logic.ts), and what the party knows of who leads it.
// Reads only: the fight's view asks here (src/lib/db/encounter-view.ts), so
// this must not import it, nor anything that publishes.

import { getEncounterLeaderRead, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { normalizeCreatureType } from "@/lib/bestiary/creature-type";
import { foeRows } from "@/lib/dm/combatant";
import { isDefeated } from "@/lib/dm/knockout";
import { leaderFacts, type LeaderFacts, type LedCreature } from "@/lib/dm/leader-logic";

type Fight = Pick<Encounter, "id" | "sides">;

// Morale's own side (combatant.ts foeRows), so the leader is the same
// creature here as for morale, the rally and the wits. `unseen`: the
// creatures the GM keeps off the party's board.
export function ledSide(encounter: Fight, rows: readonly EncounterEnemy[], unseen: ReadonlySet<string>): LedCreature[] {
  return foeRows(encounter, rows).map((enemy) => ({
    id: enemy.id,
    name: enemy.displayName,
    cr: enemy.cr,
    leads: enemy.leads === true,
    standing: !isDefeated(enemy),
    seen: !unseen.has(enemy.id),
    kind: normalizeCreatureType(enemy.stats.type),
    size: enemy.stats.size ?? null,
  }));
}

// What the party knows of who leads the side. Reads the one column and
// writes nothing.
export function partyLeaderFacts(encounter: Fight, rows: readonly EncounterEnemy[], unseen: ReadonlySet<string>): LeaderFacts {
  return leaderFacts(ledSide(encounter, rows, unseen), getEncounterLeaderRead(encounter.id));
}
