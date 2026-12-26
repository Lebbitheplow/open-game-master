// The scene around a fight the party has won or not begun (issue 1567): who
// it never had, and who the next one is with. Apart from cast-foes.ts for the
// world clock it reads.

import type { Campaign } from "@/lib/db/campaigns";
import { getClock } from "@/lib/db/clock";
import { getActiveEncounter, getLatestEndedEncounter, listEnemies, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { hostilesNotIn, outsider, rosterEntry } from "@/lib/dm/cast-foes";
import { neverFoughtLine, notInFightLine, partyPrevailed, SAME_SCENE_MINUTES } from "@/lib/dm/cast-foes-logic";
import type { ToolError } from "@/lib/dm/tool-errors";

// The fight the party won in this scene, if it is the last one there was,
// with the foes who fell in it and the ones who ran.
export function fightJustWon(campaign: Pick<Campaign, "id">): { encounter: Encounter; fallen: EncounterEnemy[]; fled: EncounterEnemy[] } | null {
  const last = getLatestEndedEncounter(campaign.id);
  if (!last || !partyPrevailed(last.outcome) || last.endedInstant === null || getClock(campaign.id).instant - last.endedInstant > SAME_SCENE_MINUTES) {
    return null;
  }
  const foes = listEnemies(last.id).filter((enemy) => last.sides[enemy.id] !== "party");
  const fell = (enemy: EncounterEnemy) => enemy.status === "dead" || enemy.currentHp <= 0;
  return { encounter: last, fallen: foes.filter(fell), fled: foes.filter((enemy) => !fell(enemy)) };
}

// GAME STATE's line on them: out of the fight that is running, or never in
// the one just won.
export function hostilesNotInBlock(campaign: Pick<Campaign, "id">): string {
  const running = getActiveEncounter(campaign.id);
  if (running) {
    return notInFightLine(hostilesNotIn(campaign, running).map((npc) => npc.name));
  }
  const won = fightJustWon(campaign);
  return won ? neverFoughtLine(hostilesNotIn(campaign, won.encounter).map((npc) => npc.name)) : "";
}

const TARGET_FIELDS = ["targetEnemyId", "enemyId", "enemyIds", "targetEnemyIds"] as const;

function targetsIn(args: unknown): string[] {
  if (!args || typeof args !== "object") {
    return [];
  }
  return TARGET_FIELDS.flatMap((field) => (args as Record<string, unknown>)[field] ?? []).filter((ref): ref is string => typeof ref === "string");
}

// An act that needs a fight, with none running: who the fight to start has
// in it. Their own target when it names somebody, or else the hostile people
// here the last fight never had; "Call start_encounter first" alone was
// answered with the servants that fight had just seen fall.
export function noFightRefusal(campaignId: string, error: string, args: unknown = null): ToolError {
  let read = args;
  if (typeof args === "string") {
    try {
      read = JSON.parse(args);
    } catch {
      read = null;
    }
  }
  const aimed = targetsIn(read).flatMap((ref) => outsider(campaignId, null, ref) ?? []);
  const won = aimed.length ? null : fightJustWon({ id: campaignId });
  const people = aimed.length ? aimed : won ? hostilesNotIn({ id: campaignId }, won.encounter) : [];
  const unique = [...new Map(people.map((npc) => [npc.id, npc])).values()];
  return {
    error: unique.length ? `${error} The fight is with ${unique.map((npc) => npc.name).join(" and ")}: {"enemies":[${unique.map(rosterEntry).join(",")}]}.` : error,
    retry: true,
  };
}
