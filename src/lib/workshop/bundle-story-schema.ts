import { z } from "zod";
import { PLACE_STATES } from "@/lib/world/place-state-logic";
import { CLOCK_HISTORY_MAX, CLOCK_MAX_SEGMENTS, CLOCK_NAME_MAX, CLOCK_FILLS_MAX, CLOCK_REASON_MAX, MAX_CLOCKS } from "@/lib/story/clocks-logic";
import { CLUE_TEXT_MAX, MAX_CLUES } from "@/lib/story/clues-logic";

// A workshop's clues and clocks in a bundle (src/lib/workshop/bundle-schema.ts
// carries them as `clues` and `clocks`). Like the board's arrows, everything a
// clue or clock points at travels as an INDEX into the bundle's own arrays,
// never as an id, so it lands on the row that index became.

const index = z.number().int().min(0).nullable().default(null);

export const bundleClueSchema = z.object({
  // The "Something hidden" card it reveals, as an index into `storyboard`.
  revelation: index,
  // Or the WorldForge secret it reveals, by the secret's own id: the
  // bundle's `world` document carries its secrets under the ids they had.
  // Absent for a clue on a card, and in bundles from before secrets took
  // clues.
  secret: z.string().trim().max(80).optional(),
  text: z.string().trim().min(1).max(CLUE_TEXT_MAX),
  // A person, place or faction by its index; an item by its name alone,
  // since the items are the author's shelf rather than the workshop's rows.
  target: z
    .object({
      kind: z.enum(["npc", "location", "item", "faction"]),
      index,
      name: z.string().trim().max(120).default(""),
    })
    .nullable()
    .default(null),
});

export const bundleClockSchema = z.object({
  name: z.string().trim().min(1).max(CLOCK_NAME_MAX),
  segments: z.number().int().min(2).max(CLOCK_MAX_SEGMENTS),
  filled: z.number().int().min(0).max(CLOCK_MAX_SEGMENTS).default(0),
  // A faction by its index into `factions`, a quest by its "reason to go"
  // card's index into `storyboard`, a threat by nothing.
  attach: z
    .object({ kind: z.enum(["faction", "quest", "threat"]), index })
    .default({ kind: "threat", index: null }),
  fills: z.string().trim().min(1).max(CLOCK_FILLS_MAX),
  pace: z.enum(["day", "week", "manual"]).default("day"),
  // What it does to a place when it fills, by names (absent for nothing).
  placeEffect: z
    .object({ place: z.string().trim().min(1).max(80), state: z.enum(PLACE_STATES), faction: z.string().max(80).default("") })
    .optional(),
  history: z
    .array(
      z.object({
        at: z.string().max(40).default(""),
        by: z.enum(["gm", "storyteller", "time"]).default("gm"),
        delta: z.number().int().min(-CLOCK_MAX_SEGMENTS).max(CLOCK_MAX_SEGMENTS),
        filled: z.number().int().min(0).max(CLOCK_MAX_SEGMENTS),
        reason: z.string().max(CLOCK_REASON_MAX).default(""),
      }),
    )
    .max(CLOCK_HISTORY_MAX)
    .default([]),
});

export const BUNDLE_CLUES_MAX = MAX_CLUES;
export const BUNDLE_CLOCKS_MAX = MAX_CLOCKS;
