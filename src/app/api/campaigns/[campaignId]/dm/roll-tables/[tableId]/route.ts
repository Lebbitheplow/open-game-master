import { z } from "zod";
import { isErrorResponse, requireDm } from "@/lib/campaign-api";
import {
  deleteRollTable,
  getRollTable,
  listRollTables,
  tableNameTaken,
  updateRollTable,
} from "@/lib/db/roll-tables";
import { nestProblem } from "@/lib/dm/roll-table-nest-logic";
import {
  parseRollTable,
  TABLE_MAX_ENTRIES,
  TABLE_NAME_MAX,
} from "@/lib/dm/roll-table-logic";
import { recordClash, recordSaved, takeBase } from "@/lib/workshop/record-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const patchSchema = z.object({
  name: z.string().trim().min(1).max(TABLE_NAME_MAX).optional(),
  text: z.string().trim().max(20_000).optional(),
  // Draw without replacement, and forget what has been drawn so far.
  noReplacement: z.boolean().optional(),
  reset: z.boolean().optional(),
  // Where the rows came from (src/lib/provenance/provenance-logic.ts): the
  // table editor's model or the GM's own AI client over MCP. Read through
  // its schema; a save that sends none keeps the stored one.
  provenance: z.unknown().optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ campaignId: string; tableId: string }> },
) {
  const { campaignId, tableId } = await params;
  const context = await requireDm(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const table = getRollTable(tableId);
  // The id comes from the URL, so the campaign check is what stops one
  // table's id being used to edit another campaign's.
  if (!table || table.campaignId !== campaignId) {
    return Response.json({ error: "No such table." }, { status: 404 });
  }
  const { base, rest } = takeBase(await request.json().catch(() => ({})));
  const parsed = patchSchema.safeParse(rest);
  if (!parsed.success) {
    return Response.json({ error: "Invalid edit." }, { status: 400 });
  }
  // A rewrite of the table (not a reset of what was drawn): in a shared
  // workshop one over another author's newer save is refused with theirs
  // (src/lib/workshop/record-guard.ts).
  const rewrite = parsed.data.name !== undefined || parsed.data.text !== undefined || parsed.data.noReplacement !== undefined;
  const clash = rewrite ? recordClash(campaignId, "table", tableId, base, context.user.id, () => table) : null;
  if (clash) return clash;
  if (parsed.data.name && tableNameTaken(campaignId, parsed.data.name, tableId)) {
    return Response.json(
      {
        error: `Another table here is already called ${parsed.data.name}. Give this one a name of its own, so a row that says "@table: ${parsed.data.name}" knows which to roll.`,
      },
      { status: 409 },
    );
  }
  const entries =
    parsed.data.text === undefined
      ? undefined
      : parseRollTable(parsed.data.text).slice(0, TABLE_MAX_ENTRIES);
  if (entries && !entries.length) {
    return Response.json({ error: "No rows found in that." }, { status: 400 });
  }
  // Checked as the table will be: its new name, its new rows, and the other
  // tables, so a rename that closes a loop is refused as an edit that does.
  if (entries || parsed.data.name) {
    const loop = nestProblem(
      parsed.data.name ?? table.name,
      entries ?? table.entries,
      listRollTables(campaignId).filter((other) => other.id !== tableId),
    );
    if (loop) {
      return Response.json({ error: loop }, { status: 400 });
    }
  }
  const updated = updateRollTable(tableId, {
    name: parsed.data.name,
    entries,
    noReplacement: parsed.data.noReplacement,
    resetDrawn: parsed.data.reset,
    ...(parsed.data.provenance === undefined ? {} : { provenance: parsed.data.provenance }),
  });
  if (updated && rewrite) recordSaved(campaignId, "table", tableId, context.user.id);
  return Response.json({ table: updated });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ campaignId: string; tableId: string }> },
) {
  const { campaignId, tableId } = await params;
  const context = await requireDm(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const table = getRollTable(tableId);
  if (!table || table.campaignId !== campaignId) {
    return Response.json({ error: "No such table." }, { status: 404 });
  }
  deleteRollTable(tableId);
  return Response.json({ ok: true });
}
