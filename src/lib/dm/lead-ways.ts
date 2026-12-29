// How the enemy side of a fight is led, as its author said (issue 1500, step
// 4; the answers and their order are src/lib/dm/lead-ways-logic.ts). The one
// reader: morale, the rally, the wits, the party's reading of the side and
// the leader's opening square all ask here, so they agree on it.
//
// Reads only, and asked by the board's view through wits.ts and
// leader-side.ts: it must not import morale.ts, the view, or anything that
// publishes.

import { getEncounterLeadWays, getEncounterSource, type EncounterEnemy } from "@/lib/db/encounters";
import { nearestLeadWays, type LeadWays } from "@/lib/dm/lead-ways-logic";
import { leaderOf } from "@/lib/dm/morale-logic";

// `side`: every enemy fighting against the party, fallen ones included
// (combatant.ts foeRows), so the creature asked is morale's own leader as
// the side was fielded. The fight's word first, then that creature's own
// block: its own, and not a shape a spell holds it in. Last, the faction or
// culture the fight names as its own (fight-prep-logic.ts FightSource), as
// its page said when the fight began: a people's default, for whatever the
// two nearer ones leave unsaid.
export function sideLeadWays(encounter: { id: string }, side: readonly EncounterEnemy[]): LeadWays {
  const fielded = leaderOf(side.map((enemy) => ({ id: enemy.id, cr: enemy.cr, leads: enemy.leads === true })));
  const leader = side.find((enemy) => enemy.id === fielded);
  return nearestLeadWays([getEncounterLeadWays(encounter.id), leader ? (leader.stats.polymorphedFrom?.stats ?? leader.stats).leadWays : null, getEncounterSource(encounter.id)?.leadWays]);
}
