import type { MonsterDraft, MonsterReadout } from "@/lib/bestiary/monster-draft";
import type { Provenance } from "@/lib/provenance/provenance-logic";
import type { AdjustRecipe } from "@/lib/bestiary/adjust-logic";
import { CR_TABLE } from "@/lib/bestiary/derive-cr";
import type { MonsterOrigin } from "@/lib/bestiary/origin-logic";
import type { Need } from "@/lib/content/needs-logic";

// What /api/campaigns/:id/dm/bestiary hands the client. Shared by the
// bestiary panel and the workshop's rows so a row and the editor behind it
// agree on what a built monster is.

export type Monster = {
  id: string;
  slug: string;
  draft: MonsterDraft;
  desc: string;
  readout: MonsterReadout;
  summary: string;
  updatedAt?: string;
  // Where it came from (src/lib/provenance/provenance-logic.ts).
  provenance?: Provenance;
  // What it was copied from and the adjustments on it; a host from before
  // them sends neither.
  origin?: MonsterOrigin;
  adjust?: AdjustRecipe;
  // A model drafted it; a host from before drafts never says so.
  aiDrafted?: boolean;
  // Who saved it last, in a shared workshop (src/lib/db/workshop-coauthors.ts).
  updatedBy?: string;
  updatedByName?: string;
};

// A copy that is not kept yet: what the create route answers a preview with.
// `provenance`: where it came from (src/lib/provenance/provenance-logic.ts);
// absent from a host older than it.
export type MonsterPreview = { draft: MonsterDraft; desc: string; readout: MonsterReadout; origin: MonsterOrigin; provenance?: Provenance };

// A content-pack monster the search turned up, to start from. `needs`: the
// rules its block uses that this game does not play; `bestEffort`: its block
// is the reader's, and nobody checked it (issue #570).
export type Found = { slug: string; name: string; source: string; document?: string; cr: number; type: string; needs?: Need[]; bestEffort?: boolean };

// Every rating there is: a picker missing some read as empty on a copy of a
// creature of that rating (a stone giant, CR 7).
export const CR_CHOICES = CR_TABLE.map((row) => row.cr);
