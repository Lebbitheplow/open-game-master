import { z } from "zod";
import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import type { CampaignMessage } from "@/lib/db/messages";
import { listRecentMessages } from "@/lib/db/messages";
import { buildTurnRetrieval } from "@/lib/dm/context-retrieval";
import { dmTurnToolTokens } from "@/lib/dm/turn-tools";
import { clipText } from "@/lib/language/text-logic";
import { isStageEnabled } from "@/lib/dm/stages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// "What the storyteller sees": the lore one turn would carry, and why, for
// the GM to check before play. The answer is the turn's own retrieval
// (src/lib/dm/context-retrieval.ts buildTurnRetrieval) run against a turn
// the GM picks or a line they type, so it says what a turn would say,
// inside the same budget, and never a second opinion of it. Nothing is
// written and no model is asked: the keys and the close matches are code,
// and the embedder that ranks by meaning is the server's own small one.
//
// The story's seat only: the answer names entries the players may not read.

// How many of the table's recent turns the GM may pick from.
const TURNS_OFFERED = 8;
const TURN_LABEL = 160;
const LINE_MAX = 1_200;

export async function GET(_request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const turns = listRecentMessages(campaignId, 60)
    .filter((message) => message.authorType === "player" && message.content.trim())
    .slice(-TURNS_OFFERED)
    .reverse()
    .map((message) => ({ id: message.id, text: clipText(message.content.replace(/\s+/g, " ").trim(), TURN_LABEL), at: message.createdAt }));
  return Response.json({ turns, scene: context.campaign.scene ?? "" });
}

const previewSchema = z.union([
  z.object({ messageId: z.string().trim().min(1).max(80) }),
  z.object({ line: z.string().trim().min(1).max(LINE_MAX) }),
]);

export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = previewSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Pick a turn, or write a line the players might say." }, { status: 400 });
  }
  const campaign = context.campaign;
  let history: CampaignMessage[];
  if ("messageId" in parsed.data) {
    // The turn as it stood when that message was the newest: the messages
    // up to it, which is what the storyteller answered.
    const recent = listRecentMessages(campaignId, 100);
    const at = recent.findIndex((message) => message.id === (parsed.data as { messageId: string }).messageId);
    if (at < 0) {
      return Response.json({ error: "That turn is no longer in the recent transcript. Pick another." }, { status: 404 });
    }
    history = recent.slice(0, at + 1);
  } else {
    // A line the GM typed stands alone, read with the scene as it is now, so
    // the answer says what that line brings in and nothing the table said
    // before it.
    history = [{ authorType: "player", content: parsed.data.line, speech: [] } as unknown as CampaignMessage];
  }
  const retrieval = await buildTurnRetrieval(campaign, history, dmTurnToolTokens(campaign));
  const trace = retrieval.loreTrace ?? { picks: [], chars: 0, budgetChars: 0 };
  return Response.json({
    picks: trace.picks,
    chars: trace.chars,
    budgetChars: trace.budgetChars,
    scene: campaign.scene ?? "",
    // The table switched retrieval off (src/lib/dm/stages.ts): its turns
    // carry the pinned entries alone, whatever this preview found.
    ...(isStageEnabled(campaign.gameSettings.stages, "retrieval") ? {} : { retrievalOff: true }),
  });
}
