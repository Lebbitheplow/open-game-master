import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { campaignSeats, setDmMode, updateGameSettings } from "@/lib/db/campaigns";
import { isPrimaryDm, narratorIsAi } from "@/lib/dm/viewer";
import { NO_STORYTELLER_MESSAGE, storyConfigured, storytellerConfigured } from "@/lib/capabilities";
import { isCustomThemeChoice } from "@/lib/custom-themes/client";
import { campaignThemeLook } from "@/lib/db/custom-themes";
import { gameSettingsSchema } from "@/lib/schemas/game-settings";
import { layOver } from "@/lib/schemas/parse-keeping-valid";
import { requestField, requestProblem } from "@/lib/schemas/request-problem-logic";
import { requestT } from "@/lib/request-locale";
import { onlineUserIds, publishPersisted } from "@/lib/events";
import { storyLanguages, translateRecent } from "@/lib/dm/story-translation";
import { requestDmTurn, wakeForWaitingPlayers } from "@/lib/dm/loop";
import { settleTableWait } from "@/lib/dm/table-wait";
import { ttsBackend } from "@/lib/tts-backend";
import { narratorVoiceFor } from "@/lib/tts-voices";
import { listSheets } from "@/lib/db/sheets";
import { activePublicEncounter } from "@/lib/db/encounter-view";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Party-lead game settings edit (allowed in lobby and mid-campaign).
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }

  // Laid over the stored settings before parsing: zod 4 fills a .default()
  // even under .partial(), so a partial parse would reset every unsent field.
  // The overlay reaches into groups too, so a caller (an agent through the
  // MCP bridge, say) may send one member of dmAssist or variantRules.
  const raw: unknown = await request.json().catch(() => ({}));
  const laidOver = layOver(context.campaign.gameSettings, raw);
  const parsed = gameSettingsSchema.safeParse(laidOver);
  if (!parsed.success) {
    return Response.json({ error: requestProblem(parsed.error, laidOver, requestT(request), "Invalid game settings."), ...requestField(parsed.error) }, { status: 400 });
  }
  // Only the settings the body named are written back, so a change that lands
  // between the read above and the write below keeps its value.
  const sent = new Set(Object.keys(raw as object));

  // A player-made theme has to be one of this campaign's own. One from a
  // workshop comes in through the theme route, which brings its copy.
  if (sent.has("appearanceTheme") && isCustomThemeChoice(parsed.data.appearanceTheme) && !campaignThemeLook({ id: campaignId, gameSettings: parsed.data })) {
    return Response.json({ error: "That theme is not one of this campaign's." }, { status: 400 });
  }

  // dmMode does not go through the generic merge: the DM seat is an invariant
  // of the mode (setDmMode keeps them in step), and a seat change is news the
  // table is owed, same as the seat route publishes it.
  const { dmMode, ...rest } = parsed.data;
  if (dmMode !== context.campaign.gameSettings.dmMode) {
    // Changing the mode fills or empties the DM seats, so once a person runs
    // the game it is a seat change like any other (dm/seat/route.ts): the
    // DM's or the owner's, and never a co-DM's.
    const { campaign, user } = context;
    if (
      campaign.gameSettings.dmMode !== "ai" &&
      !isPrimaryDm(campaignSeats(campaign), user.id) &&
      campaign.ownerUserId !== user.id
    ) {
      return Response.json(
        { error: "Only the Game Master can hand the game to someone else or to the AI." },
        { status: 403 },
      );
    }
    // Handing the table to the AI needs a storyteller: this campaign's own
    // (a key or address its lead set in Story AI) or the server's.
    if (
      narratorIsAi(dmMode) &&
      !narratorIsAi(campaign.gameSettings.dmMode) &&
      !storyConfigured(campaign.settings) &&
      !(await storytellerConfigured())
    ) {
      return Response.json({ error: NO_STORYTELLER_MESSAGE, reason: "no_storyteller" }, { status: 409 });
    }
    const changed = setDmMode(campaignId, dmMode, context.user.id);
    if (!changed) {
      return Response.json({ error: "Campaign not found." }, { status: 404 });
    }
    publishPersisted(campaignId, "dm_seat_changed", { seat: "dm", userId: changed.dmUserId });
    // Handed to the AI with players waiting on the person who ran it: answer.
    wakeForWaitingPlayers(campaignId, dmMode === "ai");
  }
  // A new table language brings its narrator voice, unless someone picked
  // one themselves (or picks one in this same edit).
  const voice =
    sent.has("tableLanguage") && !sent.has("ttsVoice") && rest.tableLanguage !== context.campaign.gameSettings.tableLanguage
      ? { ttsVoice: narratorVoiceFor(rest.tableLanguage, rest.ttsVoice, ttsBackend().provider === "openai") }
      : {};
  const gameSettings = updateGameSettings(campaignId, {
    ...Object.fromEntries(Object.entries(rest).filter(([key]) => sent.has(key))),
    ...voice,
  });
  if (!gameSettings) {
    return Response.json({ error: "Campaign not found." }, { status: 404 });
  }
  publishPersisted(campaignId, "campaign_updated", {
    gameSettings,
    ...(sent.has("appearanceTheme") ? { customTheme: campaignThemeLook({ id: campaignId, gameSettings }) } : {}),
  });
  // The Level Up add-on switched over: what it adds to a creature shows on
  // every sheet and in the fight, or leaves them, for everyone at once
  // (src/lib/db/level-up-switch.ts).
  if (gameSettings.levelUp !== context.campaign.gameSettings.levelUp) {
    for (const sheet of listSheets(campaignId)) {
      publishPersisted(campaignId, "sheet_updated", { sheet });
    }
    const encounter = activePublicEncounter(campaignId);
    if (encounter) {
      publishPersisted(campaignId, "encounter_updated", { encounter });
    }
  }
  // Said yes to translating the story on a paid model: those at the table who
  // read another language are owed the scene they are in, not only what is
  // told next (src/lib/dm/story-translation.ts).
  if (sent.has("storyTranslation") && gameSettings.storyTranslation && !context.campaign.gameSettings.storyTranslation) {
    translateRecent(campaignId, storyLanguages(campaignId, gameSettings.tableLanguage, onlineUserIds(campaignId)));
  }
  // Wait for the table switched off or its time shortened: posts it held
  // are answered now rather than at the next post, and every seat is told.
  if (sent.has("waitForTable") || sent.has("waitForTableSeconds")) {
    const fire = settleTableWait(campaignId);
    if (fire) {
      requestDmTurn(campaignId);
    } else if (!gameSettings.waitForTable && context.campaign.gameSettings.waitForTable) {
      wakeForWaitingPlayers(campaignId, true);
    }
  }
  return Response.json({ gameSettings });
}
