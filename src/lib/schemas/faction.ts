import { z } from "zod";
import { DEED_KINDS } from "@/lib/dm/companion-values-logic";
import { EFFECT_FIELDS, EFFECT_MODES } from "@/lib/dm/effects-logic";
import { FACTION_REACHES } from "@/lib/dm/faction-logic";
import {
  FACTION_KINDS,
  MAX_BLESSING_MODIFIERS,
  MAX_RANK_STOCK,
  MAX_RANKS,
  PRICE_SHIFT_MAX,
  PRICE_SHIFT_MIN,
  RANK_HOOK_MAX,
  RANK_ITEM_NAME_MAX,
  RANK_NAME_MAX,
  RANK_TITLE_MAX,
} from "@/lib/dm/faction-ranks-logic";

// A rank's item: a catalog pick (srdName kept) or the author's own words.
const rankItemSchema = z.object({
  name: z.string().trim().min(1).max(RANK_ITEM_NAME_MAX),
  srdName: z.string().trim().max(RANK_ITEM_NAME_MAX).optional(),
  priceCp: z.number().int().min(1).max(100_000_000).optional(),
});

// A rank as the ranks editor sends it (src/app/campaigns/[campaignId]/
// FactionRanksEditor.tsx); src/lib/dm/faction-ranks-logic.ts normalizeRanks
// orders it and keeps one rank to a step.
export const rankSchema = z.object({
  id: z.string().trim().max(40).optional(),
  at: z.number().int().min(-5).max(5).refine((step) => step !== 0, "A rank sits above or below zero."),
  name: z.string().trim().min(1).max(RANK_NAME_MAX),
  title: z.string().trim().max(RANK_TITLE_MAX).default(""),
  priceShift: z.number().int().min(PRICE_SHIFT_MIN).max(PRICE_SHIFT_MAX).default(0),
  stock: z.array(rankItemSchema).max(MAX_RANK_STOCK).default([]),
  gift: rankItemSchema.nullable().default(null),
  hook: z.string().trim().max(RANK_HOOK_MAX).default(""),
  blessing: z
    .object({
      name: z.string().trim().min(1).max(60),
      modifiers: z
        .array(z.object({ field: z.enum(EFFECT_FIELDS), mode: z.enum(EFFECT_MODES).default("add"), value: z.number().int().min(-30).max(30).default(0) }))
        .min(1)
        .max(MAX_BLESSING_MODIFIERS),
    })
    .nullable()
    .default(null),
});

export const valuesSchema = z.object({
  honours: z.array(z.enum(DEED_KINDS)).max(DEED_KINDS.length).default([]),
  abhors: z.array(z.enum(DEED_KINDS)).max(DEED_KINDS.length).default([]),
});

// A faction as FactionsPanel.tsx sends it: the whole draft on add or save,
// or { standing } alone from the standing buttons (with characterId for a
// god, whose favour is each worshipper's own). Every field is optional
// because a save may change one; the routes say "needs a name" themselves,
// and an attitude this build does not know reads as neutral there.
export const factionBodySchema = z.object({
  name: z.string().optional(),
  blurb: z.string().optional(),
  goal: z.string().optional(),
  attitude: z.string().optional(),
  power: z.number().optional(),
  tags: z.array(z.string()).optional(),
  portraitPath: z.string().optional(),
  kind: z.enum(FACTION_KINDS).optional(),
  ranks: z.array(rankSchema).max(MAX_RANKS).optional(),
  values: valuesSchema.optional(),
  // The party has not heard of it yet.
  hidden: z.boolean().optional(),
  // How far it reaches; "" takes the answer back.
  reach: z.enum(["", ...FACTION_REACHES]).optional(),
  standing: z.number().optional(),
  characterId: z.string().trim().max(80).optional(),
  // With power 0: who brought the faction down (the party, characters of it
  // by id, or the world on its own). Read only as its power is spent.
  fellBy: z
    .discriminatedUnion("kind", [
      z.object({ kind: z.literal("party") }),
      z.object({ kind: z.literal("world") }),
      z.object({ kind: z.literal("characters"), ids: z.array(z.string().min(1).max(64)).min(1).max(8) }),
    ])
    .optional(),
});
