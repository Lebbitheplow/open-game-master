// The enemy side as the leader rules read it (issue 1501, step 5,
// src/lib/dm/leader-logic.ts), and what the party knows of who leads it.
// Reads only: the fight's view asks here (src/lib/db/encounter-view.ts), so
// this must not import it, nor anything that publishes.

import { getEncounterLeaderRead, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { normalizeCreatureType, type CreatureType } from "@/lib/bestiary/creature-type";
import { getCampaignById } from "@/lib/db/campaigns";
import { seatIdentity } from "@/lib/enemy-identity-logic";
import { foeRows } from "@/lib/dm/combatant";
import { isDefeated } from "@/lib/dm/knockout";
import { leaderFacts, type LeaderFacts, type LedCreature } from "@/lib/dm/leader-logic";

type Fight = Pick<Encounter, "id" | "sides">;

// The creature's own block: a leader a spell holds as a sheep is no beast
// that leads its pack, and its side no longer looked like one kind.
const ownBlock = (enemy: EncounterEnemy) => enemy.stats.polymorphedFrom?.stats ?? enemy.stats;

// What kind of creature the table takes it for. One met as a person is a
// humanoid until it is revealed, as the fight's list tells a player
// (enemy-identity-logic.ts): read off the block itself, a vampire among its
// bandits stood out as "another kind" and was marked the leader on every
// screen from the first round, in a disguise nobody had seen through.
function tableKind(enemy: EncounterEnemy, genre: string | null | undefined): CreatureType | null {
  const type = normalizeCreatureType(ownBlock(enemy).type);
  return type
    ? normalizeCreatureType(
        seatIdentity(
          { id: enemy.id, slug: enemy.slug, name: enemy.displayName, cr: enemy.cr, type, race: enemy.race || undefined, gender: enemy.gender || undefined, revealed: enemy.revealed },
          genre,
        ).type,
      )
    : null;
}

// Morale's own side (combatant.ts foeRows), so the leader is the same
// creature here as for morale, the rally and the wits. `unseen`: the
// creatures the GM keeps off the party's board.
export function ledSide(encounter: Fight, rows: readonly EncounterEnemy[], unseen: ReadonlySet<string>): LedCreature[] {
  const genre = rows.length ? getCampaignById(rows[0].campaignId)?.genre : null;
  return foeRows(encounter, rows).map((enemy) => ({
    id: enemy.id,
    name: enemy.displayName,
    cr: enemy.cr,
    leads: enemy.leads === true,
    standing: !isDefeated(enemy),
    seen: !unseen.has(enemy.id),
    kind: tableKind(enemy, genre),
    size: ownBlock(enemy).size ?? null,
  }));
}

// What the party knows of who leads the side. Reads the one column and
// writes nothing.
export function partyLeaderFacts(encounter: Fight, rows: readonly EncounterEnemy[], unseen: ReadonlySet<string>): LeaderFacts {
  return leaderFacts(ledSide(encounter, rows, unseen), getEncounterLeaderRead(encounter.id));
}
