// The world database's schema: every table and column this version reads, made
// or added where the open database lacks it. Run once per boot, on a new
// database and on one any older version made (src/lib/db/core.ts).
//
// The steps run in this order and so does each step's body. A repair reads
// columns an earlier step added, and a rebuild copies the table as it then
// stands, so nothing here is sorted or moved between steps. A new column joins
// its table's list in one of the column steps, and a new table goes at the end
// of addLaterColumns. A change older code would misread also bumps
// SCHEMA_REVISION in core.ts.
import { createAgentTables } from "@/lib/db/schema/agent-tables";
import { addCampaignColumns } from "@/lib/db/schema/campaign-columns";
import { addLaterColumns } from "@/lib/db/schema/later-columns";
import { createPlaceTables } from "@/lib/db/schema/place-tables";
import { addPlayColumns } from "@/lib/db/schema/play-columns";
import { repairStoredRows } from "@/lib/db/schema/repairs";
import { createStoryTables } from "@/lib/db/schema/story-tables";
import { createTableTables } from "@/lib/db/schema/table-tables";
import type { SqliteDatabase } from "@/lib/db/driver";

export function ensureSchema(db: SqliteDatabase) {
  createTableTables(db);
  createStoryTables(db);
  addCampaignColumns(db);
  createPlaceTables(db);
  addPlayColumns(db);
  repairStoredRows(db);
  createAgentTables(db);
  addLaterColumns(db);
}
