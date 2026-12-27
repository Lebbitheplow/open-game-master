import { isConditionNamed } from "@/lib/srd/feature-names";

// Glibness (SRD 5.1): "Until the spell ends, when you make a Charisma check,
// you can replace the number you roll with a 15." Every face below 15 is worth
// replacing and none above it is, so the check carries a floor of 15 in the
// dice grammar ("1d20f15", src/lib/dice.ts): the face that fell stays on the
// card, and one rolled with the player's own dice is raised the same way.

export const GLIB_NOTE = "Glibness: a d20 face below 15 counts as 15";

export function glibFloor(sheet: { conditions?: readonly string[] }, ability: string): number {
  return ability === "cha" && (sheet.conditions ?? []).some((entry) => isConditionNamed(entry, "glibness")) ? 15 : 0;
}
