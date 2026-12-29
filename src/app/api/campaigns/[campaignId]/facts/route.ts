import { z } from "zod";
import { isErrorResponse, seesStorytellerSecrets, steersStory, requireMember, seesGmSide } from "@/lib/campaign-api";
import {
  getFactById,
  insertFact,
  listFactsVisibleTo,
  setFactPinned,
  setFactStatus,
  updateFactText,
} from "@/lib/db/facts";
import { listSheets } from "@/lib/db/sheets";
import { publishEphemeral } from "@/lib/events";
import { FACT_CATEGORIES } from "@/lib/dm/fact-logic";
import { approvalHold, approvesSchema, markApproved } from "@/lib/dm/ask-approval";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// World-state facts. Reads are scoped by known_by: party facts for
// everyone, character-scoped facts for their owners, DM-only facts hidden
// unless the lead explicitly asks for secrets. Content never rides SSE;
// clients refetch on the contentless facts_updated ephemeral.

function ownedCharacterIds(campaignId: string, userId: string): string[] {
  return listSheets(campaignId)
    .filter((sheet) => sheet.userId === userId)
    .map((sheet) => sheet.id);
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const secrets =
    new URL(request.url).searchParams.get("secrets") === "1" && seesGmSide(context);
  return Response.json({
    // The storyteller's own secrets stay out even of ?secrets=1 for the lead
    // who steers an AI table (src/lib/dm/viewer.ts, storyteller secrets).
    facts: listFactsVisibleTo(
      campaignId,
      ownedCharacterIds(campaignId, context.user.id),
      secrets,
      seesStorytellerSecrets(context),
    ),
    lead: steersStory(context),
    // Whether ?secrets=1 would be answered: not for a lead who plays
    // unspoiled (issue 1688), who still edits the facts the party knows.
    secrets: seesGmSide(context),
  });
}

const createSchema = z.object({
  category: z.enum(FACT_CATEGORIES),
  subject: z.string().trim().max(80).default(""),
  fact: z.string().trim().min(1).max(300),
  // Transcript anchor when the fact was pinned from a chat message.
  sourceSeq: z.number().int().min(0).optional(),
  // A fact only the GM knows (knownBy "dm"): what a planning ask proposes
  // (issue 1227). The same gate as every hand-written fact, and a fact a
  // player may read is still the default.
  secret: z.boolean().default(false),
  // The planning proposal this fact settles, marked approved as the fact is
  // written (src/lib/dm/ask-approval.ts), so one proposal writes one fact.
  approves: approvesSchema.optional(),
});

// Lead-authored manual fact, pinned by default: writing one down by hand is
// the statement "keep this in front of the DM".
export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  // The refusals read the asker's language; the facts panel shows them raw.
  const t = requestT(request);
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  if (!steersStory(context)) {
    return Response.json({ error: t("Only the party lead can add facts.") }, { status: 403 });
  }
  const parsed = createSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: t("Invalid fact.") }, { status: 400 });
  }
  const { sourceSeq, secret, approves, ...data } = parsed.data;
  const hold = approves ? approvalHold(campaignId, context.user.id, approves, "facts") : null;
  if (hold) {
    return Response.json({ error: t(hold.error) }, { status: hold.status });
  }
  const fact = insertFact({
    campaignId,
    ...data,
    ...(secret ? { knownBy: "dm" as const } : {}),
    pinned: true,
    source: "manual",
    sourceSeq: sourceSeq ?? null,
  });
  if (approves) {
    markApproved(approves);
  }
  publishEphemeral(campaignId, "facts_updated", {});
  return Response.json({ fact });
}

const patchSchema = z.object({
  factId: z.string().min(1).max(80),
  pinned: z.boolean().optional(),
  status: z.enum(["active", "retired"]).optional(),
  category: z.enum(FACT_CATEGORIES).optional(),
  subject: z.string().trim().max(80).optional(),
  fact: z.string().trim().min(1).max(300).optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const t = requestT(request);
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = patchSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Invalid patch." }, { status: 400 });
  }
  const { factId, pinned, status, ...text } = parsed.data;
  const existing = getFactById(factId);
  if (!existing || existing.campaignId !== campaignId) {
    return Response.json({ error: "Fact not found." }, { status: 404 });
  }
  const editing = status !== undefined || Object.keys(text).length > 0;
  if (editing && !steersStory(context)) {
    return Response.json(
      { error: t("Only the party lead can edit or retire facts.") },
      { status: 403 },
    );
  }
  // A member can only touch facts they can see.
  const visible = listFactsVisibleTo(
    campaignId,
    ownedCharacterIds(campaignId, context.user.id),
    steersStory(context),
    seesStorytellerSecrets(context),
  ).some((fact) => fact.id === factId);
  if (!visible) {
    return Response.json({ error: "Fact not found." }, { status: 404 });
  }

  let updated = existing;
  if (pinned !== undefined) {
    updated = setFactPinned(factId, pinned) ?? updated;
  }
  if (status !== undefined) {
    updated = setFactStatus(factId, status) ?? updated;
  }
  if (Object.keys(text).length > 0) {
    updated = updateFactText(factId, text) ?? updated;
  }
  publishEphemeral(campaignId, "facts_updated", {});
  return Response.json({ fact: updated });
}
