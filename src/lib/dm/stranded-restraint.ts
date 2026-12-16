// The database side of a stranded restraint (grapple-logic.ts
// strandedSources): whether a condition's source names a creature, a
// character or a creature's row in any fight, and not a trap, a net or a
// spell's area.

import { getEnemy } from "@/lib/db/encounters";
import { getSheetById } from "@/lib/db/sheets";

export function isCreatureId(id: string): boolean {
  return Boolean(getEnemy(id) ?? getSheetById(id));
}
