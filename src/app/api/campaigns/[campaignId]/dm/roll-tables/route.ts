import { z } from "zod";
import { readProvenance } from "@/lib/provenance/provenance-logic";
import { isErrorResponse, requireDm } from "@/lib/campaign-api";
import { insertRollTable, listRollTables } from "@/lib/db/roll-tables";
import {
  parseRollTable,
  TABLE_MAX_ENTRIES,
  TABLE_NAME_MAX,
} from "@/lib/dm/roll-table-logic";
import { nestProblem } from "@/lib/dm/roll-table-nest-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The DM's random tables. Written by pasting rows in; the parser takes
// numbered ranges, single numbers, or bare lines (src/lib/dm/roll-table-logic.ts).
const createSchema = z.object({
  name: z.string().trim().min(1).max(TABLE_NAME_MAX),
  // The rows as typed. Parsed rather than validated field by field, because
  // the point is that a table pasted out of a book works.
  text: z.string().trim().min(1).max(20_000),
  noReplacement: z.boolean().optional(),
  // Where the rows came from (src/lib/provenance/provenance-logic.ts): the
  // table editor's model or the GM's own AI client over MCP. Read through
  // its schema; a save that sends none keeps the stored one.
  provenance: z.unknown().optional(),
});

export async function GET(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireDm(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  return Response.json({ tables: listRollTables(campaignId) });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireDm(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = createSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "A table needs a name and some rows." }, { status: 400 });
  }
  const entries = parseRollTable(parsed.data.text).slice(0, TABLE_MAX_ENTRIES);
  if (!entries.length) {
    return Response.json({ error: "No rows found in that." }, { status: 400 });
  }
  // A row that rolls back onto this table, or a count the dice cannot roll,
  // is refused here where the author can fix it (roll-table-nest-logic.ts).
  const loop = nestProblem(parsed.data.name, entries, listRollTables(campaignId));
  if (loop) {
    return Response.json({ error: loop }, { status: 400 });
  }
  const table = insertRollTable({
    campaignId,
    name: parsed.data.name,
    entries,
    noReplacement: parsed.data.noReplacement,
    provenance: readProvenance(parsed.data.provenance),
    createdByUserId: context.user.id,
  });
  return Response.json({ table }, { status: 201 });
}
