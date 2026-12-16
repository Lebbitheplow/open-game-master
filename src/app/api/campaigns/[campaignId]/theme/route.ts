import { z } from "zod";
import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { updateGameSettings } from "@/lib/db/campaigns";
import { campaignThemeLook, getCustomTheme, takeThemeIntoCampaign } from "@/lib/db/custom-themes";
import { getWorkshopForUser } from "@/lib/db/workshops";
import { customThemeChoice } from "@/lib/custom-themes/client";
import { publishPersisted } from "@/lib/events";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({ themeId: z.string().min(1).max(64) });

// Puts a player-made theme on the whole table: one of the campaign's own, or
// one from a workshop the caller owns, which the campaign takes a copy of.
// Asked again after an edit, it brings that copy up to date. The built-in
// themes are a plain setting (../settings/route.ts).
export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) return context;
  const t = requestT(request);
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  const theme = parsed.success ? getCustomTheme(parsed.data.themeId) : null;
  const mayTake = theme && (theme.campaignId === campaignId || getWorkshopForUser(theme.campaignId, context.user.id));
  if (!theme || !mayTake) {
    return Response.json({ error: t("That theme is no longer here. Open the theme panel again.") }, { status: 404 });
  }
  const own = takeThemeIntoCampaign(theme, campaignId);
  const gameSettings = updateGameSettings(campaignId, { appearanceTheme: customThemeChoice(own.id) });
  if (!gameSettings) {
    return Response.json({ error: "Campaign not found." }, { status: 404 });
  }
  const customTheme = campaignThemeLook({ id: campaignId, gameSettings });
  publishPersisted(campaignId, "campaign_updated", { gameSettings, customTheme });
  return Response.json({ gameSettings, customTheme });
}
