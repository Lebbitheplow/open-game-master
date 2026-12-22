import { z } from "zod";
import { isErrorResponse, requireMember, steersStory } from "@/lib/campaign-api";
import { getSheetById } from "@/lib/db/sheets";
import { feedItemGrowth } from "@/lib/dm/item-growth";
import { bodyMarks, layEnhancement, liftEnhancement, tableEnhancementNamed, tableEnhancements } from "@/lib/dm/enhance-item";
import { describeEnhancement, enhancementFits } from "@/lib/homebrew/enhancement-data";
import { describeEffect } from "@/lib/homebrew/gear";
import { requestProblem } from "@/lib/schemas/request-problem-logic";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The GM's hand on a character's items (the living world build-out): an
// award to a growing item's counter (src/lib/dm/item-growth.ts), and laying
// a workshop enhancement on an item or the body, or taking one off
// (src/lib/dm/enhance-item.ts), at no cost: downtime is where a character
// pays for one. Whoever runs the story may; a player asks them.
//
// GET lists the table's enhancements for the picker, each with the rows of
// this character it fits, and the body enhancements it bears.

const bodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("award"),
    characterId: z.string().min(1).max(80),
    itemIndex: z.number().int().min(0).max(500),
    amount: z.number().int().min(1).max(1_000),
  }),
  z.object({
    action: z.literal("lay"),
    characterId: z.string().min(1).max(80),
    enhancementId: z.string().min(1).max(80),
    itemIndex: z.number().int().min(0).max(500).optional(),
  }),
  z.object({
    action: z.literal("lift"),
    characterId: z.string().min(1).max(80),
    enhancement: z.string().trim().min(1).max(80),
    itemIndex: z.number().int().min(0).max(500).optional(),
  }),
]);

export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) return context;
  if (!steersStory(context)) return Response.json({ enhancements: [], body: [] });
  const sheet = getSheetById(new URL(request.url).searchParams.get("characterId")?.slice(0, 80) ?? "");
  const enhancements = tableEnhancements(campaignId).map(({ entry, def }) => ({
    id: entry.id,
    name: entry.name,
    noun: def.noun,
    body: def.appliesTo.includes("body"),
    describe: describeEnhancement(def, describeEffect),
    fits: sheet && sheet.campaignId === campaignId ? sheet.equipment.flatMap((row, index) => (enhancementFits(def, row) ? [index] : [])) : [],
  }));
  return Response.json({ enhancements, body: sheet && sheet.campaignId === campaignId ? bodyMarks(campaignId, sheet) : [] });
}

export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) return context;
  const t = requestT(request);
  if (!steersStory(context)) {
    return Response.json({ error: t("Only whoever runs the story can change an item's magic.") }, { status: 403 });
  }
  const raw: unknown = await request.json().catch(() => ({}));
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: requestProblem(parsed.error, raw, t, t("That change to an item is not one the table knows.")) }, { status: 400 });
  }
  const body = parsed.data;
  const sheet = getSheetById(body.characterId);
  if (!sheet || sheet.campaignId !== campaignId) {
    return Response.json({ error: t("That character is not at this table.") }, { status: 404 });
  }
  if (body.action === "award") {
    if (!sheet.equipment[body.itemIndex]) {
      return Response.json({ error: t("That item is not in their pack.") }, { status: 404 });
    }
    const grown = feedItemGrowth(context.campaign, sheet.id, { on: "award", amount: body.amount }, { onlyIndex: body.itemIndex });
    if (!grown.length) {
      return Response.json({ error: t("That item does not grow.") }, { status: 400 });
    }
    return Response.json({ ok: true, grown: grown[0], sheet: getSheetById(sheet.id) });
  }
  if (body.action === "lay") {
    const held = tableEnhancementNamed(campaignId, body.enhancementId);
    if (!held) {
      return Response.json({ error: t("No enhancement of that name is in this table's workshop.") }, { status: 404 });
    }
    const laid = layEnhancement(context.campaign, sheet.id, held, { index: body.itemIndex }, { reason: "laid by the GM", actor: "dm" });
    return "error" in laid ? Response.json({ error: laid.error }, { status: 400 }) : Response.json({ ok: true, line: laid.line, sheet: getSheetById(sheet.id) });
  }
  const lifted = liftEnhancement(context.campaign, sheet.id, body.enhancement, { index: body.itemIndex }, { reason: "taken off by the GM", actor: "dm" });
  return "error" in lifted ? Response.json({ error: lifted.error }, { status: 400 }) : Response.json({ ok: true, line: lifted.line, sheet: getSheetById(sheet.id) });
}
