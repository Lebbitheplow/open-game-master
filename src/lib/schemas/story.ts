import { z } from "zod";

// Bodies for the clue and clock routes (src/app/api/campaigns/[campaignId]/
// dm/clues, dm/clocks). Lengths are checked again by the pure modules
// (src/lib/story/*-logic.ts), which say what is wrong in plain words; these
// only refuse a body that is not the right shape at all.

const targetSchema = z
  .object({ kind: z.enum(["npc", "location", "item", "faction"]), id: z.string().max(64) })
  .nullable()
  .optional();

export const clueBodySchema = z.object({
  text: z.string().max(2_000).optional(),
  revelationId: z.string().max(64).optional(),
  target: targetSchema,
});

export const clueStateSchema = z.object({
  delivered: z.boolean(),
  how: z.string().max(400).optional(),
});

export const learnedBodySchema = z.object({
  revelationId: z.string().min(1).max(64),
  learned: z.boolean(),
  how: z.string().max(400).optional(),
});

export const clockBodySchema = z.object({
  name: z.string().max(400).optional(),
  segments: z.number().int().optional(),
  attachKind: z.enum(["faction", "quest", "threat"]).optional(),
  attachId: z.string().max(64).optional(),
  fills: z.string().max(2_000).optional(),
  pace: z.enum(["day", "week", "manual"]).optional(),
  // What it does to a place when it fills (src/lib/story/clocks-logic.ts).
  placeEffect: z
    .object({ place: z.string().max(80), state: z.string().max(20), faction: z.string().max(80).optional() })
    .nullable()
    .optional(),
});

export const clockMoveSchema = z.object({
  by: z.number().int().min(-12).max(12),
  reason: z.string().max(400).optional(),
});
