// The two conditions a rogue's Steady Aim lays (src/lib/dm/steady-aim.ts):
// the advantage its next attack spends, and the speed of 0 that outlasts it.
import type { ConditionEffectRow } from "@/lib/srd/condition-effect-types";

export const STEADY_AIM = "steady aim";
export const STEADY_AIM_STILL = "steady aim (speed 0)";

export const STEADY_AIM_CONDITIONS: ConditionEffectRow[] = [
  {
    id: "steady_aim",
    match: [STEADY_AIM],
    summary: "Steady Aim: advantage on their next attack roll this turn.",
    attackAdvantage: true,
    consumedBy: "attack",
  },
  {
    id: "steady_aim_still",
    match: [STEADY_AIM_STILL],
    summary: "Steady Aim: speed 0 until the turn ends.",
    speedSet: 0,
  },
];
