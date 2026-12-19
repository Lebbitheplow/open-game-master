import { z } from "zod";
import { FIGHT_CONDITIONS } from "@/lib/workshop/fight-condition-logic";
import { TARGET_PARTY_LIMITS } from "@/lib/workshop/kind";
import { TEST_ALLY_LIMIT } from "@/lib/workshop/test-seats-logic";

// What the Test fight sheet sends, to start a test table
// (api/workshops/[workshopId]/test-fight) or to play the fight out in the
// simulator (api/workshops/[workshopId]/fight-sim): the same fight, party
// and moment, so the numbers the sheet shows are about the table its
// button starts.

// Library companions who fight beside either party (issue 685); they count
// against their own cap, not the party's.
const allyIds = z.array(z.string().trim().min(1).max(80)).max(TEST_ALLY_LIMIT).optional();

export const testPartySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("stand-ins"), allyIds }),
  z.object({
    kind: z.literal("characters"),
    characterIds: z.array(z.string().trim().min(1).max(80)).min(1).max(TARGET_PARTY_LIMITS.size.max),
    allyIds,
  }),
]);

// A creature from the bestiary tested on its own, with no prepared fight
// written for it: its roster reference (a pack slug, "homebrew:<id>") and
// how many of it.
export const creatureSchema = z.object({
  monster: z.string().trim().min(1).max(120),
  count: z.number().int().min(1).max(12),
});

export const testFightBodySchema = z
  .object({
    templateId: z.string().trim().min(1).max(80).optional(),
    creature: creatureSchema.optional(),
    // Left out: the party the fight's saved set-up was seated with, else the
    // stand-ins (issue 685).
    party: testPartySchema.optional(),
    // How the party starts (fight-condition-logic.ts). Left out: fresh.
    condition: z.enum(FIGHT_CONDITIONS).optional(),
    // Who runs a test table. Left out: the AI DM where one is set up, else
    // the author. The simulator has no runner and ignores it.
    runner: z.enum(["ai", "person"]).optional(),
  })
  // One fight: a prepared one or a creature, never both or neither.
  .refine((body) => Boolean(body.templateId) !== Boolean(body.creature));
