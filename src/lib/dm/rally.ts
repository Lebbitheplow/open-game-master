// Rally, run by the engine (issue 1501, step 3). A leader spends its action
// to call its broken side back: the rules say whether it may and who rolls
// (src/lib/dm/rally-logic.ts), each save is rolled here as every enemy save
// is (forced-save.ts), a creature that passes loses its broken mark, and
// every creature the call reached is marked so that no later rally asks it
// again.
//
// Reached two ways, and both end here: take_action's "rally" for an enemy
// (enemy-actions.ts, which pays for the action), and the turn the engine
// plays for a leader nobody played (rally-turn.ts).
//
// A leader the party had not found gives itself away by calling: each hero
// who hears it may catch who called (step 5, leader.ts noticeRally).
//
// Imported by enemy-actions, so it must not import encounter-tools,
// map-tools or rally-turn.

import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { markEnemyRallied, setEnemyBroken, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { rollEnemySave } from "@/lib/dm/forced-save";
import { isDefeated } from "@/lib/dm/knockout";
import { noticeRally } from "@/lib/dm/leader";
import { moraleSide } from "@/lib/dm/morale";
import { sideLeadWays } from "@/lib/dm/lead-ways";
import { RALLY_DC, rallyHelp, rallyPlan, rallyRefusal, rallyReport, type RallyCreature, type RallyPlan, type RallyRoll } from "@/lib/dm/rally-logic";
import type { ToolError } from "@/lib/dm/tool-errors";
import { silenceAround } from "@/lib/dm/zone-rules";
import { saveSaid } from "@/lib/roll-parts";
import { isConditionNamed } from "@/lib/srd/feature-names";

// "Each broken creature that can hear it": hearing as the engine already has
// it, and nothing new. A deafened creature hears nothing, nor one asleep;
// inside Silence no sound is made or heard, so a leader standing in it calls
// to nobody and a creature standing in it is not reached. No distance: a
// shout carries across a board.
function unhearing(enemy: EncounterEnemy): boolean {
  return enemy.conditions.some((entry) => isConditionNamed(entry, "deafened") || isConditionNamed(entry, "unconscious"));
}

// The side as the rally's rules read it: morale's own side (morale.ts
// moraleSide), so the leader is the same creature for both.
function rallySide(campaign: Campaign, rows: readonly EncounterEnemy[], rallier: EncounterEnemy): RallyCreature[] {
  // The board is read only for a creature that has broken: the engine asks
  // this on every unplayed enemy turn (rally-turn.ts), and a fight where
  // nobody broke must pay nothing for it.
  let hushed: boolean | null = null;
  const carries = () => {
    hushed ??= silenceAround(campaign.id, rallier.id) !== null;
    return !hushed;
  };
  return rows.map((enemy) => ({
    id: enemy.id,
    name: enemy.displayName,
    cr: enemy.cr,
    leads: enemy.leads === true,
    standing: !isDefeated(enemy),
    broken: enemy.broken === true,
    rallied: enemy.rallied === true,
    hears: enemy.broken !== true || (carries() && !unhearing(enemy) && silenceAround(campaign.id, enemy.id) === null),
  }));
}

// Whether this creature could rally its side now, and who would roll: asked
// by the turn the engine plays before it spends the leader's action on it.
// The AI's calls are held to the leader; a person running the table is not
// (src/lib/dm/ai-boundary.ts).
export function rallyOpen(campaign: Campaign, turn: Pick<DmTurn, "actor">, encounter: Pick<Encounter, "id" | "sides">, rallier: EncounterEnemy): RallyPlan {
  const rows = moraleSide(encounter);
  return rallyPlan(rallySide(campaign, rows, rallier), rallier.id, turn.actor === "ai", sideLeadWays(encounter, rows).falls);
}

export type Rallied = { leader: string; help: number; rolled: RallyRoll[]; report: string };

// The rally itself. `spend` pays for the action, called once the rally is
// known to reach someone and before a die is thrown: a refusal spends
// nothing.
export function rallyBy(campaign: Campaign, turn: DmTurn, encounter: Encounter, rallier: EncounterEnemy, spend: () => void): Rallied | ToolError {
  const rows = moraleSide(encounter);
  const plan = rallyPlan(rallySide(campaign, rows, rallier), rallier.id, turn.actor === "ai", sideLeadWays(encounter, rows).falls);
  const named = (id: string | null) => rows.find((row) => row.id === id)?.displayName ?? null;
  if (!plan.ok) {
    return rallyRefusal(rallier.displayName, plan.why, named(plan.leader));
  }
  spend();
  const help = rallyHelp(rallier.stats.abilities?.cha);
  const rolled = plan.rollers.flatMap((id): RallyRoll[] => {
    const enemy = rows.find((row) => row.id === id);
    if (!enemy) {
      return [];
    }
    // The save that broke it, rolled again with the leader's Charisma in the
    // dice, on the record as a row only the GM sees.
    const save = rollEnemySave(campaign.id, enemy, "wis", RALLY_DC, { bonus: help, record: { turn, save: saveSaid("rally") } });
    markEnemyRallied(enemy.id);
    if (save.success) {
      setEnemyBroken(enemy.id, false);
    }
    return [{ name: enemy.displayName, total: save.total, back: save.success }];
  });
  const unheard = plan.unheard.flatMap((id) => named(id) ?? []);
  // Said in the same result, the one time it happens: who caught the caller,
  // or that nobody did and the leader stays unnamed.
  const noticed = noticeRally(campaign, encounter, rallier);
  const report = rallyReport(rallier.displayName, help, rolled, unheard);
  return { leader: rallier.displayName, help, rolled, report: noticed ? `${report} ${noticed.note}` : report };
}
