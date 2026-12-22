import { z } from "zod";
import { isErrorResponse, requireDm } from "@/lib/campaign-api";
import { getRollTable, listRollTables, markDrawn } from "@/lib/db/roll-tables";
import { ROLL_VISIBILITIES } from "@/lib/db/rolls";
import { rollExpression } from "@/lib/dice";
import { recordRoll } from "@/lib/dm/roll-record";
import { namedUsed, ownDieParts } from "@/lib/roll-parts";
import {
  dieForTable,
  entryForRoll,
  remainingResults,
  type RollTableEntry,
} from "@/lib/dm/roll-table-logic";
import { describeNested, rollNested } from "@/lib/dm/roll-table-nest-logic";
import { hasInlineDice, rollInlineDice, withInlineTotals } from "@/lib/dm/inline-dice-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Rolling a table writes an ordinary rolls row, so it lands in the log, the
// audit trail and the dice tray like every other roll. What the table SAYS
// comes back to the DM alone: the row is theirs, and turning the result into
// something the party hears is their job.
//
// A table that draws without replacement picks among the results it has not
// handed out yet, and a row that points at another table rolls that one too
// (src/lib/dm/roll-table-logic.ts).

const rollSchema = z.object({
  visibility: z.enum(ROLL_VISIBILITIES).default("dm"),
});

export async function POST(
  request: Request,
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
  const die = dieForTable(table.entries);
  if (die < 1) {
    return Response.json({ error: "That table has no rows to roll on." }, { status: 400 });
  }
  const parsed = rollSchema.safeParse(await request.json().catch(() => ({})));
  const visibility = parsed.success ? parsed.data.visibility : "dm";

  let total: number;
  let outcome: ReturnType<typeof rollExpression>;
  let remaining: number | null = null;
  if (table.noReplacement) {
    const left = remainingResults(table.entries, table.drawn);
    if (!left.length) {
      return Response.json(
        { error: "Every result on that table has been drawn. Reset it to deal again." },
        { status: 409 },
      );
    }
    // The die is the pile of what is left; the face it lands on picks from it.
    outcome = rollExpression(`1d${left.length}`);
    total = left[outcome.total - 1];
    markDrawn(tableId, total);
    remaining = left.length - 1;
  } else {
    outcome = rollExpression(`1d${die}`);
    total = outcome.total;
  }

  // On record through the one door (src/lib/dm/roll-record.ts), handed over
  // whole: the event stream takes the number out for the seats not owed it.
  // Rolled from the GM's own tools at no GM turn, so it is on none.
  const roll = recordRoll({
    campaignId,
    requestedBy: "dm",
    kind: "custom",
    // The table by the name its GM gave it, shown as written.
    parts: ownDieParts(namedUsed(table.name)),
    result: outcome,
    visibility,
    // Thrown here, on the server's dice.
    landing: null,
  });
  const entry = entryForRoll(table.entries, total);
  // A row may roll other tables, some of them more than once ("1d4 times on
  // Treasure"), each on the server's dice (roll-table-nest-logic.ts).
  const tables = listRollTables(campaignId);
  const nested = rollNested({ table: table.name, die, total, entry }, tables, {
    die: (sides) => rollExpression(`1d${sides}`).total,
    times: (expression) => rollExpression(expression).total,
  });
  // A deck reached through another table remembers what it dealt too.
  for (const [name, results] of Object.entries(nested.drawn)) {
    const deck = tables.find((candidate) => candidate.name === name);
    for (const result of deck ? results : []) {
      markDrawn(deck!.id, result);
    }
  }
  // Dice written into a row ("[[1d6]] goblins") are rolled here, so what
  // comes back says "4 goblins" (inline-dice-logic.ts).
  const rolled = new Map<RollTableEntry, RollTableEntry>();
  const said = (row: RollTableEntry | null) => {
    if (!row || !hasInlineDice(row.text)) return row;
    if (!rolled.has(row)) rolled.set(row, { ...row, text: withInlineTotals(row.text, rollInlineDice(row.text)) });
    return rolled.get(row)!;
  };
  const steps = nested.steps.map((step) => ({ ...step, entry: said(step.entry) }));
  const finals = nested.finals.map((row) => said(row)!);
  return Response.json({
    roll,
    total,
    die,
    // Null when the roll landed in a gap the table never covered, which
    // tableGaps warns about at edit time.
    entry: said(entry),
    chain: describeNested(steps),
    // What the whole press finally landed on: the last row reached, and
    // every row reached when a row rolled more than once.
    final: finals.at(-1) ?? null,
    finals,
    remaining,
  });
}
