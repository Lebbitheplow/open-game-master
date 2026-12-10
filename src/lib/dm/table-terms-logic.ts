// What the table itself set the story up as: its premise, its world, its
// tone and how often it wants to fight. Issue 1321: a table asked for a
// peaceful errand with no magic, no threat and no reward, and the planner
// gave its first act a boss fight and its answer a protective spell. Only
// the first plan ever read the premise and the combat pace; every pass that
// wrote beats, acts, events or off-screen clocks after it read the arc and
// the chapters alone, so a table's limits held for one reply at most. Every
// planning pass now carries these lines and TABLE_LIMITS_RULE.
// Database-free so scripts/test-table-terms.mjs reads it directly.

import type { GameSettings } from "../schemas/game-settings.ts";

type CombatPace = GameSettings["combatPace"];

export type TableTerms = {
  description: string;
  theme: string;
  gameSettings: Pick<GameSettings, "genre"> & Partial<Pick<GameSettings, "customGenreText" | "combatPace">>;
};

// The table's combat pace (issue #432) as the planner reads it. A table that
// wants fewer fights gets acts that build to something other than a boss.
export function pacingLine(pace: CombatPace | undefined): string {
  if (pace === "frequent") {
    return "Pacing: this table wants more fights. Give most acts at least one beat that is a fight the party cannot talk its way past.";
  }
  if (pace === "rare") {
    return "Pacing: this table wants fewer fights. Favor beats of talk, intrigue, travel and discovery; keep fights to the moments the story turns on, and give an act a boss only when its story turns on a fight.";
  }
  return "";
}

// The premise, world and pace as the table wrote them, for a pass that
// otherwise sees only the arc (whose own premise line is the planner's
// retelling, and can have lost the limits).
export function tableTermsLines(campaign: TableTerms): string {
  const lines = [
    campaign.description ? `The table's own premise: ${campaign.description}` : "",
    campaign.theme ? `World/theme set by the table: ${campaign.theme}` : "",
    campaign.gameSettings.genre === "custom" && campaign.gameSettings.customGenreText
      ? `Tone and world, set by the table: ${campaign.gameSettings.customGenreText}`
      : "",
    pacingLine(campaign.gameSettings.combatPace),
  ].filter(Boolean);
  return lines.length ? `What the table set this story up as; it bounds the whole plan:\n${lines.join("\n")}` : "";
}

// Shared by every prompt that plans for the table. Read against the lines
// above (or the premise in the saga's own context).
export const TABLE_LIMITS_RULE = `The table's premise, world and pacing bound the whole plan. Whatever they rule out (a fight, magic, a villain, a threat, a reward, a journey) stays out of every act, beat, waypoint and event: an act with no fight to build to has no boss and no fight step, and a plain answer or errand stays plain, never the trigger of a spell, a curse or an attack.`;
