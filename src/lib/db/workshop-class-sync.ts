import type { SqliteDatabase } from "./driver.ts";
import { withCurrentEntrySpells } from "@/lib/characters/former-spell-names";
import { workshopClassFrom } from "@/lib/homebrew/class-data";
import type { HomebrewKind } from "@/lib/schemas/homebrew";
import { registerWorkshopClasses } from "@/lib/classes/workshop-registry";
import { clearWorkshopPools, readPoolDef, registerPoolGrants, registerWorkshopPool, resolvePoolGrants, type PoolDef } from "@/lib/srd/workshop-pools";

// Every class kept in any workshop, registered with the engines
// (src/lib/classes/workshop-registry.ts), so a sheet holding one is read as a
// bundled class's is. It reads the database it is handed, as
// src/lib/db/table-feats.ts does, so the boot resync can register them from
// the database it is still opening (src/lib/db/sheet-resync.ts resyncSheets); every
// other caller goes through src/lib/db/homebrew.ts syncWorkshopClasses.
//
// The workshop's option pools and the grants every class and subclass makes
// of them (src/lib/srd/workshop-pools.ts) are registered first: a class's
// table carries the feature its pool gives, and the option tables count the
// picks from the grants.
export function registerWorkshopClassesFrom(db: SqliteDatabase): void {
  const rows = db.prepare(`SELECT id, name, kind, data_json FROM homebrew_entries WHERE kind IN ('class', 'archetype', 'option_pool')`).all() as Array<{
    id: string;
    name: string;
    kind: HomebrewKind;
    data_json: string;
  }>;
  const parsed = rows.map((row) => {
    let data: Record<string, unknown> = {};
    try {
      data = withCurrentEntrySpells(row.kind, row.data_json, JSON.parse(row.data_json) as Record<string, unknown>);
    } catch {
      // A row that does not parse is no class and no pool; the readers say so.
    }
    return { ...row, data };
  });
  clearWorkshopPools();
  const pools = new Map<string, PoolDef>();
  for (const row of parsed) {
    const def = row.kind === "option_pool" ? readPoolDef(row.id, row.name, row.data) : null;
    if (def) {
      pools.set(def.id, def);
      registerWorkshopPool(def);
    }
  }
  const poolOf = (id: string) => pools.get(id) ?? null;
  // A subclass's pools open through the pool's own feature, which only the
  // table whose subclass it is grants (workshop-pools.ts).
  for (const row of parsed) {
    const parent = typeof row.data.classSlug === "string" ? row.data.classSlug : "";
    if (row.kind === "archetype" && parent) {
      registerPoolGrants({ classId: parent, viaOpener: true }, resolvePoolGrants(row.data.pools, poolOf));
    }
  }
  registerWorkshopClasses(
    parsed.flatMap((row) => (row.kind === "class" ? (workshopClassFrom({ id: row.id, name: row.name, data: row.data }, poolOf) ?? []) : [])),
    { replace: true },
  );
}
