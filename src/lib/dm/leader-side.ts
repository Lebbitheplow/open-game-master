// The enemy side as the leader rules read it (issue 1501, step 5,
// src/lib/dm/leader-logic.ts), and what the party knows of who leads it.
// Reads only: the fight's view asks here (src/lib/db/encounter-view.ts), so
// this must not import it, nor anything that publishes.

import { getEncounterLeaderRead, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { normalizeCreatureType, type CreatureType } from "@/lib/bestiary/creature-type";
import { foeLook } from "@/lib/actor-sex-logic";
import { getCampaignById } from "@/lib/db/campaigns";
import { castLookup, type CastLookup } from "@/lib/db/npc-faces";
import { castPortraitFor } from "@/lib/enemy-face-logic";
import { seatIdentity } from "@/lib/enemy-identity-logic";
import { foeRows } from "@/lib/dm/combatant";
import { isDefeated } from "@/lib/dm/knockout";
import { sideLeadWays } from "@/lib/dm/lead-ways";
import type { LeadWays } from "@/lib/dm/lead-ways-logic";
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
function tableKind(enemy: EncounterEnemy, cast: CastLookup, genre: string | null | undefined): CreatureType | null {
  const type = normalizeCreatureType(ownBlock(enemy).type);
  if (!type) {
    return null;
  }
  const npc = cast.byId(enemy.npcId);
  const { race, gender } = foeLook(enemy, npc);
  const met = { id: enemy.id, slug: enemy.slug, name: enemy.displayName, cr: enemy.cr, type, race, gender, revealed: enemy.revealed, portrait: castPortraitFor(enemy, npc, false) };
  return normalizeCreatureType(seatIdentity(met, genre).type);
}

// Morale's own side (combatant.ts foeRows), so the leader is the same
// creature here as for morale, the rally and the wits. `unseen`: the
// creatures the GM keeps off the party's board.
export function ledSide(encounter: Fight, rows: readonly EncounterEnemy[], unseen: ReadonlySet<string>): LedCreature[] {
  const campaignId = rows[0]?.campaignId ?? "";
  const cast = castLookup(campaignId);
  const genre = getCampaignById(campaignId)?.genre;
  return foeRows(encounter, rows).map((enemy) => ({
    id: enemy.id,
    name: enemy.displayName,
    cr: enemy.cr,
    leads: enemy.leads === true,
    standing: !isDefeated(enemy),
    seen: !unseen.has(enemy.id),
    kind: tableKind(enemy, cast, genre),
    size: ownBlock(enemy).size ?? null,
  }));
}

// What the side's author said of its leader (lead-ways.ts), asked of the
// same side ledSide reads.
export function ledWays(encounter: Fight, rows: readonly EncounterEnemy[]): LeadWays {
  return sideLeadWays(encounter, foeRows(encounter, rows));
}

// What the party knows of who leads the side. Reads the fight's row and
// writes nothing.
export function partyLeaderFacts(encounter: Fight, rows: readonly EncounterEnemy[], unseen: ReadonlySet<string>): LeaderFacts {
  return leaderFacts(ledSide(encounter, rows, unseen), getEncounterLeaderRead(encounter.id), ledWays(encounter, rows));
}
