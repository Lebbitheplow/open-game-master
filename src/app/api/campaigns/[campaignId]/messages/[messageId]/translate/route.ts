import { z } from "zod";
import { capsFor, isErrorResponse, requireMember } from "@/lib/campaign-api";
import { getCampaignMessage } from "@/lib/db/messages";
import { storyTranslationOf, translateNow } from "@/lib/dm/story-translation";
import { requestT, storyReaderOf } from "@/lib/request-locale";
import { isStoryText, storyLocaleFor } from "@/lib/story-language-logic";
import { hiddenFromSeat } from "@/lib/table-delivery";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const paramsSchema = z.object({ campaignId: z.string().min(1).max(80), messageId: z.string().min(1).max(80) });

// One message in the asker's own language, asked for by hand: a line from
// before they sat down, or one whose translation failed
// (src/lib/dm/story-translation.ts). Any member may ask, for a message every
// member reads; the language is the one the asker's menus are in, never a
// name in the request, so nobody can have the table's story put into
// languages no one at it reads.
export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string; messageId: string }> },
) {
  const t = requestT(request);
  const parsed = paramsSchema.safeParse(await params);
  if (!parsed.success) {
    return Response.json({ error: t("Message not found.") }, { status: 404 });
  }
  const { campaignId, messageId } = parsed.data;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const message = getCampaignMessage(messageId);
  if (!message || message.campaignId !== campaignId || !isStoryText(message)) {
    return Response.json({ error: t("Message not found.") }, { status: 404 });
  }
  const locale = storyLocaleFor(storyReaderOf(request), context.campaign.gameSettings.tableLanguage);
  if (!locale || message.original?.locale === locale) {
    return Response.json({ error: t("This message is already in your language.") }, { status: 400 });
  }
  if (!storyTranslationOf(context.campaign).active) {
    return Response.json({ error: t("Story translation is not on at this table.") }, { status: 409 });
  }
  const content = await translateNow(message, locale);
  if (content === null) {
    return Response.json({ error: t("This message could not be translated. Try again in a moment.") }, { status: 502 });
  }
  return Response.json({ translation: hiddenFromSeat(campaignId, capsFor(context).fullMap, { locale, content }) });
}
