import { getCampaignById } from "@/lib/db/campaigns";
import { requestDmMessage } from "@/lib/dm/model";
import { withLanguage } from "@/lib/dm/table-language-logic";
import {
  drawSeed,
  namePoolFor,
  namesLine,
  offeredNames,
  parsePitch,
  PITCH_SYSTEM,
  seedLines,
  withFreshNames,
} from "@/lib/dm/story-seed-logic";
import { arcTextTimeoutMs } from "@/lib/model-client";
import { settingHere } from "@/lib/realms/realm-here";
import { stripReasoningArtifacts } from "@/lib/story-prompt";
import type { NamePool } from "@/lib/dm/story-seed-tables";

// The story a new campaign tells, chosen in prose from ingredients the server
// drew (story-seed-logic.ts) before setup.ts or arc.ts fills in a form. Null
// when the model could not be asked or gave no story: planning then goes on
// from the premise alone, as it did before there was a pitch.
export async function pitchStory(campaignId: string, context: string): Promise<string | null> {
  const campaign = getCampaignById(campaignId);
  if (!campaign) {
    return null;
  }
  const pool = campaignNames(campaignId);
  const { message, error } = await requestDmMessage(
    campaign.settings,
    [
      { role: "system", content: withLanguage(PITCH_SYSTEM, campaign.gameSettings.tableLanguage) },
      {
        role: "user",
        content: [context, seedLines(drawSeed(Math.random)), pool ? namesLine(offeredNames(pool, campaignId, Math.random)) : ""].filter(Boolean).join("\n\n"),
      },
    ],
    { meta: { task: "story_pitch" }, timeoutMs: arcTextTimeoutMs() },
  );
  const story = error || typeof message?.content !== "string" ? null : parsePitch(stripReasoningArtifacts(message.content));
  if (!story) {
    if (process.env.DM_DEBUG) {
      console.log(`[dm-debug] story pitch: ${error ? "model call failed" : "no story in the reply"}, planning from the premise`);
    }
    return null;
  }
  return withFreshNames(story, context, pool, campaignId);
}

// The names this campaign's plans draw on, or null (namePoolFor).
export function campaignNames(campaignId: string): NamePool | null {
  const campaign = getCampaignById(campaignId);
  if (!campaign) {
    return null;
  }
  const { genre, worldPack } = settingHere(campaign);
  return namePoolFor({ genre, worldPack, language: campaign.gameSettings.tableLanguage });
}

// A planner's reply with the worn names given names of this campaign's own.
export function freshNamed(campaignId: string, reply: string, given: string): string {
  return withFreshNames(reply, given, campaignNames(campaignId), campaignId);
}
