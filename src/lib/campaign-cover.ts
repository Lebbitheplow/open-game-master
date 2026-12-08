import { generateStoryImage } from "@/lib/image-generate";
import { CAMPAIGN_DESCRIPTION_MAX } from "@/lib/campaign-types";
import type { Campaign } from "@/lib/db/campaigns";
import { setCampaignCover } from "@/lib/db/campaigns";
import { publishPersisted } from "@/lib/events";
import { enqueueMediaJob } from "@/lib/media-queue";
import { toEnglishForImage } from "@/lib/image-english";
import { copyIntoUploads, whenImagesAvailable } from "@/lib/portrait";
import { presetFor } from "@/lib/worlds/preset";
import { portraitDirection, type PortraitDirection } from "@/lib/art-direction";
import { configuredDefaultStorySettings } from "@/lib/runtime-defaults";

// One-shot cover render for a campaign, the same shape as a character
// portrait (src/lib/portrait.ts): status lives in memory only, so a restart
// mid-job drops the entry and the tile falls back to the placeholder while
// the durable truth stays derivable from campaign.cover. On globalThis so
// dev-mode HMR cannot fork the map.

export type CoverState = "queued" | "generating" | "failed";

declare global {
  var __odmCoverStatus: Map<string, CoverState> | undefined;
}

function statusMap(): Map<string, CoverState> {
  globalThis.__odmCoverStatus ??= new Map();
  return globalThis.__odmCoverStatus;
}

export function coverStatus(campaignId: string): CoverState | null {
  return statusMap().get(campaignId) ?? null;
}

export type CoverPromptInput = {
  title: string;
  description: string;
  theme: string;
  genre: string;
  worldPack?: string;
  // The table's look for faces (src/lib/art-direction.ts portraitDirection),
  // in English: what the cover is painted in instead of the setting's
  // portrait words. Absent: the setting's, as before.
  look?: Pick<PortraitDirection, "style" | "picked">;
};

// Deterministic prompt from the campaign's own words. The title is given as
// a subject cue rather than as text to paint: image models that are handed a
// title tend to letter it across the picture, and a cover with a garbled
// banner is worse than one with none. The table's look for faces is what
// makes the render match the companions and NPCs painted for the same table
// (issue 1237: a look the table picked paints its cover too).
export function buildCoverPrompt(input: CoverPromptInput): string {
  const preset = presetFor({ genre: input.genre, worldPack: input.worldPack });
  const parts = [
    "Tabletop RPG campaign cover art, wide establishing scene, cinematic composition",
    input.title.trim() ? `Evoking a campaign called "${input.title.trim()}"` : "",
    input.look ? input.look.style : preset.portraitStyle,
    input.theme.trim(),
    // The whole premise, up to what the routes take. Still cut, because the
    // words handed over may be an English rewrite that ran longer.
    input.description.trim().slice(0, CAMPAIGN_DESCRIPTION_MAX),
    input.look?.picked
      ? "No text, no letters, no title, no border"
      : "Detailed digital painting, dramatic lighting, no text, no letters, no title, no border",
  ];
  return parts.filter(Boolean).join(". ");
}

// Fire-and-forget from the cover route: renders on the serial media queue
// (one iGPU shared with the DM model), copies the result into public/uploads
// so the stored path is one /api/upload could have written, then tells every
// open table through campaign_updated, whose payload merges straight into the
// client's campaign (useCampaignStream.ts).
export function queueCampaignCover(
  campaign: Pick<Campaign, "id" | "title" | "description" | "theme" | "settings" | "gameSettings">,
): void {
  const map = statusMap();
  void whenImagesAvailable(() => {
    map.set(campaign.id, "queued");
    return enqueueMediaJob(`cover ${campaign.id}`, async () => {
      map.set(campaign.id, "generating");
      try {
        // The theme already rides on its own, so it is not the look's too.
        const look = portraitDirection(campaign.settings, presetFor(campaign.gameSettings));
        const words = await toEnglishForImage(campaign, {
          title: campaign.title,
          description: campaign.description,
          theme: campaign.theme,
          look: look.typed ? look.style : "",
        });
        const prompt = buildCoverPrompt({
          title: words.title,
          description: words.description,
          theme: words.theme,
          look: { style: look.typed ? words.look : look.style, picked: look.picked },
          genre: campaign.gameSettings.genre,
          worldPack: campaign.gameSettings.worldPack,
        });
        const settings = configuredDefaultStorySettings();
        const image = await generateStoryImage(settings, {
          prompt,
          mode: "fast",
          aspect: "landscape",
        });
        const cover = copyIntoUploads(image.url);
        if (setCampaignCover(campaign.id, cover)) {
          publishPersisted(campaign.id, "campaign_updated", { cover });
        }
        map.delete(campaign.id);
      } catch (error) {
        map.set(campaign.id, "failed");
        console.error(`[cover] generation failed for ${campaign.id}:`, error);
      }
    });
  });
}
