import { z } from "zod";
import { isErrorResponse, requireDm } from "@/lib/campaign-api";
import { changeTableTimer } from "@/lib/dm/table-timer";
import { MAX_TIMER_SECONDS, MIN_TIMER_SECONDS, TIMER_LABEL_MAX } from "@/lib/dm/table-timer-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The GM's table timer: start a turn timer or a countdown, hold it, let it
// run on, give thirty seconds more, start it over or put it away
// (src/lib/dm/table-timer-logic.ts has the rules). It decides nothing in
// the game: running out is a prompt for the GM, who still ends the turn.

const bodySchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("start"),
    kind: z.enum(["turn", "countdown"]),
    seconds: z.number().int().min(MIN_TIMER_SECONDS).max(MAX_TIMER_SECONDS),
    label: z.string().max(TIMER_LABEL_MAX).optional(),
  }),
  z.object({ op: z.literal("pause") }),
  z.object({ op: z.literal("resume") }),
  z.object({ op: z.literal("add") }),
  z.object({ op: z.literal("restart") }),
  z.object({ op: z.literal("stop") }),
]);

export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireDm(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: `That is not something the timer does. A timer runs from ${MIN_TIMER_SECONDS} seconds to an hour.` }, { status: 400 });
  }
  const outcome = changeTableTimer(campaignId, parsed.data);
  if ("error" in outcome) {
    return Response.json({ error: outcome.error }, { status: 409 });
  }
  return Response.json({ ok: true, timer: outcome.timer });
}
