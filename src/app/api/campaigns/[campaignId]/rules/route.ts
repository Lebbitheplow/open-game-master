import { z } from "zod";
import { isErrorResponse, requireStoryAuthority, requireMember } from "@/lib/campaign-api";
import {
  getHouseRulesText,
  listRuleChunks,
  setHouseRules,
  setRuleChunkFlags,
} from "@/lib/db/rules";
import { HOUSE_RULES_MAX } from "@/lib/dm/rules-logic";
import { levelUpInstalled } from "@/lib/content/levelup";
import { levelUpWaits } from "@/lib/db/level-up-switch";
import { packFor } from "@/lib/worlds/preset";
import { listSheets } from "@/lib/db/sheets";
import { isLevelUpCondition } from "@/lib/srd/level-up-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// House rules are table-visible; only the lead edits them.
export async function GET(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  return Response.json({
    text: getHouseRulesText(campaignId),
    chunks: listRuleChunks(campaignId),
    // Whether the Level Up add-on's switch is shown: only where the content
    // pack has Level Up's books, where it is on already, or where it was on
    // and has something to come back to (a world built on Level Up, levels
    // waiting on a sheet). Without those last two a server with no content
    // pack switched it off once and lost the switch with the levels behind
    // it. A host from before the add-on sends nothing, and the panel shows
    // no switch.
    levelUpOffered:
      context.campaign.gameSettings.levelUp || levelUpInstalled() || packFor(context.campaign.gameSettings)?.levelUp === true || levelUpWaits(campaignId),
    // What switching it off would stop, by hero, for the question it asks.
    levelUpHeld: listSheets(campaignId).flatMap((sheet) => {
      const held = sheet.conditions.filter(isLevelUpCondition);
      return held.length ? [`${sheet.name}: ${held.join(", ")}`] : [];
    }),
  });
}

const putSchema = z.object({ text: z.string().max(HOUSE_RULES_MAX) });

// Saves the house-rules text; the server rechunks and re-embeds.
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = putSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Invalid house rules." }, { status: 400 });
  }
  const chunks = setHouseRules(campaignId, parsed.data.text);
  return Response.json({ text: getHouseRulesText(campaignId), chunks });
}

const patchSchema = z.object({
  chunkId: z.string().max(80),
  enabled: z.boolean().optional(),
  pinned: z.boolean().optional(),
});

// Per-chunk switches: silence one house rule or pin it into every prompt.
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = patchSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Invalid chunk update." }, { status: 400 });
  }
  const chunk = setRuleChunkFlags(campaignId, parsed.data.chunkId, parsed.data);
  if (!chunk) {
    return Response.json({ error: "Rule chunk not found." }, { status: 404 });
  }
  return Response.json({ chunk });
}
