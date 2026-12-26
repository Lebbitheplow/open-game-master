import { getCampaignById, type Campaign } from "@/lib/db/campaigns";
import type { EnemyStats } from "@/lib/bestiary/statblock";
import { standInCr } from "@/lib/dm/cast-foes-logic";
import type { ResolvedEnemyRequest } from "@/lib/dm/encounter-spawn";
import { partyLevelsFor } from "@/lib/dm/party-budget";
import { plannedFoeNamed, plannedFoeStats, type PlannedFoe } from "@/lib/dm/planned-foes-logic";

// The foes a campaign's story plan names, for the two places that field a
// creature by name: a fight's roster (encounter-spawn.ts, which
// start_encounter, add_enemies and the console's encounter builder all go
// through) and a contest out of a fight (roll-gates.ts contestOpponent). The
// rules are planned-foes-logic.ts. Imports nothing that imports the fight
// tools, like cast-foes.ts, which reads it.

function foeNamed(campaign: Campaign, names: ReadonlyArray<string | undefined>): PlannedFoe | null {
  const arc = campaign.storyArc;
  if (!arc) {
    return null;
  }
  for (const name of names) {
    const foe = name?.trim() ? plannedFoeNamed(arc, name, campaign.gameSettings.tableLanguage) : null;
    if (foe) {
      return foe;
    }
  }
  return null;
}

// The challenge one such foe fights at alone, for this party as it stands.
function soloCr(campaign: Campaign): number {
  return standInCr(partyLevelsFor(campaign), [], [], 1, campaign.difficulty);
}

// A roster entry for a planned foe asked for by name, or null when the plan
// names nobody so. Rated here as if alone, so that every reader of a roster
// sees a creature; a fight rates it again with whoever stands beside it
// (cast-foes.ts fitStandIns). `request.cr`: the challenge the GM sent, kept
// as the most it fights at.
export function plannedEntry(campaignId: string, request: { monster: string; name?: string; cr?: number }): ResolvedEnemyRequest | null {
  const campaign = getCampaignById(campaignId);
  const foe = campaign ? foeNamed(campaign, [request.name, request.monster]) : null;
  if (!campaign || !foe) {
    return null;
  }
  const planned = { foe, seed: campaignId, ...(request.cr !== undefined ? { asked: request.cr } : {}) };
  const cr = Math.min(soloCr(campaign), request.cr ?? Number.POSITIVE_INFINITY);
  return {
    slug: "custom",
    // A fight step is a line of the plan, not a name: the GM's word for the
    // creature stands. A boss is called what the plan calls it.
    name: request.name?.trim() || (foe.boss ? foe.name : request.monster.trim()),
    stats: plannedFoeStats(foe, cr, campaignId),
    fitted: true,
    planned,
  };
}

// The same creature for a contest before any fight (a hero scouting it, a
// check against what it knows): the plan's name used to be refused there as
// no stat block at all.
export function plannedOpponent(campaign: Campaign, ref: string): { name: string; stats: EnemyStats } | null {
  const foe = foeNamed(campaign, [ref]);
  return foe ? { name: foe.boss ? foe.name : ref.trim(), stats: plannedFoeStats(foe, soloCr(campaign), campaign.id) } : null;
}
