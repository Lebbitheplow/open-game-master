import { clamp, oneOf, type Raw } from "@/lib/homebrew/coerce";

// What a workshop item does when it is drunk, eaten or used, in the words of
// the potions the engine already runs (src/lib/dm/consumables.ts
// POTION_PLANS): a timed condition, a resistance, a flying speed, a giant's
// Strength, a hero's draught, a cure, an antitoxin's advantage or a poison.
// A homebrew potion could heal and nothing else; one that made its drinker
// invisible was only narrated, and nothing ended it. Pure: the item form,
// the save and the engine read the same shape.

export const WHEN_USED_KINDS = ["condition", "resistance", "flying", "giant", "heroism", "vitality", "health", "antitoxin", "poison"] as const;
export type WhenUsedKind = (typeof WHEN_USED_KINDS)[number];

// The timed conditions a potion lays that the engine reads back (the board's
// speeds, the drowning hazard, the size and the haste rules).
export const WHEN_USED_CONDITIONS = [
  "invisible", "hasted", "enlarged", "reduced", "climbing speed",
  "water breathing", "gaseous form", "freedom of movement",
] as const;

// The damage types a potion of resistance names (SRD 5.1, Potion of
// Resistance).
export const RESIST_TYPES = ["acid", "cold", "fire", "force", "lightning", "necrotic", "poison", "psychic", "radiant", "thunder"] as const;

export type WhenUsed =
  | { kind: "condition"; condition: (typeof WHEN_USED_CONDITIONS)[number]; minutes: number }
  | { kind: "resistance"; type: (typeof RESIST_TYPES)[number]; minutes: number }
  | { kind: "flying"; minutes: number }
  | { kind: "giant"; score: number }
  | { kind: "heroism" | "vitality" | "health" | "antitoxin" | "poison" };

// A day at most: no SRD potion lasts longer than Oil of Slipperiness's 8 hours.
const MINUTES_MAX = 24 * 60;

// What the item does when used, as stored, or null for nothing the engine
// runs (an unknown kind, a row stored by a hand that wrote something else).
export function normalizeWhenUsed(raw: unknown): WhenUsed | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const source = raw as Raw;
  const kind = oneOf(source.kind, WHEN_USED_KINDS, "" as WhenUsedKind);
  const minutes = clamp(source.minutes, 1, MINUTES_MAX, 60);
  switch (kind) {
    case "condition":
      return { kind, condition: oneOf(source.condition, WHEN_USED_CONDITIONS, "invisible"), minutes };
    case "resistance":
      return { kind, type: oneOf(source.type, RESIST_TYPES, "fire"), minutes };
    case "flying":
      return { kind, minutes };
    case "giant":
      // The SRD's giants run from a hill giant's 21 to a storm giant's 29.
      return { kind, score: clamp(source.score, 11, 29, 21) };
    case "heroism":
    case "vitality":
    case "health":
    case "antitoxin":
    case "poison":
      return { kind };
    default:
      return null;
  }
}
