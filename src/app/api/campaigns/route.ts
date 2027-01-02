import { z } from "zod";
import { campaignCreationRefusal, canCreateCampaigns } from "@/lib/shared-host";
import { currentUser, unauthorized } from "@/lib/auth";
import { createCampaign, listCampaignsForUser, publicCampaign, type Campaign } from "@/lib/db/campaigns";
import { playingAsByCampaign } from "@/lib/db/sheets";
import { homeGlanceFor, partyFacesByCampaign, sessionGlances } from "@/lib/db/home-glance";
import { latestRecapsFor } from "@/lib/db/session-recaps";
import { isCustomThemeChoice } from "@/lib/custom-themes/client";
import { gameSettingsSchema, unspoiledAtCreation } from "@/lib/schemas/game-settings";
import { ttsBackend } from "@/lib/tts-backend";
import { narratorVoiceFor } from "@/lib/tts-voices";
import { capabilitiesSnapshot, narrationAvailable, NO_STORYTELLER_MESSAGE, storytellerConfigured } from "@/lib/capabilities";
import { narratorIsAi } from "@/lib/dm/viewer";
import { CAMPAIGN_DESCRIPTION_MAX, CAMPAIGN_DIFFICULTIES } from "@/lib/campaign-types";
import { getGlobalConfig } from "@/lib/db/app-settings";
import { requestT } from "@/lib/request-locale";
import { requestField, requestProblem } from "@/lib/schemas/request-problem-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createCampaignSchema = z.object({
  title: z.string().trim().min(1).max(80),
  description: z.string().trim().max(CAMPAIGN_DESCRIPTION_MAX).default(""),
  theme: z.string().trim().max(120).default(""),
  maxPlayers: z.number().int().min(1).max(8).default(5),
  startingLevel: z.number().int().min(1).max(20).default(1),
  difficulty: z.enum(CAMPAIGN_DIFFICULTIES).default("normal"),
  // Narration and the narrator's voice are what the route decides when
  // unsaid (POST below), so they are carved out of the partial: zod fills a
  // field's default through .partial(), which would say "on" and "af_heart"
  // for a caller that said nothing.
  gameSettings: gameSettingsSchema
    .partial()
    .extend({
      ttsEnabled: z.boolean().optional(),
      ttsVoice: gameSettingsSchema.shape.ttsVoice.unwrap().optional(),
      tableLanguage: gameSettingsSchema.shape.tableLanguage.unwrap().optional(),
    })
    .default({}),
});

// Whether this server has an AI storyteller, for the shells' Quick start
// (an AI-run one-evening adventure, offered on the website only where one
// exists). The capability probes are cached; a cold one gets a short budget
// and, past it, the field is left out and the shells keep offering the door.
async function offersStory(): Promise<boolean | undefined> {
  const budget = new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 800));
  const answer = capabilitiesSnapshot()
    .then((snapshot) => snapshot.story.configured)
    .catch(() => undefined);
  return Promise.race([answer, budget]);
}

export async function GET() {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  const story = offersStory();
  // The desktop and Android shells draw a home screen from this list alone:
  // each tile wants the cover (on the summary) and the name of the character
  // the caller plays there, so both ride here rather than costing a snapshot
  // fetch per campaign. One query covers every campaign's playingAs.
  const playingAs = playingAsByCampaign(user.id);
  const campaigns = listCampaignsForUser(user.id);
  // The title screen's glance (recap, chapter, scene painting, party faces)
  // rides the same list for the same reason.
  const faces = partyFacesByCampaign(
    campaigns.map((campaign) => campaign.id),
    new Map(campaigns.map((campaign) => [campaign.id, campaign.genre])),
  );
  // Between sessions and the next meeting, for the whole list in one pass.
  const sessions = sessionGlances(campaigns);
  // Each table's newest session recap and whether this account has read it:
  // the tile's "Recap ready" and the title screen's "Where we left off".
  const recaps = latestRecapsFor(user.id, campaigns.map((campaign) => campaign.id));
  return Response.json({
    campaigns: campaigns.map((campaign) => {
      const glance = homeGlanceFor(campaign.id, faces.get(campaign.id) ?? [], sessions.get(campaign.id));
      const recap = recaps.get(campaign.id);
      return {
        ...publicCampaign(campaign as Campaign),
        playingAs: playingAs.get(campaign.id) ?? null,
        glance: recap ? { ...glance, sessionRecap: recap } : glance,
      };
    }),
    // The shells' home menus offer New campaign and Quick start only where
    // this account may start one (src/lib/shared-host.ts).
    canCreateCampaigns: canCreateCampaigns(user),
    // And Quick start only where an AI storyteller can run it.
    offersStory: await story,
    // And the Sanctuary on a server that keeps one (src/app/sanctuary).
    offersSanctuary: true,
  });
}

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  if (user.mustChangePassword) {
    return Response.json({ error: requestT(request)("Set a new password to continue.") }, { status: 403 });
  }
  if (!canCreateCampaigns(user)) {
    return campaignCreationRefusal();
  }

  const raw = await request.json().catch(() => ({}));
  const parsed = createCampaignSchema.safeParse(raw);
  if (!parsed.success) {
    const t = requestT(request);
    return Response.json({ error: requestProblem(parsed.error, raw, t, t("Invalid campaign settings.")), ...requestField(parsed.error) }, { status: 400 });
  }

  // A create that says nothing about narration (an app shell's, a script's)
  // starts it on only where the server can read aloud, the rule the
  // new-campaign dialog applies for itself before it sends (issue 275).
  const gameSettings = {
    ...parsed.data.gameSettings,
    tableLanguage: parsed.data.gameSettings.tableLanguage ?? getGlobalConfig().serverLanguage,
  };
  if (gameSettings.ttsEnabled === undefined) {
    gameSettings.ttsEnabled = await narrationAvailable();
  }
  // A create that names no voice starts on its table language's narrator;
  // a voice the creator picked is kept, whichever it is.
  if (gameSettings.ttsVoice === undefined) {
    const voice = narratorVoiceFor(gameSettings.tableLanguage, "", ttsBackend().provider === "openai");
    if (voice) {
      gameSettings.ttsVoice = voice;
    }
  }
  // A player-made theme belongs to the one campaign that took a copy of it,
  // so settings carried over from another table start on the genre's look.
  if (isCustomThemeChoice(gameSettings.appearanceTheme)) gameSettings.appearanceTheme = "genre";
  // No storyteller, no AI seat: the creator hides the AI seats when the
  // server says so, and this holds the same line for every other caller (a
  // shell, a script, a creator whose capability check never answered). A
  // seat the caller did not name follows the server: the AI where there is
  // one, a person where there is none, rather than a table that fails on
  // its first turn.
  // Read off the raw body: zod fills the seat's default through .partial(),
  // so parsed.data cannot tell a caller who said "ai" from one who said
  // nothing.
  const namedSeat =
    typeof raw === "object" && raw !== null && typeof raw.gameSettings === "object" && raw.gameSettings !== null && "dmMode" in raw.gameSettings;
  const storyteller = await storytellerConfigured();
  if (!namedSeat) {
    gameSettings.dmMode = storyteller ? "ai" : "human";
  } else if (narratorIsAi(gameSettings.dmMode ?? "ai") && !storyteller) {
    return Response.json({ error: requestT(request)(NO_STORYTELLER_MESSAGE), reason: "no_storyteller" }, { status: 409 });
  }
  // A new table the AI runs starts unspoiled (issue 1688): its lead is
  // nearly always there to play, a spoiler cannot be taken back, and the
  // lead's tab turns it off in two presses. A caller that names it keeps its
  // word; read off the raw body for the reason the seat is, above.
  gameSettings.playUnspoiled = unspoiledAtCreation(typeof raw === "object" && raw !== null ? raw.gameSettings : undefined, gameSettings.dmMode ?? "ai");
  const campaign = createCampaign(user.id, { ...parsed.data, gameSettings });
  return Response.json({ campaign: publicCampaign(campaign) }, { status: 201 });
}
